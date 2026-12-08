# Jobs section — full redesign review (Dominion › Vehicles › Maintenance templates › Jobs)

Rev 2 · 8 Dec 2026 · Round 1 + second look (live data checked). Stitch prompt: `docs/stitch/jobs-library-dominion-prompt.txt`.

**Goal (one sentence):** the Jobs section looks and feels like the new Manuals library — colourful, modern, self-serve — so anyone can find a job, see where it sits, and fix it without help, with every save, route and rule kept exactly as today.

Scope: the Jobs tab and everything it opens (job drawer, Fits, Also do, May need, Add to May need, Manage sections, Retire). Supplies, Review list, History and Part schedules keep their look (separate redesigns). One small server round is needed (§1b E3–E5); everything else uses routes that exist today (`jobsApi.ts`).

## 1a. Rev 2 — what the live data says (8 Dec, read only, project csfllzzastacofsvcdsc)
- 224 active jobs: 182 parts, 42 services. 1 retired. 110 jobs have a May need list (283 items, 269 of them supplies).
- **96 jobs have no description**, but the server refuses a save without one, so every one of those jobs can't be saved until someone writes it. Worst: Battery & electrical 26/30, HVAC 13/18, Engine 13/51, Belts & hoses 10/11.
- Only Engine has sections (4 section groups, 10 sections, 41 placements). The other 13 groups are one list in the apps.
- **Rename bug:** saving a job copies its name over `plain_name` (the short name the apps and Find parts show). 5 jobs have their own short name today ("Drive / Serpentine Belt" → "Drive belt", "Tire Change" → "Tires", "Cabin A/C Filter" → "Cabin filter", "Fluids (Washer / Coolant)" → "Washer and coolant", "Transmission Fluid"). The next Save wipes it.
- **Hidden settings:** `quick_job_eligible` (106 jobs, the Fleet log "quick jobs" list) and `records_findings` (5 jobs, Fleet asks "what the inspection found") can only be changed in SQL. Every new job is made a quick pick with no choice.
- **Icons:** 9 jobs (6 Brakes, 3 Fluids) use icons that are not in the 16-icon picker, so the editor shows none selected. 4 jobs (Clutch kit, Differential oil, Transfer oil, Air cleaner element) still have the default wrench.
- **Look-alikes:** "Air cleaner element" and "Engine Air Filter" (both Filters, same part; the first has no description and the wrench icon); "Engine oil" (Engine) and "Engine oil (top-up)" (Fluids); "Fluids (Washer / Coolant)" and "Washer fluid" (Fluids, plus "Coolant").
- Odd homes (data clean-up, not screens): "Rear wheel cylinder kit" sits in Tires & wheels while "Wheel cylinder" is in Brakes; mixed naming ("Piston Replacement" vs "Spark Plugs", "W/motor fan").
- Unused columns on jobs: `labour_minutes`, `fleet_tip`, `image_url` are empty on all 224 and nothing in the Jobs screens edits them. Not added to the redesign; left for a separate clean-up.

## 1b. Rev 2 — changes to the plan
**Redundant → dropped**
| # | What | Why | Change |
|---|---|---|---|
| R1 | Screen 11 "Retired jobs" | Only 1 retired job | Dropped. The Retired pill shows the same rows with Restore and one amber strip. |
| R2 | Stat tile "14 groups / 10 sections" | Nothing to do with it | Replaced by "96 have no description" (to-do tile). |
| R3 | "Put them all in sections" button | Same as the header's Manage sections and the per-row Add to a section | Dropped. |
| R4 | "Suggested with" on the Details tab | Also shown on the Also do tab | Only on Also do. |
| R5 | Two codes on the drawer ("throttle_body_cleaning · ENG-TBC") | The inner code means nothing to a person | Show only the op code "ENG-TBC". |
| R6 | Group tile bar "39 of 51 in sections" | Only true for Engine; 13 groups have no sections | Bar = "38 of 51 described" on every tile; "not in a section" stays a chip on Engine. |
| R7 | Hero line repeats the How jobs work strip | Same words twice | Hero line cut to "Everything a mechanic can log on a car." |

