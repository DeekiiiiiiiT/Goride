# iPhone App Store: where we are (15 Dec 2026)

Read this first in a new chat. How builds work, and the full submit checklist: `docs/ios-app-store.md`.

## Where the work is

- Copy: `C:/Roam/goride-ios-store`, branch `ios-store`. Pushed to GitHub; **not on main**.
- The build machinery lives only on this branch: `.github/workflows/ios-testflight.yml`, `.github/workflows/ios-beta-review.yml`,
  `scripts/ios/fastlane/Fastfile`, `scripts/ios/install-page/`.
- Signing secrets are GitHub secrets set by the owner. Claude never sees them. The owner's iPhone ID is GitHub variable `IOS_TEST_UDID`.

## Done

| App | Store name | Latest TestFlight build | Has |
|---|---|---|---|
| Roam Fleet | Roam Fleet | 1.0 (6) | Delete my account, Sign in with Apple |
| Roam Driver | Roam Drivers | 1.0 (2) | Delete my account, new opening screens |
| Roam Plug | Roam Plug | 1.0 (2) | Delete my account, Sign in with Apple |

- Store listings exist for all 3 in App Store Connect.
- Fleet age rating answered (dating = No, location sharing = Yes).
- Android: Driver 1.0.34 (build 35) uploaded to Play on 15 Dec. It was built from this copy, and the version bump is committed here.

## Problems found

1. **TestFlight doesn't work for this Apple account.** Invites never arrive, and sending a build to beta review fails with
   Apple's "422 There was an error processing your request" and no reason. Many people have reported the same Apple bug since late Nov 2026.
   The owner should contact Apple Developer Support. TestFlight isn't needed to submit to the App Store.
2. **Workaround to try the app on the owner's iPhone 12** (Developer Mode is on):
   - Push tag `ios-adhoc-fleet-<n>` (last used: 4). The run keeps the app file as artifact `adhoc-fleet`.
   - Put that `App.ipa` in `scripts/ios/install-page/fleet/`, then deploy the folder to Vercel project `roam-ios-install`.
   - The owner installs from https://roam-ios-install.vercel.app in Safari.
3. **Fleet sign-in fix: built, NOT live.** A login with no Fleet account used to see "This is a rider account… Open Roam Rides/Haul".
   Now it goes straight to Create your fleet, and nothing ever names another Roam app.
   - Commit `334dfffd9` on `ios-store`. It passed 10 of 10 test-copy checks and a code review.
   - Live needs: deploy edge function `fleet-core` (`node scripts/build-edge-bundle.mjs fleet-core`, then `supabase functions deploy fleet-core`).
     The deploy was blocked by a permission check and is waiting for the owner's OK. Before deploying, check that no other copy has server changes that aren't on main.
   - Then the app needs a new build (the screens are inside the app).
   - Side effect: once a Roam Rides login creates a fleet, Rides blocks that login (Rides is outside focus).
4. **Most Fleet screens are squeezed desktop pages on iPhone** (e.g. Transaction Logs slides sideways). Only the Drivers section, sign-in and the bottom bar have phone layouts.
   The owner is redesigning all Fleet screens in Stitch (web + phone) in a separate chat, the same way as the Driver section. **Fleet can't go to Apple until that's built.**

## Next, in order

1. Deploy the Fleet sign-in fix (`fleet-core`) once the owner says yes. Merge `ios-store` to main only when the owner says "put it live".
2. Wait for the Fleet Stitch redesign to be built and live.
3. Rebuild all 3 iPhone apps from the latest main: tags `ios-fleet-<n>` / `ios-driver-<n>` / `ios-plug-<n>`.
   Last used: fleet 4, driver 3, plug 4; ad-hoc fleet 4. Ask the owner before each build.
4. Owner records the screen on the iPhone (ad-hoc install): sign up, sign out, sign in, main screens, delete account.
5. Owner fills in each app's store page:
   - screenshots (iPhone 6.9"; Fleet and Plug also iPad 13")
   - description, keywords, support and privacy links
   - App Privacy answers
   - review login and notes (answer Apple's 2.1 questions: what it does and for whom, services used, every region)
6. Pick the build, then Add for Review, then Submit. For Fleet, also reply to Apple's old 2.1 message.
7. Driver and Plug follow the same steps.

## Test logins

- Fleet review account: a real login set up for Apple. The password is with the owner; never write it down here.
- Test copy logins: `%USERPROFILE%\.roam-testcopy\logins.json`. Extra fake rider logins `testrider-one@local.test` and `testrider-two@local.test` exist only on the local test copy.
