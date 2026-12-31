import { openKind, type OpenKindId } from '../config/transportKinds';

/**
 * Keeps what a new owner picked while they are away at Google or Apple. On the device, not in the
 * page: the phone may close the app meanwhile. If it is lost or old, the setup steps ask again.
 */
const KEY = 'roam_fleet_signup_kind';
const KEEP_MS = 60 * 60 * 1000;

export function saveSignupKind(kind: OpenKindId): void {
  try {
    localStorage.setItem(KEY, JSON.stringify({ kind, at: Date.now() }));
  } catch {
    /* storage blocked: the setup steps ask again */
  }
}

export function savedSignupKind(): OpenKindId | null {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null') as { kind?: unknown; at?: unknown } | null;
    const age = Date.now() - Number(saved?.at);
    return age >= 0 && age < KEEP_MS ? openKind(saved?.kind) : null;
  } catch {
    return null;
  }
}

/** After the company is made, after a sign-out, and when someone starts from the Sign in page. */
export function clearSignupKind(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* nothing was kept */
  }
}
