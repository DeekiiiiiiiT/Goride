# Project rules

This repository is built with the **Vibe Coder App Factory** (`C:/Users/deeki/.dsh/factory` on the owner's PC; private copy at github.com/DeekiiiiiiiT/app-factory; version v0.9). Before any job read `docs/app-pack/app.md` (Roam's choices and domain rules) and `docs/app-pack/runbook.md` (commands, ports, test copy, phone build, deploy), then follow the factory playbook `core/playbook.md`. These project rules and the app pack win over factory rules.

## Focus apps

Only 5 apps are being worked on right now:

| App | Folder |
|---|---|
| Dominion | `apps/admin` |
| Roam Fleet | `apps/fleet` |
| Roam Plug | `apps/plug` |
| Roam Driver | `apps/driver` |
| Roam Plug Partners | `apps/partners` |

Shared code (`packages/`, `supabase/`) is in scope only where one of these 5 apps uses it.

- Audits, reviews and fixes cover these 5 apps only. Don't spend time reading, auditing or fixing the other apps (dash-*, rush-command, haul, enterprise, rides-passenger).
- If a problem is found that only affects another app, mention it in one line under "Outside focus" and move on.
- If a shared change would also affect another app, say so, but don't fix the other app.

## Every session works in its own copy

Several sessions run at once. Your work must never show up in, or break, another session's.

- Before changing any file, make your own worktree on a new branch from the latest main: `git fetch origin && git worktree add -b <job> C:/Roam/goride-<job> origin/main`. Do every edit, test and commit there.
- **One session = one copy = one link.** Every change asked for in the same session (the first and every follow-up, even an unrelated fix) goes into that same worktree and branch and shows on that same port. Never make a second worktree, branch or port inside one session (11 Dec: three copies on 3002/3003/3004 had the owner testing the wrong one).
- Never edit, commit or switch branches in `C:/Roam/Goride`. Read-only work (audits, questions) may use it.
- If your job touches the same files or area as another session (same screen, table or server function), say so before starting.
- **Start your own app and give the owner the link.** The owner tests every change before it goes live, so run your copy's app yourself on one free port (use 3002, 3003 or 3004 first: they are on the sign-in allow list; 3000 stays the main folder) and give the owner the full link to the screen. Keep that one port for the whole session and rebuild it after each change. Say they sign in once on that port. (Fleet's vite dev server can't start in a worktree: esbuild "Access is denied". Use `vite build` then `vite preview --port <port>`.) Stop it when the job is done.
- SQL already run on production: get its migration file onto main first, in its own small PR.
- **After you merge to main, update the main folder** so the owner's localhost:3000 shows what's live: `git -C C:/Roam/Goride pull --ff-only`. This is the one change allowed in that folder. If it refuses (the folder is on another branch, or files would clash), change nothing and tell the owner why.
- When the work is live or dropped: stop your servers, then **ask the owner** before deleting anything, the same way you ask before putting work live. Name the folder and branch you want to remove. Only after a clear yes, remove the worktree and the merged branch, and say in one line what you removed.

## Test copy (fake data)

Testing, QA and screen checks by agents run on the local test copy, never on live data or the Play reviewer account.

- **Three slots, one per session.** Each slot is its own full test copy (own containers, database, fake data and logins):
  - slot **a**: Dominion 5180, Roam Fleet 5181, Roam Driver 5182, Roam Plug 5183, Roam Plug Partners 5184 (Supabase project `Goride`, 54321)
  - slot **b**: 5190, 5191, 5192, 5193, 5194 (`Goride_b`, 54421)
  - slot **c**: 5200, 5201, 5202, 5203, 5204 (`Goride_c`, 54521)
