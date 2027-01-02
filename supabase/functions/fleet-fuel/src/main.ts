/**
 * fleet-fuel — extracted fuel HTTP surface (strangler cutover from make-server-37f42386).
 * Built exclusively via createFleetFunction (ADR-0020).
 */
import { reconWeekVersionGuard } from "../../_fleet-server/recon_week_version_guard.ts";
import { createFleetFunction } from "../../_shared/edgeKernel.ts";
import fuelApp from "../../_fleet-server/fuel_controller.tsx";
import { registerJaaPullTicketRoutes } from "../../_fleet-server/jaa_pull_routes.ts";
import { registerJaaAutoJob } from "../../_fleet-server/jaa_auto.ts";
import { sealFuelWeek } from "../../_fleet-server/fuel_week_seal.ts";
import { beginSealAttempt, completeSealAttempt, WeekSealLogError } from "../../_fleet-server/week_seal_log.ts";

const app = createFleetFunction({
  slug: "fleet-fuel",
  pathStyle: "slug",
  domainApp: fuelApp,
  registerParentRoutes: (parent) => {
    // WRA-27: opt-in week-version check (header x-recon-week) for Week Reconciliation changes.
    parent.use("*", reconWeekVersionGuard);
    // Advance Fleet Card pull: the staff extension stages raw text with its run ticket (no user sign-in).
    registerJaaPullTicketRoutes(parent);
    // The database's schedule starts a gas card update (cron secret, no user sign-in).
    registerJaaAutoJob(parent, fuelApp);
    parent.post("/internal/seal-fuel-week", async (c) => {
      const body = await c.req.json();
      const organizationId = String(body.organizationId ?? "");
      const weekKey = String(body.weekKey ?? "");
      const idempotencyKey =
        c.req.header("Idempotency-Key") ||
        c.req.header("idempotency-key") ||
        `${organizationId}:${weekKey}:fuel:legacy`;
      const requestId = c.req.header("X-Request-Id") || crypto.randomUUID();
      const correlationId = `${requestId}:running`;

      try {
        const prior = await beginSealAttempt({
          organizationId,
          weekKey,
          lane: "fuel",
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

        const result = await sealFuelWeek({
          organizationId,
          weekKey,
          actorId: body.actorId ? String(body.actorId) : undefined,
          force: Boolean(body.force),
          asOf: body.asOf ? String(body.asOf) : undefined,
          amountsByDriver: body.amountsByDriver,
        });

        await completeSealAttempt({
          organizationId,
          weekKey,
          lane: "fuel",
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
        console.error("[fleet-fuel] seal-fuel-week failed", msg);
        await completeSealAttempt({
          organizationId,
          weekKey,
          lane: "fuel",
          idempotencyKey,
          correlationId,
          status: "failed",
          lastError: msg,
        }).catch(() => {});
        return c.json({ error: msg }, 500);
      }
    });
  },
});

export default app;
