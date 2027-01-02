# Roam — app pack

This repository is built with the **Vibe Coder App Factory** (`C:/Users/deeki/.dsh/factory` on the owner's PC; private copy at github.com/DeekiiiiiiiT/app-factory; version v0.9). Read this file and `runbook.md` first, then follow the factory playbook (`core/playbook.md`). **This pack and `CLAUDE.md` win over factory rules.** The short binding project rules (worktrees, test copy, migrations, Disk IO guardrails) stay in the root `CLAUDE.md`; this pack doesn't repeat them.

## What it is
- **One sentence:** a Jamaican rideshare fleet owner runs cars, drivers, trips, fuel, tolls, maintenance and money from one place, and drivers do their part from their phone.
- **Industry:** transport (rideshare fleet).
- **Users:** fleet owner and manager (desktop and phone), fleet drivers and independent drivers (phone), platform admin (desktop).
- **Main measure of success:** the owner closes each week with every trip, fill, toll and cash payment matched, and no hand work.

### The apps in focus
Only these 4 are being worked on. Everything else in `apps/` is out of scope (CLAUDE.md "Focus apps").

| App | Folder | Who | Devices | Theme concept |
|---|---|---|---|---|
| **Roam Fleet** | `apps/fleet` | fleet owner and manager | desktop + phone | new look: Roam dusk gradient (see Look) |
| **Roam Driver** | `apps/driver` | drivers | **phone only** (iPad and the web copy show the phone layout) | **Cockpit**: the phone is the driver's futuristic car dashboard |
| **Roam Dominion** | `apps/admin` | platform admin | desktop + phone | new colourful look (see Look) |
| **Roam Plug** | `apps/plug` | everyone on the road, on foot or driving | phone layout everywhere | Transit signs (see Look) |
| **Roam Plug Partners** | `apps/partners` | auto parts stores, plus Roam staff at `/admin` | phone + tablet + desktop | Holo Parts Vault |

Shared code (`packages/`, `supabase/`) is in scope only where one of these apps uses it.

## Team
| Role | Who |
|---|---|
| Owner | the business owner (not a coder: short, plain chat; one step at a time; never asked to hand-click tests) |
| Builder (plans, builds **all screens**, runs every check) | Claude Code |
| Checker | a separate Claude review pass (`/code-review`), or DSH for a second opinion |
| Helpers | DSH (DeepSeek Harness): server routes, data, plain logic and tests, prompt drafts. Claude can't message DSH; it gives the owner a prompt to paste. |

## Tech
- **Stack:** `libraries/stacks/supabase-react-capacitor` (Supabase project `csfllzzastacofsvcdsc`, pnpm monorepo, React + Vite, Capacitor Android; iOS in progress).
- **Capabilities used:** accounting (Fleet money, settlements, reconciliation, statements), growth (deep links, push, store), phone-store release (Driver, Fleet, Plug on Google Play).
- **File storage:** Cloudflare R2 (all Supabase buckets were removed on 3 Dec 2026).
- **Real data lives only in** Fleet, Driver and Dominion. Every other app's data is test data.

## Look
- **House style:** `libraries/design/house-styles/owner.md`.
- **Roam Driver, Cockpit:**
  - Smoked emerald glass with emerald and mint light lines, arc gauges and tabular read-outs.
  - Home is the instrument cluster, money pages are trip computers, fuel and tolls are refuel gauges, the car kit is the glovebox, Profile and Settings are the seat settings.
  - Emerald brand colours. Daylight mode is pale frosted mint-white glass.
  - Code: `apps/driver/src/styles/cockpit.css` and `apps/driver/src/components/cockpit/`.
  - Brand block: `docs/stitch/driver-redesign-01-*-phone-prompt.txt`.
- **Roam Fleet:**
  - The BRAND IDENTITY block in `docs/stitch/driver-section-fleet-web-prompt.txt`: Roam dusk gradient `#4f46e5 → #0ea5e9`, colour-washed canvas, white 24px cards with soft colourful shadows, per-person gradient avatars, Plus Jakarta Sans + Inter, no mono, light only, 48px buttons, 76px two-line rows.
  - **The desktop top navigation stays exactly as it is.** Port page content only.
- **Roam Fleet Admin** (inside `apps/fleet`): the revamp look in `docs/stitch/fleet-admin-revamp-prompt.txt`.
- **Roam Plug Partners, Holo Parts Vault** (chosen 22 Dec 2026): a futuristic parts vault seen through a heads-up display. Deep navy smoked glass, electric cyan light lines, violet accent, an outline icon for every part type, ring gauges for stock, moves as a live feed, sections as vault doors (Coming soon ones sealed). Dark first; light is frosted white glass. Theme file: factory `libraries/design/themes/holo-parts-vault.json`, tokens in `docs/app-pack/themes/holo-parts-vault/`. Prompts: `docs/stitch/plug-partners-*-prompt.txt`.
- **Roam Dominion:** the new look in `docs/stitch/manuals-library-dominion-prompt.txt` (gradient canvas, glass panels, per-maker colour worlds, glowing status colours, Plus Jakarta Sans). Colour names go dark in admin dark mode; paint new pages' own backgrounds.
- **Dominion Places and Maps (approved 24 Dec 2026):** colour icons. Each thing gets one Fluent Emoji flat picture on a soft tinted tile, the same picture everywhere; buttons use Lucide line icons. Code: `packages/platform-ops-ui/src/places/look/` (scope `.pm`), pictures in `apps/admin/public/icons/places/`. Prompts: `docs/stitch/places-maps-dominion-web-prompt.txt` and `-phone-prompt.txt`.
- **Roam Plug, Transit signs** (chosen 25 Dec 2026, for the full revamp; live 25 Dec 2026): the clearest city transit signs, made friendly. White cards on a cool pale canvas, bold signal blue, every route a coloured line, every place a sign, every fare a ticket. No country in the branding. Light first, dark designed. Phone layout only. Tokens in `docs/app-pack/themes/transit-signs/`. Prompts: `docs/stitch/plug-revamp-phone-prompt.txt`.
- **Roam Plug website, Open Road** (asked for by the owner 29 Dec 2026, sample built, not live): a futuristic road at night that drives to sunrise; joins getting around, vehicle care and travel. Full 3D on Home only. Always dark. The app keeps Transit signs. Theme file: factory `libraries/design/themes/open-road.json`, tokens in `docs/app-pack/themes/open-road/`. Prompts: `docs/stitch/plug-website-*-prompt.txt`.
- **Roam Plug Admin, Control Tower** (chosen 26 Dec 2026, not built yet): the control room behind Roam Plug's transit signs. A deep indigo wall board with a live line map, signal yellow for what needs you, lists as departure boards, forms as tickets. Light first, dark designed. Theme and code colours: `docs/app-pack/themes/control-tower/`. Prompts: `docs/stitch/plug-admin-*-prompt.txt`.
- **Every redesign starts a fresh Stitch project.** Never copy the old look (old `DESIGN.md`, `globals.css`, older prompts).
- **Stitch drawings:** desktop (Web) + phone (App) only, no tablet. Driver gets phone only.
- **Fleet, Fleet Admin and Dominion looks are not factory themes yet:** their colours live in the Stitch brand blocks named above. Design prompts paste that block. Turning each into a theme file (factory theme-standard, "Bringing in an app's existing look") is open work.
- **Modes:** Driver light and dark (dark first); Fleet light only (see design-overrides); Dominion light and dark.
- **Design prompts folder:** `docs/stitch/` (`<feature>-<app>-<device>-prompt.txt`).
- **Approved exports:** in Downloads (`stitch_<project> …`), recorded in each job's build checklist.

## Local settings
- **Language:** English (Jamaica). Plain words, little text.
- **Currency:** Jamaican dollars, always written **J$** (e.g. J$12,400). Never a bare `$`, **except in Roam Plug**, which shows `$12,400` (owner, 1 Jan 2027; still stored as `J$`, and Plug Admin keeps J$). Negative: "J$500 owed". One formatter per app (Driver: `jmd` in `components/cockpit/money.ts`).
- **Country:** Jamaica only. Sample data uses Jamaican places and names. Never other countries' places, logos or brands.
- **Weeks:** pay and recon weeks run Monday to Sunday and are shown as ranges (Driver Cockpit: "Mon 14 – Sun 20 Dec 2026", from `components/cockpit/weekRange.ts`). Monthly figures split weeks by day.
- **Time zone:** America/Jamaica.
- **Units:** km, litres. Dates like "Sat 19 Dec 2026".

## Screens map
Where each app lists its screens (read the file; it's the source of truth):
- **Fleet:** `apps/fleet/src/navigation/pageRegistry.ts` (every page, its route and menu group). Vehicle-related work (service, tyres, parts, odometer) lives under Maintenance / the vehicle's own page.
- **Driver:** `apps/driver/src/App.tsx` (page switch) ; bottom bar in `components/layout/DriverShell.tsx`, its items in `config/navigation.ts`.
- **Dominion:** `apps/admin/src/App.tsx`.
- **Plug:** `apps/plug/src/App.tsx` (router).

## Account (tenancy)
- **Fleet:** one company (organisation) per fleet; strict company isolation, a company never sees another's data. Drivers belong to a company or are independent.

## Active jobs
Who is working on what right now (factory playbook Phase 0, step 5). Each line: job · worktree / branch · what it touches.
- packages-by-line · `C:/Roam/goride-packages-by-line` / `packages-by-line` · Roam Fleet packages for each service, Rideshare and Rental (`fleet.plan_*`, `apps/fleet/src/admin/packages`, `plan_routes.ts`, `rush_rollout_admin.ts`, the old Delivery checkout removed). Parts 1 to 4, off for customers until Open for sale (2 Jan 2027)
- plug-fuel-near · `C:/Roam/goride-plug-fuel-near` / `plug-fuel-near` · Roam Plug gas stations (distance limit, live location, prices on pins; plan `docs/plans/plug-fuel-near.md`) and the simpler Roam Plug: one Spending page, fewer cards on every page, companies' logos, and the daily alerts in turns (plan `docs/plans/plug-simpler.md`). `apps/plug`, `platform-catalog`, `explorer/my_vehicle.ts`, new table `explorer.car_cost`, privacy page, Fleet and Driver station list. Built, not live (1 Jan 2027)
- plug-mechanics · `C:/Roam/goride-plug-mechanics` / `plug-mechanics` · ordering a car service in Roam Plug, sent to a mechanic shop in Partners (`apps/plug`, `apps/partners`, Plug Admin, `partners`, `explorer`, `platform-catalog`). Slice 1 being built (31 Dec 2026)
- two-car-booklets · `.claude/worktrees/two-car-booklets-faaa6b` / `claude/two-car-booklets-faaa6b` · Dominion "Add car documents": a booklet that names two cars is confirmed version by version (`manuals/batch`, `maintenance_manual_car_choice.ts`, one migration that goes on live before the server). Built and tested, not live (31 Dec 2026)
- fleet-signup-kind · `.claude/worktrees/fleet-signup-products-b04c89` / `claude/fleet-signup-products-b04c89` · Roam Fleet sign-up asks what you run (`apps/fleet/src/components/auth`, `fleet_owner_provision.ts`, `/signup`). Built and tested, not live (30 Dec 2026)
- data-quality-redesign · `C:/Roam/goride-data-quality-redesign` / `data-quality-redesign` · Dominion Vehicles → Data quality: new screens, `vehicle_quality_routes.ts`, one migration, old page and its routes removed (30 Dec 2026)
- plug-home · `C:/Roam/goride-plug-home` / `plug-home` · Roam Plug Home, own buttons, fuel logging and sign-up (`apps/plug`, `explorer`, `platform-catalog`, Plug Admin). Home and fuel going live; sign-up asks not started (29 Dec 2026)
- guard-and-lint · `C:/Roam/goride-guard-lint` / `guard-and-lint` · lint and the change check on every push (`eslint.config.mjs`, `scripts/check-change.mjs`, `scripts/check-before-push.mjs`, `ci.yml`, `package.json`). Also fixes the Fleet statement screen crash (29 Dec 2026)
- plug-own-map · `.claude/worktrees/plug-own-map-ce2ff3` / `claude/plug-own-map-ce2ff3` · our own map background, shared by every app (`packages/street-map`, `apps/plug` maps, `scripts/street-map-*`, `scripts/testcopy-files.mjs`). Map files live; Roam Plug 6 (1.0.5) goes to Play (29 Dec 2026)
- parts-catalogue-layout · `C:/Roam/goride-parts-catalogue-layout` / `parts-catalogue-layout` · Dominion parts car page by the maker's catalogue sections and drawings, saved-page import, `platform-catalog`. LIVE 29 Dec 2026
- plug-website · `C:/Roam/goride-plug-website` / `plug-website` · a real website at roamplug.app; the browser version of the app goes away: app stores only (`apps/plug` build, host rules, share links, password email). Built and tested on its own copy, not live (29 Dec 2026)
- plug-admin · `.claude/worktrees/vigorous-kapitsa-55c4c6` / `claude/vigorous-kapitsa-55c4c6` · one admin for Roam Plug and Partners, and asking a shop to hold a part (`apps/plug`, `apps/partners`, `explorer`, `partners`). Plan only so far (26 Dec 2026)
- plug-revamp-plan · `C:/Roam/goride-plug-revamp-plan` / `plug-revamp-plan` · the full Roam Plug revamp (all of `apps/plug`, later the `explorer` and `platform-catalog` calls, places gaining a country, and Dominion routes and fares). Plan and drawings only so far (25 Dec 2026)
- part-schedules-revamp · `C:/Roam/goride-part-schedules` / `part-schedules-revamp` · Dominion Service schedules (page maintenance-templates), the maintenance master server routes, the tab row on Manuals, Jobs and Supplies (25 Dec 2026)
- plug-partners-plan · `C:/Roam/goride-plug-partners-plan` / `plug-partners-plan` · the new Roam Plug Partners app (Auto Parts): database, server and screens built on test copy slot C, not live (22 Dec 2026)
- dominion-fuel-revamp · `C:/Roam/goride-dominion-fuel-revamp` / `dominion-fuel-revamp` · Dominion Fuel pages, places.* station + price functions, Fleet fuel auto-approve / station hold (21 Dec 2026)

## Domain rules
Each rule binds every screen and server change. Reasons are in the owner's memory notes.
- **Rideshare only for now.** Fleet's delivery side (couriers, deliveries, supply health) is parked: no screens or fixes.
- **Staff in Fleet may type amounts** where there is no photo or to correct a read; a receipt photo is still attached where one exists.
- **Drivers never type numbers a photo can give.** Fuel, toll, maintenance and receipt amounts are read from the photo (server or Fleet). A bad read means retaking the photo; Fleet fixes numbers in its review queues. Trip fare is still typed (there's no receipt).
- **Drivers never delete logs.** No Remove, Delete or Clear on anything a driver saved, offline lists included. "Cancel" only before Save. An item leaves the phone only when the server confirms it.
- **Logged cash is the full record.** Never ask whether a driver paid outside the app; an unpaid balance with no logged payment is unpaid.
- **The passenger always pays the toll**, never the fleet. Platforms are only channels to get it back: Uber refunds on the trip line, InDrive is cash collected by the driver, Roam rides charge the rider.
- **Driver pay is a cost.** Every profit figure is after driver pay. Driver share never includes tips.
- **Platform uploads find their driver by ID** (e.g. the Uber driver UUID on the Profile), never by a picker.
- **Dominion is master data only.** It feeds Fleet and Fleet Admin one way. Dominion screens never show customer cars, fleets, jobs or app activity.
- **The car maker's manual is law** for specs; the catalogue gets corrected to match it. Parts are "Confirmed" only from the owner's trusted sources (maker catalogues; two independent part makers).
- **Normal people, not mechanics.** Cars are picked by make → model → year (then a plain-words version); never codes. Customer screens never talk about Roam's database or coverage.
- **Strict company isolation in Fleet:** one company never sees another's data.

## Money model (for the accounting capability)
**Driver settlement, per week:**
```
Platform and cash income for the week
x driver share %                         = driver's share
- fuel driver share                      (per the fuel rule)
- tolls charged to the driver            (not refunded by the platform)
- agreed repair / damage deductions      (with a work order)
+ tips paid to the driver                (never inside the share)
= driver earned
- cash the driver collected and kept     (from trips paid in cash)
+/- carried balance from earlier weeks   (after-share balance only)
= settlement: fleet owes driver (+) / driver owes fleet (-)
- payments made / + cash handed in       -> remaining balance
```
- **Matching proof:**
  - bank lines (personal ones marked "not business", never deleted);
  - gas card lines (top-ups from the bank are transfers);
  - Uber payouts (the transaction export's timestamps beat summary pages; a week's payout lands the following week);
  - toll statements (platform refunds sit on the trip; tag sites keep no old transactions, so statements are often missing);
  - logged cash (complete).
- **Close:** weekly driver close and monthly business close use the same money. The monthly total equals the sum of its weeks, split by day. Numbers shown and paid at close are frozen.
- **Tax (Jamaica; confirm with an accountant, never state rates as fact):** GCT applies only if the business is registered. Employers deduct PAYE, NIS, NHT, Education Tax and HEART/NSTA for staff; contractors are treated differently. Keep records for the legal period (commonly 6–7 years).

## Release rule
- New features go live **for everyone**. A switch is only an off-button if something breaks. Never per-company rollouts.
- Going live happens only when the owner says so ("push" or "put it live"). Never ask after each change; batch the work and say what's ready. Code review comes first.
- Phone apps change only after a new store build (Driver on Google Play; check Play's last version code first).

## Test-environment rule
- **Local test copy slots a, b, c** (fake data), one per session: claim a free one (`pnpm testcopy:slots`, `pnpm testcopy --slot=<id>`), never touch a slot another session holds, free it when done. See runbook.md "Test copy".
- **Screen checks never write to it:** fake saves with `page.route`, or save with no signal in a throw-away browser. Also fake `/auth/v1/logout`.
- Never reset, rebuild or restart a slot another session holds (the scripts refuse; `--take` only when that session is finished).
- Playwright runs go to your own slot (`TESTCOPY_SLOT`).
- Money, data and sign-in proof that needs real writes runs where it can't disturb others (own reset window, or confirm with the owner).
- Never test on live data or the Play reviewer account.

## Focus and limits
- **In scope now:** the 4 apps above. Fleet full redesign is section by section.
- **Out of scope now:** dash-*, rush-command, haul, enterprise, rides-passenger; Fleet delivery; independent-driver screens in redesigns.
- **Never touch:** the main folder `C:/Roam/Goride` (except `git pull --ff-only` after a merge); `auth.site_url` and the redirect list in `supabase/config.toml`; the Disk IO guardrails in `CLAUDE.md`.