- **Claim a free slot first:** `pnpm testcopy:slots` shows each slot as free or held (by which worktree and branch), running or stopped. Then `pnpm testcopy --slot=b --built` (default slot a; `--only=fleet,driver` for some apps) loads your worktree's code into it and writes its "who's using it" note. Use that one slot for the whole session.
- **Never touch a slot another session holds.** The scripts refuse and name the holder; pass `--take` only when the owner says that session is finished. A slot running with no note was started before slots existed: treat it as in use.
- Every command takes `--slot=`: `testcopy:reset`, `testcopy:check`, `testcopy:code`, `testcopy:verify-auth`, `testcopy:stop`. Playwright checks: set `TESTCOPY_SLOT=b` (default a).
- **Free it when the job is done:** `pnpm testcopy:stop --slot=b` stops it (about 4 GB of memory each), keeps its data and clears the note.
- Logins (all `@local.test`): `testfleet-owner`, `testfleet-manager`, `testfleet-driver`, `testfleet-independent`, `testplug-customer`, `testdominion-owner`, `testpartner-owner`, `testpartner-manager`, `testpartner-staff`, `testpartner-other`. Each slot has its own passwords, only in `%USERPROFILE%\.roam-testcopy\logins.json` (slot a), `logins-b.json`, `logins-c.json`: read them from there, never copy them into the repo, chat or reports.
- If your slot is broken, fix or reset your own slot; never another's.
- If the fake data doesn't match how live works, that's a test-copy gap: check live read-only, then fix the seed (`supabase/tests/testcopy_fleet_company_checks.sql`), not the app.

## GitHub and Vercel

Use the command-line tools from the shell: `gh` for GitHub and `vercel` for Vercel. Both are already signed in. There is no MCP server for either.

## Lint and the change check

Both run on every push and pull request.

- **`pnpm lint`** finds common mistakes in the 5 focus apps and their shared packages. Old findings are listed in `eslint-suppressions.json`; only new ones fail. Never add to that list: fix the code, or silence one line with `// eslint-disable-next-line <rule> -- <reason>`. A silenced line also needs a `Guard-ok:` line (next point). After fixing old ones, run `pnpm lint:tidy`. If you move a file, move its entry in the list too.
- **`pnpm check:change`** finds quiet ways a change lowers the bar: silenced warnings, skipped or weaker tests, unfinished code, errors thrown away, checks switched off. If one is right as it is, add `Guard-ok: <rule> <file> - <reason>` to a commit message and tell the owner.
- `scripts/check-change.mjs` is a copy of the factory's `tools/check-change.mjs`. Change it there first.

## Never use git stash

Never run `git stash` (or stash/pop, `git checkout -- .`, `git reset --hard`) for any reason, including to compare test or typecheck results before and after a change. Stash + pop has rewritten line endings on dozens of files in this repo before.

To get a "before" baseline, use a separate copy instead: `git worktree add ../goride-baseline HEAD`, run the check there, then `git worktree remove ../goride-baseline`.

## Migration file dates

Every new file in `supabase/migrations/` is named with the **current UTC date and time**:
`YYYYMMDDHHMMSS_short_name.sql`.

- Create it with `npx supabase migration new <short_name>`, or use the real current UTC time.
- Never pick the date by adding to the newest existing file's date.
- Never put a date in the future. CI (`scripts/validate-migration-sql.mjs`) fails on future dates.
- The owner applies migrations by pasting them into the Supabase SQL editor, which never records them. End **the SQL that gets pasted or run on production** with its logbook line, or CI's "migration version list matches production" check goes red:
  `INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('<version>', '<short_name>') ON CONFLICT (version) DO NOTHING;`
- **Never put that line in the committed file** under `supabase/migrations/`. `supabase db start` records each version itself, so the line makes CI replay fail with "duplicate key … schema_migrations_pkey" (Parts SQL checks red, 25 Nov twice).

## Supabase sign-in URLs

`supabase config push` copies `supabase/config.toml` onto the live GoRide project.

- `auth.site_url` stays `https://roamfleet.co`.
- `auth.additional_redirect_urls` stays the full production and local list already in that file. Never replace it with only `127.0.0.1` or `localhost`.
- Add a new app by appending its origin to that list and to `docs/auth/SUPABASE_REDIRECT_CHECKLIST.md`, then update the live allow list to match. Do not run `supabase config push` just to change these two fields.

