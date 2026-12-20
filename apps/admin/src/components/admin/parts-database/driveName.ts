/**
 * One plain drive name per kind, whatever spelling the catalogue uses (live has "FF" and "2WD" for the
 * same front-wheel-drive Roomy). FF / FWD / 2WD → "2WD"; FR / RWD → "2WD (rear)"; 4WD / AWD / 4x4 → "4WD".
 * Pure (no fetches) so the Pending catalog view logic can use it too.
 */
export function driveName(raw: string | null | undefined): string {
  const t = String(raw ?? "").trim();
  const k = t.toUpperCase().replace(/[\s-]/g, "");
  if (!k) return "";
  if (["FF", "FWD", "2WD", "FRONT", "FRONTWHEELDRIVE"].includes(k)) return "2WD";
  if (["FR", "RWD", "MR", "RR", "REARWHEELDRIVE"].includes(k)) return "2WD (rear)";
  if (["4WD", "AWD", "4X4", "FULLTIME4WD", "PARTTIME4WD", "ALLWHEELDRIVE"].includes(k)) return "4WD";
  return t;
}
