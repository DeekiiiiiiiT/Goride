# Roam Driver offline — real phone checklist (P0.6 + P1.7 phone half)

The test-copy half is done by the automatic checks (`pnpm test:e2e:driver-offline`, including the P1.7 "week of journeys"). This page is the part only a real phone can prove: the camera, Android closing the app, the phone restarting, and real airplane mode.

**Use the test copy, never live.** The phone runs a separate test build of Roam Driver ("Roam Driver TEST") that talks to the test copy on the PC. It sits beside the real Roam Driver and never touches it. Sign in with the `testfleet-driver` login (password in `%USERPROFILE%\.roam-testcopy\logins.json`).

## Before you start

**You do:** plug the phone into the PC by USB. On the phone: Settings → About phone → tap "Build number" 7 times; then Settings → Developer options → turn on **USB debugging**; tap **Allow** when the phone asks about this computer.

**Claude does:**
1. Test copy running on the PC (`pnpm testcopy --built --only=fleet,driver`).
2. Phone relay running: `node scripts/driver-phone-relay.mjs` (port 54398).
3. Build + install: `node scripts/driver-phone-build.mjs` (already built: `%USERPROFILE%\.roam-testcopy\roam-driver-test.apk`; install only: `node scripts/driver-phone-build.mjs --install`). This installs **Roam Driver TEST** and links the phone to the relay through USB (`adb reverse`). After a phone restart the link must be made again (`--install`).
4. Fleet open on the PC at http://127.0.0.1:5181 as the test fleet owner, to see what arrives.

**Signal on and off:** the app reaches the PC through the USB cable, so airplane mode alone doesn't cut it. When a step says "signal off", turn airplane mode **on** and tell Claude, who switches the relay off (`curl "http://127.0.0.1:54398/__ctl?signal=off"`). "Signal on" is the reverse. Photos are accepted by the relay (the test copy has no photo storage), so they show as broken pictures in Fleet. That's expected.

## The checks

Tick each one. If anything looks wrong, take a screenshot on the phone and say which number.

| # | Do this | It passes when |
|---|---|---|
| 1 | Open the app once with signal. Close it. Signal off. Open it again. | Home shows in about 2 seconds with **Offline** and **Last updated Today, …**. No spinner, no setup screen. |
| 2 | Still no signal: Log expenses → Fuel → take the odometer photo with the real camera. | The photo shows. The number box says it will be read later. |
| 3 | Swipe the app away from recent apps. Open it again → Fuel. | The fill comes back with the photo and **Continue** / **Cancel this fill**. |
| 4 | Finish it as **Cash**, take the pump photo, Save. | **Saved on this phone**. Items on this phone shows it as **Waiting to send** and **Safe to close the app**. |
| 5 | Log a cash toll with a photo of any receipt. Type the amount. Save. | **Toll saved on this phone**. |
| 6 | Start Trip. Wait a minute. Swipe the app away. Open it again. | **Trip in progress**, same start time, timer kept counting. |
| 7 | Complete, type the fare, Save trip. | **Saved on this phone**. |
| 8 | Turn the phone **off and on**. Open the app (still no signal). | Home opens without signing in. Items on this phone still lists the fuel, toll and trip. |
| 9 | Signal on. Wait up to a minute with the app open. | Each item turns **Sent**. In Fleet on the PC: one fuel fill, one toll, one trip — never two. |
| 10 | Claude makes the car "handed over" in the test copy. Signal off. Open the app. | The hand-over sheet still opens. |
| 11 | Take the odometer photo, then swipe the app away on the kit step. Open again. | Back at the kit step with your ticks kept. Finish it → **Saved on this phone**. |
| 12 | Signal on. | Hand-over **Sent**. Fleet → Drivers shows it once (type the km if asked). |
| 13 | Signal off. My car kit → Scan service papers → photograph 2 pages. Swipe the app away. Open again. | "We kept the pages you took before", both pages there. Send → **Saved on this phone**. Signal on → one paper with 2 pages in Fleet. |
| 14 | Signal off. Profile → Delete my account (do not finish it). | Greyed with **Needs signal**. Nothing spins. |
| 15 | Signal off. Profile → Personal Information. | **Request Change** is greyed with **Needs signal**. The bank part says **Bank details are not saved on this phone. Connect to see or change them.** No Save button. |
| 16 | Signal off. Save a toll. Side menu → Sign Out. | The sheet says the item stays on this phone. Sign out. Sign in as `testfleet-independent`: none of the first driver's work shows. Sign out, sign back in as `testfleet-driver`, signal on → the toll sends once. |
| 17 | Phone settings → Google backup (or "Back up now"). Then Claude checks the backup. | No Roam Driver TEST data in the backup. |
| 18 | Claude fills the phone until less than 25 MB is free (a big file over USB). Signal off. Save one toll, then try a second toll and a hand-over photo. | The first toll is kept. The second toll and the photo say **Phone storage for waiting photos is full. Connect to send, or free space in the phone settings.** and stay on their screen. The phone never says it is out of space for other apps. Claude deletes the big file → the second toll saves. Signal on → both tolls send once. |

