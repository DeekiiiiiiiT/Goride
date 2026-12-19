/**
 * Business Finance (simple) — Stitch "Roam Fleet Business Finance" look.
 * docs/stitch/business-finance-simple/roam_fleet_business_finance/DESIGN.md
 * The app's shared colour names differ (its primary-container is near-black), so
 * this page uses the design's own hex values, the same way the sign-in screens do.
 */

export const bf = {
  page: 'min-h-full bg-[#f7f9fb] text-[#191c1e] dark:bg-[#0b0b14] dark:text-[#f8fafc]',
  main: 'max-w-[1200px] mx-auto px-4 sm:px-8 py-6 sm:py-8 space-y-6',
  card: 'bg-[#ffffff] rounded-xl border border-[#c7c4d8] shadow-[0_1px_2px_rgba(25,28,30,0.04),0_4px_16px_rgba(25,28,30,0.04)] dark:bg-[#16161f] dark:border-[#2a2a35]',
  divider: 'border-[#c7c4d8] dark:border-[#2a2a35]',
  muted: 'text-[#464555] dark:text-[#a1a1aa]',
  text: 'text-[#191c1e] dark:text-[#f8fafc]',
  h1: 'text-[28px] leading-[36px] font-semibold tracking-[-0.02em]',
  h2: 'text-[18px] leading-[26px] font-semibold tracking-[-0.01em]',
  kpi: 'text-[28px] leading-[36px] sm:text-[36px] sm:leading-[44px] font-semibold tracking-[-0.02em] tabular-nums',
  label: 'text-[14px] leading-[20px] font-medium',
  body: 'text-[14px] leading-[20px]',
  small: 'text-[13px] leading-[18px]',
  /** Secondary button: white, outlined. 44px tall on touch, as the 8px grid allows. */
  btn: 'inline-flex items-center justify-center gap-2 min-h-[44px] sm:min-h-[36px] px-3 rounded-lg bg-[#ffffff] border border-[#c7c4d8] text-[#191c1e] text-[14px] font-medium hover:bg-[#f2f4f6] transition-colors disabled:opacity-50 disabled:cursor-not-allowed dark:bg-[#16161f] dark:border-[#2a2a35] dark:text-[#f8fafc] dark:hover:bg-[#1f1f2a]',
  /** Primary button: indigo. */
  btnPrimary: 'inline-flex items-center justify-center gap-2 min-h-[44px] px-4 rounded-lg bg-[#4f46e5] text-[#ffffff] text-[14px] font-semibold hover:bg-[#4338ca] transition-colors disabled:bg-[#e2e8f0] disabled:text-[#94a3b8] disabled:cursor-not-allowed dark:bg-[#818cf8] dark:text-[#0b0b14]',
  btnDanger: 'inline-flex items-center justify-center gap-2 min-h-[44px] px-4 rounded-lg bg-[#ba1a1a] text-[#ffffff] text-[14px] font-semibold hover:bg-[#93000a] transition-colors disabled:opacity-50',
  skeleton: 'animate-pulse rounded-lg bg-[#e6e8ea] dark:bg-[#2a2a35]',
  /** Round icon tiles (36–44px). */
  tone: {
    green: 'bg-[#85f8c4] text-[#005338] dark:bg-[#003d29] dark:text-[#68dba9]',
    red: 'bg-[#ffdad6] text-[#ba1a1a] dark:bg-[#3b1414] dark:text-[#ffb4ab]',
    indigo: 'bg-[#e2dfff] text-[#3525cd] dark:bg-[#1e1b4b] dark:text-[#a5b4fc]',
    blue: 'bg-[#dae2fd] text-[#3525cd] dark:bg-[#1e1b4b] dark:text-[#a5b4fc]',
    grey: 'bg-[#e6e8ea] text-[#464555] dark:bg-[#2a2a35] dark:text-[#a1a1aa]',
    amber: 'bg-[#fef3c7] text-[#92400e] dark:bg-[#3a2a0a] dark:text-[#fcd34d]',
  },
  topBorder: {
    green: 'border-t-4 border-t-[#005338]',
    red: 'border-t-4 border-t-[#ba1a1a]',
    indigo: 'border-t-4 border-t-[#4f46e5]',
    primary: 'border-t-4 border-t-[#3525cd]',
  },
  green: 'text-[#005338] dark:text-[#68dba9]',
  red: 'text-[#ba1a1a] dark:text-[#ffb4ab]',
  indigo: 'text-[#3525cd] dark:text-[#a5b4fc]',
} as const;

/**
 * J$95,900.00 — always J$ with two decimals and a real minus sign (−J$120.00), like bfLook jd().
 * `_cents` is kept so old calls (jmd(x, true)) still work; every amount now shows cents.
 */
export function jmd(n: number | null | undefined, _cents = true): string {
  const v = Math.round(Number(n) * 100) / 100;
  if (!Number.isFinite(v)) return '—';
  const body = Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return (v < 0 ? '−' : '') + 'J$' + body;
}

const DAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function parts(ymd: string) {
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, d || 1, 12));
  return { y, m, d, dow: DAY[dt.getUTCDay()], mon: MON[(m || 1) - 1] };
}

/** "Mon 30 Nov – Sun 6 Dec 2026" */
export function rangeLabel(from: string, to: string): string {
  if (!from || !to) return '';
  const a = parts(from);
  const b = parts(to);
  const left = `${a.dow} ${a.d} ${a.mon}${a.y !== b.y ? ` ${a.y}` : ''}`;
  return `${left} – ${b.dow} ${b.d} ${b.mon} ${b.y}`;
}

/** "23 Nov" */
export function dayMonth(ymd: string): string {
  const p = parts(ymd);
  return `${p.d} ${p.mon}`;
}

/** "Tue 1 Dec" */
export function dayLabel(ymd: string): string {
  const p = parts(ymd);
  return `${p.dow} ${p.d} ${p.mon}`;
}

export function pct(part: number, whole: number): number {
  if (!(whole > 0.005)) return 0;
  return Math.max(0, Math.min(100, Math.round((part / whole) * 100)));
}
