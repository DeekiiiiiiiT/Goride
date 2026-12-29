# Small community borders

**Status (28 Dec 2026): DSH's review checked against the code and the build plan written. Nothing is built. Waiting for the owner's yes.**

## Why

Since 28 Dec 2026 (DeekiiiiiiiT/Goride#254, live) a taxi route can leave from "Anywhere in <community>" with no pin. Roam Plug then shows the community's name and its area on the map: the border when we have one, a circle when we don't.

- 741 places are used on routes. 506 have a border.
- The other 235 are the small communities (`geo.boundaries.admin_level = 4`). They have a point and no border.
- They were added on 27 Dec by `supabase/migrations/20261227201443_plug_small_places.sql`, which hid them from the map on purpose so stations, borders and counts would not see them.
- The owner looked for Magil Palms (`JM08P048`) in Dominion's map and found only Sydenham (`JM080718`), the bigger area around it. Editing Sydenham's border is not the answer.
- No border files exist yet for the small ones. The owner may draw them or get files later. Never take shapes from Google or other pictures whose licence blocks it.

## Goal

In Dominion's Jamaica map (Places and Maps → Map, `apps/admin/src/components/admin/world-maps/`), staff can find a small community, open it, draw or upload its border, publish it, and undo it. Roam Plug then shows that border instead of the 500 m circle.

A small community's border is **only a picture**. It never decides which community a place, station, stop, fare, driver or delivery belongs to, and never changes the counts of 14 parishes, 131 towns and 775 communities.

## What we are building (after DSH's review)

**The main change: small borders get their own table.** They never enter `geo.boundary_versions` or `geo.boundaries.current_version_id`, which everything else treats as real geography. That makes "only a picture" true by how it is built, not by adding a level check to a dozen functions.

### 1. Database

- `geo.small_border`: one row per version (area code, version number, shape, display shape, where it came from, notes, checks, who, when). Status is draft, published, retired, removed or discarded. At most one published row per place, enforced by an index. "Has a border" means "has a published row".
- `geo.small_border_log`: who published, removed or restored, and when. Nothing goes in `geo.publish_log`.
- Functions for level 4 only: list, versions, shape, neighbours, save draft, discard, publish, remove. Publishing an old or removed version again is the restore. All closed to `anon` and `authenticated`.
- Checks on save. **Stop:** broken or empty shape, or outside Jamaica. **Warn, with a tick before publishing:** more than 2% outside the parent, more than 1% over another small community, more than 8,000 points, or the place's own point is not inside the shape.
- **A lock on the old path.** The shared table refuses a draft for a level 4 place, so neither the old editor route nor Map files can put one there. Today both can.

### 2. Server (`supabase/functions/platform-catalog/geoRoutes.ts`)

- Separate `/geo/small/...` routes with the same `maps.publish` permission as today. They never call `callRush`, so nothing in delivery runs.
- `geo.search_areas` includes level 4. The area page returns small communities for a level 3 parent.
- The small list and its counts are never cached, so a new border shows at once.

### 3. Finding one

- Search: "Magil Palms, Small community in Sydenham".
- Sydenham's panel lists "Small communities".
- The list gets a fourth card, "Small communities", with "No border yet" and "Has a draft" filters. The other three cards and their numbers stay as they are.
- One label and one icon for level 4 everywhere (`kindName`, `AREA_ICON`, `levelWord`, `levelPlural`, `kidLevel`).

### 4. Opening, drawing, publishing

- No border: the map goes to its point and draws the same 500 m circle Roam Plug shows. The panel says "No border yet" and the main button is "Draw the border", which goes straight into drawing. "Used by" (places, Rush areas, pins) is hidden: it would always say 0.
- The editor frames the circle, and shows the parent's border and any other small borders nearby.
- The editor has no main button at the bottom today when there is no border, and on a phone drawing is hidden behind "Versions and new shape". It gets "Draw the border".
- Words follow whether a border is live: "New border" instead of "Changed 0% from live", "Removed" instead of "Old", and no "The live border stays as it is" when there isn't one.
- The publish box shows the shape, the warnings, and "Roam Plug will show this border instead of a circle". No Rush rows, no delivery check.
- "Remove border" sits with the versions, not beside the main button, and asks first.

### 5. Roam Plug

- The screens don't change. `geo.town_border` does: level 4 reads the new table, levels 0 to 3 keep reading the old one. **Both are needed:** 506 of the 741 places on routes have a normal border.

### 6. Fix the Home count

- `places.places_overview` counts level 3 only for communities. Since 27 Dec it also counts the 235 small ones: 1,010 instead of 775. "Areas on the map" and `borders_total` are too high for the same reason.

### Left for later: many borders in one file

There is no file to upload yet, and one shape can be uploaded in the editor. When a file exists, build it with these rules: all or nothing, at most 500 shapes and 5 MB, each code used once and belonging to a small community, and each problem named by row. The names and codes download comes with it. Until then Map files says a small community's border is added from the map, one at a time.

## Build plan, in order

Size: **Normal**. No new drawings: it reuses the map screens that already exist. Each step is finished and checked before the next one starts.

| Step | What gets done | Files | Done when |
|---|---|---|---|
| **1. Test copy** | Claim slot B (all three are free today). Add a fake Sydenham with a border, a second community, and five small ones: no border, a neighbour with a border, one with a draft, one whose point is outside its parent, and one on a live fake route | `e2e/dominionMapFixture.ts`, `e2e/fixtures/dominion-places.sql` | Dominion and Roam Plug open on the test copy, and the route shows the circle |
| **2. Database** | `geo.small_border`, its log, its functions, the lock on the old table, `geo.town_border`, `geo.search_areas`, and the Home count. One migration | `supabase/migrations/<UTC>_small_community_borders.sql`, new `supabase/tests/small_border_checks.sql` | Scenarios 6, 7, 9, 10, 14, 15 and 16 pass as database checks. `plug_small_places_checks.sql` says the map search must **not** find a small place: that line is turned round. `plug_anywhere_checks.sql` still passes untouched, which proves normal borders still reach Roam Plug |
| **3. Server** | The `/geo/small/...` routes, and small communities on the area page. A permission test for every write | `geoRoutes.ts`, `geoGuards.ts`, `geoGuards.test.ts` | View-only staff are refused on save, discard, publish and remove. Nothing calls delivery |
| **4. Finding one** | Label and icon, search result, Sydenham's list, the fourth card with its two filters, and the Map files message | `mapFormat.ts`, `placeIcons.ts`, `levelsFormat.ts`, `AreaSearch.tsx`, `AreaPanel.tsx`, `AreaList.tsx`, `FilesPage.tsx` | Scenarios 1, 2, 9 and 11 |
| **5. Opening and drawing** | The circle and zoom with no border, "Draw the border" on every size, the guide lines, the right words, and uploading one shape | `MapPage.tsx`, `AreaMap.tsx`, `BorderEditor.tsx`, `BorderMap.tsx`, `levelsApi.ts` | Scenarios 3 to 8, 10 and 17 |
| **6. Publish, remove, bring back** | The small publish box, "Remove border" with its question, and restore | `PublishBorder.tsx`, `BorderEditor.tsx` | Scenarios 12 to 15, with Roam Plug open beside it |
| **7. Prove it** | One Playwright script for all 21 scenarios at phone, tablet and desktop, light and dark. The existing map, Home, pins and files checks run again | new `e2e/dominion-small-borders.spec.ts` | "N of 21 pass", and the owner gets the link to try |
| **8. Review** | Code review, fixes, then the scenarios those fixes touch run again | – | No open findings |
| **9. Live** | Only on "put it live": the database first, then the server and screens together, then a look at live | – | Magil Palms opens on live. No border is published there by us |

**Why this order is safe:** the database step works with the screens that are live today, so nothing breaks between the two. Undo is easy too: with no small borders published, Roam Plug shows circles exactly as it does now.

**Biggest risks**
1. Changing `geo.town_border` could take normal borders off Roam Plug. The untouched check in step 2 guards it.
2. The editor is shared with parishes, towns and communities. Scenario 19 and the existing map checks guard it.
3. Merging redeploys every server function. Before merging, check that no other session has server work live but not on main.

## As built (28 Dec 2026)

- The server keeps the same map addresses and sorts by level behind them (`isSmall` in `geoRoutes.ts`), instead of separate `/geo/small/...` ones. A small community is handled before anything that calls delivery, and a test checks that order. The one new address is `.../remove`.
- Drafts and changes of small communities do show under "Latest border changes": the server joins the two lists.
- "Detail" is hidden for a small community. Thinning is made for towns and would change a shape of a few streets.
- View-only means analysts. Support staff may publish maps, as before.

## Rules for the build

- **The map files already uploaded are legit and stay (owner, 28 Dec 2026).** Nothing in this job deletes, replaces or edits an uploaded map file, its history, or any border, draft or old version that came from one (`geo.import_runs`, `geo.boundary_versions`, `geo.boundaries`). The migration only adds: no delete, no update of those rows. The lock on the old table stops **new** level 4 rows only.
- Dominion: one main button, pick don't type, 44px targets, confirm deletes, no browser pop-ups. Phone uses phone parts.
- Own worktree, one free test copy slot, one link for the whole job. Migrations named with real UTC time; the logbook line goes only in the SQL run on production.
- Nothing pushed and nothing written to live until the owner says "put it live".

## Scenarios

Run on the test copy at phone, tablet and desktop, light and dark. The test copy must hold Sydenham with its border and a few small communities. A fresh database has no map, so check this first and fix the seed if needed.

1. Search "Magil Palms": found, named as a small community in Sydenham, and opens.
2. Open Sydenham: its small communities are listed; one opens. An area with none shows no empty section.
3. Open one with no border: its point and circle, "No border yet", "Draw the border".
4. Draw, save the draft, leave, come back: the draft is still there.
5. Discard a draft: asks first, then back to "No border yet".
6. Bad shape (crosses itself, too few points): stopped, with a plain reason.
7. Shape crossing Sydenham's edge, or overlapping a neighbour: a warning, and it can still be saved.
8. Upload one shape in the editor: good file, wrong file, empty file, more than one area.
9. A small community's code in Map files: refused in plain words, no draft saved for it, and the other areas in the file still work.
10. A shape drawn away from the place's point: a warning that must be ticked.
11. List with "No border yet": the count drops by one after publishing.
12. Publish as owner. Someone who may not publish is refused.
13. Roam Plug shows the border on the route, not the circle.
14. Bring an older version back.
15. Remove the border: asks first, then Roam Plug shows the circle again. Restore it: exactly the same shape comes back.
16. After publishing: 14 parishes, 131 towns and 775 communities are unchanged, and so are the community of every place, station and stop, the fares, merchants, delivery parishes, zones and coverage, the map checks and the publish history. Home says 775 communities.
17. The small community whose point is outside its parent can still be opened and drawn.
18. Loading, server error, offline, and signed out part way through drawing. A failed save keeps the drawing; a double tap publishes once.
19. A normal community (level 3) still draws and publishes as before, and Roam Plug still shows its border.
20. Every uploaded map file, border, draft and old version is still there after the change: the same count and the same shapes before and after, on the test copy and again on live.
21. View-only staff can look but see no draw, publish or remove button.

## Done looks like

Every scenario passes on the test copy at all three sizes in light and dark, with a link the owner can open. Live only when the owner says "put it live".

## DSH's second opinion, checked against the code (28 Dec 2026)

| # | DSH said | What the code shows | Plan |
|---|---|---|---|
| 1 | Don't use the delivery publish path | True. `applyGeoPublish` never stops at level 4, and `commit_boundary_publish` updates delivery rows by area code | Own path (steps 1, 2) |
| 2 | Keep small borders in separate tables | Right, and for one more reason: DSH found no other reader without a level limit, but `places.bus_look` (`20261227220548_plug_buses.sql:246`) reads the border of levels 3 **and 4** when it judges a bus stop's pin | Own table, with one table plus a log |
| 3 | `geo.town_border` must read the new store | Half right. Reading **only** the new store would take the border off the 506 places that have one | Reads both, by level (step 5) |
| 4 | Search and the parent list hide level 4 | True | Steps 2, 3 |
| 5 | The no-border screen shows nothing | True: `parts` is empty, so no zoom and no frame | Step 4 |
| 6 | Bulk upload can save the wrong border | True. Also, today a level 4 code in Map files is accepted and saved in the shared table | Bulk left for later; the old path locked now |
| 7 | No way to remove a border | True | Steps 1, 4 |
| 8 | Home says 1,010 communities | True from the code (`admin_level >= 3`); not read from live | Step 6 |
| 9 | Wrong words when there is no border | True | Step 4 |
| 10 | No list or filter | True | Step 3 |
| 11 | The publish box talks about delivery | True | Step 4 |
| 12 | A parent's child count includes small ones | True in the data, but no screen shows it for a community | Not changed |

**Where we differ from DSH**

- DSH would refuse an uploaded shape more than 100 m from the place's point. For a single border this is a warning: the points come from OpenStreetMap and can be off.

**What DSH missed**

- `town_border` must keep the 506 normal borders.
- `places.bus_look` also reads level 4 borders.
- Map files already lets a small community's draft into the shared table.
- The phone editor has no main button when there is no border.
- Drafts in their own table won't show under "Latest border changes" or on Home, so the list needs its own "Has a draft" filter.

### Check results (test copy slot B, 28 Dec 2026)

- 21 of 21 scenarios pass on phone, tablet and desktop: 57 screen checks, the normal draw and publish checks (24), and the database checks.
- Uploaded map files, borders, areas and publish history were identical before and after the new SQL.
- Two older checks in the wider map suite fail the same way on `main` without this work: Home expects 5 latest changes and the test copy has 2, and "Tapping the map picks the area under the finger".
- The server allows 120 reads a minute from one internet address, and one visit to the border page uses about 9. The checks give each test its own address so they don't trip it.