**Needs enhancing → added**
| # | What | Change |
|---|---|---|
| E1 | 96 jobs can't be saved (no description) and show nothing on ⓘ | To-do tile "96 have no description" + **Write them**, pill "No description 96", amber row chip, tile bar per group. Description moves up under Name in the drawer. |
| E2 | Look-alike jobs logged twice | To-do tile "3 look-alike pairs" + **Compare** → new Screen 11 (side by side, Retire either one, or "They're different — don't show this pair again"). Pairs worked out in the database. |
| E3 | Rename wipes the short app name | New field "Short name in the apps" (empty = use the name). Server: stop copying name into plain_name; accept `plainName`. |
| E4 | Quick pick and "asks what was found" only in SQL | Two switches on the Details tab + pill "Quick picks 106" + violet row chip. Server: accept `quickJobEligible`, `recordsFindings`; return them in the jobs payload. New jobs still default to quick pick, now visible and switchable. |
| E5 | Icon picker misses icons in use | Picker = the 16 + every icon key jobs already use (oil barrel, water drop, battery…); a job's current icon is always shown selected. |
| E6 | Sample numbers wrong in Rev 1 | Fixed in the prompt (182/42, 110 May need, 1 retired, Filters 4). |
| E7 | Name hint | "Name it the way a mechanic says it." under Name. |
| E8 | Not-in-a-section and no-description both amber | Not in a section = sky blue; amber only for "no description". |

**Kept after the second look (checked, still worth it):** group tiles + group page; Fits in plain words; drawer tabs; Also do (17 links today, small but used by the apps); section groups (the apps show them as headings); drag + arrows in Manage sections; phone preview; Add to a section; Retire moved into the drawer.

---

## 0. READ FIRST — Stitch is the spec

1. Order of work: no UI code until the owner's Stitch screens are in `docs/stitch/jobs-library-dominion/` (PNG + `code.html` per screen).
2. Stitch wins on layout, styling and wording. This file wins on data, logic and permissions.
3. Port element for element: same structure, copy the words, swap only sample values. Content changes only through the Keep / Drop / Add lists in §3.
4. The new look is scoped to the Jobs section (same wrapper idea as Manuals: `manuals/library/libraryUi.tsx`). Supplies, Review list and History still import `jobsUi.tsx` / `serviceItemsUi.tsx` — do not restyle those files; Jobs gets its own look file.
5. Proof: side-by-side Stitch PNG vs live screenshot for every screen, and the done-tests in §5 green.
6. Old Jobs layout is deleted outright (no fallback, no switch back).

## 1. What is wrong today (one fix each)

