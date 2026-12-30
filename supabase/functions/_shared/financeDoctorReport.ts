/**
 * finance-doctor: ask the database for each company's checks and put the answers in one report.
 * The database reads and adds up the ledger (public.finance_doctor_ledger_scan); nothing here sees a row.
 */
type Rpc = (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { message: string } | null }>;
type Part = Record<string, unknown>;
type Scan = Record<string, Part | number>;

/** How far back the nightly check looks. Older weeks are closed. */
export const DOCTOR_DAYS = 60;

export type DoctorReport = Record<"C1" | "C2" | "C3" | "C4" | "C6", Record<string, unknown>> & { rowCount: number };

const LISTS = 20;

/** Add number fields together and join list fields (the first 20 lines are enough to start looking). */
function addPart(into: Part, part: Part, org: string): void {
  for (const [name, value] of Object.entries(part)) {
    if (typeof value === "number") into[name] = Math.round((Number(into[name] ?? 0) + value) * 100) / 100;
    else if (Array.isArray(value)) {
      const list = (into[name] as unknown[] | undefined) ?? [];
      into[name] = [...list, ...value.map((v) => ({ ...(v as object), organizationId: org }))].slice(0, LISTS);
    }
  }
}

export async function runDoctorScan(rpc: Rpc, now = new Date()): Promise<DoctorReport> {
  const orgs = await rpc("finance_doctor_orgs");
  if (orgs.error) throw new Error(`finance_doctor_orgs: ${orgs.error.message}`);
  if (!Array.isArray(orgs.data)) throw new Error("finance_doctor_orgs gave no list");
  const from = new Date(now.getTime() - DOCTOR_DAYS * 86_400_000).toISOString();
  const to = new Date(now.getTime() + 86_400_000).toISOString();
  const report: DoctorReport = {
    rowCount: 0,
    C1: { clusters: 0, posted: 0, real: 0, detail: [] },
    C2: { tripChargeRows: 0, uniquenessDupes: 0, plazaChargeRows: 0, tripReimbursementRows: 0 },
    C3: { rows: 0, dollars: 0, detail: [] },
    C4: { rows: 0, dollars: 0, payoutCashRows: 0 },
    C6: { rows: 0, dollars: 0 },
  };
  for (const org of orgs.data as string[]) {
    const { data, error } = await rpc("finance_doctor_ledger_scan", { p_org: org, p_from: from, p_to: to });
    if (error) throw new Error(`finance_doctor_ledger_scan: ${error.message}`);
    const scan = data as Scan;
    report.rowCount += Number(scan.rowCount ?? 0);
    for (const code of ["C1", "C2", "C3", "C4", "C6"] as const) addPart(report[code], scan[code] as Part, org);
  }
  report.C2.leftoverPlazaVsTrip = Math.max(0, Number(report.C2.plazaChargeRows) - Number(report.C2.tripReimbursementRows));
  return report;
}

/** Which checks make the night red. Plaza-against-trip leftovers and untagged non-cash rows are only reported. */
export function doctorProblems(report: DoctorReport, anonExecuteOk: boolean): string[] {
  const out: string[] = [];
  const n = (value: unknown) => Number(value ?? 0);
  if (n(report.C1.clusters) > 0) out.push(`C1: ${n(report.C1.clusters)} cash payouts posted twice`);
  if (n(report.C2.tripChargeRows) > 0) out.push(`C2: ${n(report.C2.tripChargeRows)} trip tolls booked as a charge`);
  if (n(report.C2.uniquenessDupes) > 0) out.push(`C2: ${n(report.C2.uniquenessDupes)} trip tolls posted twice`);
  if (n(report.C3.rows) > 0) out.push(`C3: ${n(report.C3.rows)} fares booked as toll refunds`);
  if (n(report.C4.payoutCashRows) > 0) out.push(`C4: ${n(report.C4.payoutCashRows)} cash payouts with no platform`);
  if (n(report.C6.rows) > 0) out.push(`C6: ${n(report.C6.rows)} support cases booked twice`);
  if (!anonExecuteOk) out.push("Visitors can run a database function they must not");
  return out;
}
