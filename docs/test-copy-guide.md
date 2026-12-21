# Test copy (local only)

A **separate** Roam on your computer: its own database (in Docker) with **fake data only**, and the
four apps on their own links. It never uses your normal settings or live keys, and **nothing you
do here touches your real data**. AI agents use it too: see `docs/test-copy-agents.md`.

## Commands (from the repo folder)
- **Start:** `pnpm testcopy`
- **Wipe and rebuild the fake data:** `pnpm testcopy:reset` (do this once the first time)
- **Check the fake data still follows live's rules:** `pnpm testcopy:check` (runs on its own after every reset)
- **Dominion 6-digit code:** `pnpm testcopy:code`
- **Stop:** `pnpm testcopy:stop`

Docker Desktop must be open first. In a git worktree use `pnpm testcopy --built` (Fleet's dev
server cannot start in a worktree).

## Links
| App | Link |
|---|---|
| Dominion | http://127.0.0.1:5180 |
| Roam Fleet | http://127.0.0.1:5181 |
| Roam Driver | http://127.0.0.1:5182 |
| Roam Plug | http://127.0.0.1:5183 |

## Slots (one test copy per session)
There are three separate test copies, called slots. The links above are slot **a**. Slot **b** uses
5190 (Dominion), 5191 (Fleet), 5192 (Driver), 5193 (Plug); slot **c** uses 5200 to 5203. Each slot has
its own fake data and its own logins file (`logins-b.json`, `logins-c.json`).

- **Who is using which:** `pnpm testcopy:slots`
- **Use a slot:** add `--slot=b` to any command above, for example `pnpm testcopy --slot=b --built`.
  A slot another session is using is refused, with its name.
- **Free it when done:** `pnpm testcopy:stop --slot=b` (the fake data is kept for next time).

Your normal apps stay on their own ports (3000 RoamFleet, 3001/5173 Dominion, …). The test copy
never starts or stops them.

## Logins
The passwords are made on your computer and kept in a private file outside the repo:
`C:\Users\<you>\.roam-testcopy\logins.json`. Open it to see them. They only work on the test copy.

| App | Email | Who |
|---|---|---|
| Roam Fleet | testfleet-owner@local.test | Owner of "Harbour Test Fleet" |
| Roam Fleet | testfleet-manager@local.test | Manager |
| Roam Driver | testfleet-driver@local.test | Andre Campbell (fleet driver) |
| Roam Driver | testfleet-keisha@local.test, testfleet-devon@local.test, … | The other 9 fleet drivers: testfleet- plus their first name (Keisha, Devon, Tanya, Omar, Shanice, Marlon, Rohan, Kemar, Latoya) |
| Roam Driver | testfleet-independent@local.test | Nadia Spence (independent driver) |
| Roam Plug | testplug-customer@local.test | Jordan Ellis (customer) |
| Dominion | testdominion-owner@local.test | Platform owner (code: `pnpm testcopy:code`) |

Older accounts used by the automated tests (`mm-p01-…`, `mm-f01-…`, `testcopy-driver`,
`testcopy-customer`) are still there; their details are in the e2e fixture files.

## Fake data
"Harbour Test Fleet": 10 drivers (each can sign in to Roam Driver), 9 cars, about six weeks of
Uber / InDrive / Roam trips, fuel, tolls, cash held, weekly settlements in every state and payouts.
Dates follow today. One car (4109TC, Mazda Demio) is parked, waiting for Dominion to approve it.
It is built by `supabase/seeds/testcopy_fleet_company.sql`. Ready-made tests that cross apps are
listed in `docs/test-copy-agents.md`.

## Safety
- Every app in test mode refuses to start if any setting points at a live server.
- Error reports from the test copy are switched off.
- Real outside services (AI pictures, R2 storage) are off unless you start with
  `TESTCOPY_REAL_KEYS=1`.

## Won't start
- "Docker Desktop is not running": open Docker Desktop and wait until it says running.
- "Test copy safety lock": run `pnpm testcopy` again from the repo folder; it rewrites the safe settings.
- A port is busy: `pnpm testcopy:stop`, then `pnpm testcopy`.
- After pulling new database changes: `pnpm testcopy:reset`.
- Reset ends with "health check failed": the fake data broke one of live's rules. The message names
  the rule and the fix.
- An app build stops with esbuild "Access is denied": run it again. Test builds already use the
  slower terser minifier to avoid this.
