import { assert, assertEquals } from "jsr:@std/assert@1";
import { auditCsv, nextRoles, safeRedirect } from "./fleet_admin_staff_audit_routes.ts";
import { auditKind } from "./audit_log.ts";
import { describeTollChanges } from "./toll_platform_admin_routes.ts";

Deno.test("staff: invite links only go back to Roam Fleet", () => {
  assertEquals(safeRedirect("https://roamfleet.co/anything"), "https://roamfleet.co/admin");
  assertEquals(safeRedirect("http://localhost:3000/admin/staff"), "http://localhost:3000/admin");
  assertEquals(safeRedirect("https://evil.example/admin"), "https://roamfleet.co/admin");
  assertEquals(safeRedirect("http://roamfleet.co/admin"), "https://roamfleet.co/admin");
  assertEquals(safeRedirect(undefined), "https://roamfleet.co/admin");
});

Deno.test("staff: changing a role swaps only the Fleet Admin role", () => {
  assertEquals(nextRoles({ role: "fleet_ops", roles: ["fleet_ops", "driver_admin"] }, "fleet_admin_viewer"), {
    role: "fleet_admin_viewer",
    roles: ["fleet_admin_viewer", "driver_admin"],
  });
  assertEquals(nextRoles({ role: "fleet_admin" }, "fleet_ops"), { role: "fleet_ops", roles: ["fleet_ops"] });
});

Deno.test("staff: removing access keeps other roles, else unassigned", () => {
  assertEquals(nextRoles({ roles: ["fleet_ops", "driver_admin"] }, null), { role: "driver_admin", roles: ["driver_admin"] });
  assertEquals(nextRoles({ role: "fleet_admin_viewer" }, null), { role: "unassigned", roles: ["unassigned"] });
});

Deno.test("audit: CSV quotes commas and blocks spreadsheet formulas", () => {
  const csv = auditCsv([
    { id: 1, at: "2026-12-10T10:00:00Z", actorId: null, actorName: "Deeki, T", action: "toll_platform_save", kind: "toll_platform", targetId: null, targetEmail: null, orgId: null, details: "=HYPERLINK(\"x\")" },
  ]);
  const row = csv.split("\r\n")[1];
  assert(row.includes('"Deeki, T"'));
  assert(row.includes(`"'=HYPERLINK(""x"")"`));
});

Deno.test("audit: actions sort into the screen's kinds", () => {
  assertEquals(auditKind("tracker_move"), "tracker");
  assertEquals(auditKind("fleet_admin_update_org_service_lines"), "feature");
  assertEquals(auditKind("reject_fleet_customer"), "sign_up");
  assertEquals(auditKind("suspend_fleet_customer"), "account");
  assertEquals(auditKind("staff_invite"), "staff");
  assertEquals(auditKind("reset_password_fleet"), "security");
  assertEquals(auditKind("terminate_all_sessions"), "security");
  assertEquals(auditKind("update_platform_settings"), "settings");
  assertEquals(auditKind("week_calculator_stop"), "week_calculator");
  assertEquals(auditKind("something_else"), "other");
});

Deno.test("toll platforms: audit text lists only what changed", () => {
  const before = { platforms: [{ platform: "uber", paysTollsBack: true, paybackMode: "per_trip", takesDisputes: true, disputeWindowDays: 30 }] };
  assertEquals(
    describeTollChanges(before, [{ platform: "uber", paysTollsBack: true, paybackMode: "per_trip", takesDisputes: true, disputeWindowDays: 14 }]),
    "Uber: days to dispute 30 → 14",
  );
  assertEquals(describeTollChanges(before, [{ platform: "uber", paysTollsBack: true }]), "Saved toll platforms (no changes)");
});
