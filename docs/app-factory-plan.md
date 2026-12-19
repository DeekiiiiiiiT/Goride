# App Factory — plan for a portable "software company in a box"

**Status:** draft for a second opinion. Nothing has been changed yet.
**Owner's goal:** one setup that any team can use to build **any app in any industry** (50+ apps) and get the same professional result every time. It gets better after every real build. Roam is the first app to use it, not what it is built for.

---

## 1. The three layers

| Layer | What it holds | Rule for what goes in | Where it lives |
|---|---|---|---|
| **Core** | Skills (the experts), the playbook (phases, roles, gates, prompts), universal design rules | True for **every** app. Never names an app, company, currency, country, port, path or tool account. | `~/.dsh/skills/` and a new `~/.dsh/factory/` folder |
| **Libraries** | Menus an app picks from: themes, theme concepts, layout patterns, font pairs, industry notes | A **choice**, not a rule. Each entry is complete, checked and labelled with what it suits. | `~/.dsh/factory/library/` |
| **App packs** | One per app: its choices (theme, currency, country, audience, devices, domain rules) and its runbook (test accounts, ports, test data, phone build, deploy) | Anything only true for that app. | Inside each app's repo, e.g. `docs/app-pack/` + a short pointer in its `CLAUDE.md` |

**Where a new lesson goes:**
1. Is it true for any app? → the matching **skill** (how to do the work) or the **playbook** (order, owner decision, done-gate).
2. Is it a choice some apps make? → a **library** entry.
3. Is it only true for this app? → that app's **pack**.

Each rule is written in **one place only**. Every other place links to it.

---

## 2. Proposed folder layout

```
~/.dsh/
  skills/                      (exists, 57 skills: only universal know-how)
    ui-designer/  frontend-engineer/  qa-e2e/  qa-cross-device/  ...
  factory/                     (new)
    README.md                  start here: what this is, how a new app starts, how it improves
    playbook.md                the universal phases 0–11 + gates + roles (from today's two Roam playbooks)
    design-rules.md            the ONE universal design rulebook (replaces copies in 7+ places)
    new-app-checklist.md       pick theme → fill app pack → set up test copy → follow playbook
    app-pack-template/         blank files every new app fills in
      app.md                   name, industry, audience, devices, currency, country, theme choice, domain rules
      runbook.md               test copy, test accounts, ports, preview, phone test build, deploy, store release
      design-overrides.md      any rule this app changes, and why
    library/
      themes/                  one file per colour theme (see section 4)
      concepts/                theme ideas (Cockpit = car dashboard, Library = books, ...)
      patterns/                layouts: dashboard, list + detail, checkout, booking, onboarding, settings, ...
      fonts/                   tested font pairs
      industries/              what each kind of app needs (clinic, shop, delivery, finance, education, ...)
    CHANGELOG.md               every change to the core: date, what, which real build taught it
```

Then, for example in Roam: `docs/app-pack/app.md`, `runbook.md` and `design-overrides.md` (Driver = Cockpit, J$, Jamaica only, drivers never delete logs, test copy on 5180–5183, Roam Driver TEST phone build, …). Roam's `CLAUDE.md` keeps only its short rules and links to the pack.

---

## 3. What moves where (from today's files)

