# Test copy: rules for AI agents (Claude, DSH)

Use this whenever you need to sign in to Roam Fleet, Roam Driver, Roam Plug or Dominion to look at
screens, click through flows or test a change. It is a **separate copy on this computer** with fake
data only. Nothing you do here can reach live data or real money.

## Start it
0. Claim your own slot: `pnpm testcopy:slots` shows slots a, b and c (free or held, by whom). Pick a
   free one and add `--slot=<id>` to EVERY command below (and set `TESTCOPY_SLOT=<id>` for Playwright).
   Never touch a slot another session holds. Slot b links are 5190-5193, slot c 5200-5203; the links
   below are slot a. Each slot has its own logins file (`logins-b.json`, `logins-c.json`).
1. Docker Desktop must be running.
2. From the repo root: `pnpm testcopy` (in a git worktree: `pnpm testcopy --built`). This starts
   all 4 apps on one shared fake database, so a change made in one app shows up in the others.
3. First time on a computer, or to wipe and start fresh: `pnpm testcopy:reset`.
4. Before testing, `pnpm testcopy:check` must say "healthy". If a rule fails, the fake data is
   wrong, not the app: fix the seed first.
5. When you are done: `pnpm testcopy:stop --slot=<id>` (frees the slot; its data is kept).

## Links
| App | Link |
|---|---|
| Dominion | http://127.0.0.1:5180 |
| Roam Fleet | http://127.0.0.1:5181 |
| Roam Fleet Admin | http://127.0.0.1:5181/admin |
| Roam Driver | http://127.0.0.1:5182 |
| Roam Plug | http://127.0.0.1:5183 |

## Logins
Read them from the private file `%USERPROFILE%\.roam-testcopy\logins.json` (outside the repo).
Never copy a password from that file into the repo, a doc, a commit, an issue or a chat report.

| App | Email | Who |
|---|---|---|
| Roam Fleet | testfleet-owner@local.test | Owner of the fake company "Harbour Test Fleet" |
| Roam Fleet | testfleet-manager@local.test | Manager in the same company |
| Roam Driver | testfleet-driver@local.test | Andre Campbell, driver in Harbour Test Fleet |
| Roam Driver | testfleet-keisha@local.test (also devon, tanya, omar, marlon, kemar) | Other drivers in Harbour Test Fleet |
| Roam Driver | testfleet-shanice@local.test | Driver whose licence has expired ("Dispatch blocked") |
| Roam Driver | testfleet-rohan@local.test | Paused driver, Inactive, no car |
| Roam Driver | testfleet-latoya@local.test | Active driver with no car |
| Roam Driver | testfleet-independent@local.test | Nadia Spence, independent driver, no company |
| Roam Plug | testplug-customer@local.test | Jordan Ellis, customer |
| Dominion | testdominion-owner@local.test | Platform owner; 6-digit code from `pnpm testcopy:code` |

## Fake data you will find
Harbour Test Fleet, built to follow the same rules as live:
- **10 drivers.** Each driver's id is their sign-in id, and each has a fleet membership and a Roam Driver profile. One is paused (Rohan).
- **9 cars.** 8 are approved in Dominion's car catalogue and handed over to their driver. 1 (4109TC) is parked, waiting for Dominion's approval.
- **About six weeks of trips** (Uber, InDrive and Roam) up to yesterday, with fare earnings.
- **Fuel and tolls:** gas-card fuel twice a week per car, and highway tolls (tag and cash).
- **Weekly driver money in every state:** settled, company owes, driver owes, cash still held.
- **Payments:** payouts and cash collections for settled weeks, each tagged to its week, plus 2 cash hand-ins with no week yet.

Dates move with today.

## Ready-made tests across apps
Each starts from the fake data as it is after `pnpm testcopy:reset`.

| # | Test | Steps |
|---|---|---|
| 1 | Car approval | Fleet → Vehicles: 4109TC is parked ("pending catalog approval"). Dominion → Vehicles → Pending catalog → Vehicles tab: the Mazda Demio is at "Needs review" → Open → "Approve — add this car". Then Fleet: 4109TC should unlock. |
| 2 | Driver joins a fleet | Fleet (owner) → Drivers → Invite driver: invite Nadia (testfleet-independent@local.test). Driver app as Nadia: accept. Fleet: Nadia is on the roster. |
| 3 | Cash hand-in | Fleet → Drivers list → click Andre or Keisha → Cash Wallet → Transaction Ledger → open "Untagged" → the tag button. The week picker lists their settlement weeks. Tag the entry to a week; that week's cash returned goes up. Or log new cash from the Driver app as Andre, then tag it in Fleet. |
| 4 | Remove from fleet | Fleet → Drivers → Rohan → Remove from Fleet: the check opens (no "not in your fleet" error). Confirm, then sign in to the Driver app as Rohan: he has no company. |
| 5 | Settle a week | Fleet → Driver Settlements: settle a "company owes" or "driver owes" week; the Driver app shows the payment for that driver. |
| 6 | Plug | Plug as Jordan: add a car and use the service flow. |

After tests 1, 2, 3 and 4 the data has changed. Run `pnpm testcopy:reset` before repeating them.

## Fixed app gaps (found in the test copy, fixed 13 Dec)
These were fixed on main (PR #111, #112, #113, #115, #116 and the cash-date fix). If you see one again, report it as a regression.
- Approving a car in Dominion's Pending catalog didn't unlock the car in Fleet.
- The Cash Wallet opened by a direct link showed no weeks.
- The Fleet Vehicles list failed if a car's catalogue model had no generation or body type.
- Roam Driver couldn't read the company name ("infinite recursion" on `organizations`).
- A week whose cash was fully written off showed as Unpaid (now "Cash cleared").
- The Log Cash week picker called a written-off week "Fully returned" (now "Settled (written off)").
- Cash Wallet dates showed one day early (Dec 6 for a Dec 7 entry), and tagged weeks showed Sunday to Saturday.

## Known app gaps (still open)
None right now. Anything odd you find is a new finding.

## Rules
- **Only ever use your slot's 127.0.0.1 links** (a 5180–5183, b 5190–5193, c 5200–5203). If a page or a sign-in goes anywhere else
  (roamfleet.co, a `*.supabase.co` address, localhost:3000), stop and report it.
- On the test copy you may click anything, including Pay, Delete, Send, Close week and Approve.
  That is what it is for.
- After a test that changed data, run `pnpm testcopy:reset` if the next test needs clean data.
- Never use the owner's own Chrome or live logins for testing when the test copy can show the screen.
- Never sign in to live with these test logins (they do not exist there).
- Real outside services (AI pictures, Cloudflare R2 storage) are off on the test copy. Do not turn
  them on (`TESTCOPY_REAL_KEYS=1`) unless the owner asks in chat.
- Stop the servers you started when you finish (`pnpm testcopy:stop`).

## If something is missing
A screen that is empty on the test copy may just need fake data. Add it to
`supabase/seeds/testcopy_fleet_company.sql` (fake names only, no passwords), run
`pnpm testcopy:reset`, and check the screen again.

**Copy live's rules, not just its looks.** Before adding rows, look at how the real server writes
them (for example `linkDriverToFleet` in `supabase/functions/_fleet-server/workforce_link.ts`). If
the new data must follow a rule, add that rule to `supabase/tests/testcopy_fleet_company_checks.sql`
so `pnpm testcopy:check` (and CI) catch it if it breaks.
