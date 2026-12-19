/**
 * Ledgers money: always J$ with two decimals and a real minus sign ("−J$570.00"), never whole dollars.
 * Same signature as the Reports `jmd` so files swap the import only. Pure: safe for plain unit tests.
 */
export function jmd(n: number | null | undefined, _cents = true): string {
  const v = Number(n);
  if (n == null || !Number.isFinite(v)) return '—';
  const r2 = Math.round(v * 100) / 100;
  const body = Math.abs(r2).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return (r2 < 0 ? '−' : '') + 'J$' + body;
}
