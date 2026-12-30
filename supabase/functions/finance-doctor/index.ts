/**
 * Nightly C1–C6 checks on ledger.entries: per company, last 60 days, added up in the database.
 * POST with X-Fleet-Cron-Secret.
 */
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { requireInternalSecret } from "../_shared/requireInternalSecret.ts";
import { serviceKey } from "../_shared/serviceKey.ts";
import { DOCTOR_DAYS, doctorProblems, runDoctorScan } from "../_shared/financeDoctorReport.ts";
import { reportServerError, withErrorReports } from "../_shared/reportServerError.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-fleet-cron-secret, x-rides-cron-secret",
};

function errMsg(e: unknown): string {
  if (e instanceof Error) return e.message;
  try {
    return JSON.stringify(e);
  } catch {
    return String(e);
  }
}

Deno.serve(withErrorReports("finance-doctor", async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  const denied = requireInternalSecret(req, {
    envKeys: ["FLEET_CRON_SECRET", "RIDES_CRON_SECRET"],
    headerNames: ["X-Fleet-Cron-Secret", "X-Rides-Cron-Secret"],
  });
  if (denied) {
    const body = await denied.text();
    return new Response(body, {
      status: denied.status,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  const supabase = createClient(
    Deno.env.get("SUPABASE_URL") ?? "",
    serviceKey(),
  );

  try {
    const scan = await runDoctorScan((fn, args) => supabase.rpc(fn, args));

    // R5-02: live has_function_privilege check — anon/authenticated must not EXECUTE audited SD RPCs.
    let anonExecuteAudit: { ok: boolean; leaks: unknown[]; checked?: string[] } = {
      ok: true,
      leaks: [],
    };
    try {
      const { data: auditData, error: auditErr } = await supabase.rpc(
        "finance_doctor_anon_execute_audit",
      );
      if (auditErr) {
        console.warn("[finance-doctor] anon execute audit failed:", auditErr.message);
        anonExecuteAudit = { ok: false, leaks: [{ error: auditErr.message }] };
      } else if (auditData && typeof auditData === "object") {
        const a = auditData as { ok?: boolean; leaks?: unknown[]; checked?: string[] };
        anonExecuteAudit = {
          ok: a.ok !== false,
          leaks: Array.isArray(a.leaks) ? a.leaks : [],
          checked: a.checked,
        };
      }
    } catch (auditCatch) {
      console.warn("[finance-doctor] anon execute audit exception:", auditCatch);
      anonExecuteAudit = { ok: false, leaks: [{ error: errMsg(auditCatch) }] };
    }

    const problems = doctorProblems(scan, anonExecuteAudit.ok);
    const blocking = problems.length > 0;
    const report = {
      problems,
      generatedAt: new Date().toISOString(),
      windowDays: DOCTOR_DAYS,
      rowCount: scan.rowCount,
      C1: scan.C1,
      C2: {
        ...scan.C2,
        note: "Pass when tripChargeRows is 0. Plaza vs trip leftover is expected. Do not reverse trip rows.",
      },
      C3: scan.C3,
      C4: scan.C4,
      C5: { weeks: 0, note: "Statement+trip fare double basis — keep as a permanent zero check." },
      C6: scan.C6,
      R5_02_anon_execute: anonExecuteAudit,
    };

    const { error: persistErr } = await supabase.from("finance_doctor_runs").insert({
      ok: !blocking,
      blocking,
      c1_clusters: Number(scan.C1.clusters),
      report,
    });
    if (persistErr) {
      // Without the saved run nobody would hear about the result.
      throw new Error(`The finance-doctor result could not be saved: ${persistErr.message}`);
    }

    return new Response(JSON.stringify({ success: true, blocking, report }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e) {
    const msg = errMsg(e);
    console.error("[finance-doctor] failed:", msg);
    await reportServerError(new Error(msg), { where: "finance-doctor", status: 500 });
    await supabase.from("finance_doctor_runs").insert({ ok: false, blocking: false, c1_clusters: 0, report: { error: msg } });
    return new Response(JSON.stringify({ error: msg }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json", "X-Error-Reported": "1" },
    });
  }
}));
