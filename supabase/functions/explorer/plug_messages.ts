/** Roam Plug Admin: messages to people and businesses, and the settings. Plan: docs/plans/plug-admin.md §6 rules 6 to 10. Who may do what is in the database. */
import { z } from "https://deno.land/x/zod@v3.24.2/mod.ts";
import type { Mail, Sent } from "../partners/email.ts";

export const PEOPLE_PAGES = ["/parts/find", "/nearby", "/go", "/garage", "/fuel", "/garage/papers"] as const;
export const BUSINESS_PAGES = ["/stock", "/uploads/new", "/plug", "/holds", "/reorder"] as const;
/** A web address in the words. A page to open is picked from the list, so nobody can be sent somewhere else. */
export const hasAddress = (s: string) => /https?:|www\.|\b[a-z0-9-]+\.(com|net|org|app|co|io|me|ly|link|info|biz|jm|shop|site|xyz)\b/i.test(s);
// deno-lint-ignore no-control-regex
const line = (most: number, name: string) => z.string().transform((s) => s.replace(/[\u0000-\u001f\u007f\u200b-\u200f\u2028-\u202e\u2066-\u2069]+/g, " ").replace(/\s+/g, " ").trim())
  .refine((s) => s.length > 0, `Type the ${name}`).refine((s) => [...s].length <= most, `Check the ${name}: ${most} letters at most`).refine((s) => !hasAddress(s), `Check the ${name}: no web addresses. Pick a page under Opens`);
export const audience = z.enum(["people", "businesses"]);
export const country = z.string().regex(/^[A-Z]{2}$/);
export const version = z.object({ version: z.number().int().min(1) }).strict();
export const messageBody = z.object({ title: line(60, "title"), body: line(160, "message"), link: z.enum([...PEOPLE_PAGES, ...BUSINESS_PAGES]).nullable(), audience, country, version: z.number().int().min(1).optional() }).strict()
  .refine((m) => !m.link || (m.audience === "people" ? PEOPLE_PAGES : BUSINESS_PAGES as readonly string[]).includes(m.link as never), "Pick a page under Opens");
export const SECTIONS = { add: "plug.map_it", fuel: "plug.fuel_log", vehicle: "plug.garage", papers: "plug.documents", parts: "plug.parts", go: "plug.go", mechanics: "plug.mechanics" } as const;
export const sectionBody = z.object({ on: z.boolean(), reason: z.string().trim().max(200, "Check the reason: 200 letters at most").optional() }).strict().refine((b) => b.on || (b.reason?.length ?? 0) >= 3, "Type why");
export const contactBody = z.object({ whatsapp: z.string().trim().max(40, "Check the WhatsApp number"), email: z.union([z.literal(""), z.string().trim().max(254, "Check this email").email("Check this email")]) }).strict();
const build = z.number().int().min(1, "Type a version number, like 8").max(999_999, "Type a version number, like 8").nullable();
/** Which app versions must update, and what the update panel says is new. Lines with no version would never show. */
export const appBody = z.object({ minBuild: build, whatsNew: z.array(z.string().trim().max(40, "Check the lines: 40 letters at most")).max(3).transform((l) => l.filter(Boolean)), whatsNewBuild: build }).strict().refine((b) => !b.whatsNew.length || b.whatsNewBuild, "Type the version these are new in");
export const scansBody = z.object({ most: z.number().int().min(0).max(100_000, "Type a whole number up to 100,000") }).strict();

const html = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
export type Say = { title: string; body: string; link: string | null };
/** To an owner or manager. The same words are on their Home in Roam Plug Partners. */
export function messageMail(to: string, m: Say, partnersUrl: string, once?: string): Mail {
  const open = `${partnersUrl.replace(/\/$/, "")}${m.link ?? "/"}`, why = "You get this because you're an owner or manager on Roam Plug Partners.";
  return {
    to, subject: m.title, once, text: `${m.body}\n\nOpen Roam Plug Partners: ${open}\n\n${why}`,
    html: `<h1 style="font-size:20px">${html(m.title)}</h1><p>${html(m.body)}</p><p><a href="${html(open)}" style="display:inline-block;padding:14px 24px;border-radius:12px;background:#0b1026;color:#ffffff;text-decoration:none">Open Roam Plug Partners</a></p><p style="color:#666666">${html(why)}</p>`,
  };
}

type Group = Say & { id: string; audience: "people" | "businesses"; to: { userId: string; email?: string }[] };
export type SenderDeps = {
  take: (people: number, emails: number) => Promise<Group | null>; finish: (id: string, ok: string[], bad: string[]) => Promise<void>;
  push: (userId: string, m: { title: string; body: string; link: string }) => Promise<boolean>; sendMail: (m: Mail) => Promise<Sent>; partnersUrl: string;
  /** Stop taking more after this long. */ forMs?: number; mailGapMs?: number;
};
/** One run of the timer: group after group until nothing is left or its time is up. Two runs at once never get the same person. */
export async function sendMessages(d: SenderDeps): Promise<{ sent: number; failed: number }> {
  const until = Date.now() + (d.forMs ?? 45_000), done = { sent: 0, failed: 0 };
  while (Date.now() < until) {
    const g = await d.take(200, 10);
    if (!g) break;
    const ok: string[] = [], bad: string[] = [];
    if (g.audience === "people") {
      for (let at = 0; at < g.to.length; at += 20) {
        await Promise.all(g.to.slice(at, at + 20).map(async ({ userId }) => (await d.push(userId, { title: g.title, body: g.body, link: g.link ?? "/me/alerts" }).catch(() => false) ? ok : bad).push(userId)));
      }
    } else {
      for (const [i, { userId, email }] of g.to.entries()) {
        if (i > 0) await new Promise((r) => setTimeout(r, d.mailGapMs ?? 500));
        // Unknown is tried again with the same key: the email service then sends it once.
        (await d.sendMail(messageMail(email!, g, d.partnersUrl, `plug-message-${g.id}-${userId}`)).catch(() => "unknown") === "sent" ? ok : bad).push(userId);
      }
    }
    if (g.to.length) await d.finish(g.id, ok, bad);
    done.sent += ok.length; done.failed += bad.length;
  }
  return done;
}
