/**
 * Sign in with Apple: cancel Apple's link to Roam when someone deletes their account
 * (Apple App Review 5.1.1(v)). docs/account-deletion-plan.md §7.
 *
 * Needs three server secrets, set when Apple sign-in is switched on:
 *   APPLE_TEAM_ID, APPLE_KEY_ID, APPLE_PRIVATE_KEY (the .p8 file's text)
 * and APPLE_CLIENT_IDS (comma list of allowed client ids, e.g. "co.roamenterprise.driver").
 * Without them, revokeAppleWithCode returns { revoked: false, reason: "not_configured" } and the
 * account is still deleted.
 */

const APPLE_ISSUER = "https://appleid.apple.com";

export type AppleRevokeResult =
  | { revoked: true }
  | { revoked: false; reason: "not_configured" | "client_not_allowed" | "exchange_failed" | "revoke_failed" };

type Env = (name: string) => string | undefined;

export function appleConfig(env: Env = (n) => Deno.env.get(n)) {
  const teamId = env("APPLE_TEAM_ID")?.trim() || "";
  const keyId = env("APPLE_KEY_ID")?.trim() || "";
  const privateKey = (env("APPLE_PRIVATE_KEY") || "").replace(/\\n/g, "\n").trim();
  const clientIds = (env("APPLE_CLIENT_IDS") || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  if (!teamId || !keyId || !privateKey || !clientIds.length) return null;
  return { teamId, keyId, privateKey, clientIds };
}

function b64url(bytes: Uint8Array | string): string {
  const raw = typeof bytes === "string" ? new TextEncoder().encode(bytes) : bytes;
  let s = "";
  for (const b of raw) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function pemToPkcs8(pem: string): ArrayBuffer {
  const body = pem.replace(/-----[^-]+-----/g, "").replace(/\s+/g, "");
  return Uint8Array.from(atob(body), (c) => c.charCodeAt(0)).buffer as ArrayBuffer;
}

/** Apple's client secret: a short ES256 token signed with the .p8 key. */
export async function appleClientSecret(
  cfg: { teamId: string; keyId: string; privateKey: string },
  clientId: string,
  nowSeconds = Math.floor(Date.now() / 1000),
): Promise<string> {
  const header = { alg: "ES256", kid: cfg.keyId, typ: "JWT" };
  const claims = { iss: cfg.teamId, iat: nowSeconds, exp: nowSeconds + 300, aud: APPLE_ISSUER, sub: clientId };
  const input = `${b64url(JSON.stringify(header))}.${b64url(JSON.stringify(claims))}`;
  const key = await crypto.subtle.importKey(
    "pkcs8",
    pemToPkcs8(cfg.privateKey),
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["sign"],
  );
  const sig = new Uint8Array(
    await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, new TextEncoder().encode(input)),
  );
  return `${input}.${b64url(sig)}`;
}

/** Swap the one-time Apple code for a refresh token, then revoke it. Never throws. */
export async function revokeAppleWithCode(
  code: string,
  clientId: string,
  opts: { env?: Env; fetchFn?: typeof fetch } = {},
): Promise<AppleRevokeResult> {
  const cfg = appleConfig(opts.env);
  if (!cfg) return { revoked: false, reason: "not_configured" };
  if (!cfg.clientIds.includes(clientId)) return { revoked: false, reason: "client_not_allowed" };
  const doFetch = opts.fetchFn ?? fetch;
  try {
    const secret = await appleClientSecret(cfg, clientId);
    const tokenRes = await doFetch(`${APPLE_ISSUER}/auth/token`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: clientId,
        client_secret: secret,
        code,
        grant_type: "authorization_code",
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!tokenRes.ok) return { revoked: false, reason: "exchange_failed" };
    const tokens = await tokenRes.json() as { refresh_token?: string; access_token?: string };
    const token = tokens.refresh_token || tokens.access_token;
    if (!token) return { revoked: false, reason: "exchange_failed" };
    const revokeRes = await doFetch(`${APPLE_ISSUER}/auth/revoke`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: clientId,
        client_secret: secret,
        token,
        token_type_hint: tokens.refresh_token ? "refresh_token" : "access_token",
      }),
      signal: AbortSignal.timeout(10_000),
    });
    return revokeRes.ok ? { revoked: true } : { revoked: false, reason: "revoke_failed" };
  } catch {
    return { revoked: false, reason: "exchange_failed" };
  }
}
