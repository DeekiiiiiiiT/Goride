# Roam — runbook

The exact commands and places for this repository. The factory playbook says **what** to do; the stack page (`libraries/stacks/supabase-react-capacitor`) says **how with this tech**; this file gives Roam's real values. The binding short rules are in the root `CLAUDE.md`.

**No passwords, keys or tokens here.** Where they're kept is named instead.

## Working copy and preview (Phase 0)
- **Make a working copy:** `git fetch origin && git worktree add -b <job> C:/Roam/goride-<job> origin/main`. Never edit, commit or switch branches in `C:/Roam/Goride`.
- **Copy into a new worktree:**
  - `apps/fleet/.env.local`;
  - `apps/*/.env.testcopy`;
  - for phone builds, also `apps/driver/android/keystore.properties`, `local.properties` and `.env.production` from the main folder.
- **Preview ports on the sign-in allow list:** 3002, 3003, 3004. Port 3000 is the main folder.
- **Driver preview:** from `apps/driver`:
  - `npx vite build --mode testcopy --outDir build-testcopy --emptyOutDir`
  - `npx vite preview --mode testcopy --outDir build-testcopy --host 127.0.0.1 --port <port> --strictPort`
- **Fleet in a worktree:** `vite dev` fails (esbuild "Access is denied"). Use `vite build`, then `vite preview --port <port>`.
- **Never:** `git stash`, `git checkout -- .`, `git reset --hard`, or making `subst` drive letters.

## Reading live data (Phase 2)
- **Read-only:** Supabase SQL `select` only, through the Supabase tools or the SQL editor, always bounded by organisation and date range. Never writes, never `select *` on ledger tables (CLAUDE.md "Ledger Disk IO guardrails").

## Test copy (Phase 8)
- **Three slots, one per session.** Each slot is a full, separate test copy (own Docker containers, database and fake data):

  | Slot | Supabase project | API / db | Dominion | Fleet | Driver | Plug | Partners | Logins file |
  |---|---|---|---|---|---|---|---|---|
  | a | `Goride` | 54321 / 54322 | 5180 | 5181 | 5182 | 5183 | 5184 | `logins.json` |
  | b | `Goride_b` | 54421 / 54422 | 5190 | 5191 | 5192 | 5193 | 5194 | `logins-b.json` |
  | c | `Goride_c` | 54521 / 54522 | 5200 | 5201 | 5202 | 5203 | 5204 | `logins-c.json` |

  About 4 GB of memory per running slot; stop a slot when its job is done (its data is kept).