## Ledger Disk IO guardrails

Source: `docs/unified-ledger-disk-io-audit.md`. Project `csfllzzastacofsvcdsc`.

- Never turn `log_temp_files` back on, or restart the database, to "check" Disk IO.
- Never write role memory as `8MB` or `8mb`. Use unitless kB, e.g. `alter role authenticated set work_mem = 8192;`
- Never drop or skip the `pgss-daily-reset` (`8 4 * * *`) or `ledger-io-snapshots-hourly` cron jobs.
- Never sum raw ledger rows in an edge function. The database adds up; the app asks for the answer.
- Never read the ledger without org and date range. No `select *`, no OFFSET, no exact count unless that number is on screen.
- If temp files climb again: `select count(*) from extensions.pg_stat_statements;` should stay in the hundreds, and `select jobname, schedule from cron.job where jobname = 'pgss-daily-reset';` must return a row. Do not resize compute while that check is open.

## The owner's Notion is part of the job

Notion is where the owner looks. Home: [Roam App Workspace](https://app.notion.com/p/3892ac0f759881bea336d4c4675d4fe5).

- **Unfinished work** goes in [To do](https://app.notion.com/p/6ca2f4bcca9f485f9a927020720a600a) (`collection://4b38ff88-dcd7-45ec-9b1e-d92c763e7aa2`): one row per job with App, Status, Priority, Type and Who filled in, and the steps inside the row. Look for an existing row first. Never make a loose page.
- **When a job goes live, a phone build is uploaded, or a check passes:** mark its row Done and bring that app's page under [Apps](https://app.notion.com/p/3df2ac0f759881c08aa2e747b2966ef1) up to date.
- **Ideas** go in [Future ideas](https://app.notion.com/p/3b22ac0f7598818283d9eade374b07ff). **Finished write-ups** go in [Archive](https://app.notion.com/p/4492ac0f759881de8c66db74c797b732). **Company, legal and money papers** go in [Business](https://app.notion.com/p/4492ac0f75988107b0f5c37307b2158a).
- Never put passwords, keys, card numbers or customers' details in Notion. Never delete a page without showing the owner the list and getting a yes.

## Supabase audits go to Notion

When any Supabase security/reliability audit is run or completed, update Notion, not only chat or repo docs.

- Hub: [Security and database](https://app.notion.com/p/3a12ac0f759881979d18fec973c6a8ce) (under Roam App Workspace).
- Tracker DB: [Audit Tracker](https://app.notion.com/p/bf2b52b6b24f46378908de6fe97375b5) (`collection://679fa81f-bccb-426c-a2d4-a02ad6047c3d`).
- Use the row for that topic if there is one. After each audit: set the tracker row Status (`In progress` / `Done` / `Partial`) and Completed date; put findings, fixes, follow-ups and verification steps in that audit's page body; keep `docs/*-audit.md` in sync. Anything still open also gets a row in To do. Notion is the owner's source of truth.

## Editing screens (apps/fleet components/pages, CSS)

The approved Stitch drawing decides the **layout and look**; facts, behaviour and the design rules come from the plan, the app pack and the factory design rules (a drawing never adds fake data or breaks a rule). Code applies the drawing, never the other way round.

1. New screens: take the look from the app pack (`docs/app-pack/app.md` → Look) and that section's Stitch brand block, never from the old `apps/fleet/design.md`. When a Stitch screen is named, read it with the Stitch tools (`list_screens`, `get_project`, `get_screen`).
2. Redesigns: read the current code first, pull the Stitch layout, change the visuals to match, keep all behaviour.
3. Never delete existing functionality, Supabase connections, hooks, state, routes or backend logic when changing visuals.
4. Also fix obvious gaps: loading, empty and error states; touch targets of at least 48px on phones and 44px elsewhere; 8px spacing grid; clear primary vs secondary buttons.
5. Prompt cheat sheet: `.cursor/remodel-prompts.md`.

