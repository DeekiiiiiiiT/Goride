# Dominion vault: sign-in and home

**Where we stopped (27 Dec 2026):** the owner approved the sample ("Build it"). Built into the real Dominion on the local branch, nothing pushed. Next: the owner tries the link and a real phone, then says when it goes live.

- Worktree `C:/Roam/goride-dominion-vault`, branch `dominion-vault`. One link: `http://localhost:3002/` (test copy, fake data).
- Checks, 27 Dec 2026: 206 of 206 vault checks pass (every scenario below at each size it applies to). Dominion’s older checks pass too: pending, vehicles, places, parts, and the research notices on Home. Not possible here: the real reset email.
- Real phone, 27 Dec 2026 (23053RN02L, Mali-G52, Chrome): the opening plays every time at about 90 pictures a second (it was skipped, or ran at 18, before: the keyboard closing looked like a slow phone, and the tunnel was too heavy). Form and Unlock stay above the keyboard. Home fits with the browser bars showing. Left as is: about 0.7 s before the door closes after signing out, while the 3D is built.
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
9. "Lost your authenticator": Dominion has no reset button → "Tell the owner. It can’t be reset from this screen."

## Motion rules
- Home loads underneath while the door opens. A tap or key skips the opening. Full opening 1.9 s; already signed in, about 1 s.
- Typing and sending never wait for the animation. The form shows before the 3D loads; if 3D can't run, a still door shows.
- Reduce motion: no movement at all, only a change of picture.
- The 3D stops when home opens and when the tab is hidden. Size about 180 KB, loaded only on sign-in.
- This is a named exception to design rule 18 (sign-in is rare, and the owner asked for bold movement). Recorded in `docs/app-pack/design-overrides.md`.

## Phones
Door on top, form as a bottom panel. Home fits one view: core, two waiting buttons, the doors; Changes and Apps open as sheets; light/dark moves into the menu.

## Effect on other pages
The menu and top bar are shared, so every Dominion page gets the new menu look. The pages themselves stay as they are.

## Scenarios
All run on the test copy at phone 393×852, tablet 820×1180 and desktop 1440×900: `pnpm check:dominion-vault`. D = sign-in and H = Home use made-up answers, so every state can be shown; R = the real test-copy server and fake people. Every look check also covers cut-off text, button size and faint text.

- **D01** first look (light and dark)
- **D02** every message and help panel is readable (light and dark)
- **D03** empty and wrong boxes say what is missing, and send nothing
- **D04** show and hide the password
- **D05** wrong password: says so, keeps the email
- **D06** few tries left is said
- **D07** refused twice: tells you about access
- **D08** locked out: the clock runs, then the form comes back
- **D09** locked out with no time given
- **D10** the server is broken: plain words, no code
- **D11** no signal, and back again
- **D12** the connection drops while signing in
- **D13** slow sign-in: shows it is working and sends once
- **D14** forgot password: empty, sent, back
- **D15** reset email could not be sent
- **D16** code: short, wrong, then right opens Dominion
- **D17** code: the connection drops
- **D18** code step can't start: Try again works
- **D19** first time: scan, copy, new code, finish (light and dark)
- **D20** sign out from the code step
- **D21** an account with no Dominion access goes back to the door with the reason
- **D22** an old or used reset link
- **D23** a good reset link: too short, not the same, saved
- **D24** the opening never blocks: a key ends it at once
- **D25** the opening ends by itself
- **D26** reload shows no door; a new tab opens fast
- **D27** signing out closes the door; Back shows nothing
- **D28** signing out with no signal still closes
- **D29** less movement: no opening, still works
- **D30** no 3D on this device: the drawn door, and everything works
- **D31** the 3D file never arrives: nobody waits for it
- **D32** keyboard only
- **D33** phone keyboard up: the box and Unlock stay on screen
- **D34** a very long email stays inside
- **D35** a saved session with the code still missing asks for the code
- **D36** the 3D is lost while the form is open: what you typed stays
- **D37** turning the tablet or phone mid-opening
- **D38** first time: a new code that doesn’t come can be asked for again
- **D39** a computer without a graphics card, where the browser fakes one: the drawn door, and the 3D is never fetched
- **H01** a full Home (light and dark)
- **H02** nothing waiting
- **H03** very big numbers fit
- **H04** a count that didn't load is a dash, never a zero
- **H05** scores, changes or apps fail: only that part says so
- **H06** no signal: one message, Try again brings it back
- **H07** loading shows Home's shapes, no jump
- **H08** nothing scored, no changes, no apps yet
- **H09** the waiting ring and each of the five doors open the right page
- **H10** Places and Vehicles buttons
- **H11** all changes open in a panel and close
- **H12** apps last sync
- **H13** Refresh asks again and keeps the page
- **H14** an alert never pushes the page
- **H15** find a page
- **H16** the menu: opens, stays inside, Escape closes
- **H17** light and dark switch, and it stays
- **H18** read-only person and a long name
- **H19** other pages keep working inside the new frame
- **H20** turning a tablet sideways with the menu open (tablet only)
- **H21** a phone with the browser's own bars showing: all of Home still fits (phone only)
- **R01** wrong password, then right, code, Home, reload, sign out
- **R02** the owner signs in

Can't run on the test copy: a real reset email arriving, and a real phone.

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
