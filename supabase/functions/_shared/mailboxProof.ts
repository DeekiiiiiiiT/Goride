/**
 * Has this person shown the mailbox is theirs? Sign-up doesn't ask for that yet, so
 * `email_confirmed_at` alone proves nothing: anyone could register an invited address first.
 * Proof is following our own invite email, or signing in with Google or Apple.
 */
type AuthPerson = {
  invited_at?: string | null;
  email?: string | null;
  identities?: Array<{ provider?: string; identity_data?: Record<string, unknown> | null }> | null;
};

export function mailboxIsProven(user: AuthPerson | null | undefined): boolean {
  if (!user) return false;
  if (user.invited_at) return true;
  const email = (user.email ?? "").toLowerCase();
  return !!email && (user.identities ?? []).some((i) =>
    (i.provider === "google" || i.provider === "apple") &&
    String(i.identity_data?.email ?? "").toLowerCase() === email
  );
}
