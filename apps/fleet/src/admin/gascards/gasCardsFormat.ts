/**
 * Gas cards: dates, money and the exact words (contract §7). Dates are Jamaica dates (YYYY-MM-DD).
 */
const TZ = 'America/Jamaica';
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function parts(day: string) {
  const [y, m, d] = day.slice(0, 10).split('-').map(Number);
  return { y, m, d, wd: new Date(Date.UTC(y, m - 1, d)).getUTCDay() };
}

/** "Sun 20 Dec" */
export function dayLabel(day: string | null | undefined): string {
  if (!day) return '—';
  const p = parts(day);
  if (!p.y) return '—';
  return `${DAYS[p.wd]} ${p.d} ${MONTHS[p.m - 1]}`;
}

/** "Mon 7 – Sun 20 Dec" (adds the year when asked) */
export function rangeLabel(from: string | null | undefined, to: string | null | undefined, withYear = false): string {
  if (!from || !to) return '—';
  const a = parts(from);
  const b = parts(to);
  const year = withYear ? ` ${b.y}` : '';
  const left = a.m === b.m && a.y === b.y ? `${DAYS[a.wd]} ${a.d}` : `${DAYS[a.wd]} ${a.d} ${MONTHS[a.m - 1]}`;
  return `${left} – ${DAYS[b.wd]} ${b.d} ${MONTHS[b.m - 1]}${year}`;
}

/** "7–20 Dec" (the reading step) */
export function shortRange(from: string, to: string): string {
  const a = parts(from);
  const b = parts(to);
  if (a.m === b.m) return `${a.d}–${b.d} ${MONTHS[b.m - 1]}`;
  return `${a.d} ${MONTHS[a.m - 1]} – ${b.d} ${MONTHS[b.m - 1]}`;
}

/** "Mon 21 Dec 2026 · 6:12 AM" */
export function whenFull(iso: string | null | undefined): string {
  if (!iso) return '—';
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return '—';
  const d = new Date(t);
  const day = d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: TZ }).replace(',', '');
  return `${day} · ${timeOnly(iso)}`;
}

/** "Mon 21 Dec 6:12 AM" (the status line) */
export function whenShort(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(Date.parse(iso));
  const day = d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: TZ }).replace(',', '');
  return `${day} ${timeOnly(iso)}`;
}

export function timeOnly(iso: string): string {
  return new Date(Date.parse(iso)).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: TZ });
}

/** "Thu 17 Dec 2026 · 9:42 AM" from a JAA date + optional time */
export function lineWhen(date: string, time?: string | null): string {
  const p = parts(date);
  const base = `${DAYS[p.wd]} ${p.d} ${MONTHS[p.m - 1]} ${p.y}`;
  if (!time) return base;
  const [h, mi] = time.split(':').map(Number);
  const ap = h >= 12 ? 'PM' : 'AM';
  return `${base} · ${((h + 11) % 12) + 1}:${String(mi).padStart(2, '0')} ${ap}`;
}

/** J$5,000 (no cents when whole) */
export function jmd(n: number): string {
  const whole = Math.abs(n - Math.round(n)) < 0.005;
  return `${n < 0 ? '−' : ''}J$${Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: 2 })}`;
}

/** "••••RN2812": the last part of the card code, the way staff read it. */
export function cardShort(code: string): string {
  const m = code.match(/([A-Z]{1,3}\d+)$/i);
  return `••••${(m ? m[1] : code.slice(-6)).toUpperCase()}`;
}

/** "Nov 2026" from "2026-11" */
export function monthLabel(ym: string): string {
  const [y, m] = ym.split('-').map(Number);
  return m ? `${MONTHS[m - 1]} ${y}` : ym;
}

/** Why an update with the saved JAA login failed, and what to do. */
export const FAIL_TEXT: Record<string, string> = {
  site_down: "JAA's website isn't answering. Try again later.",
  slow: "JAA's website is too slow right now. Try again later.",
  changed: 'JAA changed its website. Tell the Roam developer.',
  refused: "JAA didn't accept the login. Save it again.",
  new_login: 'The login was changed during the update. Update again.',
  wrong_account: "That login opens a different JAA account. Save the login for Roam's gas cards.",
  save_failed: "Some lines didn't save. Update again: nothing is added twice.",
  busy: 'Another import was still saving. Update again in a few minutes.',
  broke_off: 'The update stopped halfway. Update again: nothing is added twice.',
  server_error: "Roam couldn't finish the update. Try again.",
};

/** Why an update failed; `retryAt` when Roam tries it again by itself. */
export function failText(reason: string | null, retryAt?: string | null): string {
  const text = FAIL_TEXT[reason ?? ''] ?? FAIL_TEXT.server_error;
  return retryAt ? text.replace('Try again later.', `Roam tries again at ${timeOnly(retryAt)}.`) : text;
}