- **See who has what:** `pnpm testcopy:slots` (free or held, by which worktree and branch, running or stopped, links).
- **Claim + start:** `pnpm testcopy --slot=b --built` (default slot a; `--built` in a worktree; `--only=fleet,driver` for some apps). It loads THIS worktree's code and writes the slot's "who's using it" note (`%USERPROFILE%\.roam-testcopy\slots\<slot>\holder.json`). A slot held by another worktree is refused with the holder's name; `--take` only when that session is finished.
- **Other commands** (all take `--slot=`): `testcopy:reset` (refuses a slot someone else holds), `testcopy:check`, `testcopy:code`, `testcopy:verify-auth`, `testcopy:stop` (stops the slot, keeps its data, clears the note).
- **Playwright checks:** set `TESTCOPY_SLOT=b` (PowerShell: `$env:TESTCOPY_SLOT = "b"`) and the checks use that slot's links, Supabase, database container and logins file (`e2e/testcopySlot.ts`). Default slot a.
- **Test accounts** (all `@local.test`): `testfleet-owner`, `testfleet-manager`, `testfleet-driver`, `testfleet-independent`, `testplug-customer`, `testdominion-owner`. Each slot has its own passwords, only in its file in `%USERPROFILE%\.roam-testcopy\`. Never copy them anywhere.
- **Fake data seed:** `supabase/tests/testcopy_fleet_company_checks.sql` and `supabase/seeds/testcopy_fleet_company.sql`. When the fake data doesn't match live, check live read-only, then fix the seed, not the app.
- **Scheduled jobs stay local:** every start and reset points the database's jobs at the slot's own server (`scripts/lib/testcopyJobs.mjs`), never live; `pnpm testcopy:check` guards it. The week calculator wake-up is off there (it runs on Google Cloud). With `TESTCOPY_REAL_KEYS=1` only the fuel photo reader and station-check jobs run.
- **If the local API times out:** the local `anon` role has `statement_timeout=3s`. Set it to 15s locally only (`alter role anon set statement_timeout='15s'`), then restart that slot's `supabase_rest_Goride` (`_b`, `_c`) container.
- **Known gaps:** no live ride feed (fake it), test driver not on the rides pilot, `VITE_CASH_SETTLEMENT` off (use a temporary flag-on build), and some server functions can't run on the test copy.

## Checks
- **Type check** (from the app folder): `npx tsc --noEmit -p .`. Old error counts: Driver 422 (Dec 2026); they must not go up.
- **Unit tests:** run vitest from `C:` paths in PowerShell. Bash `/c/` paths load React twice.
- **Scenario scripts:**
  - Fleet sections: `pnpm check:<section>` and `pnpm check:<section>:side-by-side`, e.g. maintenance, vehicles, settings, settlements. Report at `playwright-report/<section>-side-by-side/index.html`.
  - Shared helpers: `e2e/fleetTestcopySignIn.ts`, `e2e/fleetMaintenanceCheckHelpers.ts` (`lookProblems`, `expectGoodLook`), `e2e/fleetSideBySidePage.ts`.
  - Driver offline: `pnpm test:e2e:driver-offline` (config `playwright.driver-offline.config.ts`; `DRIVER_OFFLINE_DRIVER_URL=http://127.0.0.1:<port>` picks the preview).
  - Run with `node C:\Roam\Goride\node_modules\@playwright\test\cli.js test -c <config> <spec> --reporter=line`.
  - Delete `test-results/` afterwards.
- **Lint and change check:** `pnpm lint` and `pnpm check:change` (rules in `CLAUDE.md`).
- **Pre-push:** `git push` runs `scripts/check-before-push.mjs` automatically (`pnpm check`; `--all` runs everything). If the recon tests fail on CRLF, convert `supabase/functions` files to LF in the worktree first.
- **Deno tests** re-point `node_modules` and break local Vite: restore the shims afterwards.

## Real phone (Driver, Android)
- **Roam Plug test app:** "Roam Plug TEST" (`co.roam.plug.testcopy`): `node scripts/plug-phone-build.mjs --slot=a` builds, installs and links it over USB (link again after unplugging: `--install`). The owner tests phone apps as an installed app, never in the phone's browser. **Every scenario on the real phone:** `node node_modules/@playwright/test/cli.js test -c scripts/plug-real-phone.config.ts` (98 checks, about 23 minutes; the phone stays plugged in, unlocked and untouched).
- **Test app:** "Roam Driver TEST" (`co.roamenterprise.driver.testcopy`, debug, sign-in link `co.roamenterprise.driver.testcopy://login`).
  - Build and install: `node scripts/driver-phone-build.mjs` (install only: `--install`). It also links USB with `adb reverse tcp:54398`; re-run after a phone restart.
  - The APK is at `%USERPROFILE%\.roam-testcopy\roam-driver-test.apk`.
- **Roam Fleet too:** add `--app=fleet` for "Roam Fleet TEST" (`co.roamenterprise.fleet.testcopy`), same relay. Checklist: `docs/fleet-screens-phone-checklist.md`.
- **Relay:** `node scripts/driver-phone-relay.mjs` (port 54398 → test copy 54321). "No signal": `curl "http://127.0.0.1:54398/__ctl?signal=off"` (`on` to undo). `?loseReplies=N` fakes lost replies.
- **Switch:** `-ProamTestcopy` in `apps/driver/android/app/build.gradle` plus `CAP_TESTCOPY=1` in `apps/driver/capacitor.config.ts`. `apps/driver/scripts/build-android-aab.mjs` refuses to bundle while test-copy web files are in the Android project.
- **Owner's part:** plug in by USB, turn on Developer options and USB debugging, tap Allow, and sign in with `testfleet-driver` on the phone.
- **Example checklist:** `docs/driver-offline-phone-checklist.md`.