| # | Problem | Fix |
|---|---|---|
| J1 | Page opens on one long accordion. You can't see the 14 groups at once, and you must open a group then each section to see any job. | Home page = a grid of 14 colourful **group tiles** (Screen 1). Click a tile → that group's page (Screen 2). |
| J2 | Counts sit in a grey monospace line ("224 jobs · 14 groups · Engine has 10 sections"). | Four **stat tiles** on the home hero: active jobs (parts / services), groups and sections, jobs not in a section, jobs with a May need list. |
| J3 | Group filter is a dropdown; Active / Retired a tiny switch. | Filter pills under the search: **All · Parts · Services · Not in a section · Retired**. Groups are chosen by their tile, not a dropdown. |
| J4 | Jobs outside any section hide at the bottom as "Other engine jobs", in grey caps. Nothing tells you to fix it. | Amber card **"Not in a section yet"** on the group page; each row has **"Add to a section"** (Screen 9). Home tile shows an amber chip "12 not in a section" (groups with no sections show "One list in the apps" instead, not a warning). |
| J5 | Every row has a red **Retire** button: 51 red buttons down the Engine page. | Row shows one **Edit** button. **Retire job** moves into the job drawer footer (red, left side). Retired rows show **Restore**. |
| J6 | Section-group labels are grey monospace caps ("EXTERNAL BOLT-ON & INDUCTION"). Codes (ENG-ACLHSG, air_cleaner_housing) on every row. | Section groups are normal headings. Codes leave the list rows; they show once in the job drawer header (search still matches codes). |
| J7 | "Fits: Combustion" looks like a filter dropdown; no one knows what it means. | Group header line **"Offered to: petrol, diesel and hybrid cars"** with a **Change** button (opens Screen 6). |
| J8 | Job drawer: Fits comes first, the job's own details are folded shut. | Drawer has four tabs: **Details · Fits · Also do · May need** (Screen 4). Details open first. Counts on the tabs ("May need 2"). |
| J9 | Also do wording: "Separate service operations frequently paired alongside this task." | "Other jobs a mechanic should do at the same time." |
| J10 | Manage sections is a plain page with tiny arrow buttons and no preview. | Screen 8: section groups as cards, each section a row with a drag handle **and** up/down buttons, job count, Edit, Delete; a live phone preview on the right showing how the group reads in the apps. |
| J11 | No explanation of how jobs, groups, sections and May need fit together. | A dismissible **"How jobs work"** strip on the home page (Group → Section → Job → May need), remembered per browser. |
| J12 | The round Back arrow always jumps to Part schedules, even from inside a group. | Back steps up: Manage sections → group page → Jobs home → Part schedules (same `registerBack` idea Manuals uses). |
| J13 | Search shows the old accordion forced open. | Search shows a results page: one card per group, each job with **where it sits** ("Engine › Air Intake & Induction" or "Not in a section") (Screen 3). |
| J14 | Loading = grey bars; empty and error states are plain. | Glass skeleton tiles; friendly empty search ("No job matches…" + **Clear search**); error card with **Try again** (Screen 3 bottom). |

## 2. Screens (Stitch numbering)

| Screen | What | Opened by |
|---|---|---|
| 1 | Jobs home: hero, 4 stat tiles, How jobs work strip, search + filter pills, 14 group tiles | Jobs tab |
| 2 | One group (Engine): coloured header, section groups → section cards with job rows, Not in a section card | Group tile |
| 3 | Search results ("throttle") + empty-search and error cards | Typing in search |
| 4 | Job drawer — Edit Throttle Body Cleaning, Details tab | Edit on a row; Add job (empty, title "New job") |
| 5 | Job drawer — May need tab + Add to May need dialog | May need tab → Add item |
| 6 | Group Fits drawer (Engine) | Change on the group header |
| 7 | Job drawer — Fits tab, with "See which" car list dialog | Fits tab → See which |
| 8 | Manage sections — Engine, with phone preview and Add jobs picker | Manage sections |
| 9 | Add to a section dialog (from Not in a section) | Add to a section on a row |
| 10 | Retire job dialog | Retire job in the drawer footer |
| 11 | Compare look-alike jobs (new dialog) | "3 look-alike pairs" tile → Compare |
| 12 | Job drawer — Also do tab | Also do tab |

## 3. Every screen, every button — Keep / Drop / Add

