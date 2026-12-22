/**
 * The invite email. Same sender as delivery/admin/merchantAdminShared.ts `sendNotificationEmail` (Resend, or SMTP),
 * with this app's name on it. Keep the settings it reads in sync with that file. Never logs an address or a link.
 */
export type Mail = { to: string; subject: string; text: string; html: string };

export const PARTNERS_APP_URL = "https://partners.roamplug.app";
const FROM_NAME = "Roam Plug Partners";
const oneLine = (s: string) => s.replace(/[\r\n\t]+/g, " ").trim();
const html = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** The token sits after the #, so it never reaches a web server's logs. */
export function inviteMail(i: { email: string; role: string; business: string; by: string }, token: string, appUrl: string): Mail {
  const link = `${appUrl.replace(/\/$/, "")}/invite#${token}`;
  const business = oneLine(i.business);
  const by = oneLine(i.by);
  const role = i.role === "manager" ? "Manager" : "Staff";
  const last = "The link works for 7 days, only for this email address. If you don't know this business, ignore this email.";
  return {
    to: i.email,
    subject: `${business} invited you to ${FROM_NAME}`,
    text: `${by} invited you to join ${business} as ${role}.\n\nAccept the invite: ${link}\n\n${last}`,
    html: `<p>${html(by)} invited you to join <strong>${html(business)}</strong> as ${role}.</p>` +
      `<p><a href="${html(link)}" style="display:inline-block;padding:14px 24px;border-radius:12px;background:#0b1026;color:#ffffff;text-decoration:none">Accept the invite</a></p>` +
      `<p>${html(last)}</p>`,
  };
}

function address(raw: string | undefined): string {
  return (raw ?? "").match(/[^\s<>"']+@[^\s<>"']+\.[^\s<>"']+/)?.[0] ?? "";
}

export async function sendMail(mail: Mail): Promise<boolean> {
  const env = (n: string) => Deno.env.get(n)?.trim() || "";
  const [host, port, user, pass] = [env("SMTP_HOST"), env("SMTP_PORT"), env("SMTP_USER"), env("SMTP_PASS")];
  const from = address(env("SMTP_FROM")) || address(env("RESEND_FROM")) || address(user) || (host.includes("resend.com") ? "noreply@roam-s.co" : "");
  if (!host || !port || !user || !pass || !from) {
    console.log("[partners] email isn't set up here; invite not sent");
    return false;
  }
  const sender = `${FROM_NAME} <${from}>`;
  try {
    if (host.includes("resend.com") && pass.startsWith("re_")) {
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { Authorization: `Bearer ${pass}`, "Content-Type": "application/json" },
        body: JSON.stringify({ from: sender, to: [mail.to], subject: mail.subject, html: mail.html, text: mail.text }),
        signal: AbortSignal.timeout(10_000),
      });
      await res.body?.cancel();
      if (!res.ok) console.error("[partners] invite email refused", res.status);
      return res.ok;
    }
    const { SMTPClient } = await import("https://deno.land/x/denomailer@1.6.0/mod.ts");
    const client = new SMTPClient({ connection: { hostname: host, port: Number(port), tls: true, auth: { username: user, password: pass } } });
    try {
      await client.send({ from: sender, to: mail.to, subject: mail.subject, content: mail.text, html: mail.html });
    } finally {
      await client.close();
    }
    return true;
  } catch (e) {
    console.error("[partners] invite email failed", e instanceof Error ? e.name : "unknown");
    return false;
  }
}
