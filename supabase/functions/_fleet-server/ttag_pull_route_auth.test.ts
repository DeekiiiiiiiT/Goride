import { assertEquals } from "jsr:@std/assert@1";

Deno.test("T-Tag user routes sit behind strict user auth; ticket routes are mounted separately and before it", async () => {
  const routes = await Deno.readTextFile(new URL("./ttag_pull_routes.ts", import.meta.url));
  const main = await Deno.readTextFile(new URL("../fleet-toll/src/main.ts", import.meta.url));
  assertEquals(routes.includes('ttagPullUserApp.use("*", requireAuth({ strict: true }))'), true);
  assertEquals(routes.includes("type: \"ROAM_TTAG_READ\""), false);
  assertEquals(main.indexOf("parent.route(\"/\", ttagPullTicketApp)") >= 0, true);
  assertEquals(
    main.indexOf("parent.route(\"/\", ttagPullTicketApp)") <
      main.indexOf("parent.route(\"/\", tollV2ImportApp)"),
    true,
  );
});

Deno.test("T-Tag admin routes use the product admin guard and the audit trail", async () => {
  const source = await Deno.readTextFile(new URL("./ttag_pull_admin_routes.ts", import.meta.url));
  const registration = await Deno.readTextFile(new URL("./register_residual_monolith_routes.tsx", import.meta.url));
  assertEquals(source.includes('requireProductAdmin(c, "fleet")'), true);
  assertEquals(source.includes("logAdminAction"), true);
  assertEquals(source.includes('action: "toll_platform_ttag_pull_save"'), true);
  assertEquals(registration.includes("registerTtagPullAdminRoutes(app, supabase)"), true);
});
