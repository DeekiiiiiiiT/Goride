/** One alert, in the app and on the phone, unless the person turned that kind off. */
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import type { Tell } from "./my_vehicle.ts";

type Push = (sb: SupabaseClient, userId: string, m: { title: string; body: string; link: string }) => Promise<boolean>;

/** It's in the app, but no phone took it. */
export class NoPhone extends Error {}
/** For alerts that are soon out of date: in the app is enough, so a phone that refused it isn't tried again. */
export const inAppWillDo = async (told: Promise<void>): Promise<void> => { try { await told; } catch (err) { if (!(err instanceof NoPhone)) throw err; } };

export const tellPlugUser = (push: Push): Tell => async (sb, userId, title, body, about) => {
  const db = sb.schema("explorer"), wanted = `alert_${about.kind}`;
  const { data: who, error: whoError } = await db.from("profile").select(`${wanted},suspended_at`).eq("user_id", userId).maybeSingle();
  if (whoError) throw whoError;
  if (!who || (who as unknown as { suspended_at: string | null }).suspended_at) return;
  if (!about.asked && (who as unknown as Record<string, boolean>)[wanted] === false) return;
  const row = { title, body, kind: about.kind, link: about.link }, mine = { user_id: userId, once: about.once };
  const { error: keepError } = await db.from("notification").insert({ user_id: userId, ...row, ...(about.once ? { once: about.once } : {}) });
  if (keepError) {
    if (!about.once || keepError.code !== "23505") throw keepError;
    const { data: had, error } = await db.from("notification").select("pushed_at").match(mine).maybeSingle();
    if (error) throw error;
    if (!had || had.pushed_at) return;
    // In the app already, but no phone took it. The words may have changed since: "ends in 6 days".
    const { error: wordsError } = await db.from("notification").update({ title, body }).match(mine);
    if (wordsError) throw wordsError;
  }
  const took = await push(sb, userId, { title, body, link: about.link });
  if (!about.once) return;
  if (!took) throw new NoPhone("no phone took the alert");
  // It went out. Failing to write that down must not send it again.
  const { error } = await db.from("notification").update({ pushed_at: new Date().toISOString() }).match(mine);
  if (error) console.error("[tell plug] not marked", error.message);
};