Routes are the ones in `jobs/jobsApi.ts`. "canWrite" = owner / admin who can edit (today's rule); analysts see everything with no write buttons.

### Screen 1 — Jobs home (`JobsTab`)
- **Keep:** `fetchJobs` once; search box placeholder **"Search jobs, codes…"** (e2e uses it); matching on name, code and op code (`jobMatches`); Add job; Manage sections; tab badge count via `onCountsChanged`.
- **Add:** hero "Jobs" + line "Everything a mechanic can log on a car. Jobs live in groups; sections make them easy to find in the apps."; stat tiles (from `groupStats`, already built + tested in `jobsModel.ts`): "224 active jobs / 182 parts · 42 services", "96 have no description" + Write them, "3 look-alike pairs" + Compare, "12 not in a section" + Show them (see §1b); How jobs work strip with **Got it**; filter pills All · Parts · Services · Not in a section · Retired (`kind` filter already built; "Not in a section" filters to `unsectioned`); 14 group tiles: gradient icon, name, "51 jobs · 10 sections", progress bar "45 of 51 in sections", chips "Offered to: petrol, diesel, hybrid" and amber "12 not in a section" (only when the group has sections; a group with none shows "One list in the apps").
- **Drop:** group dropdown; Active/Retired switch (now a pill); monospace counts line.
- Buttons: **Add job** (main, canWrite) → Screen 4 empty · **Manage sections** (secondary) → Screen 8 for the first group with sections · **Got it** (strip) · each **tile** → Screen 2 · each **pill** → filter · **Clear search** (×) in the box.

### Screen 2 — One group (`JobsTab` group page)
- **Keep:** section groups and sections in saved order (`buildGroupViews`); a job from another group inside a section shows "From Filters" (`ListedFromChip`); "also listed in" lines for home jobs sitting in another group's section (`listedIn`); May need pill with test id `may-need-pill-<code>`; row is an `li` with a button named exactly **Edit** (e2e).
- **Add:** header in the group's colour: icon, "Engine", "51 jobs · 10 sections · 28 parts, 23 services", "Offered to: petrol, diesel and hybrid cars" + **Change**; buttons **Add job** (preset this group), **Manage sections**; each section a card (icon, name, description, job count, collapse); rows: icon, name, chips Part/Service, action, High-voltage, From…, May need · N, and **Edit**; empty section card "No jobs in this section yet" + **Add jobs** (→ Screen 8 picker); Not in a section card with **Add to a section** per row (→ Screen 9) and **Put them all in sections** (→ Screen 8).
- **Drop:** row Retire button (moves to drawer); codes on rows; grey caps section-group labels.
- Back arrow → Jobs home.

### Screen 3 — Search results / empty / error
- **Keep:** matching rules; empty search wording "No job matches “…”" + **Clear search**; error "Couldn't load jobs" + **Try again** (`load`).
- **Add:** results count "7 jobs match “throttle”"; one card per group with **Open group**; each row shows where it sits; rows have **Edit**.

### Screen 4 — Job drawer, Details tab (`JobDrawer`)
- **Keep:** every field and rule: Name*, Home group (locked when used), Default action, Form type Service/Part (locked when used, `LOCK_REASON`), Description*, Icon picker (all `JOB_ICON_KEYS`); `createJob` then fits `updateJob`; edit sends home group/type only when not used; High-voltage chip in title; Cancel; **Add job** / **Save job**; "Suggested with" links that open the other job (`onOpenJob`).
- **Add:** header shows group colour, name, chips "Engine · Service · Clean", code "throttle_body_cleaning · ENG-TBC" in small soft text; tabs **Details · Fits · Also do 1 · May need 2**; footer left **Retire job** (red, edit mode, canWrite) → Screen 10.
- **Drop:** folded "Job details" row; "Follows its group" banner moves into the Fits tab.
- Also do tab keeps: list with **Remove**, **Add ‘also do’** → job picker + note + **Cancel** / **Add**; jobs already in May need are greyed "Already in May need" (`inMayNeed`); wording per J9.

### Screen 5 — May need tab + Add to May need dialog (`MayNeedSection`, `AddMayNeedDialog`)
- **Keep everything:** list named "May need items" (e2e), each row: name, Part/Supply, Usually/Sometimes, qty, note, **Edit**, **Remove**, **Move up/down** (names `Move <item> up` — e2e), retired item greyed "Retired · hidden while logging"; **Add item** → dialog "Add to May need" (e2e name) with tabs Part types / Supplies, searchbox "Search parts" / "Search supplies", options, Usually/Sometimes switch, "Usual quantity", "Note", **Add**; new supply inline; "Save the job first, then add items." on a new job; error + retry.
- **Add:** only the new look.

### Screen 6 — Group Fits drawer (`GroupFitsDrawer`)
- **Keep:** preset cards (`POWERTRAIN_PRESETS`), Custom…, fuel row, live count "Fits N of T car models" (`fetchFitCount`), "Jobs that set their own" list, `updateGroupFits`, Cancel / **Save**, "Pick at least one…" errors.
- **Add:** plain title "Which cars get Engine jobs?".

### Screen 7 — Fits tab + See which (`FitsSection`)
- **Keep:** Same as group / Set for this job per row, presets, Custom…, High-voltage switch, count, **See which** → list dialog with "Search make or model", loading, "No car model matches.", close.
- **Add:** the "Follows its group" note at the top of this tab.

### Screen 8 — Manage sections (`ManageSections`)
- **Keep:** group switcher; **Add section group** (`createSectionGroup`); per section group **Rename**, **Move up/down** (`reorderSectionGroups`), **Add section**, **Delete** (only when empty, tooltip "Has sections — delete them first"); per section **Edit** (name, description, icon), **Move up/down**, **Delete** (only when empty), expand; jobs inside: number, chips, **Move up/down**, **Remove**; **Add jobs to section** picker: search "Find a job…", checkboxes, a job already in another section of this group is disabled "in Air Intake" (`sectionHoldingJob`), **Cancel** / **Add N jobs**; empty text "Engine has no sections yet…".
- **Add:** drag handles on sections and jobs (drag saves through the same reorder routes; arrows stay for keyboard); phone preview panel on the right "How mechanics see Engine" (section groups → sections → job names, read-only, updates live); breadcrumb "Jobs › Engine › Sections".
- **Drop:** "Group 01" monospace labels.

### Screen 9 — Add to a section (new, small dialog)
- Title "Add Air cleaner housing to a section"; radio list of this group's sections by section group, each with job count; a section that already holds the job is not offered (once-per-group rule); **Cancel** / **Add to section**. Saves with `setSectionJobs(section, [...jobIds, jobId])` and reloads.

### Screen 10 — Retire job (`RetireJobDialog`)
- **Keep:** the four lines (hidden from logging; removed from N sections; removed from N also-do links; old logs keep it), **Keep it**, **Retire job** (`retireJob`), toast.

### Retired view (no screen of its own — R1)
- **Keep:** retired jobs, **Restore** (`restoreJob`), note "Restore doesn't put it back in sections or ‘also do’ links — add them again."
- **Add:** Retired pill on the home page; note shown once at the top in an amber strip, not on every row.

### Screen 11 — Compare look-alike jobs (new, E2)
- Opened by the "3 look-alike pairs" tile. Side-by-side cards: group, type, description, short name, icon, section, May need count, used in the apps. **Retire <job>** on each side (→ Screen 10), **They're different — don't show this pair again** (saved), **Next pair ›**, pair counter "1 of 3".
- Server: pairs computed in the database; dismissed pairs stored; tile count excludes dismissed pairs.

## 4. Delete list (when the port lands)
- Old layout code in `JobsTab.tsx` (`GroupCard`, accordion state, `JobsSkeleton`, group `<select>`), old classes in `ManageSections.tsx`, `JobDrawer.tsx`, `FitsSection.tsx`, `GroupFitsDrawer.tsx`, `MayNeedSection.tsx`, `AddMayNeedDialog.tsx`, `RetireJobDialog.tsx`.
- `jobs/jobsUi.tsx` and `jobs/serviceItemsUi.tsx` stay (Supplies, Review list, History use them).

## 5. Done-tests (behaviour, not strings)
1. Vitest `jobsModel.test.ts`: type filter + `groupStats` (written, 2 tests) + Not in a section filter + where-it-sits text.
2. Component test: home renders 14 tiles from a fixture; tile click shows that group; Back steps up; filter pills change the list.
3. Playwright `e2e/dominion-jobs-redesign.spec.ts` click-sweep on the test copy: every button in §3 is pressed once and its result checked (drawer opens with the right title, save reloads, Add to a section puts the job in that section in the DB, Retire from the drawer retires, Restore restores, drag reorder saves the new order).
4. Existing e2e kept green: `dominion-service-items.spec.ts` (search box, `li` + Edit, May need dialog, pill) and `powertrainScreens.test.tsx`.

## 6. Screens the owner needs to make
All 12 above, from `docs/stitch/jobs-library-dominion-prompt.txt`, in the **same Stitch project as the Manuals library** so the look carries over.

## 7. Status
- Rev 2 (second look) done. Next: owner makes Screens 1–12 → Round 2 (plan vs screens, Keep/Drop/Add) → plan closes → Claude ports.
- Already in code (8 Dec): `kind` filter + `groupStats` in `jobs/jobsModel.ts` with tests. No screen changed yet.
- **8 Dec Rev 3 — Round 2 + port done (local, not committed).** Screens saved in `docs/stitch/jobs-library-dominion/` (01–12). Round 2: screens match the plan. Live counts differ a little: 14 jobs not in a section (plan said 12), 4 look-alike pairs (plan said 3: Engine oil / Engine oil (top-up); Air cleaner element / Engine Air Filter; Coolant / Fluids (Washer / Coolant); Fluids (Washer / Coolant) / Washer fluid).
  - Screens ported: home, group page, filter results, drawer (Details · Fits · Also do · May need), Add to a section, Compare, Retire, Manage sections (drag + phone preview), Fits drawer. New look file `jobs/jobsLook.tsx`; Supplies/Review list/History untouched. 17 admin tests + 3 new screen tests green; checked on localhost:3001.
  - Server (fleet-ops), NOT LIVE yet: rename no longer wipes the short name (`plainNameForPatch`, 3 tests); jobs payload sends short name, Quick pick, Asks-what-was-found and look-alike pairs; new route `POST /admin/maintenance/jobs/look-alikes/dismiss`; 5 more icon keys. Clean deploy copy: `C:/Roam/Goride-jobfix` (main + these files only).
  - SQL, NOT LIVE yet: `supabase/migrations/20261208160418_job_lookalike_dismissed.sql` (remembers "they're different" pairs).
  - Until the server is live: Quick picks shows 0 and Compare shows no pairs.
- **8 Dec Rev 4 — server + SQL LIVE.** Owner deployed fleet-ops and pasted `docs/jobs_lookalike_dismissed_LIVE_apply.sql` (table live, RLS on, anon blocked, logbook row in). Localhost against live: 4 look-alike pairs in Compare, Quick picks filled. Deploy copy removed. Left: the screen code is still only on this machine (not committed, not on main).
- **8 Dec Rev 5 — review fixes LIVE.** Code review: 3 small fixes (Sections group switch opens first group, "fluid" dropped in look-alike words, dismiss route says "One of these jobs no longer exists."). Owner deployed fleet-ops again. Deploy copy removed. Only thing left: get all of this onto main (screens, server files, migration file, paste file, docs) — prod fleet-ops has it, main does not.
- **8 Dec 17:45 — fix undone by PR #60's redeploy from main; redeploy copy rebuilt on 58dcf3215. Group page now shows one tab per section group (+ Not in a section).**
- **8 Dec Rev 6 — merge button built (not live).** Compare: "Same job — keep this one" → confirm → merge (old name saved to part_term_synonym, ~20 link tables moved, old job retired, Undo in toast). Editor Details: "Also called" chips (add/remove). Search matches other names. SQL: `docs/jobs_merge_LIVE_apply.sql` (migration 20261208183129_job_merge). Dry run on live data in a rolled-back transaction: ACE→EAF moved 12 schedule lines, undo restored all. Also this session: group page = section-group tabs, no filter pills; 14 Engine jobs placed (new Engine Mounts section); 96 descriptions written (live data).
- **8 Dec Rev 7 — merge LIVE.** SQL pasted + fleet-ops deployed; owner merged Air cleaner element → Engine Air Filter. Deploy copy removed. Still not on main.
- **8 Dec Rev 8 — review of PR #62 fixed (not live until SQL pasted + PR merged).** Merge no longer moves a service rule or catalogue task when the kept job already has one for the same car; a car tracking both jobs keeps the newer "last done" on the kept job (undo restores it); merge says whether the old name was saved; undo refused once the kept job is retired. Built-in other names (seed/roam, used by parts + manual matching) show locked and cannot be removed; an other name can no longer be another job's real name. Live check: the Air cleaner merge made no live doubles (the 9 clashing rules were archived). Paste: `docs/jobs_merge_clashes_LIVE_apply.sql`.
