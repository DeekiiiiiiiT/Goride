/**
 * Licence and passport numbers of renters (docs/plans/fleet-rental.md 8.5). The number is kept coded (AES-GCM) and found again by
 * a keyed fingerprint, so the database alone never gives it away. Both keys come from one secret, RENTAL_LICENCE_KEY.
 * Changing that secret makes every number kept so far unreadable.
 */
const text = new TextEncoder();

export class LicenceKeyMissing extends Error {
  constructor() {
    super("Licence storage isn't set up yet.");
  }
}

/** Without spaces, dashes or dots, in capitals, so the same licence typed two ways is one licence. */
export function cleanNumber(raw: unknown): string {
  return String(raw ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
}

const base64 = (b: Uint8Array) => btoa(String.fromCharCode(...b));
const bytesOf = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

function secret(): string {
  const s = Deno.env.get("RENTAL_LICENCE_KEY")?.trim() ?? "";
  if (s.length < 32) throw new LicenceKeyMissing();
  return s;
}

async function key(use: "code" | "mark"): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey("raw", text.encode(secret()), "HKDF", false, ["deriveKey"]);
  const from = { name: "HKDF", hash: "SHA-256", salt: text.encode("roam-fleet-rental"), info: text.encode(use) };
  return use === "code"
    ? await crypto.subtle.deriveKey(from, base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"])
    : await crypto.subtle.deriveKey(from, base, { name: "HMAC", hash: "SHA-256", length: 256 }, false, ["sign"]);
}

/** Tied to the company: a code copied to another company's record can't be opened there. */
export async function codeNumber(orgId: string, clean: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const out = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: text.encode(orgId) }, await key("code"), text.encode(clean));
  return `v1.${base64(iv)}.${base64(new Uint8Array(out))}`;
}

export async function openNumber(orgId: string, code: string | null | undefined): Promise<string | null> {
  if (!code) return null;
  const [v, iv, body] = code.split(".");
  if (v !== "v1" || !iv || !body) return null;
  const out = await crypto.subtle.decrypt({ name: "AES-GCM", iv: bytesOf(iv), additionalData: text.encode(orgId) }, await key("code"), bytesOf(body));
  return new TextDecoder().decode(out);
}

/** The same number in the same company and country always gives the same mark; nobody can work back from it without the key. */
export async function markNumber(orgId: string, country: string, clean: string): Promise<string> {
  const out = await crypto.subtle.sign("HMAC", await key("mark"), text.encode(`${orgId}|${country.trim().toLowerCase()}|${clean}`));
  return [...new Uint8Array(out)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
