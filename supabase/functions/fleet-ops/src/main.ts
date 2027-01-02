/**
 * fleet-ops — maintenance + expense hub (ADR-0021 F2).
 * Built exclusively via createFleetFunction (ADR-0020).
 */
import { createClient } from "npm:@supabase/supabase-js@2";
import { createFleetFunction } from "../../_shared/edgeKernel.ts";
import {
  registerMaintenanceManualRoutes,
  registerMaintenanceRoutes,
} from "../../_fleet-server/maintenance/index.ts";
import { registerExpenseHubRoutes } from "../../_fleet-server/expense_hub_routes.ts";
import { registerBusinessFinanceRoutes } from "../../_fleet-server/business_finance_week_read.ts";
import { registerBankCardsRoutes } from "../../_fleet-server/bank_cards_routes.ts";
import { registerReportsRoutes } from "../../_fleet-server/reports_routes.ts";
import { registerPlanBillFile } from "../../_fleet-server/plan_bill_file.ts";
import { registerStatementsRoutes } from "../../_fleet-server/statements_routes.ts";
import { registerStatementsReportRoutes } from "../../_fleet-server/statements_reports.ts";
import { registerDriverPayInfoRoutes } from "../../_fleet-server/driver_pay_info_routes.ts";
import { registerDriverBalancesRoutes } from "../../_fleet-server/driver_balances_routes.ts";
import { registerRentalRoutes } from "../../_fleet-server/rental_routes.ts";
import { requireServiceKey } from "../../_shared/serviceKey.ts";

const supabase = createClient(
  Deno.env.get("SUPABASE_URL")!,
  requireServiceKey(),
);

const app = createFleetFunction({
  slug: "fleet-ops",
  pathStyle: "slug",
  registerParentRoutes: (parent) => {
    registerMaintenanceRoutes(parent, supabase);
    // Step 3: the owner's manual reader.
    registerMaintenanceManualRoutes(parent, supabase);
    registerExpenseHubRoutes(parent);
    registerBusinessFinanceRoutes(parent);
    registerBankCardsRoutes(parent);
    registerReportsRoutes(parent);
    registerPlanBillFile(parent);
    registerStatementsRoutes(parent);
    registerStatementsReportRoutes(parent);
    registerDriverBalancesRoutes(parent);
    registerDriverPayInfoRoutes(parent);
    registerRentalRoutes(parent);
  },
});

export default app;