| Today | Goes to |
|---|---|
| `docs/how-we-build-playbook.md` and `docs/screens-playbook.md` (Roam repo) — phases, gates, roles, prompts | `factory/playbook.md`, written without Roam names |
| The design rules (screens-playbook rules 1–15, `ui-designer/references/design-taste.md`, copies in ui-designer, ux-layout, ux-forms, frontend-engineer, both CLAUDE.md files) | `factory/design-rules.md`; the other files link to it |
| J$, Jamaica only, no typed fuel numbers, drivers never delete logs | Roam `app-pack/app.md` |
| Test copy, logins file, ports, worktree recipe, phone relay, Roam Driver TEST build, Play release commands | Roam `app-pack/runbook.md` |
| Side-by-side method, automatic look check, screen budget, theme-first | `ui-designer` (+ `references/`) |
| Shared kit before pages, keep every behaviour and test id, delete the old design, removed/improved list | `frontend-engineer` |
| Scenarios first, re-runnable owner scripts, look check in every scenario | `qa-e2e` |
| Real-phone checklist method (separate test app, cut signal twice, one step at a time) | `qa-cross-device` (the method only; Roam's build commands stay in its runbook) |
| Old Roam prompt file names inside `ui-designer` | removed (an app pack names its own design files) |

**Clashes to settle while moving:**
- Touch size: 48px on phone, 44px elsewhere, and the automatic check enforces it.
- "Cancel is red" becomes "danger actions (delete, cancel a payment, undo money) use the theme's error colour; closing a dialog is a secondary button".
- Servers: "never leave a stray server; the session's agreed preview link stays up".
- Release: "follow the app pack's release rule (switch first, or live for all)".
- Test data on a shared test copy: the core says "never change data others share"; an app pack may allow faked saves for look checks only.

---

## 4. Theme library standard

Every theme file has the same fields, so any app can use any theme, and checks can read them:
- name, mood, "suits" (industries/audiences), "avoid for";
- light and dark: background, surface, raised surface, border, text, muted text, primary, on-primary (the text colour on the primary button), secondary, tertiary, success, warning, error, info, each with a **text-safe** version;
- gradients (2), focus ring, chart colours (6, checked as distinct for colour-blind users);
- **contrast results** (WCAG): text on background ≥ 4.5, large text and icons ≥ 3, on-primary ≥ 4.5. A theme can't enter the library until it passes.

**The owner's 10 themes** (Oceanic Blue, Forest Green, Royal Purple, Sunset Orange, Rose Pink, Slate Gray, Cyber Teal, Earthy Clay, Berry Sangria, Minimal Mint) go in first, after these fixes:
- White text on the primary button is under 4.5 in light mode for Forest (3.8), Sunset (3.6), Cyber Teal (3.7), Mint (3.7) and Rose (4.6, borderline).
- In dark mode, white text fails on almost every primary (1.5–4.6). Set on-primary to the dark background colour, which gives 4.9–12.0 on 8 of the 10.
- The shared success (#16a34a, 3.3) and warning (#d97706, 3.2) colours are too light for text on white. Add darker text-safe versions.
- Light mode has no background, surface or border. Add them.
- Royal and Berry dark: dark text on the primary is only 4.0 and 3.5. Pick a lighter primary or a darker background.

A small script (`factory/tools/check-theme.mjs`) checks every theme file and fails if any pair is under the limit.

---

## 5. How it stays professional over time

1. **One home per rule**: the table in section 1 decides. Duplicates are a bug.
2. **Learn from real builds only**: after each project, a "lessons" step writes each lesson into one layer and deletes the text it replaces. `CHANGELOG.md` records it.
3. **Versioned core**: the factory README shows the version; app packs say which version they were built with.
4. **Checks, not trust**: theme contrast script, design-rule look check in Playwright, scenario lists, side-by-side, real-phone checklist, code review before live.
5. **Skills stay short**: `SKILL.md` holds the method (aim for under ~80 lines); longer recipes go in `references/`.
6. **Hand-over test**: give the factory and one app pack to a fresh session with no memory, and ask it to plan a new screen. If it needs to ask anything the files should have answered, fix the files.

---

## 6. Order of work

1. Second opinion on this plan (DSH), then the owner decides.
2. Create `factory/` with the README, design rules, playbook and app-pack template, written from the two Roam playbooks.
3. Move the know-how into the 5 skills (ui-designer, frontend-engineer, qa-e2e, qa-cross-device, ux-forms) and remove the duplicates and Roam names from all skills.
4. Theme library: the standard, the check script, the owner's 10 themes fixed and checked.
5. Roam app pack: move every Roam-only rule out of the core; slim Roam's `CLAUDE.md` and playbooks to links.
6. Hand-over test with a fresh session; fix the gaps.
7. Later: concepts, patterns, fonts and industry notes, grown from real builds.

---

## 7. Open questions for the second opinion

1. Is `~/.dsh/factory/` the right home, or should the core be its own git repo, so other teams can copy it and changes have history?
2. Should app packs live inside each app's repo (as proposed) or next to the core?
3. Anything a real software company has that this is missing (for example design tokens exported as code, a component library shared across apps, a definition of done per role, a review sign-off)?
4. Is anything here over-built for one owner and AI sessions?
