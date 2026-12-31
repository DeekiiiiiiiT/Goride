/** Roam Plug Partners server. The routes are in app.ts; this file only connects it to Supabase. */
import { createClient } from "npm:@supabase/supabase-js@2";
import { requireInternalSecret } from "../_shared/requireInternalSecret.ts";
import { requireServiceKey } from "../_shared/serviceKey.ts";
import { pushToPlug } from "../_shared/plugPush.ts";
import { sendFcmPush } from "../_shared/fcmSend.ts";
import { createApp } from "./app.ts";
import { sendMail } from "./email.ts";
import { photoFiles } from "./photos.ts";
import { orderFiles } from "../_shared/orderPhotos.ts";
import { withErrorReports } from "../_shared/reportServerError.ts";

const db = createClient(Deno.env.get("SUPABASE_URL") ?? "", requireServiceKey(), {
  db: { schema: "partners" },
  auth: { persistSession: false, autoRefreshToken: false },
});

const app = createApp({
  getPerson: async (token) => {
    const { data, error } = await db.auth.getUser(token);
    // 4xx: this token is refused. Anything else (no answer, 5xx, too many) says nothing about the token.
    const status = error?.status ?? 0;
    if (error && (status < 400 || status >= 500 || status === 429)) throw new Error(`auth ${status || error.name}`);
    return error || !data.user ? null : { id: data.user.id, email: data.user.email ?? "" };
  },
  // deno-lint-ignore no-explicit-any
  rpc: async (fn, args) => await (db as any).rpc(fn, args),
  sendMail,
  sendPush: async (p) => {
    const r = await sendFcmPush(p.token, p.title, p.text, p.url, "partners", p.urgent
      ? { channel: "jobs", replaces: p.replaces, keepFor: 1800, timeoutMs: 10_000, urgent: true }
      : { channel: "reorder", replaces: p.replaces, keepFor: 3 * 3600, timeoutMs: 10_000 });
    return r.ok ? "sent" : r.stale ? "gone" : "failed";
  },
  // deno-lint-ignore no-explicit-any
  tellPlug: (userId, m) => pushToPlug(db as any, userId, m),
  files: () => photoFiles(),
  orderFiles: () => orderFiles(),
  isTimer: (req) => requireInternalSecret(req, { envKeys: ["FLEET_CRON_SECRET"], headerNames: ["X-Fleet-Cron-Secret"] }) === null,
  appUrl: Deno.env.get("PARTNERS_APP_URL")?.trim(),
});

Deno.serve(withErrorReports("partners", (req) => app.fetch(req)));
