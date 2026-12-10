# Roam Fleet Admin — full revamp plan

Rev 1 · Thu 10 Dec 2026 · app: `apps/fleet` (`/admin`) · Stitch: `docs/stitch/fleet-admin-revamp/` (26 screens) · prompt: `docs/stitch/fleet-admin-revamp-prompt.txt`

## READ FIRST — the Stitch screen is the spec

- No UI code for a screen until its Stitch HTML is in `docs/stitch/fleet-admin-revamp/<screen>/code.html` (all 26 are there now).
- Stitch wins on layout, styling and wording. This plan wins on data, logic and permissions.
- Porting: same structure and classes, text word for word, swap only sample values. Content changes only through the Keep / Drop / Add lists below.
- Proof: each screen side by side with its `screen.png` (screenshots in the scratchpad, never saved in the repo).
- The old admin is deleted outright: no "(legacy)" menu, no switch back.

## Owner notes

- Every screen is redrawn in the new look, Trackers included (the old `fleet-admin-trackers-prompt.txt` screens are replaced).
- Sample companies in Stitch are made up (Kingston Rides Ltd, Montego Bay Cabs, Island Movers, Quick Taxi JA) with invented emails. The live screens show real companies.
- Two parts need new server work: Staff & access (invites, roles, the new Viewer role) and the Audit log list.
- Nothing is deleted until the new screens are built. The delete list is at the bottom.

## One frame for every screen

Stitch drew the menu three slightly different ways. Build one, taken from the Health / Storage / Audit log screens:

- Floating white menu with group headings: Overview · CUSTOMERS (Companies, Sign-up requests + amber count, People) · FLEET SETUP (Toll platforms, Trackers) · SYSTEM (Health, Audit log) · ROAM STAFF (Staff & access, Settings).
- Bottom of the menu: secondary button "Driver admin" (opens outside), then "Deeki T (Owner)" and "Sign out".
- Top bar: search box "Search companies, people, plates…" with Ctrl K, and a bell button with a dot when "Needs you" has items. **Drop** the "Roam Fleet Admin" text and the "Alerts" word some screens put in the top bar.
- Canvas `#f6f8fb` with the sky-to-mint wash; Manrope headings, Inter body; harbour gradient `#0d9488 → #0ea5e9`. Tokens scoped to `/admin` only — the Roam Fleet customer app keeps its own look.
- Every page and its tabs live in the URL (`/admin/companies/<org>/people`), so Back and Refresh work.

## Screens — Keep / Drop / Add

| # | Screen (Stitch folder) | Keep | Drop | Add / fix |
|---|---|---|---|---|
| 1 | Overview (`overview`) | Hero with 4 tiles + picture, Needs you, System, Recent staff actions | "Roam Fleet Admin" top-bar text | Menu group headings (frame) |
| 2 | Companies (`companies`) | 3 tiles, search, filter pills, Service line select, colour cards | — | Full company name and email (Stitch cuts them off with "…") |
| 3 | Company — Overview (`company_overview_…`) | Header band + avatar, 3 header buttons, tab pills, 4 tiles, Service lines, Account, Needs a look, Remove card | — | Header band and avatar in the company's own colour (Stitch used teal here, indigo on the other tabs); "Driver admin" at menu bottom |
| 4 | Company — People (`company_people_…`) | All | — | — |
| 5 | Company — Cars (`company_cars_…`) | All columns, filter pills | — | Overdue chip amber, "Up to date" emerald (Stitch drew overdue blue). Server: overdue count per car |
| 6 | Company — Activity (`company_activity_…`) | Timeline, Show older | — | Server: audit list filtered to the company |
| 7 | Change service lines (`change_service_lines_…`) | All | Made-up background page | Background = the real company page |
| 8 | Suspend company (`suspend_company_…`) | All, button locked until a reason is typed | Made-up background (money tile "£4,280.50") | Background = real company page |
| 9 | Remove company (`remove_company_…`) | All, typed-email check | Made-up background | — |
| 10 | Sign-up requests (`sign_up_requests`) | Waiting card with owner, email, phone, business type; Approve/Reject; Recently decided | — | Decided list comes from the audit log |
| 11 | Reject sign-up (`reject_sign_up_…`) | All | Made-up background | Server: reject route with reason + email |
| 12 | People (`people`) | 3 tiles, search, pills, Company select, table | — | Row buttons must fit (Stitch cuts off "Resend invite" and "Sign out of all devices" on the right) |
| 13 | Toll platforms (`toll_platforms`) | Card grid, switches, How select, Days box, "changed" dots, "2 changes" chip, Save | — | Platform list from the server, not fixed to 5 |
| 14 | Trackers (`trackers`) | 4 filter tiles, search, pills, table, row buttons | — | Wider layout so every button shows (Stitch cuts off "Take off car" and "Put on a car"); last report on one line |
| 15 | Add tracker (`add_tracker_overlay`) | All, Copy buttons | Card sub-lines "OBD or wired GPS" / "Driver mobile GPS" | — |
| 16 | Move tracker (`move_tracker_overlay`) | All | — | "Last seen" chip amber (Stitch drew it red) |
| 17 | Take tracker off (`take_tracker_off_car_overlay`) | All | — | — |
| 18 | Health (`health`) | Hero, Week calculator with 7 nights + Emergency stop, Storage, Tracking server, Daily disk check | Gradient "Driver admin" button at the top of the menu | "Last checked" = time of the last 8-second poll |
| 19 | Storage (`storage`) | 3 tiles, By company bars, By kind tiles, both buttons | Kinds "Service photos" / "Temporary uploads" | By kind = the real file kinds: Fuel receipts, Toll receipts, Odometer photos, Service invoices. Server: counts per kind, added up in the database |
| 20 | Run cleanup (`run_cleanup_overlay`) | All | — | Numbers come from the dry run |
| 21 | Audit log (`audit_log`) | Filters, day groups, rows, Details, Download CSV | — | Full sentences (Stitch cuts them with "…"). Server: list route |
| 22 | Staff & access (`staff_access`) | 3 role cards, table, row buttons, "This is you" | — | Server: staff list, roles, two-step status |
| 23 | Invite staff (`invite_staff_overlay`) | All | — | Server: invite |
| 24 | Settings — General (`settings_general`) | Tab pills, Roam Fleet card, At a glance, Maintenance mode | — | Sign-up and Security tabs built in the same style from today's settings fields |
| 25 | Settings — Announcements (`settings_announcements`) | All, Live preview | — | "Urgent" saves as today's `critical` value |
| 26 | States (`loading_empty_error_…`) | Loading, Nothing yet, Could not load, Can't reach tracking server | Page title "System & List States" (it is a board, not a page) | Each state built into the page it belongs to |

