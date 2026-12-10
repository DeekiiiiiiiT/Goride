/**
 * Expense Hub (simple) — pure helpers shared by the hub screens.
 * docs/business-finance-simplify-review.md §3, §8 (Screens 2, 7–19, 21).
 * Labels live in the .tsx screens; this file only holds rules and maths.
 */
import type { ExpenseDocument } from '../../../../types/expenseHub';

/* ------------------------------------------------------------------ receipts */

export const RECEIPT_MAX_BYTES = 10 * 1024 * 1024;
export const RECEIPT_ACCEPT = 'image/png,image/jpeg,application/pdf,.png,.jpg,.jpeg,.pdf';
const RECEIPT_TYPES = new Set(['image/png', 'image/jpeg', 'image/jpg', 'application/pdf']);
const RECEIPT_EXT = /\.(png|jpe?g|pdf)$/i;

/** Plain reason a file can't be added as a receipt, or null when it is fine. PNG/JPG/PDF up to 10 MB. */
export function receiptFileProblem(file: { name: string; type: string; size: number }): string | null {
  const typeOk = file.type ? RECEIPT_TYPES.has(file.type.toLowerCase()) : RECEIPT_EXT.test(file.name);
  if (!typeOk) return `${file.name} isn't a PNG, JPG or PDF. Pick a photo or a PDF.`;
  if (!(file.size > 0)) return `${file.name} is empty.`;
  if (file.size > RECEIPT_MAX_BYTES) return `${file.name} is bigger than 10 MB. Pick a smaller file.`;
  return null;
}

export type HubReceipt = { url: string; fileName: string; uploadedAt?: string };

