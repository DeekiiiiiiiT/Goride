# Places: how everything is stored and linked

Rev 2, 29 Dec 2026: **steps 1 to 6 are built.** "As built" below says where the build differs from the plan text. Asked for by the owner: "I should be able to add something and the architecture of my app handles it properly", in any order, for anything added later and for any country. Built from the owner's drawing (`Roam Plug Categories.drawio`), a check of the live system, and DSH's second opinion (`Documents/dsh-places-architecture-review.md`, PA-01 to PA-14). §11 says what was taken and what was changed.

## As built (this wins where the sections below say something else)

- **One open host per place, and links stack.** A pharmacy is in the supermarket, the supermarket is in the mall. There is no "main" link to choose.
- **States** are `confirmed`, `rejected` (not there, never asked again) and `ended`. A suggestion is worked out when a screen asks, never stored.
- **What can be at what:** the host's usual circle must be the bigger one. `can_host` and `can_be_at` on the kind are the exceptions, and both are in Categories.
- **How sure:** within 60 m, and the only one: filled in. Several within 60 m: someone must pick. Only further ones: offered, not required.
- **Roam Plug's "at", "Also here" and logo** are worked out when it asks (`places.plug_row`), so `public_place` got no new columns and can't fall out of step.
- **A tick for a kind that is its own place** (ATM, pharmacy, restaurant, taxi stand) never reaches Roam Plug. It stays on the place as a question for staff: "ATM here?", Add it or No.
- **The name fills itself** ("NCB ATM") only for kinds that need a brand.
- **Places made on a visit** have no `source_id`: they are Roam's own. The 3 old imports say "Source not known".
- **Logos** are chosen as a picture in Categories → Brand. Kept in R2 under `plug/brands/`.
- **New kinds** reach Roam Plug from `/places/taxonomy`: name, picture, filter, add list, bank question. The lists in `kinds.ts` are the fallback when it can't be read.

**Still Jamaican on purpose, to do when a second country is chosen:** Fuel and its station pages (JAA, Petrojam, J$), the parish map on Places home, Roam Plug Admin's dates and money, and the help kinds in `places.plug_help`. Opening hours have no special days yet.

## 1. Goal

Staff add a place once, in any order, and Dominion works out what it is at. Each thing is stored once, checked once and shown once.

First use: ATMs. The same rules cover a pharmacy in a supermarket, a restaurant in a hotel, or a kind of place nobody has thought of yet.

## 2. Today (checked 29 Dec 2026)

- 228 places, all in Jamaica: 152 bus stops, 62 gas stations, 12 toll plazas, 1 taxi stand, 1 transport centre. No ATMs, stored either way.
- 25 kinds of place, 46 facilities, 86 facility ticks (62 fuel, 12 toll booth, 12 T-Tag).

| # | What's wrong | Where |
|---|---|---|
| 1 | An ATM can be a place or a tick on a place. A tick has no bank, pin or checked state. | `places.place_facility` |
| 2 | Nothing says one place is at another, except taxi stands in a transport centre. | `places.stand_centre` |
| 3 | An ATM place at a station that also has the tick shows twice in an ATM search. | `places.plug_nearby` matches the kind **or** the tick |
| 4 | Two banks' ATMs side by side count as the same place. Dominion won't save the second; Roam Plug joins it to the first. | `duplicateHits` in `explorer/place_admin.ts`; `POST /pins` in `explorer/index.ts` |
| 5 | An imported place looks like one Roam collected: `origin_app = 'manual'`, no source, no licence. | `/admin/register/import` |
| 6 | After two places are joined, links and saves of the old one open to nothing. | `places.plug_place` |
| 7 | Joining leaves some connections on the hidden place (§5). | `places.merge_place` |
| 8 | Extra fields set up in Categories never appear on the Add form. | `AttributeFields.tsx` is not used anywhere |
| 9 | Roam Plug's filters, icons and add list are written in the app. | `apps/plug/src/app/kinds.ts`, `places.plug_help` |
| 10 | Some Dominion screens assume Jamaica. | §8 |

**Already safe:** joining two taxi stands, bus stops or transport centres. Triggers on `places.place` (`keep_stand_links`, `keep_centre_links`) move their routes, stops and centres, and `plug_transport_centres_checks.sql` covers it. DSH's PA-01 missed these.

## 3. The rules

1. **Its own place, or a tick?** If it has its own name, brand or hours, or people go there just for it, it is a place. If it only describes a place, it is a tick.
   - Always a place: ATM, pharmacy, restaurant, taxi stand.
   - A tick: air and water, restroom, parking, shelter, Wi-Fi, fuel, toll booth, and the rest.
   - A tick that turns out to have its own name (a KFC at a gas station) is added as a place.
