# Roam Driver: background location for the stores

What to paste when the version with trip recording is uploaded. Google's and Apple's pages were read on 29 Dec 2026; read the form's own wording again before pasting. Nothing here has been submitted.

## What the app does

- The driver taps **Start trip**. The first time, a notice explains the recording and asks **Agree** or **Not now**.
- Android: a service with an ongoing notification ("Trip in progress") records the route until the driver taps **Complete trip** or **Cancel trip**. It stops by itself after 12 hours.
- iPhone: recording goes on in the background with the blue location sign.
- The trip recorder works with "While using the app". It never asks for "Allow all the time".
- The Android app already asked for `ACCESS_BACKGROUND_LOCATION` before this change (for going online). It stays, so Google's background location form is needed too.

## Google Play

App content → **Foreground service permissions** (type: location)

| Question | Answer |
|---|---|
| Use | Navigation / ride tracking. If that choice is missing: user-initiated location sharing |
| What it does | Records the route and distance of a trip the driver started, while the screen is locked or a map app is in front. The driver starts it with Start trip, sees a notification the whole time, and ends it with Complete trip or Cancel trip. |
| If it is deferred or interrupted | Part of the route is lost. The trip's distance is then wrong, and that distance is used for the driver's fuel costs and pay. |
| Video | See the script below |

App content → **Location permissions** (background location). Google accepts one feature here.

> Roam Driver records the route and distance of a trip that the driver started, also when the screen is locked or another app is in front. Drivers use Google Maps or Waze during a trip, so the app is nearly always in the background. Without it the trip's distance is wrong.

**Video script (30 seconds or less, on a real phone, test account only)**

1. Open Roam Driver, tap Start a manual trip, then Start trip.
2. Show the notice "Record your trip route" long enough to read. Tap Agree.
3. Show Android's location question. Tap While using the app.
4. Show "Recording route" and the "Trip in progress" notification.
5. Open Google Maps, lock the screen, unlock it.
6. Go back to Roam Driver, show the route on the map, tap Complete trip. Show that the notification is gone.

**The notice in the app:** "Roam Driver collects location data to record the route and distance of your trips, even when the app is closed or not in use."

**Data safety:** Location → Precise location: collected, purpose App functionality, linked to the person. Not settled: whether the driver's fleet company seeing the route counts as "shared". Check Google's definition when filling it in.

## App Store

- Background mode "Location updates" is already on. The permission sentences in `Info.plist` now name route recording.
- App Privacy: Precise Location, App Functionality, linked to the user, not used for tracking.
- **Review notes:**

> Location in the background is used only during a trip that the driver starts. Sign in with the demo account, tap Start a manual trip, Start trip, Agree, and allow location. Lock the phone or open Maps: the blue location sign shows and the route keeps recording. Tap Complete trip to stop it. A video is attached.

## Before uploading

- [ ] Real phone checks in `docs/driver-offline-phone-checklist.md`, "Trip recording", all pass
- [ ] The iPhone code is built in Xcode (written on Windows, never compiled) and tried on an iPhone
- [ ] The server part (`fleet-core`: `/trips/road-km`) is live first
- [ ] Video recorded with the test account
- [ ] The live privacy page has its Roam Driver section (`/privacy#driver`). Until 30 Dec 2026 it had none

## Where the rules are

- Play foreground service form: https://support.google.com/googleplay/android-developer/answer/13392821
- Play background location form: https://support.google.com/googleplay/android-developer/answer/9799150
- Play notice wording: https://support.google.com/googleplay/android-developer/answer/10144311
- Play data safety: https://support.google.com/googleplay/android-developer/answer/10787469
- Apple guidelines 2.5.4, 5.1.1, 5.1.5: https://developer.apple.com/app-store/review/guidelines/
