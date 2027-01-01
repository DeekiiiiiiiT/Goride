/** A Roam Plug alert on the phones someone turned alerts on for. Used by `explorer` and `partners`. */
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { canSendFcm, sendFcmPush } from "./fcmSend.ts";
import { isPushAddress } from "./pushHosts.ts";

type Alert = { title: string; body: string; link: string };
type Went = { took: number; failed: number };

/** The alert's row in explorer.notification is written by the caller. True when at least one phone took it, or none is set up. */
export async function pushToPlug(sb: SupabaseClient, userId: string, alert: Alert): Promise<boolean> {
  // Roam Plug shows Jamaica's money as "$". The row keeps the sign it was written with.
  const m = { ...alert, title: alert.title.replace(/\bJ\$/g, "$"), body: alert.body.replace(/\bJ\$/g, "$") };
  const sent = await Promise.all([toPhones(sb, userId, m), toBrowsers(sb, userId, m)].map((p) => p.catch((err): Went => { console.error("[plug push]", (err as Error)?.message || "failed"); return { took: 0, failed: 1 }; })));
  return sent.some((s) => s.took > 0) || sent.every((s) => s.failed === 0);
}

/** The Android app. The same alert sent again replaces the first on the phone, so a retry never shows two. */
async function toPhones(sb: SupabaseClient, userId: string, m: Alert): Promise<Went> {
  const { data, error } = await sb.schema("explorer").rpc("phones_to_tell", { p_user: userId });
  if (error) throw new Error(error.message);
  const phones = (data || []) as { token: string }[];
  if (!phones.length || !canSendFcm()) return { took: 0, failed: 0 };
  // A shop's answer about a part or a car is worth waking the phone for. The rest can wait until it's picked up.
  const hold = m.link.startsWith("/me/holds") || m.link.startsWith("/me/orders");
  const print = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify([m.title, m.body, m.link])));
  const replaces = [...new Uint8Array(print).slice(0, 12)].map((b) => b.toString(16).padStart(2, "0")).join("");
  const went = await Promise.all(phones.map(async ({ token }) => {
    const r = await sendFcmPush(token, m.title, m.body, `https://roamplug.app/open${m.link}`, "plug", { channel: hold ? "holds" : "alerts", replaces, keepFor: hold ? 3600 : 24 * 3600, timeoutMs: 10_000, urgent: hold });
    if (r.stale) await sb.schema("explorer").rpc("forget_phone", { p_token: token });
    return r;
  }));
  return { took: went.filter((r) => r.ok).length, failed: went.filter((r) => !r.ok && !r.stale).length };
}

/** People who turned alerts on in the browser version, before Roam Plug was only in the app stores. */
async function toBrowsers(sb: SupabaseClient, userId: string, m: Alert): Promise<Went> {
  const { data: subs, error } = await sb.schema("explorer").from("push_subscription").select("id, endpoint, p256dh, auth").eq("user_id", userId);
  if (error) throw new Error(error.message);
  const publicKey = Deno.env.get("VAPID_PUBLIC_KEY"), privateKey = Deno.env.get("VAPID_PRIVATE_KEY");
  let took = 0, failed = 0;
  if (!subs?.length || !publicKey || !privateKey) return { took, failed };
  const webpush = (await import("npm:web-push@3.6.7")).default;
  webpush.setVapidDetails(Deno.env.get("VAPID_SUBJECT") || "mailto:support@roam.app", publicKey, privateKey);
  for (const sub of subs) {
    // Kept before addresses were checked: never called, and gone.
    if (!isPushAddress(sub.endpoint)) { await sb.schema("explorer").from("push_subscription").delete().eq("id", sub.id); continue; }
    try {
      await webpush.sendNotification({ endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } }, JSON.stringify({ title: m.title, body: m.body, url: `/#${m.link}` }), { timeout: 10_000 });
      took++;
    } catch (err) {
      const statusCode = (err as { statusCode?: number }).statusCode;
      if (statusCode === 404 || statusCode === 410) await sb.schema("explorer").from("push_subscription").delete().eq("id", sub.id);
      else failed++;
    }
  }
  return { took, failed };
}
