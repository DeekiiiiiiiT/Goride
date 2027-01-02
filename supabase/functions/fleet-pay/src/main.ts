/**
 * fleet-pay — settlements, driver financial periods, payment ledger lines.
 * Week-close conductor stays on the monolith (ADR-0021 F4).
 * Built exclusively via createFleetFunction (ADR-0020).
 */
import { reconWeekVersionGuard } from "../../_fleet-server/recon_week_version_guard.ts";
import { createFleetFunction } from "../../_shared/edgeKernel.ts";
import settlementCommandsApp from "../../_fleet-server/settlement_commands_controller.tsx";
import driverFinancialPeriodApp from "../../_fleet-server/driver_financial_period_controller.tsx";
import paymentLedgerLineApp from "../../_fleet-server/payment_ledger_line_controller.tsx";
import { sealEarningsWeek } from "../../_fleet-server/earnings_week_seal.ts";
import { beginSealAttempt, completeSealAttempt, WeekSealLogError } from "../../_fleet-server/week_seal_log.ts";

const app = createFleetFunction({
  slug: "fleet-pay",
  pathStyle: "slug",
  domainApp: settlementCommandsApp,
  registerParentRoutes: (parent) => {
    // WRA-27: opt-in week-version check (header x-recon-week) for Week Reconciliation changes.
    parent.use("*", reconWeekVersionGuard);
    // Register before the pay apps. Those apps require a user login on every
    // path, and a later route never runs once that gate answers.
    parent.post("/internal/seal-earnings-week", async (c) => {
      const body = await c.req.json();
      const organizationId = String(body.organizationId ?? "");
      const weekKey = String(body.weekKey ?? "");
      const idempotencyKey =
        c.req.header("Idempotency-Key") ||
        c.req.header("idempotency-key") ||
        `${organizationId}:${weekKey}:earnings:legacy`;
      const requestId = c.req.header("X-Request-Id") || crypto.randomUUID();
      const correlationId = `${requestId}:running`;

      try {
        const prior = await beginSealAttempt({
          organizationId,
          weekKey,
          lane: "earnings",
          idempotencyKey,
          correlationId,
          claimedBy: requestId,
          requestHash: JSON.stringify({
            organizationId,
            weekKey,
            force: Boolean(body.force),
          }),
        });
        if (prior?.status === "succeeded" && prior.result_json) {
          return c.json(prior.result_json);
        }

        const result = await sealEarningsWeek({
          organizationId,
          weekKey,
          actorId: body.actorId ? String(body.actorId) : undefined,
          force: Boolean(body.force),
          asOf: body.asOf ? String(body.asOf) : undefined,
        });

        await completeSealAttempt({
          organizationId,
          weekKey,
          lane: "earnings",
          idempotencyKey,
          correlationId,
          status: "succeeded",
          resultJson: result,
        });
        return c.json(result);
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        // Another seal of this week is running: its row is left alone, or a second one could start beside it.
        if (e instanceof WeekSealLogError && e.code === "CLOSE_IN_PROGRESS") return c.json({ error: msg, code: e.code }, 409);
        console.error("[fleet-pay] seal-earnings-week failed", msg);
        await completeSealAttempt({
          organizationId,
          weekKey,
          lane: "earnings",
          idempotencyKey,
          correlationId,
          status: "failed",
          lastError: msg,
        }).catch(() => {});
        return c.json({ error: msg }, 500);
      }
    });

    parent.route("/", driverFinancialPeriodApp);
    parent.route("/", paymentLedgerLineApp);
  },
});

export default app;
