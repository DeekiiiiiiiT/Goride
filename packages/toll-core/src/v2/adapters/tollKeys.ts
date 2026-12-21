import {
  isoToMinuteKey,
  normalizePlazaNameForRef,
  normalizeTagForLookup,
} from './common.ts';

export type TagKeyKind = 'toll' | 'topup' | 'rebate';

/** One counter per import pass (a CSV file, one pulled day, or one top-up block). */
export interface TagKeyCounter {
  toll: Map<string, number>;
  topup: Map<string, number>;
  rebate: Map<string, number>;
}

export interface TollKeyInput {
  /** The tag as printed on the statement or T-Tag page. */
  tag: string;
  /** Plaza name for a crossing. Not used for a top-up. */
  plaza?: string;
  /** Plaza lane id for a crossing. Not used for a top-up. */
  lane?: string;
  /** ISO date-time with an offset (the minute is taken as printed in Jamaica time). */
  occurredAt: string;
  /** Positive amount in minor units (cents). */
  amountMinor: number;
}

export interface TagKeyParts {
  baseKey: string;
  minuteIso: string;
  tagKey: string;
}

export function createTagKeyCounter(): TagKeyCounter {
  return { toll: new Map<string, number>(), topup: new Map<string, number>(), rebate: new Map<string, number>() };
}

/**
 * The one toll base key used by both readers (Finding F-03):
 * tag:<tag>|<plaza>|<lane>|<minute>|<amount>#<repeat>
 *
 * The CSV reader decides toll-vs-top-up from the amount sign. The T-Tag reader
 * passes the page kind explicitly and calls the same base key builders.
 */
export function buildTollBaseKey(input: TollKeyInput): TagKeyParts {
  const tagKey = normalizeTagForLookup(input.tag);
  const minuteIso = isoToMinuteKey(input.occurredAt);
  const plazaRef = normalizePlazaNameForRef(input.plaza ?? '');
  const laneId = String(input.lane ?? '').trim();
  const amount = Math.abs(input.amountMinor);
  return {
    baseKey: `tag:${tagKey}|${plazaRef}|${laneId}|${minuteIso}|${amount}`,
    minuteIso,
    tagKey,
  };
}

/** The one top-up base key used by both readers: tagtopup:<tag>|<minute>|<amount>#<repeat>. */
export function buildTopupBaseKey(input: TollKeyInput): TagKeyParts {
  const tagKey = normalizeTagForLookup(input.tag);
  const minuteIso = isoToMinuteKey(input.occurredAt);
  const amount = Math.abs(input.amountMinor);
  return {
    baseKey: `tagtopup:${tagKey}|${minuteIso}|${amount}`,
    minuteIso,
    tagKey,
  };
}

/** The T-Tag rebate key: tagrebate:<tag>|<minute>|<amount>#<repeat>. */
export function buildRebateBaseKey(input: TollKeyInput): TagKeyParts {
  const tagKey = normalizeTagForLookup(input.tag);
  const minuteIso = isoToMinuteKey(input.occurredAt);
  const amount = Math.abs(input.amountMinor);
  return {
    baseKey: `tagrebate:${tagKey}|${minuteIso}|${amount}`,
    minuteIso,
    tagKey,
  };
}

function nextRef(
  counter: Map<string, number>,
  baseKey: string,
): { sourceRef: string; occurrence: number } {
  const n = (counter.get(baseKey) ?? 0) + 1;
  counter.set(baseKey, n);
  return { sourceRef: `${baseKey}#${n}`, occurrence: n };
}

export function nextTollSourceRef(
  counter: TagKeyCounter,
  input: TollKeyInput,
): TagKeyParts & { sourceRef: string; occurrence: number } {
  const key = buildTollBaseKey(input);
  return { ...key, ...nextRef(counter.toll, key.baseKey) };
}

export function nextTopupSourceRef(
  counter: TagKeyCounter,
  input: TollKeyInput,
): TagKeyParts & { sourceRef: string; occurrence: number } {
  const key = buildTopupBaseKey(input);
  return { ...key, ...nextRef(counter.topup, key.baseKey) };
}

export function nextRebateSourceRef(
  counter: TagKeyCounter,
  input: TollKeyInput,
): TagKeyParts & { sourceRef: string; occurrence: number } {
  const key = buildRebateBaseKey(input);
  return { ...key, ...nextRef(counter.rebate, key.baseKey) };
}