2. **A link says one place is at another.** A place can have no link, one or several. One is the main one, and it gives the words "at Texaco".
3. **Links can stack.** Pharmacy in a supermarket, supermarket in a mall. Never in a circle.
4. **Any order works** (§4).
5. **Roam suggests, the person saving confirms.** Nothing is linked by distance alone without a person saving it. If more than one place fits, nothing is chosen for them.
6. **Each place is checked on its own.** Only a verified place is on Roam Plug. An ATM waiting to be checked stays hidden while its station is live, and a verified ATM stays live if its station is hidden or closed. "Waiting" is `status = 'pending'`; the pin's own checked state never decides who is shown.
7. **Same kind, same brand, same spot: maybe the same place.** A different brand is a different place. If either has no brand, Dominion asks.
8. **An ATM needs its bank** before it can be verified.
9. **Closing, moving or joining never deletes** what is at the place. A link is ended, not removed.
10. **An id is for life.** When two places are joined, the old id opens the one that was kept.
11. **An outside list is not our data.** It stays in "To visit" until someone goes there (§7).
12. **No kind of place, brand or country is written into the linking code.** They are rows in tables.

## 4. What the person sees

**Dominion → Add a place (ATM)**
- Pick ATM, bank, pin. The bank's logo shows.
- New line **At**, under the pin:
  - One place fits: it is filled in ("Texaco Half Way Tree"), with **Change** and **On its own**.
  - Several fit: a list, nearest first, nothing chosen. Save waits for a choice.
  - None fits: "On its own".
- The name fills itself from the bank and the place, and can be changed.

**Dominion → Add a place (gas station), with an ATM already there**
- New part **Already here**: "NCB ATM, 20 m", ticked. Untick to leave it alone.
- An ATM that already has a main link is listed unticked, with the place it is at.

**Dominion → tick ATM on a place (Add, Edit)**
- Asks the bank. Saving makes a waiting ATM at the same pin, linked to the place. It is not live until it is checked.
- Ticking a second bank adds a second ATM.
- **Bulk → Add a facility** leaves out ATM, pharmacy, restaurant and taxi stand. They need a brand and a check of their own.

**Dominion → a place's page**
- **At**: the place it is at, tap to open.
- **Here**: what is at it, each with its own state (Waiting, Verified).
- **Move**, **End** and **Add something here**. Ending asks for a reason.
- Moving a pin out of the place's circle keeps the link and adds it to Review: "Still at Texaco?"

**Dominion → Review**: imports and Roam Plug pins with a likely place show it, ready to confirm.

**Roam Plug**
- An ATM search lists each ATM once: bank logo, "NCB ATM", "at Texaco Half Way Tree".
- A gas station's page has **Also here**. Tapping one opens its own page.
- The filter "gas stations with an ATM" works from the links.
- Someone who adds a shop and ticks ATM: when staff approve the shop, Dominion asks the bank and makes the waiting ATM.
- When the ATM's main place is not live, only "NCB ATM" shows.

Every one of these has a loading, empty, error and no-signal state, like the screens around it. View-only staff see the links with no buttons.

## 5. Data

### New: `places.place_link`

| Column | Rule |
|---|---|
| `id` | uuid, key |
| `child_id` | the ATM. `places.place`, on delete cascade (only an unfinished draft can be deleted) |
| `host_id` | the station. `places.place`, on delete restrict |
| `state` | `suggested`, `confirmed`, `rejected`, `ended` |
| `is_main` | the one that gives "at …" |
| `made_by`, `actor` | `staff`, `rule` or `import`, and who |
| `reason` | needed to end or reject |
| `started_at`, `ended_at`, `created_at`, `updated_at` | its life |

The database refuses: a place linked to itself; two open links between the same two places; two confirmed main links on one child; a circle; a link across two countries. Indexes on `host_id` and `child_id` for open links. One function, `places.save_link`, does every write, locks the child first, and gives the same answer when it is sent twice. Server only: row security on, nothing for `anon` or `authenticated`.

One kind of link is enough. DSH's `inside`, `at` and `serves` would be asked of staff and never used by a screen.

### Changed

