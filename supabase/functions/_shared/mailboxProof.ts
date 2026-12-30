/**
 * Has this person shown the mailbox is theirs? Sign-up doesn't ask for that yet, so `email_confirmed_at`
 * proves nothing: anyone could register an invited address first. Nor does `invited_at`: it is set when the
 * invite is sent, not when it is opened. Proof is signing in with a link we emailed, or with Google or Apple.
 */
type AuthPerson = {
  invited_at?: string | null;
  email?: string | null;
  phone?: string | null;
  identities?: Array<{ provider?: string; identity_data?: Record<string, unknown> | null }> | null;
};

/** How our emailed links are written down as a way of signing in. A texted code is an "otp" too. */
const LINK = new Set(["otp", "magiclink", "invite", "recovery"]);

/** `signedInBy`: how this very sign-in was done, never a role or a claim the person can set. */
export function mailboxIsProven(user: AuthPerson | null | undefined, signedInBy: string[] = []): boolean {
  if (!user) return false;
  if (!user.phone && signedInBy.some((how) => LINK.has(how))) return true;
  const email = (user.email ?? "").toLowerCase();
  return !!email && (user.identities ?? []).some((i) =>
    (i.provider === "google" || i.provider === "apple") &&
    String(i.identity_data?.email ?? "").toLowerCase() === email
  );
}

/** How the person behind this login token signed in. Only for a token that was already checked. */
export function signInMethods(authHeader: string): string[] {
  try {
    const mid = authHeader.replace(/^Bearer\s+/i, "").trim().split(".")[1] ?? "";
    const { amr } = JSON.parse(atob(mid.replace(/-/g, "+").replace(/_/g, "/"))) as { amr?: unknown };
    return (Array.isArray(amr) ? amr : []).map((x) => String(typeof x === "string" ? x : (x as { method?: unknown } | null)?.method ?? ""));
  } catch {
    return [];
  }
}
