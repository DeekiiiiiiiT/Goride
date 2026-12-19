/**
 * Who the phone store belongs to right now (4.1 owner key). Set when a driver signs in;
 * cleared on sign-out. The localStorage hint holds only the user id and schema version.
 */
import { OFFLINE_DB_VERSION, OWNER_HINT_KEY } from './driverOfflineDb';

let currentOwner = '';
let currentOrg: string | null = null;
const listeners = new Set<() => void>();

function readHint(): string {
  try {
    const raw = localStorage.getItem(OWNER_HINT_KEY);
    if (!raw) return '';
    const v = JSON.parse(raw) as { owner?: string };
    return typeof v?.owner === 'string' ? v.owner : '';
  } catch {
    return '';
  }
}

/** The signed-in driver, or (before the session is read) the last driver hint. */
export function getOfflineOwner(): string {
  return currentOwner || readHint();
}

export function getOfflineOrg(): string | null {
  return currentOrg;
}

export function setOfflineOwner(owner: string | null): void {
  const next = owner || '';
  if (next === currentOwner) return;
  currentOwner = next;
  if (!next) currentOrg = null;
  try {
    if (next) localStorage.setItem(OWNER_HINT_KEY, JSON.stringify({ owner: next, v: OFFLINE_DB_VERSION }));
    else localStorage.removeItem(OWNER_HINT_KEY);
  } catch {
    /* hint only */
  }
  listeners.forEach((fn) => fn());
}

/** Company at capture time; stored beside every new item. */
export function setOfflineOrg(org: string | null): void {
  currentOrg = org || null;
}

export function onOfflineOwnerChange(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