## Server work

| ID | What | Where |
|---|---|---|
| S1 | Audit log list: staff, company, kind, date filters; CSV; newest first, paged | new route next to `_fleet-server/audit_log.ts` |
| S2 | Every admin write calls `logAdminAction` (trackers, toll platforms, service lines, week calculator, cleanup, staff, approve/reject, suspend, remove) | each route file |
| S3 | Reject sign-up with reason + email to the owner | `product_admin_account_routes.ts` |
| S4 | Staff & access: list Fleet admin staff, invite with role, change role, remove, cancel invite, two-step status | new route |
| S5 | Viewer role: reads everything, every write refused on the server | `requireProductAdmin` |
| S6 | Per-car overdue count + tracker state for a company's Cars tab (one number per car, no ledger rows) | `fleet_admin_maintenance_ledger_routes.ts`, trackers route |
| S7 | Storage counts per file kind (`evidence_files.evidence_type`), added up in the database | `fleet_admin_storage_routes.ts` |
| S8 | Sign-up card: owner name and phone on the customers list | `/fleet-admin/customers` |

## Build order

1. Frame, tokens, URL routing, shared pieces (stat tile, list card, company avatar, chips, plate box, overlay).
2. Companies, company page (4 tabs), overlays 7–9, Sign-up requests + Reject, People.
3. Trackers (+ 3 overlays), Toll platforms.
4. Health, Storage + Run cleanup, Settings (4 tabs).
5. Server S1–S8.
6. Overview (it reads from everything above), Audit log, Staff & access + Invite.
7. Delete list, then `/code-review`, tests, side-by-side check of all 26 screens.

Each round updates the tests for the screens it changes, in the same round.

## Delete list (after the new screens are built)

- Menu items and pages: Station analytics, Fuel cost, Evidence, Gas cards, Customer books, Combined ledger, Parts desk, Ledger → Maintenance schedule. Dashboard, Fleet customers and Team are replaced by Overview, Companies and People.
- `apps/fleet/src/admin/FleetBooks.tsx`, `FleetAdminPartsDesk.tsx`, `ledger/MaintenanceScheduleLedgerPage.tsx`; the dead Suspend modal and unused handlers in `FleetProductAdminPortal.tsx`; the old dark styling of every admin page.
- `apps/fleet/src/components/admin/AdminLayout.tsx` (imported nowhere).
- The "Rider admin" link.
- `@roam/platform-ops-ui` pages used only here — check every importer first. Server routes `/fleet-admin/parts/*` and `/fleet-admin/ledger/maintenance-schedule` only after confirming nothing else calls them.

## Done when

- All 26 screens match their `screen.png` side by side, with the Drop items gone and the Add items present.
- Every button on every screen does its job (click-through test of each screen).
- No old admin page, menu item or file on the delete list is left.
- Viewer can open every page and every write is refused by the server.
