# Dominion vault: sign-in and home

**Where we stopped (27 Dec 2026):** the moving design sample is made and waiting for the owner's yes. No app code has changed. Next: on a yes, claim a free test copy slot and build.

- Worktree `C:/Roam/goride-dominion-vault`, branch `dominion-vault`. One link: `http://127.0.0.1:3002/`.
- Sample: `docs/stitch/dominion-vault/sample/` (made-up numbers, signs in to nothing).
- The sample stands in for the Stitch drawing, because Stitch can't draw movement.

## Purpose
Roam staff open Dominion through a vault that feels secret and futuristic, and land on what is waiting for them. It works when sign-in takes no longer than today and the owner likes both screens.

## Theme concept
**The vault.** A sealed black titanium door with light leaking from its seams. Signing in draws the bolts, the blades open, and you travel through to home. Home is inside the vault: a core showing what is waiting, and one small vault door per kind of data.

- Look: near-black titanium (dark, the default) or white ceramic (light). Light runs violet, magenta, coral, gold: the colours of Dominion's newer pages.
- Main button: solid light on dark, solid dark on light. Red = refused. Grey = no signal.
- Fonts: Michroma for the name only; Plus Jakarta Sans and Inter as today.

## What exists today
| State | File | In the new design |
|---|---|---|
| Checking for a saved session ("Loading...") | `App.tsx` | Vault turning, then a short opening |
| Email and password | `AdminLoginPage.tsx` | Form in the middle of the door |
| Checking | same | Light runs round the seam, dial turns |
| Wrong password, attempts left, "Recently changed the owner account?" | same + `auth-client/adminLoginErrors.ts` | Door jolts and turns red; same words |
| Account without Dominion access (sent back) | `App.tsx` | Same as wrong password |
| Locked out, with countdown | `LockoutCountdown.tsx` | Dial counts down |
| Forgot password, sent, could not send | `AdminLoginPage.tsx` | Same form, plain words |
| New password from the emailed link: checking, form, too short, no match, saved, link expired | shared `PasswordRecoveryPage.tsx` | Same vault. Shared with other apps, so Dominion gets its own look through an option and the others stay as they are |
| Code step: loading, enter code, wrong code, could not start | `StaffMfaStep.tsx` | Half the bolts are drawn |
| First-time code setup: QR, key, copy, new QR | same | Same step, wider |
| No signal | not handled (shows a raw error) | New plain message; typed words are kept |
| Signing out | goes straight to sign-in | Door closes |
| Overview: loading, could not load, loaded | `AdminDashboard.tsx` | Home |
| Overview: one part failed, no data yet, not scored | same | Shown in that part only |
| Research notices | `ResearchNoticeBanners.tsx` | Amber button beside the title; bell on phones |
| Menu, search, theme, name, sign out | `AdminLayout.tsx` | Same items, new look |

Home is confirmed: `AdminPortal` opens page `dashboard`, which is `AdminDashboard` ("Overview").

## Must not change
Sign-in and lockout calls, the authenticator check, session handling, the no-access count, roles and page rules, routes and links, the six Overview reads, the test copy's automatic code, and field ids used by existing checks (`#email`, `#password`).

## Problems found, each with one fix
1. "Need access or SSO recovery?" only reloads the page → a short help panel.
2. "New Session" is always greyed out → removed.
3. "Sync System" only reloads the page's data → named "Refresh".
4. "KGN-DC-01" and "JMD READY" in the menu are not real → removed.
5. The search says "entities, engines, routes" but only finds menu pages → "Find a page". ⌘K shown but does nothing → make the shortcut work.
6. The sign-in footer shows another app's address → removed.
7. "Loaded" / "Not loaded" chips repeat the score → lit door with a score, or "Not scored yet".
8. Loading and error cards show made-up system words → new vault states on home only.
9. "Lost your authenticator": Dominion has no reset button. The help text must say only what the owner can really do. Settle the wording at build time.

## Motion rules
- Home loads underneath while the door opens. A tap or key skips the opening. Full opening 1.9 s; already signed in, about 1 s.
- Typing and sending never wait for the animation. The form shows before the 3D loads; if 3D can't run, a still door shows.
- Reduce motion: no movement at all, only a change of picture.
- The 3D stops when home opens and when the tab is hidden. Size about 180 KB, loaded only on sign-in.
- This is a named exception to design rule 18 (sign-in is rare, and the owner asked for bold movement). Add it to `design-overrides.md` when approved.

## Phones
Door on top, form as a bottom panel. Home fits one view: core, two waiting buttons, the doors; Changes and Apps open as sheets; light/dark moves into the menu.

## Effect on other pages
The menu and top bar are shared, so every Dominion page gets the new menu look. The pages themselves stay as they are.

## Scenarios
Written in full before testing: every row of the table above × phone, tablet and desktop × light and dark, plus skip the opening, reduce motion, no 3D, reload mid-step, Back, signed in on return, each role, long names, and zero waiting.

## Review with the ux-showpiece skill (27 Dec 2026)
The sample was checked against the skill's 12 rules. Everything below is fixed in the sample, and the real build must keep it.

| Found | Now |
|---|---|
| No 3D on the device: no sign-in form at all | Same form over a still picture of the door |
| 3D lost while open: blank | Still picture, form keeps what was typed |
| Opening froze for 0.2 s (first paint of Home) | An empty Home with no data is painted behind the door first; no slow frames |
| Drew non-stop, even untouched | Draws nothing after 20 s, wakes on a touch or key |
| Slow device stayed at 14 frames a second | Sharpness steps down, then a still picture with an instant opening |
| Only a tap skipped the opening | Any key too |
| Changing screen in the middle of the opening hid the form | The opening is cancelled cleanly |
| Lockout clock read aloud every second | Said once |
| Home rings turned for ever | Turn once on arrival, then still |
| Home boxes looked like any dashboard; coloured side bars | Each is a small vault door with its own metal dial |
| Bolts ran into the name; metal flat | Shorter bolts, turned-metal finish |

Not proved: a real phone. Must be done on the owner's phone before it goes live.