export function fileNameFromUrl(url: string): string {
  const clean = String(url || '').split(/[?#]/)[0];
  const last = clean.split('/').filter(Boolean).pop() || 'receipt';
  try {
    return decodeURIComponent(last);
  } catch {
    return last;
  }
}

/** Uploaded receipts (name + date); older bills only kept links in evidenceUrls. */
export function receiptsOf(doc: Pick<ExpenseDocument, 'receipts' | 'evidenceUrls'>): HubReceipt[] {
  const out: HubReceipt[] = [];
  const seen = new Set<string>();
  for (const r of doc.receipts || []) {
    if (!r?.url || seen.has(r.url)) continue;
    seen.add(r.url);
    out.push({ url: r.url, fileName: r.fileName || fileNameFromUrl(r.url), uploadedAt: r.uploadedAt });
  }
  for (const url of doc.evidenceUrls || []) {
    if (!url || seen.has(url)) continue;
    seen.add(url);
    out.push({ url, fileName: fileNameFromUrl(url) });
  }
  return out;
}

export function isImageReceipt(r: { url: string; fileName?: string }): boolean {
  return /\.(png|jpe?g|gif|webp|avif)$/i.test(r.fileName || '') || /\.(png|jpe?g|gif|webp|avif)(\?|#|$)/i.test(r.url);
}

/* ---------------------------------------------------------------- categories */

/** Fuel and Tolls only come from the Fuel and Toll pages (one source), never from New expense. */
export function isFuelOrToll(c: { value?: string; label?: string }): boolean {
  const words = [c.value, c.label].map((v) => String(v || '').trim().toLowerCase());
  return words.some((w) => /^(fuel|tolls?)$/.test(w) || /^(fuel|tolls?)\b/.test(w));
}

export function newExpenseCategories<T extends { value: string; label: string; isActive?: boolean }>(items: T[]): T[] {
  return items.filter((c) => c.isActive !== false && !isFuelOrToll(c));
}

/* -------------------------------------------------------------------- places */

export const PARISHES = [
  'Kingston',
  'St. Andrew',
  'St. Thomas',
  'Portland',
  'St. Mary',
  'St. Ann',
  'Trelawny',
  'St. James',
  'Hanover',
  'Westmoreland',
  'St. Elizabeth',
  'Manchester',
  'Clarendon',
  'St. Catherine',
] as const;

/* -------------------------------------------------------------------- status */

export type DocState = 'draft' | 'waiting' | 'approved' | 'part_paid' | 'paid' | 'overdue' | 'rejected' | 'voided';

/** Local calendar day (the fleet works in Jamaica time, not UTC). */
export function todayYmd(d = new Date()): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function isOverdueDoc(doc: Pick<ExpenseDocument, 'status' | 'dueDate'>, today = todayYmd()): boolean {
  return ['approved', 'posted', 'partially_paid'].includes(doc.status) && Boolean(doc.dueDate) && String(doc.dueDate) < today;
}

export function docState(doc: Pick<ExpenseDocument, 'status' | 'dueDate'>, today = todayYmd()): DocState {
  if (isOverdueDoc(doc, today)) return 'overdue';
  switch (doc.status) {
    case 'submitted':
      return 'waiting';
    case 'approved':
    case 'posted':
      return 'approved';
    case 'partially_paid':
      return 'part_paid';
    case 'paid':
      return 'paid';
    case 'rejected':
      return 'rejected';
    case 'voided':
      return 'voided';
    default:
      return 'draft';
  }
}

/** Register status pills → the server's status filter. */
export type StatusFilter = 'all' | 'waiting' | 'approved' | 'paid' | 'overdue';
export const STATUS_PARAM: Record<StatusFilter, string | undefined> = {
  all: undefined,
  waiting: 'submitted',
  approved: 'approved,posted,partially_paid',
  paid: 'paid',
  overdue: 'overdue',
};

/* --------------------------------------------------------------------- money */

export function round2(n: number): number {
  return Math.round((Number(n) || 0) * 100) / 100;
}

/** Split a total across cars; the last car takes the rounding cents so it adds up exactly. */
export function evenSplit(total: number, ids: string[]): Record<string, number> {
  const out: Record<string, number> = {};
  if (!ids.length || !(total > 0)) return out;
  const share = round2(total / ids.length);
  let used = 0;
  ids.forEach((id, i) => {
    const amount = i === ids.length - 1 ? round2(total - used) : share;
    used = round2(used + amount);
    out[id] = amount;
  });
  return out;
}

export function sharePercent(part: number, whole: number): number {
  if (!(whole > 0)) return 0;
  return Math.round((part / whole) * 100);
}

/* --------------------------------------------------------------------- dates */

function parseYmd(ymd: string): Date {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(Date.UTC(y, (m || 1) - 1, d || 1, 12));
}

function toYmd(dt: Date): string {
  return dt.toISOString().slice(0, 10);
}

function addDays(ymd: string, n: number): string {
  const dt = parseYmd(ymd);
  dt.setUTCDate(dt.getUTCDate() + n);
  return toYmd(dt);
}

/** Monday on or before the day. */
export function weekStart(ymd: string): string {
  const dt = parseYmd(ymd);
  return addDays(ymd, -((dt.getUTCDay() + 6) % 7));
}

/** One bar per Monday-week that touches the dates. Days outside the dates are ignored. */
export function weekBars(
  series: Array<{ dateYmd: string; amount: number }>,
  from: string,
  to: string,
): Array<{ weekStart: string; amount: number }> {
  if (!from || !to || from > to) return [];
  const bars = new Map<string, number>();
  for (let w = weekStart(from); w <= to; w = addDays(w, 7)) bars.set(w, 0);
  for (const p of series || []) {
    const day = String(p.dateYmd || '').slice(0, 10);
    if (!day || day < from || day > to) continue;
    const key = weekStart(day);
    if (bars.has(key)) bars.set(key, round2((bars.get(key) || 0) + (Number(p.amount) || 0)));
  }
  return [...bars.entries()].map(([ws, amount]) => ({ weekStart: ws, amount }));
}

function addMonths(ymd: string, months: number, anchorDay: number): string {
  const [y, m] = ymd.split('-').map(Number);
  const target = new Date(Date.UTC(y, m - 1 + months, 1, 12));
  const last = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0, 12)).getUTCDate();
  target.setUTCDate(Math.min(anchorDay, last));
  return toYmd(target);
}

/** The next dates a recurring bill falls on, from its start date (today included). */
export function nextDueDates(
  startDate: string,
  frequency: string,
  count: number,
  today = todayYmd(),
  endDate?: string,
): string[] {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(startDate || ''))) return [];
  const f = String(frequency || '').toLowerCase();
  const anchorDay = Number(startDate.slice(8, 10));
  const step = (ymd: string, i: number): string => {
    if (f === 'daily') return addDays(startDate, i);
    if (f === 'weekly') return addDays(startDate, 7 * i);
    if (f === 'quarterly') return addMonths(startDate, 3 * i, anchorDay);
    if (f === 'annually' || f === 'yearly') return addMonths(startDate, 12 * i, anchorDay);
    if (f === 'one_time') return i === 0 ? startDate : '';
    return addMonths(startDate, i, anchorDay);
  };
  const out: string[] = [];
  for (let i = 0; i < 5000 && out.length < count; i++) {
    const d = step(startDate, i);
    if (!d) break;
    if (endDate && d > endDate) break;
    if (d >= today) out.push(d);
  }
  return out;
}

/** Days from today to a date (negative when past). */
export function daysUntil(ymd: string, today = todayYmd()): number {
  return Math.round((parseYmd(ymd).getTime() - parseYmd(today).getTime()) / 86_400_000);
}

/** "2:10 PM" in the browser's (fleet) time. */
export function timeOfDay(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '';
  return dt.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
}

/** Local YYYY-MM-DD of an ISO timestamp. */
export function localYmd(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '';
  return todayYmd(dt);
}
