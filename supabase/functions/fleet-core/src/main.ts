/**
 * fleet-core — ADR-0021 residual home (successor name for make-server-37f42386).
 * Mounts the same residual registrar; pathStyle maps /fleet-core → /make-server-37f42386.
 * Public slug make-server-37f42386 is retired. Internal /make-server-37f42386 paths stay.
 */
import { createFleetFunction } from "../../_shared/edgeKernel.ts";
import { assertRequiredEnv } from "../../_fleet-server/env_boot.ts";
import { registerResidualMonolithRoutes } from "../../_fleet-server/register_residual_monolith_routes.tsx";
import inventoryApp from "../../_fleet-server/inventory_controller.tsx";
import driverWorkReviewApp from "../../_fleet-server/driver_work_review_routes.ts";
import { extractionStatus } from "../../_shared/extractionStatus.generated.ts";

assertRequiredEnv();

const app = createFleetFunction({
  slug: "fleet-core",
  pathStyle: "fleet-core",
  serve: false,
  registerParentRoutes: (parent) => {
    parent.get("/v1/extraction-status", (c) => c.json(extractionStatus));
    parent.get("/make-server-37f42386/v1/extraction-status", (c) =>
      c.json(extractionStatus),
    );
  },
});

app.route("/", inventoryApp);
app.route("/", driverWorkReviewApp);
registerResidualMonolithRoutes(app);

Deno.serve({
  onError: (e) => {
    const msg = e instanceof Error ? e.message : String(e);
    console.error("[fleet-core]", msg);
    return new Response("Internal Server Error", { status: 500 });
  },
}, app.fetch);

export default app;
