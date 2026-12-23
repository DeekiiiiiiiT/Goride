# Roam Driver new screens: real phone checklist

The browser checks already prove the screens at every size (745 of 755). This page is only what a real Android phone can prove. It uses **Roam Driver TEST** (fake data), which sits beside the real Roam Driver and never touches it. The no-signal checks have their own list: `driver-offline-phone-checklist.md`; only the changed ones are repeated here.

## Before you start
**You do:** plug the phone into the PC. Settings → About phone → tap "Build number" 7 times. Settings → Developer options → turn on **USB debugging** → tap **Allow**. Sign in once as `testfleet-driver` (password in `%USERPROFILE%\.roam-testcopy\logins.json`).

**Claude does:** test copy (`pnpm testcopy --slot=a --built --only=fleet,driver`), relay (`node scripts/driver-phone-relay.mjs`), install (`node scripts/driver-phone-build.mjs --install`). With the cable in, Claude can also open screens and take pictures on the phone (`adb`), so rows marked **C** need nothing from you. Pictures stay out of the repo.

## The checks
| # | Who | Do this | It passes when |
|---|---|---|---|
| 1 | You | Open the app from its icon. | It opens on Home and doesn't crash. |
| 2 | C | Home, light then dark. | The clock and battery sit above the top bar and can be read. No double gap. |
| 3 | C | Home, Earnings, Trips, Profile, My car kit. | The bottom menu is solid. Nothing shows behind the phone's own buttons, and all of it can be tapped. |
| 4 | C | Same, with the phone set to gestures, then to 3 buttons (put back after). | Same as 3 in both. |
| 5 | You | Scroll Trips and Expenses with your thumb. | Only the list moves. It is smooth, and the top and bottom don't bounce. |
| 6 | You | Tap the bell. Close it by swiping down, and again with the phone's Back. | It opens and closes both ways, and the page behind hasn't moved. |
| 7 | C | Tap the first and last box on: Sign in, Trips search, Log expense (Other), Personal information. | The box and the main button both show above the keyboard. No blank band. No zoom. |
| 8 | You | Log expense → Fuel → take the odometer photo with the real camera. Allow location if asked. | The photo shows, and you can go on. |
| 9 | You | Finish that fill as Cash: pump photo, grade, Save. | It saves, and is never asked which station. |
| 10 | C | Look at that fill in the test database. | One fill, with both photos and a place for each photo. |
| 11 | You | Airplane mode on (Claude cuts the relay). Log a toll with a photo. Open the bell → Items on this phone. | It says "No signal — will try again. Safe to close the app." |
| 12 | You | Airplane mode off. | The toll is sent once. |
| 13 | You | Home → Start a manual trip. Swipe the app away. Open it again. Cancel the trip. | The trip is still there, and its buttons are clear of the phone's own. |
| 14 | C | A pretend ride: on the way, arrived, on trip, cash. | The map shows, the button is clear of the phone's own, and lists opened from the bell come up on top. |
| 15 | C | Phone text size at its largest (put back after). | Nothing important is cut off on Home, Fuel, Settlement and a ride. |
| 16 | You | Use it for a minute, anywhere you like. | Nothing feels slow, stuck or odd. |

## Result: 22 Dec 2026, Redmi 12, Android 15, 3-button bar
**13 of 16 pass** (1 to 6, 8 to 13, 15). Two pass in part (7, 14), one is not done (16).

| # | Result |
|---|---|
| 7 | Passes on Trips search, Log expense (Other) and the cash screen. Personal information has no box to type in. Sign in not checked. |
| 14 | The four stages pass with the button clear. The live map can't show: the test copy has no map key. |
| 4 | Passes with 3 buttons and with swipe buttons. The phone was put back to 3 buttons. |
| 15 | Passes at 1.6 times the normal text, after the fix below. The text size was put back to normal. |
| 16 | Not done: for the owner. |

Claude did 5, 6, 11, 12 and 13 over the cable, with real swipes and the phone's real Back button. The toll photo came from a pretend camera, no signal was made by cutting the relay (not airplane mode), and the app was closed by force instead of a swipe. The owner did 8 and 9 with the real camera.

Found and fixed:
- The keyboard covered the lower boxes and the main button.
- The phone's Back button left the app from most screens.
- The phone's own buttons could not be seen in light mode.
- The Fare due arc ran out of its box.
- Fuel steps shared a screen: now one screen for each step.
- Expenses showed a day early, and a Monday expense counted in the week before.
- A cash fill waiting for its amount was hidden when a Gas Card fill was waiting the same day.
- At the largest text, money was cut off on Expenses and Fleet Settlement ("J$7,60…"), and so were screen titles and tabs.
- After "Yes, cancel trip" the Start trip sheet opened again: now it goes to Home.

## Final-release version: 22 Dec 2026, same phone
The test app shrunk with the Play build's rules (`node scripts/driver-phone-build.mjs --release-like`). Run this before every Play release.

Pass: 5 cold starts (2.4 to 3.6 s) and 8 reloads (under 1 s), no crash; camera, location and storage answer; the real camera opens and Back returns; keyboard on Trips search and trip chat; Back on tabs, bell, fuel steps and trip chat; the fuel steps; a toll with no signal, sent once after; a manual trip and its cancel; phone buttons in light and dark.

Not checked: the rider PIN box (an older ride screen that could not be opened here), Android 10 and older (no such phone), the sign-in keyboard.

## After
Claude puts back every phone setting it changed, and removes the test app only when the owner says so.
