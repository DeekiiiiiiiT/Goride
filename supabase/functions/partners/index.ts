/** Roam Plug Partners server. The routes are in app.ts; this file only connects it to Supabase. */
import { createClient } from "npm:@supabase/supabase-js@2";
import { requireInternalSecret } from "../_shared/requireInternalSecret.ts";
import { requireServiceKey } from "../_shared/serviceKey.ts";
import { createApp } from "./app.ts";
import { sendMail } from "./email.ts";
import { photoFiles } from "./photos.ts";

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
  files: () => photoFiles(),
  isTimer: (req) => requireInternalSecret(req, { envKeys: ["FLEET_CRON_SECRET"], headerNames: ["X-Fleet-Cron-Secret"] }) === null,
  appUrl: Deno.env.get("PARTNERS_APP_URL")?.trim(),
});

Deno.serve(app.fetch);
