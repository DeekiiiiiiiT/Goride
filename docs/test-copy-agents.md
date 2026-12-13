# Test copy: rules for AI agents (Claude, DSH)

Use this whenever you need to sign in to Roam Fleet, Roam Driver, Roam Plug or Dominion to look at
screens, click through flows or test a change. It is a **separate copy on this computer** with fake
data only. Nothing you do here can reach live data or real money.

## Start it
1. Docker Desktop must be running.
2. From the repo root: `pnpm testcopy` (in a git worktree: `pnpm testcopy --built`).
3. First time on a computer, or to wipe and start fresh: `pnpm testcopy:reset`.
4. When you are done: `pnpm testcopy:stop`.

## Links
| App | Link |
|---|---|
| Dominion | http://127.0.0.1:5180 |
| Roam Fleet | http://127.0.0.1:5181 |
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
| Roam Driver | testfleet-independent@local.test | Nadia Spence, independent driver |
| Roam Plug | testplug-customer@local.test | Jordan Ellis, customer |
| Dominion | testdominion-owner@local.test | Platform owner; 6-digit code from `pnpm testcopy:code` |

## Fake data you will find
Harbour Test Fleet: 10 drivers (one inactive), 8 cars, about six weeks of Uber, InDrive and Roam
trips up to yesterday, fare earnings, gas-card fuel twice a week per car, highway tolls (tag and
cash), weekly driver money in every state (settled, company owes, driver owes, cash still held)
and the payouts and cash collections for settled weeks. Dates move with today.

## Rules
- **Only ever use the 127.0.0.1:5180–5183 links.** If a page or a sign-in goes anywhere else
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
