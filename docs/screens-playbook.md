# The Screens Playbook — from idea to live, at the highest level

How we design, build, test and ship screens in Roam. It is written so that any person, AI session or IDE (Claude Code, Cursor, DSH) can follow it step by step and get the same result. It is the long version of Step 4 of [how-we-build-playbook.md](how-we-build-playbook.md).

**Where this method comes from:** the Roam Driver "Cockpit" redesign (Dec 2026). It covered 9 sections and ~150 screens. Every section passed every check: 26/26, 42/42, 27/27, 39/39, 21/21, 34/34, 25/25, 18/18 and 15/15. When this guide says "like Cockpit", look at `apps/driver/src/components/cockpit/` and `docs/driver-redesign-progress.md`.

**How to use it:** do the phases in order. Each phase ends with a **Gate**: a list of things that must be true before the next phase starts. Never skip a gate. If a gate fails, fix it, then check the gate again.

---

## Contents
- [The team and who does what](#the-team-and-who-does-what)
- [The design rules](#the-design-rules-apply-to-every-screen)
- [Phase 0 — Set up your own copy](#phase-0--set-up-your-own-copy)
- [Phase 1 — Map everything that exists](#phase-1--map-everything-that-exists)
- [Phase 2 — Pick the theme](#phase-2--pick-the-theme)
- [Phase 3 — Write the design prompts](#phase-3--write-the-design-prompts)
- [Phase 4 — The owner draws the screens](#phase-4--the-owner-draws-the-screens)
- [Phase 5 — Check the drawings and write the build checklist](#phase-5--check-the-drawings-and-write-the-build-checklist)
- [Phase 6 — Build the shared kit first](#phase-6--build-the-shared-kit-first)
- [Phase 7 — Build one section at a time](#phase-7--build-one-section-at-a-time)
- [Phase 8 — Write the scenario list and run it](#phase-8--write-the-scenario-list-and-run-it)
  - [8.5 The side-by-side check (app vs Stitch)](#85-the-side-by-side-check-app-vs-stitch)
  - [8.6 The real-phone check](#86-the-real-phone-check)
- [Phase 9 — Whole-app review and leftovers sweep](#phase-9--whole-app-review-and-leftovers-sweep)
- [Phase 10 — Go live](#phase-10--go-live)
- [Phase 11 — Close out](#phase-11--close-out)
- [Playwright recipes](#playwright-recipes)
- [Traps we have already fallen into](#traps-we-have-already-fallen-into)
- [Copy-paste prompts](#copy-paste-prompts)

---

## The team and who does what

| Who | Does | Never does |
|---|---|---|
| **Owner** | Says what the screens are for, picks the theme, draws the screens in Google Stitch, says "save / put it live", releases phone builds. | Clicks through screens to test them. That is the AI's job, and it costs credit. |
| **Claude (planner + screen builder)** | Maps the app, writes Stitch prompts, checks the drawings, builds every screen, writes and runs every Playwright check, reviews, puts it live. | Builds something and also lets the same work go unchecked. |
| **DSH / Cursor (helpers)** | Server routes, database work, plain logic and its tests, and first drafts of Stitch prompts. | Screen porting. Screens are Claude's job. |
| **The owner's skills** (`C:/Users/deeki/.dsh/skills/`) | Expert checklists. Before screen work, read **ui-designer, ux-layout, ux-navigation, ux-forms, frontend-engineer**. Before testing, read **qa-tester** plus the qa-* skills the change touches (qa-e2e, qa-cross-device, qa-resilience, qa-audits). | — |

---

## The design rules (apply to every screen)

These are the owner's rules. Stitch drawings get fixed in code to follow them. **The rules win over anything Stitch invents.**

1. **Little text.** No explaining sentences under titles. If an explanation is really needed, it goes behind a small **(i)** button (`InfoTip`).
2. **One theme per app or section.** It is a concept that every screen follows. Examples: Cockpit, where the Driver app is a car dashboard (gauges, glovebox, route map), and Dominion Manuals, which is a library of books. The owner picks it. If you can't think of one, ask.
3. **Futuristic and modern**, never plain, old or "average". In prompts, use modern words: generous spacing, rounded 12–16px cards, soft shadows, large clear type, glass, light lines. **Never** use the words manual, logbook, utilitarian, technical, telemetry, spreadsheet or brutalist. Stitch turns those into ugly design systems.
4. **Seamless.** Add what's missing, remove duplicates, make it feel easy. That is the point of a redesign.
5. **Phone screens are made for the phone.** Use bottom sheets, cards instead of tables, one main button with the rest behind **⋯**, search plus a filter sheet, a **Select** mode for bulk actions, full-screen form steps with a sticky bottom button, and a bottom tab bar. **Desktop gets its own layout** (`md:` and up). Never squeeze desktop onto a phone or stretch phone onto desktop. Nothing is dropped, only moved behind a tap.
6. **Money is always J$.** Never print a bare `$`, including text built in code. (Watch out: in JavaScript's `.replace()`, `$$` turns into `$`.)
7. **Buttons:**
   - every action is a visible button; nothing looks like a link;
   - touch targets are at least **48px** on phone (44px is the absolute minimum anywhere);
   - **one clear primary button** per screen;
   - secondary buttons have a visible border;
   - danger actions (Cancel, Remove, Delete, Decline, Undo) get a red outline and red text, and the final confirm is solid red;
   - links are only for outside websites.
8. **No browser pop-ups.** No `window.confirm`, `alert` or `prompt`. Always use the app's own confirm sheet (`CockpitConfirm` in Driver, the app's own `alert-dialog` in Fleet and Dominion).
9. **No people** in any design: no faces, hands or drivers. **No pictures from Stitch at all.** Every picture spot is a plain grey rounded box with an icon. Also no logos of other companies and no other countries: Jamaica only, J$ only.
10. **Plain words for normal users.** No part numbers, codes, internal IDs, trust labels or database talk. Don't write "Roam has no record of…". People know make, model and year, not chassis codes.
11. **Drivers never type numbers that a photo can give** (fuel, toll and receipt amounts). They take a photo, and the server or Fleet reads it.
12. **Drivers never delete logs.** There is no Remove, Delete or Clear on anything a driver logged.
13. **Every screen has every state:** loading, empty, couldn't load (with Try again), no match (with Clear filters), offline (saved copy plus "Last updated…"), and an error on save. These come from ONE shared set, not a new design per page.
14. **Light and dark both work.** Check contrast in both.
15. **Keep every behaviour.** A redesign changes the look only. All hooks, data connections, routes, permissions, offline saves and **test ids** stay. Anything removed is listed (see Phase 7, step 7).

---

## Phase 0 — Set up your own copy

Every session works in its own copy. Several sessions run at once, and one must never break another.

1. **Decide the base.**
   - A redesign starts from the latest `main`, unless the owner decides **up front** that it goes live together with other unfinished work.
   - Lesson (19 Dec): Cockpit was built on top of the unfinished offline work, so it could not go live on its own.
2. **Make the copy:**
   ```
   git fetch origin
   git worktree add -b <job> C:/Roam/goride-<job> origin/main
   ```
   Copy into it any `.env.local`, `.env.testcopy` and phone build files the app needs from the main folder.
3. **One session = one copy = one branch = one port.**
   - Every follow-up in the same session goes into the same copy.
   - Never edit, commit or switch branches in `C:/Roam/Goride`.
4. **Start your own preview on one free port** (3002, 3003 or 3004 first, because they are on the sign-in allow list).
   - Build: `npx vite build --mode testcopy --outDir build-testcopy --emptyOutDir`.
   - Serve: `npx vite preview --mode testcopy --outDir build-testcopy --host 127.0.0.1 --port <port> --strictPort`.
   - Give the owner the full link. After each change, rebuild only; the preview keeps serving.
5. **Check for clashes.** If another session works on the same screens, tables or server functions, say so before starting.
6. **Never use `git stash`, `git checkout -- .` or `git reset --hard`.** They have rewritten line endings on dozens of files.

**Gate 0:** your own copy exists on its own branch, the preview link works, and the owner has the link.

---

## Phase 1 — Map everything that exists

You can't redesign what you haven't counted. "A section" means the **whole** section: every tab, sub-page, sheet, pop-up, form step and state.

1. **Read the code**, not your memory. For each section, list:
   - every screen and route (look at the page switch, the tab arrays, the router);
   - every sheet, dialog and pop-up it can open;
   - every button and field, and what it does;
   - every state: loading, empty, error, offline, no-permission, and each role (fleet driver vs independent driver, owner vs manager).
2. **Group them into sections** the owner understands (Cockpit had 9: Home, Trips, Earnings, Expenses, My Vehicle, Car kit, Profile, Tolls, Settings).
3. **Write a UX findings list** (`docs/<job>-ux-findings.md`) covering what's confusing, duplicated, dead, missing or too wordy. Give each finding one chosen fix, not options.
4. **Save the map** in `docs/<job>-progress.md`, together with a **"Where we stopped"** section at the top that you keep current. After a context reset, re-read this file, never your own summary.

**Gate 1:** every screen, sheet and state is listed with its code file, and the owner has the findings.

---

## Phase 2 — Pick the theme

1. Suggest 2–3 theme ideas that fit what the app is **for**. For Driver, the phone sits in a car, which gave Cockpit.
2. For each idea, say in one line what Home, lists, money and forms become. In Cockpit: Home became an instrument cluster with earnings as gauges; expenses became fuel and toll gauges; the car kit became a glovebox; trips became a route map; the look became dark glass with emerald light lines.
3. **The owner picks.** Keep the app's brand colours (Driver stays emerald).
4. Write the theme into the progress doc. Every prompt and every screen follows it.

**Gate 2:** the owner has picked a theme, and it is written down.

---

## Phase 3 — Write the design prompts

Prompts go in `docs/stitch/<job>-<section>-<device>-prompt.txt`.

1. **One file per app**, and per device type:
   - `-web-` = desktop 1440 (tablets use the desktop layout, adjusted in code; no tablet drawings);
   - `-phone-` = phone 390;
   - Roam Driver is phone only.
2. **File layout** (the owner pastes it into Stitch in pieces):
   - Title, then a short "HOW TO USE THIS FILE".
   - `==== FIRST PASTE ====`, which holds:
     - an intro paragraph ending with "tall enough, no inner scrolling. Draw only the screens asked for in this message.";
     - **BRAND IDENTITY**: exact light and dark hex colours, the look of cards, rows, chips, sheets and buttons, and real Jamaican sample data in J$;
     - **DESIGN PRINCIPLES**: short, and only rules that change the drawing;
     - SCREEN 1 and SCREEN 2;
     - END OF FIRST PASTE.
   - SCREEN 3…N: **each one stands alone.**
     - Start with "Same Roam <App> app frame, colours, cards and style as the earlier screens in this project."
     - Spell out every text, amount, chip and button.
     - Never write "same as Screen 3" or "opens Screen 8".
   - `==== FOR CLAUDE — DO NOT PASTE ====`: interactions, page-specific state wording, and the screen → code-area table.
3. **Screen budget:**
   - draw each page's loaded screen, each sheet or pop-up, and each form step;
   - draw **one shared set per app** of loading, empty, couldn't load, no match and offline;
   - don't draw each page 4–6 times for its states;
   - before handing a prompt over, count the screens. If one feature passes ~60 screens per device, or a whole app passes ~400, tell the owner the count and a trimmed option first.
4. **Plain numbering:** SCREEN 1, 2, 3… No "2B". One view per screen.
5. **Put the design rules in the prompt:** little text, modern words, no people, no pictures (grey boxes), J$, buttons not links.
6. **Check sample data:** the weekdays must match the dates, places must be in Jamaica, and money must be in J$.

**Gate 3:** every screen from Phase 1 has a SCREEN block (or is covered by the shared state set), the count is written at the top, and the owner has the files.

---

## Phase 4 — The owner draws the screens

1. The owner pastes FIRST PASTE, then **3 screens at a time** (Stitch skips screens in bigger batches).
2. After each batch, count the drawings against the SCREEN numbers and redraw any that are missing.
3. Export each section. The owner saves it in Downloads and tells you the folder.

**Gate 4:** the number of exported folders equals the number of SCREEN blocks, and each folder has `code.html` + `screen.png`.

---

## Phase 5 — Check the drawings and write the build checklist

1. **Make the checklist from the export folders**, not from memory: list the folders, then write `docs/<job>-build-checklist.md`. It has one row per folder, giving the folder, the code file(s) it changes, and its status (**To build → Built → Checked**).
2. **Check every drawing against the design rules.** List each slip, with a code fix for it ("Fix in code, no redraw"). On Cockpit these were:
   - bare `$`;
   - foreign places in blurred backgrounds;
   - gauge arcs cutting through numbers;
   - text actions that looked like links;
   - the wrong font;
   - a missing filter option;
   - two buttons doing the same thing;
   - the wrong tab lit.
3. **Write a Keep / Drop / Add list** for each screen:
   - **Keep:** whatever matches real data and features.
   - **Drop:** whatever Stitch invented (fake numbers, scores, IDs, extra buttons, fake settings in blurred backgrounds).
   - **Add:** whatever the app needs but the drawing left out, built in the same style.
4. **Ask for a redraw only when the layout itself is wrong.** Wrong content gets fixed through Keep / Drop / Add.
5. **List any screens the owner still needs to make.** Never invent a design for a screen that has no drawing.

**Gate 5:** every folder has a checklist row, every slip has a fix, and nothing is missing.

---

## Phase 6 — Build the shared kit first

Build this before any page. It is why all 9 Cockpit sections feel like one app.

| Part | What it is | Cockpit file |
|---|---|---|
| Theme CSS | Colour variables (light + dark) plus shared classes: glass card, text, muted, accent, gold, buttons, chips | `apps/driver/src/styles/cockpit.css` (`--ck-*`, `.ck-*`) |
| Sheet | Bottom sheet for phone, with layers and an optional "can't swipe away" setting | `cockpit/CockpitSheet.tsx` |
| Confirm | In-app confirm sheet, with a danger style | `cockpit/CockpitConfirm.tsx` |
| States | Shared loading / empty / couldn't load / no match / offline | `cockpit/CockpitState.tsx` |
| Info tip | The (i) button that replaces explaining text | `cockpit/InfoTip.tsx` |
| Money | One J$ formatter used everywhere | `cockpit/money.ts` (`jmd`) |
| Gauges | Theme-specific pieces | `cockpit/ArcGauge.tsx` |
| Toasts | App-wide messages restyled to the theme | `App.tsx` + `cockpit.css` (`.ck-toaster`) |

Rules:
- Pages use the kit. **Don't** make a one-off copy of a sheet or button inside a page.
- **Banned shortcut:** a "skin" class laid over the old screens is not a redesign. Rebuild each screen from its drawing.

**Gate 6:** the kit is built, it works in light and dark, and one test page shows every part.

---

## Phase 7 — Build one section at a time

For each section, in order:

1. **Read the current code** for every screen in the section, including its hooks, data, routes, offline saves and test ids.
2. **Read the drawing** (`code.html` + `screen.png`) and the screen's Keep / Drop / Add list.
3. **Rebuild the look** from the drawing using the shared kit, and **keep all behaviour.**
   - Wire it to real data only; never leave sample values in.
   - On phone, use phone parts (rule 5). Check desktop and tablet keep their own layout.
4. **Apply every design rule.** Run a quick scan of each changed file:
   - text-only or underlined buttons;
   - bare `$`;
   - helper sentences that should be (i) tips;
   - touch targets under 48px;
   - `window.confirm` or `alert`.
5. **Fill in every state** (loading, empty, error, offline, saving, saved) from the shared kit.
6. **Delete the old design completely.** Leave no "(legacy)" item, no fallback page and no switch back. Remove files that nothing uses any more, and find dead code with `npx tsc --noEmit --noUnusedLocals -p .`.
7. **Write the "removed / improved" list** for the section, in plain words:
   - what was duplicate or dead and is gone;
   - what was improved;
   - anything you would remove that changes behaviour. **Ask the owner first** for these.
8. **Build and type-check.**
   - `npx vite build --mode testcopy …` must pass.
   - Type errors must not go up. Write down the "before" count first; Driver had 422 old ones.
9. Mark the checklist rows **Built**.
10. Go to Phase 8 for this section. Mark the rows **Checked** only after Gate 8 passes.

**Gate 7:** every row in the section is Built, the build passes, the removed/improved list is written, and no old screen can be reached.

---

## Phase 8 — Write the scenario list and run it

"Done" means **every scenario passes on the test copy**, not "it looks right".

### 8.1 Write the full scenario list first
Write it in the progress doc, numbered, **before** testing. For each section, cover:
- **Every path:** each button, link, tab, sheet and form step, both forward and back.
- **Every state:** loading, empty, couldn't load (and Try again working), no match (and Clear filters), offline (a saved copy shown with "Last updated"), and no saved copy.
- **Every error:** a save that fails, a wrong input, the server saying no, and an expired sign-in.
- **Every role:** fleet driver vs independent driver, owner vs manager, and a company with no data.
- **Coming back:** sign out and back in, close and reopen the app, already signed in, and the app killed mid-form.
- **Looks:** the phone at 393×852 (iPhone 16), the tablet at 820×1180 (iPad Air) and desktop at 1440×900, in both light and dark.
- **Rules:** no bare `$`, no link-looking buttons, and every touch target at least 48px.

### 8.2 Run it with Playwright, on the test copy only
- **Test copy only, never live data, never the Play reviewer account.**
  - Links: Dominion 5180, Fleet 5181, Driver 5182, Plug 5183, or your own preview port pointed at the test copy.
  - Logins are the `@local.test` accounts. Passwords live only in `%USERPROFILE%\.roam-testcopy\logins.json`. Read them from there; never copy them into code, chat or reports.
- **The test copy is shared.**
  - Never reset, rebuild or restart it while another session may be using it.
  - Before a run, check that no other session is running Playwright on it.
  - If the test copy is broken, stop and say so.
- **Never write to the shared test copy from a screen check.** Use one of these instead:
  - fake the save with `page.route` (answer the request in the test);
  - save with no signal in a throw-away browser, so it never sends;
  - only trigger checks that stay inside the app (for example, a validation toast).

  This is allowed **for screen checks only.** For money, data and sign-in proof, the main playbook's Step 6 rule ("nothing faked") still applies.
- **Look at every screen.** Take a screenshot at each step and judge it as a brand-new user would. Text checks alone miss ugly or confusing screens.
- **Write the checks once, so the owner can rerun them for free.** Every section gets two scripts in `package.json`:
  - `pnpm check:<section>`: every scenario, at phone 393 and desktop 1440, nothing saved (see 8.2–8.3);
  - `pnpm check:<section>:side-by-side`: the app next to the Stitch drawing (see 8.5).

  The owner never hand-clicks. Hand checks in a browser cost credit; scripts are free to rerun.
- **Build in an automatic look check.** Every scenario calls `expectGoodLook(page, …)` (`e2e/fleetMaintenanceCheckHelpers.ts`, `lookProblems`). It fails the step when it finds:
  - a page wider than the screen;
  - a button or icon button under 44px;
  - a black button;
  - ALL-CAPS labels or typewriter (mono) text;
  - error text on screen.

  Add theme rules to it, such as a bare `$` or underlined buttons. These are the mistakes a human misses after the 50th screen.

### 8.3 Fix and re-run
- Fix each failure, then re-run that scenario.
- **A red test is never "just an old test".** Read why it fails. Either the app is broken (fix the app), or the screen changed on purpose (update the test in the same round).
- If you rename, move, add or remove a button, update its test in the same piece of work.

### 8.4 Report
- Report **"N of M scenarios pass"** per section.
- List each scenario that can't run, with its reason. Example: "#35–36 independent driver: no Expenses menu by design."
- **Delete all screenshots and the `test-results` folder.** Never commit images.

### 8.5 The side-by-side check (app vs Stitch)
This proves the build matches the drawing. Scenarios prove it **works**; the side-by-side proves it **looks right**. You need both.

1. **Write the script** `e2e/<app>-<section>-side-by-side.spec.ts`, using the shared page builder `e2e/fleetSideBySidePage.ts` (`registerSideBySide`).
   - Point it at the Stitch export folders in Downloads. `STITCH_PHONE_DIR` / `STITCH_WEB_DIRS` override them.
   - List one **shot** per drawn screen. Each shot has a key, a plain title, the Stitch folder name for phone and/or desktop, and a `go` step that opens that exact screen. The `go` step may open a tab, a filter sheet, Select mode or a pop-up, but it never saves anything.
2. **What it makes:** `playwright-report/<section>-side-by-side/index.html`. It is one page showing, for every screen:
   - a copy button with a short code (e.g. `V05-P` = screen 5, phone; `-D` = desktop);
   - **left:** the app on the test copy, with whole pop-ups shot in full (`shootWholeDialog`, so scrolling boxes are opened out);
   - **right:** the Stitch `screen.png`;
   - the automatic look-check result (pass, or the list of problems);
   - "Could not open on the test copy: …" when a screen can't be reached.

   At the bottom, it lists every Stitch drawing that no shot covers, so a missed screen can't hide.
3. **Claude looks first.** Open the page and go through every pair, comparing:
   - layout and section order;
   - colours and theme;
   - button styles and sizes;
   - wording, including missing or extra text;
   - icons;
   - empty space and alignment.

   Data differs on purpose (test data vs Stitch's sample data), so don't compare the numbers.
4. **Fix every difference** that isn't an agreed Keep / Drop / Add or design-rule fix. Re-run, and repeat until every pair matches.
5. **Then the owner looks.** The owner opens the same page. When something is wrong, they press its code button, paste the code to Claude and say what's wrong (e.g. "V05-P: button should be full width"). Fix it, re-run, and send the page again.
6. **Uncovered drawings:** every Stitch screen in the "not shown" list gets either a shot or a written reason (e.g. "needs a live ride; checked with a faked ride feed").

### 8.6 The real-phone check
Some things only a real phone can prove. A browser at phone size can't:
- use the **real camera**;
- show **Android closing the app** in the background;
- **restart the phone**;
- go into **airplane mode**;
- get **real GPS**;
- **fill up storage**;
- show the **keyboard covering a field**;
- handle **app links back from sign-in**;
- show **native pop-ups** (permissions, Android backup);
- show how it feels in the hand (scrolling, sheet swipes, safe areas around the notch).

Do this check for any screen or feature that touches one of those, and before any phone-store release.

1. **Write the checklist file** (`docs/<job>-phone-checklist.md`, like `docs/driver-offline-phone-checklist.md`), with numbered rows: **"Do this"** → **"It passes when"**. Use one short line each, with the exact button names. Only include what the browser checks couldn't prove; everything else stays in Playwright.
2. **Test build, never the real app.** Build **Roam Driver TEST** with `node scripts/driver-phone-build.mjs`. It has its own app id (`co.roamenterprise.driver.testcopy`) and sits beside the real app without touching it. It only talks to the test copy, through `scripts/driver-phone-relay.mjs` (port 54398). Sign in with the test driver login from `logins.json`; the owner types it on the phone.
3. **The owner's part** (one-time setup):
   - plug the phone in by USB;
   - turn on Developer options (tap "Build number" 7 times), then USB debugging;
   - tap Allow.

   Claude does everything else: starts the test copy and the relay, then installs with `node scripts/driver-phone-build.mjs --install`. That command also re-links USB after a phone restart.
4. **"Signal off" means two switches.** Airplane mode doesn't cut the USB link, so for every "signal off" step the owner turns airplane mode on **and** Claude turns the relay off (`curl "http://127.0.0.1:54398/__ctl?signal=off"`). Reverse both for "signal on". `?loseReplies=N` fakes lost replies.
5. **Go one step at a time.** Claude gives one row, and the owner says pass or fail (with a phone screenshot if anything looks wrong). Claude watches the result on the PC: what arrived in Fleet at 5181, and whether anything arrived twice.
6. **Fix and re-test.** Each failure gets fixed in code **plus a Playwright check** where the browser can imitate it. Then re-test that row on the phone.
7. **Report** "N of M phone checks pass", and give the reason for any row that couldn't be done. Example: "phone nearly full: filling storage over USB is impractical; the simulated full phone passes in Playwright."
8. **Afterwards:** the test build stays on the phone for next time. Never bundle a store release from the test build; `build-android-aab.mjs` refuses while test-copy files are in the Android project.

**Gate 8:** every scenario passes, or is listed with a reason; the side-by-side page matches for every drawn screen (Claude's look done, the owner's codes fixed); the real-phone checklist passes where the work touches phone-only things; the screenshots were looked at; the images are deleted; and the checklist rows are marked Checked.

---

## Phase 9 — Whole-app review and leftovers sweep

Do this once every section is Checked.

1. **Commit** the work on your branch (a clear message ending with the attribution line).
2. **Code review:** run `/code-review` at high level over the whole branch.
   - Fix every real finding.
   - Re-run the scenarios each fix touches.
   - Report each finding as fixed, skipped (with the reason) or not needed.
3. **Leftovers sweep:**
   - Find screens, components and hooks that nothing can reach any more, and delete them.
   - Restyle any shared piece still in the old look (toasts, small panels).
   - Remove old code paths the redesign replaced (Cockpit removed ~1,700 lines of old typed-fuel screens).
4. **Review the sweep** (`/code-review` again), then re-run the affected sections' scenarios.
5. Update the progress doc ("Where we stopped").

**Gate 9:** both reviews are done and their findings are fixed, the sweep is done, everything touched has been re-checked, and the work is committed.

---

## Phase 10 — Go live

Only when the owner says **"put it live"** (or "push"). Never ask "shall I put it live?" after each change.

1. **Check what's on your branch** that isn't on main: `git diff --name-only origin/main...HEAD`.
   - If it includes work from another job (database changes, server code, other apps), **stop and tell the owner.** It must go live together with that work, or wait for it.
2. **Bring in the latest main** with `git merge origin/main`.
   - Fix clashes by hand.
   - Keep the other session's change and re-apply yours on top.
3. **Database changes go live first.** Run each migration on production before the code that needs it.
   - The SQL that gets pasted ends with its logbook line (`INSERT INTO supabase_migrations.schema_migrations … ON CONFLICT DO NOTHING`).
   - **Never** put that line in the committed file.
4. **Check the other copies.** Run `git worktree list` and look for work that is deployed but not on main.
   - Every merge redeploys **all** edge functions from main, so anything deployed but missing from main would be undone.
5. **Run the push checks:** `node scripts/check-before-push.mjs --all`.
   - If the recon tests fail on CRLF, convert the `supabase/functions` files to LF first.
6. **Push** the branch, open a PR, and **wait for CI to go green yourself.** Don't trust auto-merge. Then merge.
7. **Update the main folder:** `git -C C:/Roam/Goride pull --ff-only`.
   - If it refuses, change nothing and tell the owner why.
8. **Check live:**
   - edge deploys show "Deployed Functions";
   - the apps load;
   - there are no new Sentry errors.
9. **Phone apps** only change after a store build. First, run the real-phone check (8.6) on the test build. Give the owner the exact commands:
   - Driver Android: `pnpm cap:driver:release`, then `pnpm cap:driver:aab`, run from `C:/Roam/Goride`.
   - Check Play's last version code first.
   - Keep the R8 keep rules in `proguard-rules.pro`.
   - Never type key passwords.

**Gate 10:** merged, CI green, main folder pulled, live checked, and phone build commands given.

---

## Phase 11 — Close out

1. Stop every preview and test server you started (by its own task id). Check the port is free.
2. Update the progress doc (what's live, what's left) and memory, so the next session starts smarter.
3. **Ask the owner before deleting** the copy and the branch, naming each: "Delete `C:/Roam/goride-<job>` and branch `<job>`?" Only after a clear yes, remove them, then say in one line what was removed.

---

## Playwright recipes

- **Config:** each check gets its own `playwright.<name>.config.ts`, with `testMatch` limited to its spec files. The shared projects use fixed lists.
- **Run it from PowerShell or bash on the C: drive:**
  ```
  node C:\Roam\Goride\node_modules\@playwright\test\cli.js test -c playwright.<name>.config.ts <spec> -g "<pattern>" --reporter=line
  ```
  `npx` sometimes fails with "did not expect test() to be called here".
- **Point it at your own preview** with an environment variable, for example:
  ```
  DRIVER_OFFLINE_DRIVER_URL=http://127.0.0.1:3002
  FLEET_URL=http://127.0.0.1:5181
  ```
- **Sign in** by reading `logins.json` in the test, on localhost only. Fleet sign-in stays on `/login` after success, so wait for the password box to go away.
- **Phone size:** `viewport: { width: 393, height: 852 }`, `isMobile: true`, `hasTouch: true`. Also run 820×1180 and 1440×900.
- **Fake a save:**
  ```
  page.route('**/path', r => r.fulfill({ status: 200, body: '{}' }))
  ```
  Fake `/auth/v1/logout` too in sign-out tests, because sign-out is global and would sign out other sessions.
- **No signal:** `context.setOffline(true)`. Use this to test saved copies and offline saves without writing anything.
- **Sheets** made with vaul are portals: find them by role or name, not inside the page.
- **Things the test copy doesn't have** (a live ride feed, a delegated ride, a feature flag) get faked with `page.route`. For a flag, use a temporary flag-on build.
- **Screenshots** go to the scratchpad or `test-results/`. Delete them afterwards.

---

## Traps we have already fallen into

| Trap | Rule now |
|---|---|
| "Build done" said from memory after a context reset | Re-read the checklist file, never the summary. |
| A skin over old screens called a redesign | Rebuild each screen from its drawing. |
| A text-match script passed while the screens looked nothing like Stitch | Only screenshots side by side, plus click-through scenarios, count as proof. |
| Phone screens were a squeezed desktop | Phone parts: sheets, cards, ⋯, Select mode, sticky buttons. |
| A "section" done as one tab | A section = every tab, sheet and state inside it. |
| Stitch invented facts, people, logos, foreign places | Keep / Drop / Add; no people; grey picture boxes; Jamaica and J$ only. |
| Wordy prompts made wordy, plain screens | Little text, modern words, (i) tips. |
| ~3,000 screens drawn (every state × every device) | One shared state set per app; count before handing over. |
| `$$` in `.replace()` printed `$` | Use split/join for literal text. |
| A redesign built on unfinished work couldn't go live alone | Start from main unless the owner decides otherwise up front. |
| A test run wrote into the shared test copy | Fake saves, or save offline. |
| Airplane mode didn't cut the signal on a USB-linked phone | "Signal off" = airplane mode **and** relay off. |
| Browser checks passed, but the phone crashed on open (R8 shrinking, Driver build 33) | Real-phone check before every store release. |
| Scenarios passed, but screens looked nothing like Stitch | Side-by-side page for every drawn screen, looked at by Claude, then the owner. |
| A merge undid deployed edge work that wasn't on main | Check every copy before merging. |

---

## Copy-paste prompts

- **Start a redesign:** *"Redesign [app/section]. Follow docs/screens-playbook.md from Phase 0. Map every screen, sheet and state first, then suggest 2–3 themes."*
- **Write the prompts:** *"Theme is [X]. Write the Stitch prompts for [section], following Phase 3 of the screens playbook. Tell me the screen count."*
- **Drawings done:** *"Stitch export for [section] is at [folder]. Do Phase 5: check every drawing, write the checklist and the Keep / Drop / Add lists."*
- **Build a section:** *"Build section [N] following Phases 7 and 8. Report N of M scenarios pass and what you removed or improved."*
- **Finish:** *"All sections are checked. Do Phase 9 (review and leftovers), then tell me what's left before going live."*
- **Side-by-side:** *"Write the side-by-side check for [section] (8.5), look at every pair yourself, fix the differences, then give me the page."*
- **Real phone:** *"Write the real-phone checklist for [feature] (8.6), get the test build on my phone, then take me through it one step at a time."*
- **Go live:** *"Put it live. Follow Phase 10 and tell me each step as done or not done."*
- **Where are we:** *"Read the progress doc's 'Where we stopped' and the checklist, then tell me where we are."*
