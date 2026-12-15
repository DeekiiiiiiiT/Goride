# iPhone App Store: Roam Fleet, Roam Driver, Roam Plug

## How a build is made (no Mac)

- GitHub Actions workflow `.github/workflows/ios-testflight.yml` runs on GitHub's own Mac (free: the repo is public).
- Start it by pushing a tag `ios-<app>-<n>` (e.g. `ios-plug-2`), or, once the file is on main, from
  GitHub → Actions → "iPhone build to TestFlight" → Run workflow → pick the app.
- It builds the web part, copies it into the iPhone project, signs it and uploads it to TestFlight.
  The build number is "newest in TestFlight + 1", so nothing needs bumping by hand.
- Secrets (set once by the owner with `scripts/ios/make-ios-certificate.ps1`): `ASC_KEY_ID`, `ASC_ISSUER_ID`,
  `ASC_KEY_P8`, `IOS_DIST_P12_BASE64`, `IOS_DIST_P12_PASSWORD`. The private files stay in `%USERPROFILE%\.roam-ios`.
  The Apple Distribution certificate lasts one year: in Dec 2027 run the script's `request` and `certificate` steps again.
- Fleet and Plug use CocoaPods. Driver uses Swift packages (its Sentry plugin has no CocoaPods spec).
- If a run fails with "job was not acquired", GitHub had no free Mac: push a new tag.

| App | Store name | Bundle ID | First TestFlight build |
|---|---|---|---|
| Roam Fleet | Roam Fleet | co.roamenterprise.fleet | 1.0 (5), 15 Dec 2026 |
| Roam Driver | Roam Drivers | co.roamenterprise.driver | 1.0 (1), 15 Dec 2026 |
| Roam Plug | Roam Plug | co.roam.plug | 1.0 (1), 15 Dec 2026 |

## Left before sending each app to App Review

1. **Delete my account** must be in the app (Apple rule 5.1.1(v)). It is being built separately; after it is live,
   make a new build of each app (new tag), because the app carries its own copy of the screens.
2. **Sign in with Apple** must be switched on (the apps offer Google, so Apple requires Apple too).
3. **Try it on your iPhone** through the TestFlight app: open, sign up, sign in, main screens, delete account.
4. **Screen recording** on the iPhone of that same run (Apple asked for it for Fleet; give one for all three).
5. **App Store page** (App Store tab → version 1.0): screenshots (iPhone 6.9"; Fleet and Plug also iPad 13"),
   description, keywords, support link, privacy policy link, category.
6. **App Information**: age rating questions. **App Privacy**: what data the app collects. **Pricing**: Free.
7. **App Review Information**: a working test login (one per account type for Fleet: owner, driver) and notes that
   answer Apple's questions: what the app does and for whom, how to use it, services used (Supabase, Google
   sign-in, Sentry, map tiles), works the same in every region, and the screen recording.
8. Pick the build on the version page, then **Add for Review → Submit**. For Fleet also reply to Apple's
   message on the App Review page.
