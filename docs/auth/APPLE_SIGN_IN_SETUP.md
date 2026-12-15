# Turn on "Continue with Apple" (Roam Fleet)

**Done 15 Dec 2026, shared with Roam Driver and Roam Plug.** The full steps (App IDs, the shared Services ID
`co.roamenterprise.signin`, the key, the secret, Supabase and the 6-month renewal) are in
[APPLE_SIGN_IN_SETUP_DRIVER.md](APPLE_SIGN_IN_SETUP_DRIVER.md). Use that file; this one only keeps Fleet's notes.

Fleet's App ID is `co.roamenterprise.fleet` (not `co.roamfleet.app`, which an older copy of this guide said), and
it has **Sign In with Apple** ticked. Fleet's website uses the shared Services ID, so there is no separate
`co.roamfleet.signin`.

## Notes for Claude

- Fleet code: `apps/fleet/src/components/auth/fleet-auth/fleetOAuth.ts` (`startFleetOAuth('apple')`),
  redirect `https://roamfleet.co/signup` (already in `auth.additional_redirect_urls`).
- `supabase/config.toml` `[auth.external.apple]` stays `enabled = false` (local test copy only); the live
  switch is the dashboard. Do not run `supabase config push` for this.
- Apple only sends the person's name on their very first sign-in; Fleet falls back to the email
  name, and the owner can type their name on the last setup step.
