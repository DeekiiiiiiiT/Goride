# Vibe Coder App Factory — plan for a portable "software company in a box"

**Status:** Rev 2. Decisions closed after DSH's second opinion (19 Dec 2026). Building hasn't started.
**Goal:** one setup that any team can use to build **any app in any industry** (50+ apps) and get the same professional result every time. It gets better after every real build. Roam is the first app to use it, not what it is built for.

---

## 1. The layers

| Layer | What it holds | Test for "does it go here?" |
|---|---|---|
| **Core** | Universal skills, the playbook, universal design rules | **Must every app do this?** It never names an app, company, currency, country, tool, AI product or vendor. |
| **Libraries** | Optional pieces an app chooses: **design** (themes, house styles, fonts, patterns, concepts), **stacks** (how to do the core steps with a given tech, e.g. Supabase + React + Stitch + Capacitor), **capabilities** (accounting, app-store release, growth, payments…) | A reusable choice or recipe, not a rule. |
| **Starter kit** | Code every new app begins with: design tokens, shared components, page shell, state screens, test setup, CI | Code, not prose. It makes "professional by default" real. |
| **App packs** | One per app, inside that app's repository: its choices and its real runbook | Anything only true for that app. |

**Where a new lesson goes:**
1. Order, owner decision or done-gate → **playbook**.
2. How to do one kind of work well, on any app → that **skill**.
3. How to do it with a particular tech → **stack** library.
4. An optional specialty → **capability** library.
5. A look or taste choice → **design** library.
6. Only true for one app → its **app pack**.

Each rule is written in **one place only**. Everything else links to it.

**Roles are tool-neutral:** owner, builder, independent checker. Each app pack says which person or AI plays which role.

---

## 2. Folder layout

```
~/.dsh/factory/                       ONE git repository (history, undo, sharing with other teams)
  README.md                           what this is, install, start a new app, how it improves
  core/
    playbook.md                       lifecycle, roles, 3 work sizes, gates, which skill at each step
    design-rules.md                   only rules true for every app
    skills/<name>/SKILL.md            universal skills (+ references/ for longer recipes)
  libraries/
    design/
      theme-standard.md               every field a theme must have + contrast limits
      themes/                         empty until an app needs one (each passes the check)
      house-styles/owner.md           the owner's default taste: futuristic, little text, (i) tips,
                                      no people, no generated pictures, modern wording
    stacks/supabase-react-capacitor/  preview, test copy, Playwright scenarios, side-by-side vs
                                      Stitch, phone test build + relay, deploy, store release
    capabilities/                     accounting, app stores, growth, payments … (skills move here)
  starter-kit/                        tokens, components, shell, states, test setup, CI
  templates/app-pack/                 app.md, runbook.md, design-overrides.md
  tools/
    check-theme.mjs                   fails any theme or token pair under the contrast limits
    export-tokens.mjs                 one theme file → CSS/JSON tokens AND Stitch prompt text
  CHANGELOG.md                        short notes for breaking core changes only

~/.dsh/skills/                        installed copy that DSH/Claude load (synced from factory)

<AppRepo>/docs/app-pack/              app.md (industry, audience, devices, stack, capabilities,
                                      theme, house style, currency, country, domain rules),
                                      runbook.md (accounts, environments, ports, test data, deploy,
                                      phone build), design-overrides.md (named exceptions + why)
<AppRepo>/CLAUDE.md                   short pointer to the app pack + factory version
```

---

## 3. The three work sizes (in the playbook)

| Size | Use for | Steps |
|---|---|---|
| **Small** | Text, colour, one-button fix | change → check on the preview → code review if it touches logic → live |
| **Normal** | A feature or a few screens | plan with done-tests → design if new screens → build → scenarios + side-by-side → review → live |
| **Full** | New app, big redesign, money or sign-in changes | all phases 0–11 with every gate (the Cockpit method) |

---

## 4. Design rules: what is universal and what is a choice

