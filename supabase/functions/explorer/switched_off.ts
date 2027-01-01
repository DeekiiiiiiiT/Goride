/** The switches in Roam Plug Admin's Settings: which saves each one stops. Plan: docs/plans/plug-admin.md §8.
 *  Looking, taking back, deleting, names, alerts and saved things never have a switch. Two on one line: refused only when both are off. */
import type { Context, Next } from "npm:hono@4.3.11";
import { claimedUser } from "./suspended.ts";

const STOPS: [string, RegExp, string[], string][] = [
  ["POST", /^\/pins$/, ["plug.map_it"], "Adding places"], ["POST", /^\/places\/[^/]+\/facility$/, ["plug.map_it"], "Adding places"], ["POST", /^\/places\/[^/]+\/spot$/, ["plug.map_it"], "Adding places"],
  ["POST", /^\/fuel-logs$/, ["plug.fuel_log"], "Fuel"], ["PATCH", /^\/fuel-logs\/[^/]+$/, ["plug.fuel_log"], "Fuel"],
  ["POST", /^\/vehicles$/, ["plug.garage"], "Vehicle"], ["PATCH", /^\/vehicles\/[^/]+$/, ["plug.garage"], "Vehicle"], ["POST", /^\/services$/, ["plug.garage"], "Vehicle"], ["PATCH", /^\/services\/[^/]+$/, ["plug.garage"], "Vehicle"],
  ["POST", /^\/pump-scan$/, ["plug.fuel_log"], "Fuel"],
  // Fuel and Vehicle both read the odometer; Vehicle and Papers both read papers.
  ["POST", /^\/odometer-scan$/, ["plug.garage", "plug.fuel_log"], "Vehicle"], ["POST", /^\/vehicle-papers\/(read|check)$/, ["plug.garage", "plug.documents"], "Papers"],
  ["POST", /^\/vehicle-label\/(read|later)$/, ["plug.garage"], "Vehicle"],
  ["PUT", /^\/papers$/, ["plug.documents"], "Papers"], ["POST", /^\/reminders$/, ["plug.documents"], "Papers"],
  // Only a new order. Cancelling, times and prices go on: someone's car may be at a shop.
  ["POST", /^\/orders$/, ["plug.mechanics"], "Mechanics"], ["POST", /^\/order-photos$/, ["plug.mechanics"], "Mechanics"],
  ["POST", /^\/holds$/, ["plug.parts"], "Parts"], ["POST", /^\/fare-reports$/, ["plug.go"], "Go"], ["POST", /^\/route-suggestions$/, ["plug.go"], "Go"],
];
export function switchesFor(method: string, path: string): { flags: string[]; name: string } | null {
  const hit = STOPS.find(([m, p]) => m === method && p.test(path));
  return hit ? { flags: hit[2], name: hit[3] } : null;
}
export const refuseSwitchedOff = (allowed: (userId: string, flag: string) => Promise<boolean>) => async (c: Context, next: Next) => {
  const at = switchesFor(c.req.method, c.req.path.replace(/^\/explorer/, "")), user = at ? claimedUser(c.req.header("Authorization") || "") : null;
  if (at && user) {
    let on: boolean;
    try { on = (await Promise.all(at.flags.map((f) => allowed(user, f)))).some(Boolean); } catch (err) {
      console.error("[switched off]", (err as { message?: string })?.message || "failed");
      return c.json({ error: "Something went wrong. Try again.", code: "try_again" }, 503);
    }
    if (!on) return c.json({ code: "off", error: `${at.name} is paused for now. Try again later.` }, 403);
  }
  await next();
};
