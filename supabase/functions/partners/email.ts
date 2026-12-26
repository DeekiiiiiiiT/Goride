/**
 * The invite email, the morning email and the closing email. Same sender as delivery/admin/merchantAdminShared.ts `sendNotificationEmail` (Resend, or SMTP),
 * with this app's name on it. Keep the settings it reads in sync with that file. Never logs an address or a link.
 */
/** once: the mail service drops a second email with the same words here. */
export type Mail = { to: string; subject: string; text: string; html: string; once?: string; /** The name on the email. Roam Plug Partners when left out. */ as?: string };
/** refused = nothing went out. unknown = it may have. */
export type Sent = "sent" | "refused" | "unknown";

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

export type Morning = {
  id: string; businessId: string; email: string; role: string; business: string; total: number; new: number;
  items: { name: string; brand: string | null; state: string; left: number; shop: string | null }[];
};
const parts = (n: number) => `${n.toLocaleString("en-US")} ${n === 1 ? "part" : "parts"}`;
/** What is new to buy (plan §16.8, P1-27). Never a cost, a price, a phone or a person's name. */
export function morningMail(m: Morning, appUrl: string): Mail {
  const app = appUrl.replace(/\/$/, "");
  const business = oneLine(m.business);
  const lines = m.items.map((i) => {
    const about = [i.brand, i.shop].filter(Boolean).map((v) => oneLine(v!)).join(", ");
    return `${oneLine(i.name)}${about ? ` (${about})` : ""}: ${i.state === "out" ? "out of stock" : `${i.left.toLocaleString("en-US")} left`}`;
  });
  if (m.new > lines.length) lines.push(`and ${(m.new - lines.length).toLocaleString("en-US")} more`);
  const all = `${parts(m.total)} to reorder in all.`;
  const why = m.role === "owner" ? `You get this because you're an owner of ${business}.` : `You get this because you turned it on for ${business}.`;
  const [list, off] = [`${app}/reorder?business=${m.businessId}`, `${app}/reorder?business=${m.businessId}&morning=1`];
  return {
    to: m.email,
    subject: `${parts(m.new)} to reorder at ${business}`,
    text: `New today:\n${lines.map((l) => `- ${l}`).join("\n")}\n\n${all}\n\nSee the list: ${list}\n\n${why} Turn it off in Reorder: ${off}`,
    html: `<p><strong>New today</strong></p><ul>${lines.map((l) => `<li>${html(l)}</li>`).join("")}</ul><p>${html(all)}</p>` +
      `<p><a href="${html(list)}" style="display:inline-block;padding:14px 24px;border-radius:12px;background:#0b1026;color:#ffffff;text-decoration:none">See the list</a></p>` +
      `<p style="color:#666666">${html(why)} <a href="${html(off)}">Turn it off in Reorder</a>.</p>`,
    once: `partners-morning-${m.id}`,
  };
}

export type Closing = { id: string; email: string; business: string; closedOn: string; deletesOn: string };
const day = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
/** 30 days before a closed store is deleted (plan §16.26). The same words on every try, so a repeat is dropped. */
export function closingMail(n: Closing): Mail {
  const business = oneLine(n.business);
  const lines = [`${business} closed on ${day(n.closedOn)}.`, `Its stock, sales and photos will be deleted on ${day(n.deletesOn)}. This can't be undone.`, "Want it back? Ask Roam to open it again before then."];
  return {
    to: n.email,
    subject: `${business} will be deleted on ${day(n.deletesOn)}`,
    text: `${lines.join("\n\n")}\n\nYou get this because you're an owner of ${business}.`,
    html: lines.map((l) => `<p>${html(l)}</p>`).join("") + `<p style="color:#666666">${html(`You get this because you're an owner of ${business}.`)}</p>`,
    once: `partners-closing-${n.id}`,
  };
}

function address(raw: string | undefined): string {
  return (raw ?? "").match(/[^\s<>"']+@[^\s<>"']+\.[^\s<>"']+/)?.[0] ?? "";
}

export async function sendMail(mail: Mail): Promise<Sent> {
  const env = (n: string) => Deno.env.get(n)?.trim() || "";
  const [host, port, user, pass] = [env("SMTP_HOST"), env("SMTP_PORT"), env("SMTP_USER"), env("SMTP_PASS")];
  const from = address(env("SMTP_FROM")) || address(env("RESEND_FROM")) || address(user) || (host.includes("resend.com") ? "noreply@roam-s.co" : "");
  if (!host || !port || !user || !pass || !from) {
    console.log("[partners] email isn't set up here; nothing sent");
    return "refused";
  }
  const sender = `${mail.as || FROM_NAME} <${from}>`;
  try {
    if (host.includes("resend.com") && pass.startsWith("re_")) {
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { Authorization: `Bearer ${pass}`, "Content-Type": "application/json", ...(mail.once ? { "Idempotency-Key": mail.once } : {}) },
        body: JSON.stringify({ from: sender, to: [mail.to], subject: mail.subject, html: mail.html, text: mail.text }),
        signal: AbortSignal.timeout(10_000),
      });
      await res.body?.cancel();
      if (!res.ok) console.error("[partners] email refused", res.status);
      return res.ok ? "sent" : res.status < 500 ? "refused" : "unknown";
    }
    const { SMTPClient } = await import("https://deno.land/x/denomailer@1.6.0/mod.ts");
    const client = new SMTPClient({ connection: { hostname: host, port: Number(port), tls: true, auth: { username: user, password: pass } } });
    try {
      await client.send({ from: sender, to: mail.to, subject: mail.subject, content: mail.text, html: mail.html });
    } finally {
      await client.close();
    }
    return "sent";
  } catch (e) {
    console.error("[partners] email failed", e instanceof Error ? e.name : "unknown");
    return "unknown";
  }
}
