/**
 * Boundary schemas for the T-Tag pull routes. Pure functions, no I/O.
 * Unknown keys are refused; every list, string and number is bounded.
 */

export type FieldErrors = Record<string, string>;
export type Parsed<T> = { ok: true; value: T } | { ok: false; fieldErrors: FieldErrors };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SEMVER = /^\d{1,4}(\.\d{1,4}){0,3}$/;
const YMD = /^\d{4}-\d{2}-\d{2}$/;
const ISO_WITH_ZONE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/;
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const TICKET = /^[A-Za-z0-9_-]{20,200}$/;

export function isRecord(v: unknown): v is Record<string, unknown> {
  return Boolean(v) && typeof v === 'object' && !Array.isArray(v);
}

function setUnknown(obj: Record<string, unknown>, allowed: Set<string>, errors: FieldErrors): void {
  for (const key of Object.keys(obj)) {
    if (!allowed.has(key)) errors[key] = 'Unknown field';
  }
}

function text(
  v: unknown,
  field: string,
  errors: FieldErrors,
  min: number,
  max: number,
): string | null {
  if (typeof v !== 'string') {
    errors[field] = 'Must be text';
    return null;
  }
  const s = v.trim();
  if (s.length < min || s.length > max) {
    errors[field] = `Must be ${min}-${max} characters`;
    return null;
  }
  return s;
}

function integer(
  v: unknown,
  field: string,
  errors: FieldErrors,
  min: number,
  max: number,
): number | null {
  if (typeof v !== 'number' || !Number.isInteger(v) || v < min || v > max) {
    errors[field] = `Must be a whole number from ${min} to ${max}`;
    return null;
  }
  return v;
}