- **Universal (core/design-rules.md):**
  - every action is a visible button, never link-looking text;
  - one primary action per screen;
  - danger actions use the theme's error colour, and closing a dialog is a secondary button;
  - touch targets are 48px on phone and 44px elsewhere;
  - phone screens use phone parts, and desktop has its own layout;
  - every screen has every state (loading, empty, error, no match, offline, saving);
  - readable contrast: 4.5 for text, 3 for large text and icons;
  - visible focus;
  - no browser pop-ups;
  - plain words with no internal codes;
  - redesigns keep every behaviour and list what was removed.
- **House style (owner.md):** futuristic, little text with (i) tips, a theme concept per app, no people, no generated pictures, modern prompt wording.
- **App pack:** currency, country, domain rules (e.g. Roam: J$, Jamaica only, drivers never type amounts a photo gives, drivers never delete logs).

---

## 5. Theme standard (no themes yet)

A theme is one file holding:
- name, mood, what it suits;
- light and dark: background, surface, raised, border, text, muted, primary, secondary, tertiary, success, warning, error, info, each with its **on-colour** (the text on it) and its hover, pressed, disabled and selected states;
- overlay, inverse, focus ring, 2 gradients, 6 chart colours (distinct for colour-blind users);
- font pair, type sizes and weights, spacing scale, corner radius, borders, shadows, motion, breakpoints.

`check-theme.mjs` checks the real component pairs (text on surface, on-colour on each filled colour, each state) against 4.5 for text and 3 for large text and icons. `export-tokens.mjs` produces both the code tokens and the Stitch prompt colours from the same file, so they can't drift. Real themes are added only when an app chooses one.

---

## 6. What moves where

| Today | Goes to |
|---|---|
| Roam's `how-we-build-playbook.md` + `screens-playbook.md`: phases, gates, roles | `core/playbook.md`, tool-neutral, with the 3 work sizes |
| Their Stitch, Playwright, relay, phone build, test copy recipes | `libraries/stacks/supabase-react-capacitor/` (the method); Roam's own accounts, ports and app ids → Roam app pack |
| Design rules (in 7+ places today) | `core/design-rules.md` + `house-styles/owner.md`; the others link |
| supabase-auditor, acct-*, grow-*, release to app stores | `libraries/capabilities/` or `libraries/stacks/` |
| Roam names, J$, Fleet examples in skills (ui-designer, ux-writing, grow-sharing, acct-*) | removed or made generic; the Roam facts go to Roam's app pack |
| "Live for everyone" in product-manager, backend-engineer, pm-scope | "follow the app pack's release rule" |
| "You may submit on a test copy" in ux-forms, qa-e2e | "follow the app pack's test-environment rule" |
| "Never leave a server running" (frontend-engineer) | "no stray servers; the agreed preview link stays up" |
| Cockpit kit (sheet, confirm, states, (i) tip, money) | the starter kit, as generic components |

---

## 7. Order of work

1. **Factory repository + core:** README, `core/playbook.md` (3 sizes + phases + gates), `core/design-rules.md`, `house-styles/owner.md`, the app-pack template.
2. **Skills sweep:** move the know-how in (ui-designer, frontend-engineer, qa-e2e, qa-cross-device, ux-forms), remove Roam names and duplicates from all 57, and move vendor and specialty skills into libraries. Keep a backup of today's skills.
3. **Stack library:** `supabase-react-capacitor` (from the Cockpit method).
4. **Roam app pack:** every Roam-only rule and recipe. Slim Roam's `CLAUDE.md` and playbooks to pointers.
5. **Theme standard + the two tools** (no themes yet).
6. **Starter kit:** built from the Cockpit kit, as generic tokens and components, used first by the next new app.
7. **Hand-over test:** a fresh session with no memory gets the factory and the Roam pack and plans a new screen. Any question the files should have answered is fixed in the files.
8. **Later:** idea testing with real users, a bug-intake and incident runbook, and a monthly review of all apps.
