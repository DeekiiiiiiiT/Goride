/** Download a bill. It lives with the other printed papers, in fleet-ops. The owner's own company only, or Roam. */
import type { Context, Hono } from "npm:hono@4.3.11";
import { getOrgId } from "./org_scope.ts";
import { type BillRow, dayOf, jmd, withWords } from "./plan_bill_words.ts";
import { type DbError, planRefusal } from "./plan_refusal.ts";
import { requireProductAdmin } from "./product_admin_guard.ts";
import { effectiveRole, type RbacUser, requireAuth } from "./rbac_middleware.ts";
import { C, Doc } from "./reports_render.ts";
import { getServiceClient } from "./service_client.ts";

type Json = Record<string, unknown>;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LEFT = 40, RIGHT = 555.28;

export async function billPdf(company: string, raw: Json, bank: Json | null): Promise<Uint8Array> {
  const b = withWords(raw), rows = (b.rows ?? []) as BillRow[], pays = (b.payments ?? []) as Json[], need = Number(b.needMinor), gone = b.state === "gone", off = b.state === "cancelled" || gone;
  const d = new Doc({ fleetName: company, heading: "Bill", title: String(b.number), period: { from: String(b.from), to: String(b.to) } as never, status: { state: "final", openWeeks: [] } as never, madeOn: String(b.madeOn) });
  await d.init();
  d.kpis([
    { label: "For", value: String(b.for) },
    { label: "Made", value: dayOf(String(b.madeOn), true) },
    off ? { label: "This bill", value: gone ? "Never paid" : "Cancelled", color: C.red } : need > 0 ? { label: "Pay by", value: dayOf(String(b.dueOn), true), color: b.state === "late" ? C.red : C.text } : { label: "This bill", value: "Paid", color: C.green },
  ]);
  const line = (what: string, minor: number, o: { bold?: boolean; small?: string; size?: number } = {}) => {
    const size = o.size ?? 10, big = d.wrap(what, RIGHT - LEFT - 110, size, o.bold), small = o.small ? d.wrap(o.small, RIGHT - LEFT - 110, 8.5) : [];
    d.need(40 + (big.length - 1) * 13 + small.length * 11);
    big.forEach((l, i) => d.text(l, LEFT, d.y - 14 - i * 13, size, o.bold));
    d.right(jmd(minor), RIGHT, d.y - 14, size, o.bold);
    const under = d.y - 14 - (big.length - 1) * 13;
    small.forEach((l, i) => d.text(l, LEFT, under - 13 - i * 11, 8.5, false, C.muted));
    d.y = under - (small.length ? 11 + small.length * 11 : 9);
    d.page.drawLine({ start: { x: LEFT, y: d.y }, end: { x: RIGHT, y: d.y }, thickness: 0.5, color: C.line });
  };
  d.title("What it comes to", b.package ? `Package: ${String(b.package)}` : undefined);
  for (const r of rows) line(r.what, r.minor, { small: r.small });
  if (Number(b.taxMinor) > 0) line("GCT", Number(b.taxMinor));
  line("Total", Number(b.totalMinor), { bold: true, size: 12 });
  if ((!off || gone) && pays.length) {
    d.y -= 8;
    d.title("Paid");
    for (const p of pays) line(`${dayOf(String(p.receivedOn), true)}, reference ${String(p.reference)}`, Number(p.minor));
    line(need > 0 ? "Still to pay" : "Nothing left to pay", need, { bold: true, size: 12 });
  }
  if (!off && need > 0 && bank) {
    d.need(150);
    d.y -= 8;
    d.title("How to pay", "Send a bank transfer and use the reference, so we know it is yours.");
    for (const [label, value] of [["Bank", bank.bank], ["Branch", bank.branch], ["Name", bank.name], ["Account", [bank.number, bank.type].filter(Boolean).join(", ")], ["Reference", b.number]] as [string, unknown][]) {
      d.need(20);
      d.text(label, LEFT, d.y - 14, 10, false, C.muted);
      d.text(String(value ?? ""), LEFT + 90, d.y - 14, 10, true);
      d.y -= 19;
    }
  }
  return await d.finish();
}

export function registerPlanBillFile(app: Hono): void {
  const send = async (c: Context, org: string | null, what: "my_bills" | "bills") => {
    c.header("Cache-Control", "no-store");
    const id = c.req.param("id") ?? "", gone = () => c.json({ error: "We couldn't find that bill.", code: "gone" }, 404);
    if (!UUID.test(id)) return gone();
    const db = getServiceClient();
    const { data, error } = await db.rpc("svc_plan_read", { p_what: what, p_org: org, p_data: { billId: id } });
    if (error) {
      const no = planRefusal(error as DbError);
      if (no) return c.json(no.body, no.status as 422);
      console.error("[plan] bill file failed:", error.message);
      return c.json({ error: "Something went wrong. Try again.", code: "fault" }, 500);
    }
    const all = data as Json | null, bill = all?.bill as Json | undefined;
    if (!all || !bill) return gone();
    const pdf = await billPdf(String(all.company ?? bill.company ?? ""), bill, (all.bank ?? null) as Json | null);
    return new Response(pdf as unknown as BodyInit, { headers: { "Content-Type": "application/pdf", "Cache-Control": "no-store", "Content-Disposition": `attachment; filename="Roam Fleet bill ${String(bill.number)}.pdf"` } });
  };
  app.get(`/your-plan/bill-file/:id`, requireAuth({ requireOrg: true }), async (c: Context) => {
    if (effectiveRole(c.get("rbacUser") as RbacUser) !== "fleet_owner") return c.json({ error: "Only the owner can see this.", code: "not_allowed" }, 403);
    return await send(c, getOrgId(c)!, "my_bills");
  });
  app.get(`/fleet-admin/packages/bill-file/:id`, async (c: Context) => {
    const admin = await requireProductAdmin(c as never, "fleet");
    return admin instanceof Response ? admin : await send(c, null, "bills");
  });
}