## Database changes (Phase 10)
- **Files:** `supabase/migrations/YYYYMMDDHHMMSS_<name>.sql`, created with `npx supabase migration new <name>` at the real current UTC time. Never a future date (CI's `scripts/validate-migration-sql.mjs` fails it).
- **To live:** the owner pastes the SQL into the Supabase SQL editor. The pasted copy ends with the logbook `INSERT INTO supabase_migrations.schema_migrations … ON CONFLICT (version) DO NOTHING;`. **The committed file never contains that line.**
- **SQL already run on production** gets its migration file onto main first, in its own small PR.
- **Protections:** the Ledger Disk IO guardrails in `CLAUDE.md`. Never turn on `log_temp_files` or restart the database; keep the `pgss-daily-reset` and `ledger-io-snapshots-hourly` jobs; use unitless kB for role memory.
- **New `fleet.*` columns** must also be added to their explicit-column views.

## Photos of deleted accounts
- **Every night** `evidence-cleanup` tries again to delete the files listed in `explorer.file_to_delete` (photos the file store wouldn't delete when the account went). A row stays until its file is gone.
- **Photos left by accounts deleted before 30 Dec 2026** are only looked for when asked: call `evidence-cleanup?photosOfNobody=count` with the job's own secret header. It looks at 2,000 stored photos and only counts. Add `&after=<next from the answer>` for the following ones. `=delete` deletes them for good, so ask the owner first.

## Release (Phase 10)
- **GitHub:** `gh` CLI. The repo is public, so never commit secrets. Wait for CI yourself.
- **What a merge deploys:** a merge that touches `supabase/functions/**`, `supabase/config.toml` or the shared core packages redeploys **all** edge functions from main (docs-only merges deploy nothing). Before merging, check every worktree (`git worktree list`) for deployed-but-not-on-main work. New function folders aren't in the fixed deploy list until added.
- **After merge:** `git -C C:/Roam/Goride pull --ff-only`. If it refuses, change nothing and tell the owner why.
- **Web:** Vercel (`vercel` CLI). A merge to main builds the changed apps; branch deploys are off.
- **Android (from `C:/Roam/Goride`):**
  - `pnpm cap:<app>:release` (bumps the version and syncs), then `pnpm cap:<app>:aab`. The bundle lands at `apps/<app>/android/app/release/app-release.aab`.
  - Check Play's last version code first.
  - Keep the R8 keep rules for `com.getcapacitor.annotation.*` in `proguard-rules.pro`.
  - The owner uploads and keeps the signing keys.
- **iPhone:** in progress; start at `docs/ios-app-store-progress.md` in the `C:/Roam/goride-ios-store` worktree (not on main yet).
- **Monitoring:** Sentry (e.g. ROAM-DRIVER issues).
- **Supabase audits:** also update Notion (CLAUDE.md "Supabase audits go to Notion").

## Clean up (Phase 11)
- Stop the preview and test servers this session started, by their own task id, and check the port is free.
- Ask the owner before removing `C:/Roam/goride-<job>` and branch `<job>`. Only after a yes: `git worktree remove` and delete the merged branch.

## Known traps
| Trap | What to do |
|---|---|
| Three copies on 3002/3003/3004 had the owner testing the wrong one | One session, one copy, one port. |
| Stash + pop rewrote line endings on 49 files | Never stash. |
| Driver build 33 crashed on open (R8) | Keep rules; real-phone check before release. |
| A merge undid a deployed edge function | Check the worktrees before merging. |
| The logbook line in a committed migration broke CI | Pasted SQL only. |
| Airplane mode didn't cut a USB-linked phone | Relay off too. |
| `supabase config push` would overwrite the live sign-in URLs | Don't push config just for the redirect list (CLAUDE.md). |
