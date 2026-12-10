/**
 * Bank & Cards — which "Older uploads" (before Bank & Cards, Uber payouts only) still to show.
 *
 * - Exact copies (same payout days and amounts) show once: the newest upload.
 * - An old upload is hidden once a Bank & Cards statement covers every payout day in it.
 * Nothing is deleted; this only decides what the list shows.
 */

export type OlderPayout = { dateYmd: string; amount: number };
export type OlderUploadRow = { id: string; fileName: string; uploadedAt: string; payouts: OlderPayout[] };
export type CoveredRange = { from: string; to: string };
export type OlderUploadShown = {
  id: string;
  fileName: string;
  uploadedAt: string;
  payouts: number;
  firstDay: string | null;
  lastDay: string | null;
};

const YMD = /^\d{4}-\d{2}-\d{2}$/;

function signature(p: OlderPayout[]): string {
  return p
    .map((x) => `${x.dateYmd}|${(Math.round(Number(x.amount) * 100) / 100).toFixed(2)}`)
    .sort()
    .join(',');
}

export function olderUploadsToShow(rows: OlderUploadRow[], covered: CoveredRange[]): OlderUploadShown[] {
  const ranges = covered.filter((r) => YMD.test(r.from) && YMD.test(r.to) && r.from <= r.to);
  const isCovered = (day: string) => ranges.some((r) => day >= r.from && day <= r.to);
  const newestFirst = [...rows].sort((a, b) => String(b.uploadedAt).localeCompare(String(a.uploadedAt)));
  const seen = new Set<string>();
  const out: OlderUploadShown[] = [];
  for (const row of newestFirst) {
    const days = row.payouts.map((p) => p.dateYmd).filter((d) => YMD.test(d)).sort();
    const sig = signature(row.payouts);
    if (sig && seen.has(sig)) continue;
    if (sig) seen.add(sig);
    if (days.length && days.every(isCovered)) continue;
    out.push({
      id: row.id,
      fileName: row.fileName,
      uploadedAt: row.uploadedAt,
      payouts: row.payouts.length,
      firstDay: days[0] ?? null,
      lastDay: days[days.length - 1] ?? null,
    });
  }
  // Oldest month first reads like a checklist of what to upload again.
  return out.sort((a, b) => String(a.firstDay ?? '9999').localeCompare(String(b.firstDay ?? '9999')));
}
