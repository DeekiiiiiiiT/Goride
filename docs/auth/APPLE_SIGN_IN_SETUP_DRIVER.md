# Turn on "Continue with Apple" (Roam Driver, Roam Fleet, Roam Plug)

**Status (15 Dec 2026): done.** Apple is switched on in Supabase for all three apps, sharing one setup.
The secret stops working on **13 Jun 2027**: see "Every 6 months" below.

The Apple button is built into Roam Driver's **Sign in** and **Become a driver** screens (iPhone, Android
and roamdriver.co). It stays **hidden** until Supabase says Apple is on, then shows by itself.

How it works:
- **iPhone apps**: Apple's own sign-in sheet, using the app's ID (e.g. `co.roamenterprise.driver`).
- **Android apps and the websites**: Apple's sign-in web page, using the shared **Services ID**
  `co.roamenterprise.signin`.

What we set up (no secrets here):

| Thing | Value |
|---|---|
| Team ID | `N34T7M39ZD` (top right of the Apple Developer page) |
| App IDs with Sign in with Apple ticked | `co.roamenterprise.driver`, `co.roamenterprise.fleet`, `co.roam.plug` |
| Services ID | `co.roamenterprise.signin` (description `Roam`) |
| Key | `Roam Sign in with Apple`, primary App ID Roam Driver. The `.p8` file is kept outside the Roam folder |

You need: your Apple Developer account and the Supabase dashboard. No Mac needed. About 15 minutes.

---

## Part 1 — Apple Developer website

Go to <https://developer.apple.com/account/resources/identifiers/list>.

If Apple shows **"Unable to process request - PLA Update available"**, open
<https://developer.apple.com/account>, accept the new Program License Agreement on the banner, then come back.
(App Store Connect, at appstoreconnect.apple.com, is a different site: this setup is not there.)

### 1. App IDs
For each app (Driver `co.roamenterprise.driver`, Fleet `co.roamenterprise.fleet`, Plug `co.roam.plug`):
- Already in the list? Click it, tick **Sign In with Apple** ("Enable as a primary App ID"), **Save**, **Confirm**.
- Not there? Blue **+** → **App IDs** → Continue → **App** → Continue. Description (e.g. `Roam Driver`),
  Bundle ID **Explicit** (e.g. `co.roamenterprise.driver`), tick **Sign In with Apple**, Continue → Register.

### 2. Services ID (shared by all the websites and Android apps)
1. Blue **+** → **Services IDs** → Continue.
2. Description: `Roam` (people see this on Apple's page). Identifier: `co.roamenterprise.signin`.
3. Continue → Register.
4. Switch the top-right dropdown from **App IDs** to **Services IDs** → open **Roam** → tick
   **Sign In with Apple** → **Configure**:
   - Primary App ID: `co.roamenterprise.driver`
   - Domains and Subdomains: `csfllzzastacofsvcdsc.supabase.co`
   - Return URLs: `https://csfllzzastacofsvcdsc.supabase.co/auth/v1/callback`
5. Next → Done → Continue → **Save**.

### 3. Key
1. **Keys** → blue **+**. Name: `Roam Sign in with Apple`.
2. Tick **Sign in with Apple** → **Configure** → Primary App ID `co.roamenterprise.driver` → Save
   (the red "must have one identifier configured" line goes away).
3. Continue → Register → **Download**. The file is named `AuthKey_<KEY ID>.p8`.
   Apple lets you download it **only once**: keep it outside the Roam folder, never in GitHub.

---

## Part 2 — Make the secret (on your computer)

Open PowerShell and run these as **one line each**. Swap in the Key ID (the letters after `AuthKey_` in the file
name) and the file's full path. To get the path: in File Explorer, click the empty part of the address bar, copy it,
then add `\` and the file name.

```powershell
cd C:\Roam\Goride
```

```powershell
node scripts/apple-client-secret.mjs --team N34T7M39ZD --key KEYID --client co.roamenterprise.signin --p8 "C:\Users\deeki\Documents\AuthKey_KEYID.p8"
```

"Missing a value" means one of the four `--` parts is missing or the line was split: run it again as one line.
It prints a long secret (starts with `eyJ`) and the date it stops working (6 months from today).
Nothing is saved or sent anywhere.

---

## Part 3 — Supabase dashboard

1. <https://supabase.com/dashboard/project/csfllzzastacofsvcdsc/auth/providers> → **Apple**.
2. Switch **Enable Sign in with Apple** on.
3. **Client IDs** (Services ID first, it is the one the web page uses):
   `co.roamenterprise.signin,co.roamenterprise.driver,co.roamenterprise.fleet,co.roam.plug`
4. **Secret Key (for OAuth)**: paste the `eyJ…` secret from Part 2. There is no box for the Key ID.
   Fill Client IDs **before** copying the secret, or copying the IDs replaces the secret on your clipboard.
5. **Save**.
6. **Authentication** → **URL Configuration** → **Redirect URLs** should already have
   `co.roamenterprise.driver://login`, `co.roamenterprise.driver://login/reset-password` and `https://roamdriver.co/**`.

Check: roamdriver.co → **Sign in** now shows **Continue with Apple**, and a real Apple sign-in lands on the
Driver home screen (tested 15 Dec 2026).

If it goes wrong:
- Apple's page says **invalid_client**: the Services ID's **Sign In with Apple** box is not ticked or its Configure
  was never saved. Redo Part 1 step 2.4–2.5 (the last **Save** is easy to miss), wait 5 minutes, try again.
- You land on **roamfleet.co** with `bad_oauth_state` / "OAuth state has expired": the Apple tab was left open too
  long. Start again from roamdriver.co in a new tab and finish without waiting.

---

## Part 4 — iPhone apps (next store build)

The Driver app already asks for Sign in with Apple (`ios/App/App/App.entitlements`). The build must show
**Sign in with Apple** under Signing & Capabilities. Apple's review requires the Apple button on iPhone because
the apps also offer Google.

---

## Every 6 months

The secret stops working 6 months after it is made (current one: **13 Jun 2027**). Before then, run Part 2 again
with the same `.p8` file and paste the new secret into Supabase (Part 3, step 4).
If it runs out, the Apple button on Android and the websites shows an error; the iPhone sheet keeps working,
and people can still sign in with Google or email.

## Notes for Claude

- Never see, type or store the secret or the `.p8`. If the owner asks you to run Part 2, pipe the `eyJ` line
  straight to `Set-Clipboard` and print only the expiry date; clear the clipboard after they save.
- Driver code: `apps/driver/src/utils/driverSocialAuth.ts` (`startDriverSocialSignIn('apple')`,
  `isSocialProviderEnabled('apple')` reads `/auth/v1/settings` → `external.apple`).
  iPhone: `@capacitor-community/apple-sign-in` → `supabase.auth.signInWithIdToken({ provider: 'apple', token, nonce })`
  (audience = bundle ID, so each bundle ID must be in Client IDs). Android/web: `signInWithOAuth`
  returning to `co.roamenterprise.driver://login` or the web origin.
- Check it is on: `GET https://csfllzzastacofsvcdsc.supabase.co/auth/v1/settings` with the publishable key
  (legacy anon keys are disabled) → `external.apple: true`.
- Apple sends the name only on the first sign-in; the app saves it to `first_name`/`last_name` metadata. If it is
  missing, About you shows empty First/Last name with "Apple didn't share your name…". A privaterelay email is kept as is.
- `supabase/config.toml` `[auth.external.apple]` stays `enabled = false` (local test copy only); the live switch is
  the dashboard. Do not run `supabase config push` for this.
