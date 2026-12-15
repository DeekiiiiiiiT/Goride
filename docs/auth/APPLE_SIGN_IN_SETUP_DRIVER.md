# Turn on "Continue with Apple" (Roam Driver)

The Apple button is already built into Roam Driver's **Sign in** and **Become a driver** screens
(iPhone, Android and the website). It starts working once Apple and Supabase are connected.
Until then, pressing it shows "Apple sign-in isn't switched on yet. Use your email and password for now."

How it works:
- **iPhone app**: Apple's own sign-in sheet. It uses the app's ID, `co.roamenterprise.driver`.
- **Android app and roamdriver.co**: Apple's sign-in web page. It uses a **Services ID** (the same one
  Roam Fleet uses, if you already set Fleet up).

You need: your Apple Developer account and the Supabase dashboard. About 15 minutes.
Write down the values marked ✍️.

---

## Already turned Apple on for Roam Fleet?

Then only do **Part 1, step 2** (the App ID) and **Part 3, step 3** (add `co.roamenterprise.driver`
to the Client IDs). Everything else is shared. Skip the rest.

---

## Part 1 — Apple Developer website

Go to <https://developer.apple.com/account> → **Certificates, Identifiers & Profiles**.

### 1. Find your Team ID ✍️
Top-right of the page, under your name: a 10-letter code like `ABCDE12345`.

### 2. Turn on Sign in with Apple for the Roam Driver app
1. **Identifiers** → find `co.roamenterprise.driver`.
   - Not there? Blue **+** → **App IDs** → Continue → **App** → Continue.
     Description: `Roam Driver`. Bundle ID (Explicit): `co.roamenterprise.driver`.
2. In the list of capabilities, tick **Sign in with Apple** (leave it as "Enable as a primary App ID").
3. **Save** (or Continue → Register for a new one).

### 3. Make a Services ID — used by Android and the website ✍️
Skip if you already made one for Roam Fleet (for example `co.roamfleet.signin`) — use that one.
1. **Identifiers** → blue **+** → **Services IDs** → Continue.
2. Description: `Roam` (people see this name on Apple's page). Identifier: `co.roamenterprise.signin` ✍️
   (this is your **Services ID**).
3. Continue → Register.
4. Open it from the list → tick **Sign in with Apple** → **Configure**:
   - Primary App ID: `co.roamenterprise.driver`
   - Domains and Subdomains: `csfllzzastacofsvcdsc.supabase.co`
   - Return URLs: `https://csfllzzastacofsvcdsc.supabase.co/auth/v1/callback`
5. Next → Done → Continue → **Save**.

### 4. Make a key ✍️
Skip if you already have the Roam Fleet `.p8` key file — reuse it.
1. **Keys** → blue **+**. Name: `Roam Sign in with Apple`.
2. Tick **Sign in with Apple** → Configure → pick `co.roamenterprise.driver` → Save.
3. Continue → Register → **Download**. You get a file like `AuthKey_XYZ987WVUT.p8`.
   Apple lets you download it **only once**: keep it somewhere safe (not in the Roam folder, never in GitHub).
4. Write down the **Key ID** ✍️ (the `XYZ987WVUT` part).

---

## Part 2 — Make the secret key (on your computer)

Open PowerShell in `C:\Roam\Goride` and run this one line with your values swapped in
(`--client` is the **Services ID** from step 3):

```powershell
node scripts/apple-client-secret.mjs --team ABCDE12345 --key XYZ987WVUT --client co.roamenterprise.signin --p8 "C:\Users\deeki\Downloads\AuthKey_XYZ987WVUT.p8"
```

It prints a long secret (starts with `eyJ`) and the date it stops working (6 months from today).
Nothing is saved or sent anywhere.

---

## Part 3 — Supabase dashboard

1. Supabase → project **GoRide** → **Authentication** → **Sign In / Providers** → **Apple**.
2. Switch **Enable Sign in with Apple** on.
3. **Client IDs**: the Services ID first, then the app ID, separated by a comma:
   `co.roamenterprise.signin,co.roamenterprise.driver`
   (keep any IDs that are already there, e.g. Roam Fleet's or Roam Plug's — just add `co.roamenterprise.driver`).
4. **Secret Key (for OAuth)**: paste the secret from Part 2.
5. **Save**.
6. Still in Supabase → **Authentication** → **URL Configuration** → **Redirect URLs**: make sure these are there
   (add any that are missing):
   - `co.roamenterprise.driver://login`
   - `co.roamenterprise.driver://login/reset-password` (new: password reset links now open the phone app)
   - `https://roamdriver.co/**`

---

## Part 4 — iPhone app (next time you build it on a Mac)

The app already asks for Sign in with Apple (`ios/App/App/App.entitlements`). On the Mac:
`pnpm --filter @roam/driver cap:sync` then `cd apps/driver/ios/App && pod install`, open Xcode, and check
**Signing & Capabilities** shows **Sign in with Apple**. Apple's review requires the Apple button on
iPhone because the app also offers Google.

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
If it runs out, the Apple button on Android and the website shows an error; the iPhone sheet keeps
working, and people can still sign in with email.

## Notes for Claude

- Driver code: `apps/driver/src/utils/driverSocialAuth.ts` (`startDriverSocialSignIn('apple')`).
  iPhone: `@capacitor-community/apple-sign-in` → `supabase.auth.signInWithIdToken({ provider: 'apple', token, nonce })`
  (audience = bundle ID `co.roamenterprise.driver`, so it must be in Client IDs). Android/web: `signInWithOAuth`
  returning to `co.roamenterprise.driver://login` or the web origin.
- Apple sends the name only on the first sign-in; the app saves it to `first_name`/`last_name` metadata. If it is
  missing, About you shows empty First/Last name with "Apple didn't share your name…". A privaterelay email is kept as is.
- `supabase/config.toml` `[auth.external.apple]` stays `enabled = false` (local test copy only); the live switch is
  the dashboard. Do not run `supabase config push` for this.
