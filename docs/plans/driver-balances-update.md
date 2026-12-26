# Roam Driver: gas card and toll balances, and the update panel

Branch `driver-balances-update`, worktree `C:/Roam/goride-driver-balances-update`, test copy slot B (Driver http://127.0.0.1:5192).

## Where we stopped (25 Dec 2026)
**Live 25 Dec 2026 (PR #219): database, server and web.** Left: the owner uploads Driver 41 (1.0.40) to Play, then the real-phone test of the update window. The order used:
1. Merge to main (redeploys the server; `fleet-ops` has the new route, `fleet-core` the settings).
2. Run `supabase/migrations/20261225210247_driver_gas_card.sql` on production, ending with the logbook line:
   `INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('20261225210247', 'driver_gas_card') ON CONFLICT (version) DO NOTHING;`
   (Before the deploy is safest: until it is run, the balances cannot be read and the tiles stay hidden.)
3. Upload Roam Driver to Play. Installed versions don't have the panel: tell drivers to update one last time.
4. Prove Google's own update window: internal testing track, one real phone, two versions.

iPhone: the panel stays off until `APPLE_ID` in `apps/driver/src/services/appUpdate.ts` holds the App Store number.

## What a driver sees
- Home, fleet drivers only, right under the gauges: **Gas card** and **Toll tag**, each with its own time. Tap for details.
- Gas card = what is left on the card of the driver's own car (else their own rental card); lower when the fleet's account has less. Never the fleet's total.
- Low: gas card under a fifth of its limit; tag under its own mark, else the fleet's, else J$500.
- **A new version is ready**: only when Google Play has one. Later = asked again next day. Waits for trips, fuel logs, hand-overs and open sheets.
- **Update to keep going**: only below "Oldest version allowed" (Driver Admin > Platform Settings > App version).

## Removed from Home (owner, 25 Dec)
Accepted, Rating and the car card. The car stays in the menu under My Vehicle.

## Who can do what
| | Balances | App version settings |
|---|---|---|
| Fleet driver | own car's card and tag only | no |
| Independent driver | nothing shown | no |
| Signed out | refused | reads the public rules only |
| Driver Admin / platform staff | no | read and change |

## Checks
`e2e/driver-offline/home-balances.spec.ts` (15), `app-update.spec.ts` (15), `app-version-admin.spec.ts` (2), unit tests beside the code, `supabase/tests/gas_card_balance_checks.sql`.
Can't run on the test copy: Google's real update window, and the App Store on an iPhone.