/** Why a line waits for staff. */
export const HELD_TEXT: Record<string, string> = {
  refund: 'Money back from JAA',
  response: "JAA's answer isn't clear",
  not_fuel: "Doesn't look like fuel",
  no_fleet: 'No fleet had this card that day',
};

export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Monday of a Jamaica date. */
export function mondayOf(day: string): string {
  const p = parts(day);
  const back = (p.wd + 6) % 7;
  return new Date(Date.UTC(p.y, p.m - 1, p.d - back)).toISOString().slice(0, 10);
}

export function addDays(day: string, n: number): string {
  const p = parts(day);
  return new Date(Date.UTC(p.y, p.m - 1, p.d + n)).toISOString().slice(0, 10);
}

export function jamaicaToday(): string {
  return new Date().toLocaleDateString('en-CA', { timeZone: TZ });
}

/** The last `count` finished Monday–Sunday weeks, newest first (for the statement-week picker). */
export function finishedWeeks(count = 10): string[] {
  const thisMonday = mondayOf(jamaicaToday());
  return Array.from({ length: count }, (_, i) => addDays(thisMonday, -7 * (i + 1)));
}

/* ── Problems: one message and one button each ────────────────────────────── */

export type ProblemReason =
  | 'signin_timeout' | 'cancelled' | 'signed_out' | 'site_changed' | 'site_down' | 'export_unreadable'
  | 'export_incomplete' | 'wrong_account' | 'paused' | 'idle_timeout' | 'import_failed' | 'too_old' | 'limit'
  | 'extension_busy' | 'extension_failed' | 'extension_reload' | 'running';

export type ProblemAction = 'upload' | 'retry' | 'update' | 'reload' | 'close';

export const PROBLEMS: Record<ProblemReason, { text: string; action: ProblemAction }> = {
  signin_timeout: { text: 'No sign-in in 10 minutes, so the pull stopped. Nothing was saved.', action: 'retry' },
  cancelled: { text: 'Pull cancelled. Nothing was saved.', action: 'retry' },
  signed_out: { text: 'Advance Fleet Card signed you out. Saved lines are kept.', action: 'retry' },
  site_changed: { text: 'Advance Fleet Card has changed its website. Use Upload statement instead.', action: 'upload' },
  site_down: { text: "Advance Fleet Card isn't answering. Try again later.", action: 'retry' },
  export_unreadable: { text: "The export couldn't be read, so nothing was saved. Use Upload statement instead.", action: 'upload' },
  export_incomplete: { text: "The export wasn't complete, so nothing was saved.", action: 'upload' },
  wrong_account: { text: 'Signed in to a different JAA account.', action: 'retry' },
  paused: { text: 'Pulls from Advance Fleet Card are paused.', action: 'close' },
  idle_timeout: { text: 'The pull stopped after a long wait. Nothing was saved.', action: 'retry' },
  import_failed: { text: "Some lines didn't save. Pull again: lines already in Roam won't be added twice.", action: 'retry' },
  too_old: { text: 'Update the Roam staff reader to keep pulling.', action: 'update' },
  limit: { text: 'Next pull at ', action: 'close' },
  extension_busy: { text: 'The Roam staff reader is busy with another pull. Wait for it to finish.', action: 'close' },
  extension_failed: { text: "The Roam staff reader stopped. Nothing was saved.", action: 'retry' },
  extension_reload: { text: 'The Roam staff reader was updated. Reload this page.', action: 'reload' },
  running: { text: 'A pull is running.', action: 'close' },
};

export const ACTION_LABEL: Record<ProblemAction, string> = {
  upload: 'Upload statement instead',
  retry: 'Try again',
  update: 'How to update',
  reload: 'Reload page',
  close: 'Close',
};

/** The short reason shown in the Pull log. */
export function logReason(status: string, reason: string | null | undefined): string {
  if (status === 'done') return '';
  if (reason === 'signin_timeout') return 'No sign-in in 10 minutes';
  if (reason === 'cancelled') return 'Cancelled';
  if (reason === 'signed_out') return 'Signed out';
  if (reason === 'site_changed') return 'Website changed';
  if (reason === 'site_down') return 'Site not answering';
  if (reason === 'export_unreadable' || reason === 'export_incomplete') return 'Export not complete';
  if (reason === 'wrong_account') return 'Different JAA account';
  if (reason === 'paused') return 'Paused';
  if (reason === 'idle_timeout') return 'Stopped after a long wait';
  if (reason === 'import_failed') return "Some lines didn't save";
  return '';
}
