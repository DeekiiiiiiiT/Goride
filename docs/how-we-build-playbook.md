# The Vibe Coder's Playbook

How to build real, working software with AI, even if you don't write code yourself.

## The team
- **You (the owner):** decide what gets built and why, design the screens, run the steps the AI can't, check the results, and say yes or no.
- **The planner AI** (e.g. Claude): reads your code and data, writes the plan, checks every result, writes prompts for the builder.
- **The builder AI** (e.g. Cursor or DSH): writes the data and server code from the planner's prompts. **Screens are built by the planner (Claude)**, never the builder.
- **A design tool** (e.g. Google Stitch): turns a written description into screen designs.

The planner and the builder are kept separate on purpose. One builds; the other checks. Never let the same AI build something and also grade it.

---

## Before you start — every session works in its own copy
You often have several AI sessions running at once. If they all change the same folder (`C:/Roam/Goride`), one session's half-finished work ends up in another session's tests, commits or live release, and a branch switch in one session changes the files under all the others.

- **Its own copy, from the start.** Before an AI session changes any file, it makes its own copy of the project (a git worktree) next to the main folder, named after the job, e.g. `C:/Roam/goride-upload-inputs`, on a new branch made from the latest `main`. Every edit, test and commit for that job happens there. You never have to ask for this.
- **One session, one copy, one link.** Everything you ask for in the same session (the first fix and every fix after it) goes into that same copy and branch, and shows on that same link. The AI never makes a second copy or a second link inside one session. Only a separate session gets its own copy.
- **The main folder is left alone.** No session edits files in `C:/Roam/Goride`, switches its branch or commits from it.
- **Looking is fine anywhere.** Audits, questions and reading code don't change files, so they can use the main folder.
- **Sessions only meet when they touch the same thing.** If two jobs change the same files or the same area (the same screen, database table or server function), the AI says so before starting, and one waits for the other. Otherwise they never affect each other.
- **Start your own app and give the owner the link.** You test every change before it goes live. So the AI runs its copy's app itself on its own address (`localhost:3002`, `3003` or `3004` first; `localhost:3000` stays your main folder) and gives you the link: one link for the whole session, rebuilt after each change. You sign in once. You never have to push something live just to try it.

---

## Step 1 — Say what it's for, in one sentence
Describe the job a real person gets done, not the technology.
- Good: "A shop owner adds a new product in under 2 minutes."
- Bad: "Build a product import system."

If you can't say it in one sentence, it isn't ready to build.

## Step 2 — Look before you plan
Have the planner read the existing code **and the real data** before suggesting anything. Most surprises hide in the data: missing links, empty tables, messy spreadsheets.

> *"Before planning, read the code and the live data for [feature]. Tell me what exists, what's missing and what's broken. Don't change anything."*

## Step 3 — Write the blueprint (one plan file)
One file per feature. It always has four sections, built in this order:
1. **Data:** the tables, the rules the data must follow, and automatic checks that fail if a rule is broken.
2. **Server:** the actions the app can perform, and a test for each.
3. **Screens:** every screen and **every button**, and what each one must do.
4. **Tests:** how you'll prove the whole thing works.

The plan file also holds two lists:
- **Problems found:** numbered, each with **one chosen fix**. No "options" and no "decide later".
- **Done-tests, written before building:** real-world checks in plain words, like "Add a product → it appears in the shop within a minute."

Then go back and forth with the planner until it can't find a single gap. That back-and-forth is what makes a good blueprint, so don't rush it.

The review happens in two rounds. **Round 1** settles what each screen must show. Then the screens are designed (Step 4). **Round 2** checks the plan against the screens and adds the Keep / Drop / Add lists. The plan closes only after round 2.

## Step 4 — Design the screens
Start this after review round 1, not after the plan is closed. Seeing the screens often shows gaps the plan missed, and round 2 catches them before any building starts.

**The full method, from first look to live, is in [screens-playbook.md](screens-playbook.md).** It covers the design rules, the theme, the Stitch prompts, the build checklist, the shared kit, section-by-section building, the Playwright scenario checks, the reviews and going live. Follow it for any new screen or redesign. The short version:

