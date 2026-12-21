/backend-engineer

Use my skills too: be-domain, be-validation, arch-data, sec-access, ops-migrations, qa-tester.

# Job: Dominion Fuel revamp, Part 2 (S2), the DATABASE share

Repo: C:\Roam\Goride (read its CLAUDE.md first; its rules win).
Plan: docs/plans/dominion-fuel-revamp.md. Read §6 Rules 5 and 6, §7 (the `price_is_live` line), §11 findings 7, 9 and 10, and §14 (S2).
Part 1 (Station checks) is live on main: migration `20261221203650_station_checks.sql` shows the style (grants, RLS, search_path, one transaction, SQL tests in `supabase/tests/station_check_checks.sql`).

Claude is building the other half of S2 at the same time in `C:/Roam/goride-dominion-fuel-revamp` (Dominion server: `supabase/functions/explorer/*` and `apps/admin/*`). **Do not edit those folders.** Your share is SQL only: `supabase/migrations/` (one new file) and `supabase/tests/` (one new file). Claude's half adds `supabase/migrations/20261221234409_price_engine_fix_price.sql` (a new price-per-litre fix); leave it alone. Claude's server now calls `places.merge_place` for every duplicate and `places.verify_station` for every station verify, so keep both signatures and answers exactly as they are.

## Your own copy first

```
git -C C:/Roam/Goride fetch origin
git -C C:/Roam/Goride worktree add -b fuel-s2-db C:/Roam/goride-fuel-s2-db origin/main
```
Do every edit, test and commit in `C:/Roam/goride-fuel-s2-db`. Never edit or switch branches in C:/Roam/Goride. Never run `git stash`, `git checkout -- .` or `git reset --hard`.

## What to build

1. **One "live price" rule (finding 9, Rule 6).**
   - Add one function `places.price_is_live(...)`: live means `valid_until > now()` AND not outdated. Read `places.price_current` on the test copy to pick the exact columns.
   - Every place that decides "live" today must call it, and nothing else may decide it: `places.station_list_row`, `places.fuel_overview`, `places.price_engine_overview`, `places.price_engine_health`, `places.station_analytics`. Read each one's CURRENT definition from the database (later migrations replaced the early files), then change only the live test.
   - `public_place` / `refresh_public_place` and the publish/daily jobs: check them; if they decide "live" the same way, use the function there too. Say in the report which ones you changed and which you left, and why.

2. **One station count (finding 10).** Every station total in `fuel_overview`, `price_engine_overview` and `station_analytics` reads `places.station_list_row` with the same filter, so the three pages always show the same number. Keep every output field name and shape the same (Dominion screens read them).

3. **Merge moves everything (finding 7, Rule 5).** Keep `places.merge_place(p_keep text, p_drop text, p_reason text, p_actor text)` with the SAME signature (the Dominion route calls it). On top of what it does today (aliases, facilities, mark the other `duplicate`):
   - Price reports: `places.price_report.place_id` drop → keep (and anything else in `places` that points at a place id: find them all with the foreign keys and columns named `place_id`).
   - Current prices: keep the newest per grade on the kept station; don't leave two.
   - Station checks (`places.station_check`): an open check on the dropped station moves to the kept one. Only one open check per station is allowed (unique index): if the kept station already has one, move the items into it and close the other as `linked` with the reason.
   - Fill links in `fleet.transactions` (KV rows `transaction:<id>`, station id in the JSON payload): move them ONLY if you can do it without reading the whole table (use an index or the `places.station_check_item` rows). If you can't, don't do it; say so in the report and I'll decide.
   - Never change any fill's amount, litres or odometer (Rule 10).
   - Both stations' `refresh_public_place` at the end. All of it in one transaction.

4. **Verify gate: "pin checked or moved" (Rule 4).** `places.station_verify_missing` (from Part 1) counts only `pin_state = 'confirmed'` as checked. Staff can also mark a pin `offset` (moved on purpose), so accept `confirmed` OR `offset`. Change only that line; keep the function's name, arguments and the exact missing-item words ('Name', 'Brand', 'Pin inside Jamaica', 'Pin checked', 'No duplicate nearby'), because the Dominion server shows them as they are.

5. **SQL checks:** new file `supabase/tests/fuel_station_rules_checks.sql`, written like `station_check_checks.sql` (fails with a clear message, cleans up after itself):
   - The live-price count is the same from `station_list_row`, `fuel_overview` and `price_engine_overview`.
   - The station total is the same from all three.
   - A merge moves aliases, facilities, price reports, current prices and an open check; the kept station ends with one open check at most.
   - A refused merge (same id twice, blank reason) changes nothing.
   - Grants: `price_is_live` and `merge_place` cannot be run by anon or authenticated.
   - Prove the checks can fail: break one line on purpose, see the check fail, put it back.

## Migration rules

- Make the file with `npx supabase migration new fuel_s2_station_rules` (real current UTC time; never a future date).
- Security definer functions get `set search_path`; `revoke all ... from public, anon, authenticated`; grant to service_role.
- End the file with `notify pgrst, 'reload schema';`.
- **Never** put the `supabase_migrations.schema_migrations` INSERT line in the committed file.

## Test on the test copy, slot C (never live data)

- `pnpm testcopy:slots` first. Use slot **C** only (slot B is Claude's, slot A is someone else's). If C is held by someone else, stop and tell me.
- `pnpm testcopy --slot=c --built --only=admin` from your copy.
- Starting from kept data does NOT load new migrations: apply yours yourself:
  `MSYS_NO_PATHCONV=1 docker exec -i supabase_db_Goride_c psql -U postgres -v ON_ERROR_STOP=1 -q < supabase/migrations/<your file>.sql`
  The Part 1 migration must be there too; if `places.station_check` is missing, apply `20261221203650_station_checks.sql` first.
- Run your SQL checks and `supabase/tests/station_check_checks.sql` (Part 1 must still pass).
- `pnpm testcopy:stop --slot=c` when you're done.

## Hard limits

- No production writes of any kind (no SQL on the live project, no deploys). Read-only selects on live are fine for checking real data shapes.
- No push, no PR, no merge.
- Test-copy passwords stay in `%USERPROFILE%\.roam-testcopy\logins-c.json`; never copy them anywhere.

## Report back (short, plain words)

- Branch and commit id.
- Links to every file you changed.
- For each of the 4 jobs: done or not, and anything you chose not to do and why.
- Test results: "N of M checks pass" for your file and for `station_check_checks.sql`.
- The exact SQL to paste on production: your migration's content plus, at the very end, this line:
  `INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('<your version>', 'fuel_s2_station_rules') ON CONFLICT (version) DO NOTHING;`
