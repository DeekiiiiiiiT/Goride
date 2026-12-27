/** A Roam Plug alert on the phones someone turned alerts on for. Used by `explorer` and `partners`. */
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";

/** The alert's row in explorer.notification is written by the caller. True when at least one phone took it, or none is set up. */
export async function pushToPlug(sb: SupabaseClient, userId: string, m: { title: string; body: string; link: string }): Promise<boolean> {
  const { data: subs, error } = await sb.schema("explorer").from("push_subscription").select("id, endpoint, p256dh, auth").eq("user_id", userId);
  const publicKey = Deno.env.get("VAPID_PUBLIC_KEY");
  const privateKey = Deno.env.get("VAPID_PRIVATE_KEY");
  if (error) return false;
  if (!subs?.length || !publicKey || !privateKey) return true;
  const webpush = (await import("npm:web-push@3.6.7")).default;
  webpush.setVapidDetails(Deno.env.get("VAPID_SUBJECT") || "mailto:support@roam.app", publicKey, privateKey);
  let took = 0, failed = 0;
  for (const sub of subs) {
    try {
      await webpush.sendNotification(
        { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
        JSON.stringify({ title: m.title, body: m.body, url: `/#${m.link}` }),
        { timeout: 10_000 },
      );
      took++;
    } catch (err) {
      const statusCode = (err as { statusCode?: number }).statusCode;
      if (statusCode === 404 || statusCode === 410) await sb.schema("explorer").from("push_subscription").delete().eq("id", sub.id);
      else failed++;
    }
  }
  return took > 0 || failed === 0;
}
