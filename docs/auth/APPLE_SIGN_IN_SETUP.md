# Turn on "Continue with Apple" (Roam Fleet)

The Apple button is already built into Roam Fleet's **Sign in** and **Create your fleet** pages.
It starts working once Apple and Supabase are connected. Until then, pressing it shows
"Apple sign-in isn't switched on yet. Use your email and password for now."

You need: your Apple Developer account (already verified) and the Supabase dashboard.
It takes about 15 minutes. Write down the 4 values marked ✍️ as you go.

---

## Part 1 — Apple Developer website

Go to <https://developer.apple.com/account> → **Certificates, Identifiers & Profiles**.

### 1. Find your Team ID ✍️
Top-right of the page, under your name: a 10-letter code like `ABCDE12345`.

### 2. Make an App ID (skip if you already have one for Roam)
1. **Identifiers** → blue **+** → **App IDs** → Continue → **App** → Continue.
2. Description: `Roam Fleet`. Bundle ID (Explicit): `co.roamfleet.app`.
3. Scroll the list, tick **Sign in with Apple**. Continue → Register.

### 3. Make a Services ID — this is what the website uses ✍️
1. **Identifiers** → blue **+** → **Services IDs** → Continue.
2. Description: `Roam Fleet sign-in`. Identifier: `co.roamfleet.signin` ✍️ (this is your **Client ID**).
3. Continue → Register.
4. Open `co.roamfleet.signin` from the list → tick **Sign in with Apple** → **Configure**:
   - Primary App ID: `co.roamfleet.app`
   - Domains and Subdomains: `csfllzzastacofsvcdsc.supabase.co`
   - Return URLs: `https://csfllzzastacofsvcdsc.supabase.co/auth/v1/callback`
5. Next → Done → Continue → **Save**.

### 4. Make a key ✍️
1. **Keys** → blue **+**. Name: `Roam Sign in with Apple`.
2. Tick **Sign in with Apple** → Configure → pick `co.roamfleet.app` → Save.
3. Continue → Register → **Download**. You get a file like `AuthKey_XYZ987WVUT.p8`.
   Apple lets you download it **only once**, so keep it somewhere safe (not in the Roam folder, never in GitHub).
4. Write down the **Key ID** shown on that page ✍️ (the `XYZ987WVUT` part).

---

## Part 2 — Make the secret key (on your computer)

Open PowerShell in `C:\Roam\Goride` and run this one line, with your 4 values swapped in:

```powershell
node scripts/apple-client-secret.mjs --team ABCDE12345 --key XYZ987WVUT --client co.roamfleet.signin --p8 "C:\Users\deeki\Downloads\AuthKey_XYZ987WVUT.p8"
```

It prints a long secret (starts with `eyJ`) and the date it stops working (6 months from today).
Nothing is saved or sent anywhere.

---

## Part 3 — Supabase dashboard

1. Supabase → project **GoRide** → **Authentication** → **Sign In / Providers** → **Apple**.
2. Switch **Enable Sign in with Apple** on.
3. **Client IDs**: `co.roamfleet.signin`
   (if Roam Plug already has an Apple Client ID there, keep it and add this one after a comma).
4. **Secret Key (for OAuth)**: paste the secret from Part 2.
5. **Save**.

That's it. Open roamfleet.co, press **Continue with Apple**, and sign in.

---

## Part 4 — Let "Delete my account" cancel the Apple link

Apple asks apps to cancel a person's Apple link when they delete their account. The server does this
with the same `.p8` key from Part 1, step 4. Do this once, when Apple sign-in is switched on.

In the Supabase dashboard → **Edge Functions → Secrets**, add:

| Name | Value |
|---|---|
| `APPLE_TEAM_ID` | your Team ID (Part 1, step 1) |
| `APPLE_KEY_ID` | the key's Key ID (Part 1, step 4) |
| `APPLE_PRIVATE_KEY` | the whole text of the `.p8` file, including the BEGIN and END lines |
| `APPLE_CLIENT_IDS` | `co.roamenterprise.driver` (add other app ids with commas if they get the iPhone Apple sheet) |

Without these the account is still deleted; only the Apple link stays until the person removes it in
their iPhone Settings → Apple ID → Sign in with Apple.

---

## Every 6 months

Apple's secret stops working 6 months after you make it. Before the date the script printed,
run Part 2 again with the same `.p8` file and paste the new secret into Supabase (Part 3, step 4).
If it runs out, the Apple button shows an error and people can still sign in with Google or email.

## Notes for Claude

- Fleet code: `apps/fleet/src/components/auth/fleet-auth/fleetOAuth.ts` (`startFleetOAuth('apple')`),
  redirect `https://roamfleet.co/signup` (already in `auth.additional_redirect_urls`).
- `supabase/config.toml` `[auth.external.apple]` stays `enabled = false` (local test copy only); the live
  switch is the dashboard. Do not run `supabase config push` for this.
- Apple only sends the person's name on their very first sign-in; Fleet falls back to the email
  name, and the owner can type their name on the last setup step.