- `places.facility_type.own_type`: the kind of place a tick stands for (`atm` → `atm`, `pharmacy` → `pharmacy`, `restaurant` → `restaurant`, `taxi_stand` → `taxi_stand`). Empty means an ordinary tick. Editable in Categories, so the next one needs no code.
- `places.place`: `source_id` (empty = Roam's own) and `checked_at`, `checked_by` for the pin. `verified_at` stays for the place.
- `places.public_place`: `host_id`, `host_name`, `brand_logo`, `here` (what is at it). Refreshed when a link, a host's name or a child's state changes.
- `places.place_type.needs_brand`: true for ATM.
- `places.brand`: the banks, for the kind `atm`, each with its logo.

### Joining and old ids

- A trigger `keep_place_links`, beside the two that exist, moves links to the kept place and ends any that would double.
- `places.live_id(id)` follows `duplicate_of` to the kept place. Joining flattens the chain, so it is one step. Every public read by id uses it: place page, saved, shared links, reports.
- The database refuses to join (rule on the table, so every way of joining obeys it): different countries; two different kinds, unless both are stands or the one being dropped was never checked; into a place that is itself joined; a toll plaza with toll records (it has to be the one kept).
- A joined place that is brought back stops pointing at the kept one.
- 27 columns point at `places.place`, plus some that hold an id without saying so. What joining does with each is listed in `supabase/tests/places_safe_joining_checks.sql`, which fails when a new column has no answer. Fill and toll rows are never rewritten: counts of fills follow the join instead.
- A test reads the list from the database and fails when a new column points at a place and nobody has said what joining does with it.

### Nothing moves

All 228 places keep their ids. All 86 ticks are ordinary ticks. The one stand in a centre keeps its own table: it carries town rules that links don't. Its page shows it the same way.

## 6. Finding what a place is at

1. Look at open places of other kinds, in the same country, whose circle covers the pin. Kinds that things are never "at" are left out: bus stop, taxi stand, ATM. This is a setting on the kind (`can_host`).
2. The circles are wide (150 m for a gas station), so this only suggests.
3. One found: filled in. More than one: listed by distance, none chosen.
4. Imports and Roam Plug pins get `suggested` links. They are never shown to customers.
5. Two people saving the same thing at once: the second gets the link that is already there.

An outline of a site would be surer than a circle. None exist, so none are asked for. Add them when suggestions are often wrong at malls.

## 7. Lists from outside

- `places.source`: name, owner, licence, credit line if one is needed, proof of permission, date.
- `places.lead`: source, their id for it, kind, brand, address, rough pin, state (`to_visit`, `done`, `not_here`, `dropped`). The same row twice adds nothing.
- The Import button writes leads, never places. It asks for the source first and refuses a list with no permission recorded.
- **To visit** in Dominion: list and map. At the spot, **I'm here** uses the phone's location, asks the bank, and makes a new place from what the person collected. The lead is closed and points to it. **Not here** closes it.
- The new place copies nothing from the lead except its kind. That keeps Roam's data Roam's own.
- Not from Google Maps: its terms don't allow it. CIBC's site needs written permission first.
- The 3 old places marked as imports are labelled "source not known". No licence is made up for them.

## 8. Another country

Already right: the country comes from the pin, and `geo.country` holds money, time zone, distance, phone rules and area words.

Before a second country opens:
- Dominion screens read the country instead of saying Jamaica: `registerFormat.ts` (starting box, dates, "Pin inside Jamaica"), `PlaceSheet.tsx` (J$, "Jamaica ›"), `PlaceDialogs.tsx`, `FiltersPanel.tsx`, `CoverageView.tsx`, Plug admin `format.ts`.
- What each area level means is read from the country. No code takes level 1 to be a parish or level 3 a town.
- Fuel prices carry their money and unit.
- Opening hours can have special days.

When a country needs it: names in several languages and scripts, address parts, several phone numbers, disputed borders. Each is a new table beside `place`; none changes it.

## 9. Size

| Places | What to do |
|---|---|
| Up to 10,000 | Nothing. Imports over 500 rows run in the background. |
| Towards 1 million in one country | Put the country and one list of search words on `public_place`, with one index; refresh in batches. |
| Towards 50 million | Search moves to its own system, split by country. `place` and `place_link` stay the truth. |

These are judgements from reading the code. Nothing was load-tested. Act on measured slowness, not on the count.

## 10. Steps

Each goes live on its own, and each can be switched off without losing a place.

| Step | What | Proof |
|---|---|---|
| 1 | **Joining and old ids.** BUILT. `live_id`, same kind only, the 27 columns settled | A joined place's old link and save open the kept one. Every column has a test row. The stand, stop and centre checks still pass |
| 2 | **Links.** BUILT. Table, `save_link`, suggestions, brand in the duplicate check (Dominion, import and Roam Plug pins) | Worked examples 1 to 6 in the database. Two saves at once make one link |
| 3 | **ATMs.** BUILT. Banks and logos, At / Already here / Here in Dominion, Also here and "at …" in Roam Plug | The worked examples on screen, phone and desktop. An ATM search shows each ATM once |
| 4 | **To visit.** BUILT. Sources, leads, Import writes leads | A list loaded twice adds nothing. No lead is ever on Roam Plug |
| 5 | **New kinds with no code.** BUILT. Extra fields on the Add form; Roam Plug reads its filters, icons and add list from Dominion, with today's lists as the fallback | A made-up kind with one extra field is added, filled in and found, with no release |
| 6 | **Second country.** BUILT for Places in Dominion; the rest when one is chosen (As built, §8) | A made-up country with other money, time zone and area levels works. Jamaica is unchanged |

**Phones with today's Roam Plug:** existing answers keep their fields and meaning; new ones are only added. A host does **not** get `atm` in its `has` list from a link, because older copies would then list the station and the ATM. Nobody loses anything: no station has an ATM tick today.

### Worked examples (these are the tests)

1. **ATM alone.** Waiting, hidden. Verified: on Roam Plug as "NCB ATM".
2. **Station, then ATM.** At is filled in. Hidden until checked, then "NCB ATM, at Texaco", once.
3. **ATM, then station.** Already here lists it. Saved: same ATM, same id, now "at Texaco".
4. **Two banks at one station.** Both saved, both listed, each once.
5. **Pharmacy in a supermarket in a mall.** Two links. The pharmacy says the supermarket; the supermarket says the mall.
6. **The station closes.** The station goes; the ATM stays as "NCB ATM".
7. **Two places fit.** None chosen, Save waits.
8. **Same bank, same spot.** Dominion shows the one already there. "It's another one" saves it.
9. **The ATM's pin is moved away.** Link kept, "Still at Texaco?" in Review.
10. **Station joined with a duplicate.** Its ATM follows. The old link opens the kept station.
11. **Someone ticks ATM on a shop in Roam Plug.** Staff are asked the bank; a waiting ATM is made.
12. **No bank.** Can be saved for later, can't be verified.
13. **A circle** (A at B, B at A). Refused, and said plainly.
14. **View-only staff** see links, no buttons; the server refuses them too.
15. **No signal or a failed save.** Said, nothing lost, nothing doubled on trying again.

## 11. DSH's findings

| Finding | Taken? |
|---|---|
| PA-01 joining leaves references behind | Partly. Stands, stops and centres were already handled. The rest is step 1, with 27 columns, not 23 |
| PA-02 links as their own table | Yes, with one kind of link instead of three |
| PA-03 imports have no source | Yes, step 4 |
| PA-04 brand in the duplicate check | Yes, step 2. Also in Roam Plug's pins, which it missed |
| PA-05 shown twice | Yes, but its rule for older phones would still show an ATM and its station. §10 has the change |
| PA-06 waiting, not "unchecked", hides a place | Yes, rule 6 |
| PA-07 old ids go dead | Yes, step 1 |
| PA-08 a history for every fact | Later. For now, where a place came from and when its pin was checked |
| PA-09 Jamaica in the code | Yes, step 6 |
| PA-10 extra fields not on the form | Yes, step 5 |
| PA-11 kinds written in Roam Plug | Yes, step 5 |
| PA-12 the drawing | Yes, updated. The drawing already allowed things that stand alone |
| PA-13 size | Yes, as triggers only (§9) |
| PA-14 splitting a place | Later, at the first real case |
| Links only from outlines or exact ids | Changed. There are no outlines, so nothing would ever link. Dominion suggests and the person saving confirms |

## 12. Not in this plan

Site outlines, a history for every fact, splitting a place in two, other languages, a separate search system, photos of ATMs (the owner: the bank's logo is enough), and moving taxi stands to the new links.

## 11. Unchecked places and plus codes (29 Dec 2026)

- **Live** is `status = 'verified'`. **Checked** is `pin_state = 'confirmed'`. They are separate: a place can be on Roam Plug with a pin nobody checked. Only Dominion says which ones; Roam Plug never hints at it.
- **Gas stations** keep their own gate (`places.verify_station`): on Roam Plug only once checked. The JAA list is unchanged. A live place can only be turned into one once its pin is checked.
- **Money:** a gas station or toll plaza with an unchecked pin is never matched to a fill or a toll, and no price is worked out for it.
- **Plus codes:** made by the database from the pin (trigger `place_plus_code`), so they always agree. 11 digits.
- **Moving a checked pin** makes it unchecked, unless the same save says the new spot was checked.
- **"I'm here" on Roam Plug** (`places.capture_place`): within 25 m of the pin, one person from Roam or one driver, or two different users, check an ordinary place. Stands, stops, centres, tolls and gas stations are only checked by staff. Further away it becomes a "Better pin" in Review and nothing moves by itself.
- **"It isn't here":** two different people hide a place until staff decide (`places.count_not_here`). Never a gas station or a partner's shop. Staff can hide or show any other place. Their answer, and closing the place, is one step (`places.decide_place_reports`). A hidden bus stop is still that stop on the Buses page.
- **Added on another place's form** (an ATM at a market): goes on Roam Plug when that place does (`place_link.with_host`, `places.show_added`).
- Checks: `supabase/tests/places_unchecked_checks.sql`, `e2e/dominion-places-unchecked.spec.ts`, `e2e/plugroad-spot.spec.ts`.
