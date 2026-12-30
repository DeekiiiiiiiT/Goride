/** `POST /profile`: only the first two phone builds of Roam Plug (before 25 Dec 2026) send this, once, when someone joins.
 *  Today's app uses /join and /me/*. It fills in what's empty and never writes over what's there. */
import type { Context, Hono } from "npm:hono@4.3.11";
import type { SupabaseClient, User } from "npm:@supabase/supabase-js@2";
import { publicError, readJson } from "../_shared/publicError.ts";

/** A name of 2 to 60 letters, or nothing. */
export function readName(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const name = v.replace(/[\p{C}<>]/gu, " ").replace(/\s+/g, " ").trim();
  return name.length >= 2 && name.length <= 60 ? name : null;
}

export function registerOldProfile(app: Hono, deps: { admin: () => SupabaseClient; who: (c: Context) => Promise<User> }) {
  app.post("/profile", async (c) => {
    try {
      const user = await deps.who(c), body = await readJson(c), db = deps.admin().schema("explorer");
      const run = async (step: PromiseLike<{ error: unknown }>) => { const { error } = await step; if (error) throw error; };
      // A phone number is only ever the one they signed in with.
      await run(db.from("profile").upsert({ user_id: user.id, phone: user.phone || null, email: user.email || null }, { onConflict: "user_id" }));
      const name = readName(body.displayName) || readName(user.user_metadata?.full_name) || readName(user.user_metadata?.name);
      if (name) await run(db.from("profile").update({ display_name: name }).eq("user_id", user.id).is("display_name", null));
      if (body.consent === true) await run(db.from("profile").update({ consent_at: new Date().toISOString() }).eq("user_id", user.id).is("consent_at", null));
      return c.json({ ok: true });
    } catch (err) {
      const { status, body } = publicError("old profile", err, "Could not save profile");
      return c.json(body, status);
    }
  });
}