1. **Pick a theme first.** One idea per app or section (e.g. Cockpit: the Driver app is a car dashboard). The owner picks it; everything after follows it.
2. **The planner writes the design prompts** from the blueprint: one file per app, phone and desktop only (no tablet drawings), with the owner's design rules in them (little text, modern, no people, J$, buttons never links).
3. **You draw the screens in the design tool, 3 at a time**, and count them against the prompt (it skips screens).
4. **The design decides the layout; the design rules win over clutter.** Build the layout, section order, card and chip styles, spacing, colours, fonts and dark mode as drawn. Where the drawing breaks a design rule (wordy text, link-looking buttons, a bare `$`, invented pictures), fix it in code and list the fix. Don't redesign beyond that.
5. **The plan is the spec for the content.** Every number, badge, car, button and sentence on a screen must come from real data or a feature the plan lists. Design tools invent facts (scores, certifications, specs, IDs, prices, extra buttons); those are dropped, never built as fake data.
6. For each screen the planner writes a short **Keep / Drop / Add** list in the plan: *Keep* what matches the plan, *Drop* what the design invented, *Add* what the plan needs but the design left out (built in the same style). **Anything kept that the plan's design section doesn't already list is written into that design section too**, so the plan stays the one spec the build follows (the Keep list must never quietly grow the spec).
7. Only ask for a new design when the **layout** itself is wrong (a whole section missing, the screen can't be used). Wrong content is fixed by the Keep / Drop / Add list, not by redesigning.
8. **Redesigns change the look only.** Every behaviour, data link, route, offline save and test id stays. The old design is deleted completely, and every screen gets a "removed / improved" list.
9. **Done = every scenario passes.** Write the full scenario list first, run it with Playwright on the test copy at phone, tablet and desktop sizes, look at every screenshot, and report "N of M pass". Then a **side-by-side page** puts every app screen next to its Stitch drawing: Claude fixes every difference, and you check it by pasting a screen's code. Anything only a phone can prove (camera, app closed by Android, airplane mode, GPS) gets a **real-phone checklist** on a test build of the app.

## Step 5 — Build in layers, one at a time
Build **Data → Server → Screens → Tests**, in that order. Finish and check each layer before starting the next.
- The planner writes the builder's prompt for **one layer only**.
- When the builder says "done", the planner checks the actual code, runs the tests, and reports what's really true.
- You run anything that touches the real database, then paste the result back.
- **Change the screen, change its test, in the same round.** If a button is renamed, moved, added or removed, or a feature is cut, the click-through tests for that screen are updated in the same piece of work. "Done" means the screen works **and** its tests pass. (On 10 Nov, half a day went to tests left over from the 5 Nov Inventory cut-down, and real bugs hid among the "it's just old tests" failures.)

**Before every push, in this order:**
1. **Build.** Claude or Cursor makes the change, including its tests.
2. **Code review.** Type `/code-review` in Claude Code and let it fix what it finds. Skip this for small text or colour changes.
3. **Playwright on your computer.** Run `pnpm test:inventory`, or one test like `pnpm test:inventory 05`, with Docker Desktop open. If a test fails, fix it and re-run just that test.
4. **Push.** The fast checks run automatically (about 45 seconds, `pnpm check`). GitHub is the final confirmation, not the place to find problems.

Review comes before the tests because the review often changes code. That way, the tests check the final version.

## Step 6 — Prove it on a private copy first
Before anything risky touches real data, the planner tests it on a **private copy of your database** running on your own computer (for example in Docker).

**When to use it:** anything that changes data, money or who can log in. Skip it for small text or colour changes; it costs extra AI credits.

**Rules for proving:**
- **A test only counts if nothing is faked:** no pretend server answers, no hidden test-only switches in the app, and no loosening who can log in just to make a test pass. (One exception: **screen checks** on the shared test copy may fake a save, or save with no signal, so they never change data another session is using. Proof of money, data and sign-in stays unfaked.)
- **Test the way the app really works**, through the same path real users take, not a shortcut. Some bugs only appear on the real path.
- **Use made-up test data** that can never match real records.
- **Every bug you fix gets a new test**, so it can never quietly come back.

## Step 7 — Go live behind a switch
The app you open in your browser shows the **real** database, so a feature proven on the private copy won't appear there until it goes live.

1. Release the feature **switched off**.
2. Load a small amount of real data, from trusted sources only.
3. Check that the data landed correctly.
4. **Switch it on.**
5. Do one real run yourself, with screenshots, and compare it against your done-tests.

## Step 8 — Close out
- Update the plan file: what's live and what's left.
- Have the planner save what it learned, so the next session starts smarter.
- Save your work to version control (commit) only when **you** decide. Don't let any AI switch the main folder's branch; its own copy's branch is made for the job (see "Before you start").
- **Keep your localhost showing what's live.** Your `localhost:3000` shows the main folder on your computer, not GitHub. So right after the AI merges anything to main, it updates the main folder (a "pull"). If anything there would clash, the update stops, changes nothing, and the AI tells you why.
- **Clean up, but ask first.** Once the work is live (or dropped), the AI stops any app or test servers it started. Then it asks you before deleting anything, just as it asks before putting work live: "Delete the copy `C:/Roam/goride-<job>` and the branch `<job>`?" Only after your yes does it remove them, check the main folder still works, and tell you in one line what it removed.

---

## Golden rules
1. **Fix the root cause, not the symptom.** If a fix doesn't hold, the real cause hasn't been found yet.
2. **Verify, don't trust.** "Done", "passed" and "fixed" mean nothing until someone checks the code, the data or a screenshot.
3. **Never bulk-approve.** Find out exactly what a button does before pressing it a hundred times.
4. **Check every spreadsheet before uploading.** Spreadsheet programs shift columns and turn values like "2/4" into dates.
5. **Trusted sources only.** A random website or an AI summary is not proof that data is correct.
6. **One question per screen, plain words first.** If you don't understand a screen, your users won't either.
7. **Short chat, detailed plan file.** The file is the project's memory; the chat disappears.
8. **Use the switch.** New features stay off until they're proven on real data.
9. **A red test is never "just an old test".** Read why it fails before changing it. Either the app is broken (fix the app) or the screen changed on purpose (update the test in the same round).
10. **"Not given" and "given as empty" must mean different things.** When a function or screen takes optional settings (overrides, filters, sort), don't let "left out" and "set to nothing / any" share one value (e.g. a parameter that defaults to NULL when NULL also means "any"). Use an options object where a missing key means "leave it" and a present key, even an empty one, means "use this"; or store "all" as its own value. Write a test where the two cases give different answers.
11. **One session, one copy, one link, cleaned up after.** A session that changes files works in its own copy of the project (all its fixes in that one copy, shown on one link), never in the main folder, and asks you before removing that copy once the job is live or dropped. Your work in one session should never show up in, or break, another.
12. **Theme first, then screens.** Every app or section has one idea every screen follows, picked by you before any drawing.
13. **Nothing removed without saying so.** A redesign keeps every behaviour; each screen lists what was removed and improved, and anything that changes behaviour is asked first.
14. **Start from main.** New work starts from the latest main, unless you decide up front that it goes live together with other unfinished work (otherwise it can't go live on its own).

## Copy-paste prompts
- **Start a feature:** *"New feature: [one sentence]. Read the code and live data first, then write a plan file with Data / Server / Screens / Tests, every screen and button, numbered problems with one fix each, and done-tests. Don't build yet."*
- **Tighten the plan:** *"Re-check the whole plan against the code, data, screens and tests. List anything missing and update the file."*
- **After review round 1:** *"Round 1 is done. Write the Stitch prompt for the screens this plan changes, one file per app."*
- **Design:** *"Write the design prompt for this plan: colours, principles, every screen and button, and how things behave."*
- **Redesign an app or section:** *"Redesign [app/section]. Follow docs/screens-playbook.md from Phase 0: map every screen, sheet and state first, then suggest 2–3 themes."*
- **Build screens:** *"Build section [N] following Phases 7 and 8 of the screens playbook. Report N of M scenarios pass and what you removed or improved."*
- **Build one layer:** *"Write the builder prompt for the [Data / Server / Screens] layer only. Include updating the tests for every screen you change, and run them locally before saying done."*
- **Check the builder:** *"The builder says it's done. Check the code, run the tests, and tell me what's really true."*
- **Prove it:** *"Test this on a private copy of the database before I run anything live."*
- **Status:** *"Where are we on this plan? Update the status at the top."*
