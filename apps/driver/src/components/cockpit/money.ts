/** Cockpit money read-outs: always "J$" (never a bare "$"), 2 decimals, grouped. */
export function jmd(major: number | null | undefined): string {
  if (major == null || !Number.isFinite(major)) return '—';
  const sign = major < 0 ? '−' : '';
  return `${sign}J$${Math.abs(major).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/** Same, from minor units (cents). */
export function jmdMinor(minor: number | bigint | null | undefined): string {
  if (minor == null) return '—';
  const n = Number(minor);
  return Number.isFinite(n) ? jmd(n / 100) : '—';
}

/** A trip or ride amount: J$ for Jamaican dollars (all of Roam today), the currency's own sign otherwise. */
export function tripMoney(minor: number | bigint | null | undefined, currency?: string | null): string {
  if (!currency || currency === 'JMD') return jmdMinor(minor);
  if (minor == null || !Number.isFinite(Number(minor))) return '—';
  return new Intl.NumberFormat('en-JM', { style: 'currency', currency }).format(Number(minor) / 100);
}