**Result to report:** "N of 18 pass", plus the numbers that failed and what you saw.

## Trip recording (Dec 2026)

A Roam trip must record the whole drive with the screen locked or Maps in front. Same set-up as above. For a test copy other than slot a, start the relay with `TESTCOPY_SLOT=b`. For R1, install the app as it was before this change; for the rest, install the new one built with `--release-like`.

**Done over USB, 29 Dec 2026** (Redmi, Android 15, phone lying still, told it was on battery; `e2e/driverphone-trip.check.ts`, first part "drive", then "read" after unlocking):

| Check | Old app | New app |
|---|---|---|
| Google Maps in front, 4 min | 0 points | 8 points, longest gap 33 s |
| Screen locked, 5 min | 0 points | 10 points, longest gap 33 s |
| Closed from recent apps, 85 s | not run | kept recording, same trip came back |
| Updated from old to new mid-trip | – | notice first, recording only after Agree |
| Complete, Cancel | – | recorder and notification gone (R7 passes) |

The page itself got 44 locations in 40 s when open and 1 in 70 s behind Maps: that is the cause. A still phone saves about one point every 30 s. **Left:** R3–R6, R8, R9. The owner cannot do the drive, so R3–R4 are checked on the first real driver trips after release (read-only).

A real drive goes past the end of the USB cable, so for R3–R6 the phone has no link to the PC: finish the trip, then plug in and it sends.

| # | Do this | It passes when |
|---|---|---|
| R1 | **Old app:** start a trip, lock the screen for 10 minutes while moving, open the app, complete. | The gap shows (this proves the cause). |
| R2 | **New app:** Start trip. Read the notice, Agree, allow location "While using the app". | "Recording route" on the map and a "Trip in progress" notification. |
| R3 | Lock the screen and drive 15 minutes or more. Complete. | No gap over 1 minute. Km within about 5% of the car's odometer. No "About". |
| R4 | The same with Google Maps, then Waze, then Uber in front. | As R3. |
| R5 | During a trip, swipe the app away. Drive 5 minutes. Open it. | Same trip, same start time, the route has the 5 minutes. |
| R6 | During a trip, turn location off for 5 minutes, then on. Complete. | "Turn on location" shows, recording goes on after, and the fare sheet says "About … km". |
| R7 | Complete a trip. Then start one and cancel it. | The notification goes away both times. |
| R8 | Refuse notifications, start a trip, lock for 5 minutes. | The route is still whole. |
| R9 | Battery saver on, locked for 15 minutes. | As R3. |

## After

Claude removes the test build from the phone (only after you say so) and writes the result into `docs/driver-offline-plan.md` section 0.