export function isValidYmd(value: string): boolean {
  if (!YMD.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

export function isIsoWithZone(value: string): boolean {
  return ISO_WITH_ZONE.test(value) && !Number.isNaN(Date.parse(value));
}

/** Jamaica has no daylight time: UTC-5 all year. */
export function jamaicaDayOf(iso: string): string {
  return new Date(Date.parse(iso) - 5 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

export function validTicketHeader(v: string | undefined | null): string | null {
  const ticket = String(v ?? '').trim();
  return TICKET.test(ticket) ? ticket : null;
}

export function isUuid(v: unknown): v is string {
  return typeof v === 'string' && UUID.test(v);
}

export type StartInput = { extensionVersion: string };

export function parseStartInput(v: unknown): Parsed<StartInput> {
  if (!isRecord(v)) return { ok: false, fieldErrors: { body: 'Must be an object' } };
  const errors: FieldErrors = {};
  setUnknown(v, new Set(['extensionVersion']), errors);
  const extensionVersion = text(v.extensionVersion, 'extensionVersion', errors, 1, 40);
  if (extensionVersion !== null && !SEMVER.test(extensionVersion)) {
    errors.extensionVersion = 'Must look like 1.2.3';
  }
  if (Object.keys(errors).length || extensionVersion === null) return { ok: false, fieldErrors: errors };
  return { ok: true, value: { extensionVersion } };
}

export type DayRowInput = {
  plazaName: string;
  laneId: string;
  occurredAt: string;
  amountMinor: number;
};

export type DaySaveInput = {
  kind: 'day';
  tagNumber: string;
  day: string;
  rows: DayRowInput[];
};

export type TopupInput = {
  occurredAt: string;
  amountMinor: number;
  status: 'Success' | 'Failure';
  transactionId?: string;
};

export type RebateInput = {
  occurredAt: string;
  amountMinor: number;
  plazaName: string;
};

export type BlockSaveInput = {
  kind: 'block';
  tagNumber: string;
  balanceMinor: number;
  balanceAt: string;
  topups: TopupInput[];
  rebates: RebateInput[];
};

export type SaveRowsInput = DaySaveInput | BlockSaveInput;

function parseDayRow(raw: unknown, index: number, day: string, errors: FieldErrors): DayRowInput | null {
  const p = `rows[${index}]`;
  if (!isRecord(raw)) {
    errors[p] = 'Must be an object';
    return null;
  }
  setUnknown(raw, new Set(['plazaName', 'laneId', 'occurredAt', 'amountMinor']), errors);
  const plazaName = text(raw.plazaName, `${p}.plazaName`, errors, 1, 120);
  const laneId = text(raw.laneId, `${p}.laneId`, errors, 1, 32);
  const occurredAt = text(raw.occurredAt, `${p}.occurredAt`, errors, 1, 40);
  const amountMinor = integer(raw.amountMinor, `${p}.amountMinor`, errors, 100, 1_000_000);
  if (occurredAt !== null) {
    if (!isIsoWithZone(occurredAt)) errors[`${p}.occurredAt`] = 'Must be an ISO time with an offset';
    else if (jamaicaDayOf(occurredAt) !== day) errors[`${p}.occurredAt`] = 'Must fall on the saved day in Jamaica';
  }
  if (plazaName === null || laneId === null || occurredAt === null || amountMinor === null) return null;
  return { plazaName, laneId, occurredAt, amountMinor };
}

function parseTopup(raw: unknown, index: number, errors: FieldErrors): TopupInput | null {
  const p = `topups[${index}]`;
  if (!isRecord(raw)) {
    errors[p] = 'Must be an object';
    return null;
  }
  setUnknown(raw, new Set(['occurredAt', 'amountMinor', 'status', 'transactionId']), errors);
  const occurredAt = text(raw.occurredAt, `${p}.occurredAt`, errors, 1, 40);
  const amountMinor = integer(raw.amountMinor, `${p}.amountMinor`, errors, 100, 1_000_000);
  if (typeof raw.status !== 'string' || !['Success', 'Failure'].includes(raw.status)) {
    errors[`${p}.status`] = 'Must be Success or Failure';
  }
  let transactionId: string | undefined;
  if (raw.transactionId !== undefined && raw.transactionId !== null) {
    const t = text(raw.transactionId, `${p}.transactionId`, errors, 1, 100);
    if (t !== null) transactionId = t;
  }
  if (occurredAt !== null && !isIsoWithZone(occurredAt)) {
    errors[`${p}.occurredAt`] = 'Must be an ISO time with an offset';
  }
  if (occurredAt === null || amountMinor === null || transactionId === undefined && raw.transactionId !== undefined && raw.transactionId !== null) return null;
  if (errors[`${p}.status`]) return null;
  const out: TopupInput = {
    occurredAt,
    amountMinor,
    status: raw.status as 'Success' | 'Failure',
  };
  if (transactionId !== undefined) out.transactionId = transactionId;
  return out;
}

function parseRebate(raw: unknown, index: number, errors: FieldErrors): RebateInput | null {
  const p = `rebates[${index}]`;
  if (!isRecord(raw)) {
    errors[p] = 'Must be an object';
    return null;
  }
  setUnknown(raw, new Set(['occurredAt', 'amountMinor', 'plazaName']), errors);
  const occurredAt = text(raw.occurredAt, `${p}.occurredAt`, errors, 1, 40);
  const amountMinor = integer(raw.amountMinor, `${p}.amountMinor`, errors, 1, 100_000);
  const plazaName = text(raw.plazaName, `${p}.plazaName`, errors, 1, 120);
  if (occurredAt !== null) {
    if (!isIsoWithZone(occurredAt)) errors[`${p}.occurredAt`] = 'Must be an ISO time with an offset';
    else if (Date.parse(occurredAt) > Date.now()) errors[`${p}.occurredAt`] = 'Cannot be in the future';
  }
  if (occurredAt === null || amountMinor === null || plazaName === null) return null;
  return { occurredAt, amountMinor, plazaName };
}

export function parseSaveRowsInput(v: unknown): Parsed<SaveRowsInput> {
  if (!isRecord(v)) return { ok: false, fieldErrors: { body: 'Must be an object' } };
  const errors: FieldErrors = {};
  const kind = v.kind;
  if (kind !== 'day' && kind !== 'block') {
    return { ok: false, fieldErrors: { kind: 'Must be day or block' } };
  }

  if (kind === 'day') {
    setUnknown(v, new Set(['kind', 'tagNumber', 'day', 'rows']), errors);
    const tagNumber = text((v as Record<string, unknown>).tagNumber, 'tagNumber', errors, 1, 64);
    const day = text((v as Record<string, unknown>).day, 'day', errors, 10, 10);
    if (day !== null && !isValidYmd(day)) errors.day = 'Must be a real YYYY-MM-DD date';
    const rawRows = (v as Record<string, unknown>).rows;
    const rows: DayRowInput[] = [];
    if (!Array.isArray(rawRows)) {
      errors.rows = 'Must be a list';
    } else if (rawRows.length > 200) {
      errors.rows = 'At most 200 rows per save';
    } else if (day !== null && isValidYmd(day)) {
      rawRows.forEach((r, i) => {
        const row = parseDayRow(r, i, day, errors);
        if (row) rows.push(row);
      });
    }
    if (Object.keys(errors).length || tagNumber === null || day === null) {
      return { ok: false, fieldErrors: errors };
    }
    return { ok: true, value: { kind, tagNumber, day, rows } };
  }

  setUnknown(
    v,
    new Set(['kind', 'tagNumber', 'balanceMinor', 'balanceAt', 'topups', 'rebates']),
    errors,
  );
  const tagNumber = text(v.tagNumber, 'tagNumber', errors, 1, 64);
  const balanceMinor = integer(v.balanceMinor, 'balanceMinor', errors, -100_000_000_000, 100_000_000_000);
  const balanceAt = text(v.balanceAt, 'balanceAt', errors, 1, 40);
  if (balanceAt !== null) {
    if (!isIsoWithZone(balanceAt)) errors.balanceAt = 'Must be an ISO time with an offset';
    else if (Date.parse(balanceAt) > Date.now() + 5 * 60 * 1000) errors.balanceAt = 'Cannot be in the future';
  }
  const rawTopups = v.topups;
  const topups: TopupInput[] = [];
  if (!Array.isArray(rawTopups)) {
    errors.topups = 'Must be a list';
  } else if (rawTopups.length > 2000) {
    errors.topups = 'At most 2000 rows per save';
  } else {
    rawTopups.forEach((r, i) => {
      const row = parseTopup(r, i, errors);
      if (row) topups.push(row);
    });
  }
  const rawRebates = v.rebates;
  const rebates: RebateInput[] = [];
  if (rawRebates !== undefined) {
    if (!Array.isArray(rawRebates)) {
      errors.rebates = 'Must be a list';
    } else if (rawRebates.length > 2000) {
      errors.rebates = 'At most 2000 rows per save';
    } else {
      rawRebates.forEach((r, i) => {
        const row = parseRebate(r, i, errors);
        if (row) rebates.push(row);
      });
    }
  }
  if (Object.keys(errors).length || tagNumber === null || balanceMinor === null || balanceAt === null) {
    return { ok: false, fieldErrors: errors };
  }
  return { ok: true, value: { kind, tagNumber, balanceMinor, balanceAt, topups, rebates } };
}

export type NotePageInput = { pageKey: string };

export function parseNotePageInput(v: unknown): Parsed<NotePageInput> {
  if (!isRecord(v)) return { ok: false, fieldErrors: { body: 'Must be an object' } };
  const errors: FieldErrors = {};
  setUnknown(v, new Set(['pageKey']), errors);
  const pageKey = text(v.pageKey, 'pageKey', errors, 1, 200);
  if (pageKey !== null && !/^[A-Za-z0-9_.:-]+$/.test(pageKey)) {
    errors.pageKey = 'Must use only letters, numbers, dot, colon, underline or dash';
  }
  if (Object.keys(errors).length || pageKey === null) return { ok: false, fieldErrors: errors };
  return { ok: true, value: { pageKey } };
}

export type AccountTagInput = { tagNumber: string; name?: string };

export type FinishInput = {
  status: 'done' | 'stopped' | 'failed';
  reason: 'cancelled' | 'page_cap' | 'paused' | 'ticket_expired' | 'idle_timeout' |
    'sign_in_timeout' | 'site_changed' | 'signed_out' | 'site_down' | null;
  accountTags: AccountTagInput[] | null;
};

export function parseFinishInput(v: unknown): Parsed<FinishInput> {
  if (!isRecord(v)) return { ok: false, fieldErrors: { body: 'Must be an object' } };
  const errors: FieldErrors = {};
  setUnknown(v, new Set(['status', 'reason', 'accountTags']), errors);
  const status = v.status;
  if (status !== 'done' && status !== 'stopped' && status !== 'failed') {
    return { ok: false, fieldErrors: { status: 'Must be done, stopped or failed' } };
  }
  let reason: FinishInput['reason'] = null;
  if (status === 'done') {
    if (v.reason !== undefined && v.reason !== null) errors.reason = 'A done pull has no stop reason';
  } else if (status === 'stopped') {
    if (!['cancelled', 'page_cap', 'paused', 'ticket_expired', 'idle_timeout'].includes(String(v.reason))) {
      errors.reason = 'Must be cancelled, page_cap, paused, ticket_expired or idle_timeout';
    } else {
      reason = v.reason as FinishInput['reason'];
    }
  } else {
    if (!['sign_in_timeout', 'site_changed', 'signed_out', 'site_down'].includes(String(v.reason))) {
      errors.reason = 'Must be sign_in_timeout, site_changed, signed_out or site_down';
    } else {
      reason = v.reason as FinishInput['reason'];
    }
  }

  let accountTags: AccountTagInput[] | null = null;
  if (v.accountTags !== undefined && v.accountTags !== null) {
    if (!Array.isArray(v.accountTags) || v.accountTags.length > 200) {
      errors.accountTags = 'Must be a list of at most 200 tags';
    } else {
      accountTags = [];
      v.accountTags.forEach((raw, i) => {
        const p = `accountTags[${i}]`;
        if (!isRecord(raw)) {
          errors[p] = 'Must be an object';
          return;
        }
        setUnknown(raw, new Set(['tagNumber', 'name']), errors);
        const tagNumber = text(raw.tagNumber, `${p}.tagNumber`, errors, 1, 64);
        let name: string | undefined;
        if (raw.name !== undefined && raw.name !== null) {
          const t = text(raw.name, `${p}.name`, errors, 0, 120);
          if (t !== null) name = t;
        }
        if (tagNumber !== null) {
          const out: AccountTagInput = { tagNumber };
          if (name !== undefined) out.name = name;
          accountTags!.push(out);
        }
      });
    }
  }
  if (Object.keys(errors).length) return { ok: false, fieldErrors: errors };
  return { ok: true, value: { status, reason, accountTags } };
}

export type PullSettingsInput = {
  enabled: boolean;
  weeklyOpenDay: number;
  weeklyOpenTime: string;
  minGapMinutes: number;
  maxPerDay: number;
  maxPerWeek: number;
  maxPerMonth: number;
  maxPagesPerPull: number;
  maxStartsPerHour: number;
  maxRunning: number;
  minExtensionVersion: string;
};

const SETTINGS_KEYS = new Set([
  'enabled',
  'weeklyOpenDay',
  'weeklyOpenTime',
  'minGapMinutes',
  'maxPerDay',
  'maxPerWeek',
  'maxPerMonth',
  'maxPagesPerPull',
  'maxStartsPerHour',
  'maxRunning',
  'minExtensionVersion',
]);

export function parsePullSettingsInput(v: unknown): Parsed<PullSettingsInput> {
  if (!isRecord(v)) return { ok: false, fieldErrors: { body: 'Must be an object' } };
  const errors: FieldErrors = {};
  setUnknown(v, SETTINGS_KEYS, errors);
  if (typeof v.enabled !== 'boolean') errors.enabled = 'Must be true or false';
  const weeklyOpenDay = integer(v.weeklyOpenDay, 'weeklyOpenDay', errors, 1, 7);
  const openTime = v.weeklyOpenTime;
  if (typeof openTime !== 'string' || !HHMM.test(openTime)) errors.weeklyOpenTime = 'Must be HH:MM (24-hour)';
  const minGapMinutes = integer(v.minGapMinutes, 'minGapMinutes', errors, 1, 10080);
  const maxPerDay = integer(v.maxPerDay, 'maxPerDay', errors, 1, 1000);
  const maxPerWeek = integer(v.maxPerWeek, 'maxPerWeek', errors, 1, 1000);
  const maxPerMonth = integer(v.maxPerMonth, 'maxPerMonth', errors, 1, 1000);
  const maxPagesPerPull = integer(v.maxPagesPerPull, 'maxPagesPerPull', errors, 1, 10000);
  const maxStartsPerHour = integer(v.maxStartsPerHour, 'maxStartsPerHour', errors, 1, 10000);
  const maxRunning = integer(v.maxRunning, 'maxRunning', errors, 1, 10000);
  const version = text(v.minExtensionVersion, 'minExtensionVersion', errors, 1, 40);
  if (version !== null && !SEMVER.test(version)) errors.minExtensionVersion = 'Must look like 1.2.3';
  if (maxPerDay !== null && maxPerWeek !== null && maxPerDay > maxPerWeek) {
    errors.maxPerDay = 'Must not be more than maxPerWeek';
  }
  if (maxPerWeek !== null && maxPerMonth !== null && maxPerWeek > maxPerMonth) {
    errors.maxPerWeek = 'Must not be more than maxPerMonth';
  }
  if (
    Object.keys(errors).length ||
    typeof v.enabled !== 'boolean' ||
    weeklyOpenDay === null || typeof openTime !== 'string' ||
    minGapMinutes === null || maxPerDay === null || maxPerWeek === null || maxPerMonth === null ||
    maxPagesPerPull === null || maxStartsPerHour === null || maxRunning === null || version === null
  ) {
    return { ok: false, fieldErrors: errors };
  }
  return {
    ok: true,
    value: {
      enabled: v.enabled,
      weeklyOpenDay,
      weeklyOpenTime: openTime,
      minGapMinutes,
      maxPerDay,
      maxPerWeek,
      maxPerMonth,
      maxPagesPerPull,
      maxStartsPerHour,
      maxRunning,
      minExtensionVersion: version,
    },
  };
}

export type PullLogQuery = { beforeAt: string | null; beforeId: string | null; limit: number };

export function parsePullLogQuery(params: URLSearchParams): Parsed<PullLogQuery> {
  const errors: FieldErrors = {};
  const allowed = new Set(['beforeAt', 'beforeId', 'limit']);
  for (const key of params.keys()) if (!allowed.has(key)) errors[key] = 'Unknown query field';
  const beforeAtRaw = params.get('beforeAt');
  const beforeIdRaw = params.get('beforeId');
  const beforeAt = beforeAtRaw ? beforeAtRaw.trim() : null;
  const beforeId = beforeIdRaw ? beforeIdRaw.trim() : null;
  if ((beforeAt === null) !== (beforeId === null)) {
    errors.beforeAt = 'beforeAt and beforeId must be sent together';
    errors.beforeId = 'beforeAt and beforeId must be sent together';
  }
  if (beforeAt !== null && !isIsoWithZone(beforeAt)) errors.beforeAt = 'Must be an ISO time with an offset';
  if (beforeId !== null && !UUID.test(beforeId)) errors.beforeId = 'Must be a UUID';
  let limit = 25;
  if (params.has('limit')) {
    const raw = params.get('limit') ?? '';
    if (!/^\d+$/.test(raw)) errors.limit = 'Must be a whole number from 1 to 100';
    else {
      limit = Number(raw);
      if (limit < 1 || limit > 100) errors.limit = 'Must be from 1 to 100';
    }
  }
  if (Object.keys(errors).length) return { ok: false, fieldErrors: errors };
  return { ok: true, value: { beforeAt, beforeId, limit } };
}
