/**
 * finance-doctor — the nightly C1–C6 ledger checks, run by hand. Same database checks as the edge function.
 * Usage: node scripts/finance-doctor.mjs   (Node 22.18 or newer)
 * Env: SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY
 * Exit 0 when nothing needs a person, 3 when something does.
 */
import { createClient } from "@supabase/supabase-js";
import { serverKey } from "./lib/serverKey.mjs";
import { DOCTOR_DAYS, doctorProblems, runDoctorScan } from "../supabase/functions/_shared/financeDoctorReport.ts";

const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
const key = serverKey();
if (!url || !key) {
  console.error("Missing SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY");
  process.exit(1);
}

const sb = createClient(url, key);
try {
  const report = await runDoctorScan((fn, args) => sb.rpc(fn, args));
  const problems = doctorProblems(report, true);
  console.log(JSON.stringify({ generatedAt: new Date().toISOString(), windowDays: DOCTOR_DAYS, problems, ...report }, null, 2));
  process.exit(problems.length ? 3 : 0);
} catch (e) {
  console.error(e instanceof Error ? e.message : e);
  process.exit(2);
}
