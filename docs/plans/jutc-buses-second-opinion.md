**Not ready — 9 Must fix, 6 Should fix, 3 Small items.**

I read the plan, the taxi update plan and its current server code, the migrations that define the latest route, place and permission rules, both Plug screens and the nearby routes API. I fetched JUTC's public page on 27 December 2026 and checked its embedded route, stop and fare data in memory. I also made small read-only queries to the live database for town centres and existing tables. Nothing was changed except this file.

## Must fix

### M1. The trip rule has no town to match against

**Where:** [jutc-buses.md:81](C:/Roam/Goride/.claude/worktrees/vigorous-kapitsa-55c4c6/docs/plans/jutc-buses.md#L81), [jutc-buses.md:117](C:/Roam/Goride/.claude/worktrees/vigorous-kapitsa-55c4c6/docs/plans/jutc-buses.md#L117), [jutc-buses.md:142](C:/Roam/Goride/.claude/worktrees/vigorous-kapitsa-55c4c6/docs/plans/jutc-buses.md#L142), [jutc-buses.md:150](C:/Roam/Goride/.claude/worktrees/vigorous-kapitsa-55c4c6/docs/plans/jutc-buses.md#L150).

**What is wrong:** Rule 9 counts a bus whose stop is “in the town you leave from” or “within 1 km of its middle”. The proposed `bus_stop` has a name, JUTC pin and linked place, but no town or `pcode`. A place's `pcode` is optional, and nothing in the stop-check flow asks the checker to choose a town. The live `geo.boundaries` table has only a centre point, not a polygon that can answer whether a pin is inside a town. The new level-4 places are explicitly a point with no border ([20261227201443_plug_small_places.sql:2-3](C:/Roam/Goride/.claude/worktrees/vigorous-kapitsa-55c4c6/supabase/migrations/20261227201443_plug_small_places.sql#L2-L3)).

**What would happen:** “In the town” cannot be implemented as written. Falling back to the 1 km centre test also fails the plan's own worked example. JUTC's checked Half Way Tree pin is at `18.006319, -76.7789894`, 2.45 km from the live Half Way Tree centre `18.01576366, -76.79992634`. The downtown “Parade” pin is 5.45 km from the Central Downtown centre. Even after Spanish Town Square is moved, Spanish Town → Half Way Tree can therefore return no bus and test 6 cannot prove the feature.

**Fix:** Make the stop checker confirm one `geo.boundaries.pcode` (level 3 or 4) for every stop, defaulting to the nearest plausible place, and store it on `bus_stop`. Match “in the town” by that confirmed `pcode`; use coordinates only for the “within 1 km” exceptions. Test with the real Half Way Tree, Parade and corrected Spanish Town pins.

### M2. Changing `plug_go.to` breaks the app already on phones

**Where:** [jutc-buses.md:106](C:/Roam/Goride/.claude/worktrees/vigorous-kapitsa-55c4c6/docs/plans/jutc-buses.md#L106), [jutc-buses.md:132](C:/Roam/Goride/.claude/worktrees/vigorous-kapitsa-55c4c6/docs/plans/jutc-buses.md#L132), [Go.tsx:43](C:/Roam/Goride/.claude/worktrees/vigorous-kapitsa-55c4c6/apps/plug/src/app/Go.tsx#L43), [Go.tsx:57](C:/Roam/Goride/.claude/worktrees/vigorous-kapitsa-55c4c6/apps/plug/src/app/Go.tsx#L57), [Go.tsx:109-129](C:/Roam/Goride/.claude/worktrees/vigorous-kapitsa-55c4c6/apps/plug/src/app/Go.tsx#L109-L129).

**What is wrong:** The plan says the installed app is safe because `ways` is unchanged. But the installed Go screen also consumes the existing `plug_go.to` list. It prints each entry as a taxi fare, and tapping one opens `/ways`; that screen renders only the unchanged taxi `ways` list. Putting a bus fare or bus-only destination into `to` therefore changes an old client's meaning even if `ways` is untouched.

**What would happen:** An installed app shows a bus fare on a town tile under “Taxis from …”, then tells the person no taxi is found. A town reachable only by bus is worse: the old screen advertises a fare it cannot fulfil. Extra keys are harmless, but reusing the meaning of this existing key is not.

**Fix:** Leave `plug_go.to` and `plug_ways.ways` exactly as they are. Return a new list for the best buses/combined options and let the new client merge the two lists for display. Add a test that runs the current installed client's Go and Ways parsers against the new response, including a bus-only town and a bus cheaper than every taxi.

### M3. The fare inventory is wrong, and “no fare” is not the same as “blank on this page”

**Where:** [jutc-buses.md:31-45](C:/Roam/Goride/.claude/worktrees/vigorous-kapitsa-55c4c6/docs/plans/jutc-buses.md#L31-L45), [jutc-buses.md:73-79](C:/Roam/Goride/.claude/worktrees/vigorous-kapitsa-55c4c6/docs/plans/jutc-buses.md#L73-L79), [jutc-buses.md:131](C:/Roam/Goride/.claude/worktrees/vigorous-kapitsa-55c4c6/docs/plans/jutc-buses.md#L131).

**What is wrong:** On the page, 123 routes have all four values (cash, adult SmartFare, c1 and c2), 32 are card-only, and four have no adult fare. The 32 card-only routes repeat the card amount in c1 and c2; those are not “two lower fares”. In the four incomplete routes, 611 and 612 use `-` in every field, while 500 and 710 have four empty strings. Only routes 500, 611, 612 and 710 have no adult fare on this page; it is not true that all 155 others have cash, card and two lower fares.

More importantly, the page being blank does not mean JUTC has published no fare. JUTC's Route 612 launch notice gives adult card J$350, cash J$400 and concession J$200. The Route 710 launch was reported with adult card J$600, cash J$700 and concession J$300 ([JIS](https://jis.gov.jm/jutc-launches-new-port-antonio-to-kingston-bus-route/)). Route 500 was reinstated on 24 August 2026 with a published fare structure. These pages are stale or incomplete, not fare-free services.

**What would happen:** The stated data-quality baseline is wrong, and three usable buses (500, 612, 710) are left unpublishable because the plan treats an empty field as the whole truth. Conversely, “has a fare” could one day pass with only hidden c1/c2 values, publishing a bus for which the screen has no adult fare to show.

**Fix:** Correct the inventory to 123 full, 32 card-only, four incomplete, and make Publish require a displayable adult cash or SmartFare fare. Seed 500, 612 and 710 from JUTC's dated announcements through an owner-approved source record, rather than treating the blanks as “no fare”.

### M4. A route-level fare is being promised for every part of the route

**Where:** [jutc-buses.md:76](C:/Roam/Goride/.claude/worktrees/vigorous-kapitsa-55c4c6/docs/plans/jutc-buses.md#L76), [jutc-buses.md:81](C:/Roam/Goride/.claude/worktrees/vigorous-kapitsa-55c4c6/docs/plans/jutc-buses.md#L81).

**What is wrong:** The page stores one fare beside a route; it does not say that the same adult amount applies from every pair of main stops. The plan turns that into “one price wherever you get on”. Its own rule 9 then offers a bus between any two suitable stops. That is especially unsafe on the country routes and premium/card-only routes, where the route fare can be J$600–J$2,000 and boarding at an intermediate town is a materially different journey. JUTC's 710 notices quote Port Antonio–Downtown fares only; they do not establish fares from St Thomas or for partial journeys.

**What would happen:** Someone travelling Ocho Rios → Half Way Tree on a bus that continues to City is quoted the Ocho Rios → City price. A country passenger boarding halfway is shown the full-route price. If the full-route amount really is flat this is harmless, but the plan has not established that, and the app presents it as a checked fare.

**Fix:** Attach a fare to the exact advertised origin and destination (the two ends) and do not reuse it for sub-trips. Until JUTC publishes or confirms intermediate fares, show “Fare not published for this journey — ask the driver” for a sub-trip and do not rank that sub-trip as a known-price cheapest option. Add a test using 710 Port Antonio → City and an intermediate St Thomas → City request.

### M5. Loop trips do not wrap at the end of the list

**Where:** [jutc-buses.md:77](C:/Roam/Goride/.claude/worktrees/vigorous-kapitsa-55c4c6/docs/plans/jutc-buses.md#L77), [jutc-buses.md:81](C:/Roam/Goride/.claude/worktrees/vigorous-kapitsa-55c4c6/docs/plans/jutc-buses.md#L81), [jutc-buses.md:153](C:/Roam/Goride/.claude/worktrees/vigorous-kapitsa-55c4c6/docs/plans/jutc-buses.md#L153).

**What is wrong:** Rule 5 says a loop is not reversed, and rule 9 says the stops must be “in the order it runs”. There is no rule that a loop continues from its last listed stop back to its first, and test 7 only checks that a loop is not offered backwards. But that is exactly how the real loops work. Route 14 is Greater Portmore → Naggo Head → Portmore Mall → Passagefort Drive → Newland Road → Braeton → Greater Portmore. Route 14B is the opposite list. Both are circular.

**What would happen:** A Braeton → Naggo Head trip on 14 is valid: after Braeton the bus goes through Greater Portmore and then Naggo Head. A linear “earlier index to later index” check omits it and may show only 14B. The same problem occurs for any pair where the destination appears earlier in the loop.

**Fix:** Define a loop as cyclic: for route 14 accept a departure at index 5 and an arrival at index 1 by wrapping through the repeated terminal, and let its single terminal satisfy both “ends checked”; for a non-loop keep the forward/reverse comparison. Add that exact Braeton → Naggo Head test on both 14 and 14B, and also test that a loop is never run in reverse by itself.

### M6. “Checked” is stored twice, and the two records can disagree

**Where:** [jutc-buses.md:73-75](C:/Roam/Goride/.claude/worktrees/vigorous-kapitsa-55c4c6/docs/plans/jutc-buses.md#L73-L75), [jutc-buses.md:117-122](C:/Roam/Goride/.claude/worktrees/vigorous-kapitsa-55c4c6/docs/plans/jutc-buses.md#L117-L122); the existing projection in [20261221235732_fuel_s2_station_rules.sql:1082-1086](C:/Roam/Goride/.claude/worktrees/vigorous-kapitsa-55c4c6/supabase/migrations/20261221235732_fuel_s2_station_rules.sql#L1082-L1086).

**What is wrong:** `bus_stop` has “checked by and when”, while the linked normal `places.place` has its own verified/pin state. Public search reads `public_place`, which only contains a place whose status is verified and whose pin is not offset. A bus publish gate that reads `bus_stop.checked_at` can therefore pass while the actual public place has been marked duplicate, offset, rejected or removed later. The plan never says which check state wins or what happens to a live bus route when the public place disappears.

**What would happen:** A route stays “published” but its stop page, map or even an end stop disappears from public output. Two staff can also see different answers depending on which record they read. A stop can be checked before the normal place is made public and still satisfy the writer's definition of checked.

**Fix:** Make the linked, verified, non-duplicate `places.place` the only authority for “checked” and for public display. `bus_stop` should store only source identity and mapping; derive checked status from the place (or keep the source check separate without allowing it to satisfy Publish). Every publish/public-query gate must join the same live place, and removing that place must immediately make the route unpublishable or hide it consistently. Test by marking a previously checked end place duplicate and checking both Dominion and public.

### M7. The daily check has nowhere to keep its state, and two phases do not fit the live limit

**Where:** [jutc-buses.md:90-100](C:/Roam/Goride/.claude/worktrees/vigorous-kapitsa-55c4c6/docs/plans/jutc-buses.md#L90-L100), [jutc-buses.md:110-131](C:/Roam/Goride/.claude/worktrees/vigorous-kapitsa-55c4c6/docs/plans/jutc-buses.md#L110-L131). Compare the working TA pattern in [20261227175652_transport_authority_updates.sql:7-36](C:/Roam/Goride/.claude/worktrees/vigorous-kapitsa-55c4c6/supabase/migrations/20261227175652_transport_authority_updates.sql#L7-L36) and [ta_pull.ts:82-115](C:/Roam/Goride/.claude/worktrees/vigorous-kapitsa-55c4c6/supabase/functions/explorer/ta_pull.ts#L82-L115).

**What is wrong:** The five proposed tables contain no source/run record. There is nowhere specified for the page fingerprint, last successful read, previous counts (the “usual fares” baseline), a claimed running check, stage checkpoint, retry time or last failure — all of which the UI and rules promise. `bus_item` holds review items, not check state. “One visit a day” plus “reading and comparing are separate runs” is not enough for the hard limit of 2 seconds per live call: the first read must parse 159 routes and persist hundreds of stops/positions/fares, and the compare must read and diff all of them. A timeout in the middle of either call currently has no resumable state.

**What would happen:** The page cannot honestly show “last read” or “couldn't read” without overloading some other row; the first load or a vendor slowdown is cut off halfway and there is no durable next step; a retry can duplicate work. This is the same failure that made the Transport Authority's single-call design fail in production.

**Fix:** Add `bus_source` (one row: URL, complete-page fingerprint, last complete read, counts, baseline, error, next attempt, retry count) and `bus_run`/claim/checkpoint storage. Drive it from a small timer that makes one bounded stage per call: fetch, validate, write route chunks, then compare in chunks, each atomically claiming the run and safely resumable. Prove it in the live function and add a test that kills the call mid-stage and resumes without duplicates or a changed baseline.

### M8. A half-loaded page can pass the “safety” thresholds and become the new baseline

**Where:** [jutc-buses.md:131](C:/Roam/Goride/.claude/worktrees/vigorous-kapitsa-55c4c6/docs/plans/jutc-buses.md#L131), [jutc-buses.md:83](C:/Roam/Goride/.claude/worktrees/vigorous-kapitsa-55c4c6/docs/plans/jutc-buses.md#L83), [jutc-buses.md:158-159](C:/Roam/Goride/.claude/worktrees/vigorous-kapitsa-55c4c6/docs/plans/jutc-buses.md#L158-L159).

**What is wrong:** A page that stops after 130 of 159 routes is above “fewer than 120”, and with 80 of 155 fares it is above “fewer than half”. HTTP can end normally after a truncated or partially generated document. Parsing whatever array arrived will look like a valid smaller site. Nothing requires the closing data block, all fields for every record, or the page's terminal marker.

**What would happen:** On a first good-looking partial read, 130 routes become the saved baseline, and the next complete read produces 29 new buses and 29 missing ones. Because rule 11 counts “two checks” rather than two complete checks, two bad days can also offer live buses for takedown. There is no automatic takedown, but Dominion gets a false mass change and may spend time approving against an incomplete source.

**Fix:** Treat incomplete structure as a failed fetch, not a smaller site: require the full data block to close, every parsed route to have an id, name, type, at least one stop and fare fields, and the stable end marker after the data. Never compare or store a fingerprint from a response failing that check. Only complete, accepted checks count toward “missing twice”. Add truncated-at-130 and dropped-route tests.

### M9. Save and “Something's wrong” have no bus path behind them

**Where:** [jutc-buses.md:107](C:/Roam/Goride/.claude/worktrees/vigorous-kapitsa-55c4c6/docs/plans/jutc-buses.md#L107); [20261225203834_plug_nearby.sql:77-82](C:/Roam/Goride/.claude/worktrees/vigorous-kapitsa-55c4c6/supabase/migrations/20261225203834_plug_nearby.sql#L77-L82), [20261225212539_plug_routes_and_help.sql:224-229](C:/Roam/Goride/.claude/worktrees/vigorous-kapitsa-55c4c6/supabase/migrations/20261225212539_plug_routes_and_help.sql#L224-L229), [plug_things.ts:33-40](C:/Roam/Goride/.claude/worktrees/vigorous-kapitsa-55c4c6/supabase/functions/explorer/plug_things.ts#L33-L40), [saved.ts:24-36](C:/Roam/Goride/.claude/worktrees/vigorous-kapitsa-55c4c6/apps/plug/src/app/saved.ts#L24-L36).

**What is wrong:** `saved_item.kind` allows only `place` and `route`; `save_item` accepts a route only when `plug_trip` recognises a taxi UUID/way id; and a fare report requires a UUID route plus `ab`/`ba`. A bus number such as `21B` is neither. The plan names Save and Something's wrong on the new bus page but adds neither a bus saved kind nor a bus report/API/table.

**What would happen:** Save returns “missing” or violates the kind check, and a fare report is rejected as “Try again”. A stop report could use the place-report path, but a wrong bus fare or bus stop order cannot. The buttons would be present but dead.

**Fix:** Add explicit bus kinds to saved items and a bus report path (route id, direction/stop if relevant, amount or stop/order issue, reporter, time), plus rendering in Saved/Me. Keep fare reports visible to staff and never let them change a fare automatically. Add successful and unauthorised tests for both actions.

## Should fix

### S1. A renumbered or reused route has no identity rule

**Where:** [jutc-buses.md:116](C:/Roam/Goride/.claude/worktrees/vigorous-kapitsa-55c4c6/docs/plans/jutc-buses.md#L116), [jutc-buses.md:138](C:/Roam/Goride/.claude/worktrees/vigorous-kapitsa-55c4c6/docs/plans/jutc-buses.md#L138), [jutc-buses.md:83](C:/Roam/Goride/.claude/worktrees/vigorous-kapitsa-55c4c6/docs/plans/jutc-buses.md#L83).

**What is wrong:** Identity is only company plus the printed number. A renumber looks like one new bus plus one missing bus, and the old number simply becomes a dead shared link. Worse, if JUTC reuses a number for a different stop list, the same row is treated as a changed bus and can mutate a live route.

**What would happen:** Both the old and new number remain public until someone takes the old one down, saved buses split, and an owner who approves “changed stops” can silently turn a known bus number into a different service. There is no atomic replacement or redirect.

**Fix:** Give a bus an internal immutable id, with number as an attribute. When a new number has the same ordered stop signature, offer one atomic “renumber” that preserves fares, saves and redirects the old URL. When a known number has a different signature, create a new service rather than mutating the old one. Add renumber, number-reuse and stale-link tests.

### S2. Joining, moving and promoting a stop have no one-place operation

**Where:** [jutc-buses.md:92-96](C:/Roam/Goride/.claude/worktrees/vigorous-kapitsa-55c4c6/docs/plans/jutc-buses.md#L92-L96), [jutc-buses.md:117-125](C:/Roam/Goride/.claude/worktrees/vigorous-kapitsa-55c4c6/docs/plans/jutc-buses.md#L117-L125). The existing merge trigger in [20261226131932_plug_pin_a_stand.sql:29-44](C:/Roam/Goride/.claude/worktrees/vigorous-kapitsa-55c4c6/supabase/migrations/20261226131932_plug_pin_a_stand.sql#L29-L44) rewrites taxi `route_stand` and `stand_lead`, not any bus table.

**What is wrong:** The screen shows “any place of ours with the same name”, but there is no action to use that place; “It's right” is not told to link it rather than create a new one. “Same as another stop” does not say what happens to the old stop's `bus_route_stop` positions, the endpoints that made routes publishable, open changes, saved pages or a loop whose first and last position use it. Reusing the existing `duplicate_of` merge would leave bus positions attached to the dropped place because that trigger knows only taxis.

**What would happen:** The map gets two normal places at one spot, or a checked stop ceases to be public while its routes still point to it. Joining can fail on a duplicate route-position constraint or remove a loop's terminal, and old links keep opening the dead stop.

**Fix:** Use one transactional stop command built around a canonical `place_id`: link a verified existing place when one is chosen, otherwise create one; on join point the second source stop at the same canonical place, rewrite its bus positions once (deduplicating adjacent positions but preserving a loop's first/last occurrence), move or close pending items, and redirect the dropped stop. Test joining a used stop with both endpoints, an interior stop, a loop terminal and a saved/shared stop.

### S3. Staff can move a published stop without the owner republishing

**Where:** [jutc-buses.md:65-67](C:/Roam/Goride/.claude/worktrees/vigorous-kapitsa-55c4c6/docs/plans/jutc-buses.md#L65-L67), [jutc-buses.md:75](C:/Roam/Goride/.claude/worktrees/vigorous-kapitsa-55c4c6/docs/plans/jutc-buses.md#L75), [jutc-buses.md:98](C:/Roam/Goride/.claude/worktrees/vigorous-kapitsa-55c4c6/docs/plans/jutc-buses.md#L98).

**What is wrong:** `stations.edit` staff are allowed to move a stop. The existing projection trigger copies a verified place's new coordinates straight into `public_place`. Nothing in the plan creates a new pending version when that stop belongs to an already published bus. The owner's publish/takedown permission therefore does not cover a live location change made by staff.

**What would happen:** A staff move changes where the public is told to catch a live bus immediately. That may be useful, but it contradicts the stated owner-only control over publishing and has no review point. A mistaken move or accidental rename goes live at once.

**Fix:** Keep a checked stop revision on each published route. A later move or rename creates a new revision and puts the route in “changes waiting”; the public route keeps the last owner-published revision until the owner approves. Test a staff move on a live endpoint and on an interior stop.

### S4. A changed fare can be approved from a stale screen

**Where:** [jutc-buses.md:82](C:/Roam/Goride/.claude/worktrees/vigorous-kapitsa-55c4c6/docs/plans/jutc-buses.md#L82), [jutc-buses.md:98-99](C:/Roam/Goride/.claude/worktrees/vigorous-kapitsa-55c4c6/docs/plans/jutc-buses.md#L98-L99), [jutc-buses.md:120](C:/Roam/Goride/.claude/worktrees/vigorous-kapitsa-55c4c6/docs/plans/jutc-buses.md#L120), [jutc-buses.md:142](C:/Roam/Goride/.claude/worktrees/vigorous-kapitsa-55c4c6/docs/plans/jutc-buses.md#L142). Compare the TA use of a `seen` value in [ta_admin.ts:38-42](C:/Roam/Goride/.claude/worktrees/vigorous-kapitsa-55c4c6/supabase/functions/explorer/ta_admin.ts#L38-L42).

**What is wrong:** `bus_item` says only “what changed and is waiting”, with no approved value/revision, actor, or token of what the owner saw. The plan has a concurrency answer for two stop checkers but none for fare approval. If the page changes again between opening and pressing Use it, the request can carry out the older approval or overwrite the newer price.

**What would happen:** The owner thinks they approved J$100 → J$120; by the time they press, JUTC says J$150, or a second owner already approved something else. A stale action can put the wrong amount or the wrong approved data live.

**Fix:** Every change gets a revision and the owner's action carries the revision, old value, proposed value and start date they saw. The server applies it only if all still match and the caller is the owner; otherwise it returns “These changed — look again” and changes nothing. Add a race test with two updates and with two owner tabs.

### S5. One-by-one confirmation of every stop is too much for the one person doing it

**Where:** [jutc-buses.md:91-96](C:/Roam/Goride/.claude/worktrees/vigorous-kapitsa-55c4c6/docs/plans/jutc-buses.md#L91-L96), [jutc-buses.md:171](C:/Roam/Goride/.claude/worktrees/vigorous-kapitsa-55c4c6/docs/plans/jutc-buses.md#L171).

**What is wrong:** The page requires a separate map review for each stop. There are 158 existing stops referenced by routes, not “about 159”; even the first Spanish Town priority set is 42 distinct stops across the 21 routes. A one-at-a-time flow of roughly a minute each is most of an hour for the first slice and several hours for all routes, which invites rubber-stamping.

**What would happen:** The owner starts with good attention on Spanish Town Square and drifts into “It's right” taps for ordinary pins, so the check stops being a meaningful safeguard. The launch waits on a long mechanical task.

**Fix:** Make the check a corridor/area batch: show several pins at once on a street map, mark the wrong ones, and require one explicit “These N pins are correct” confirmation before saving that batch; open the existing single-stop editor only for marked pins. Start with the 42 Spanish Town stops and let routes publish from that reviewed area, rather than making all 158 a prerequisite. Add a test that one wrong pin in a batch cannot be bulk-confirmed and that the batch actor/time is stored per stop.

### S6. Route 611 is blocked when its stops are right and its name is wrong

**Where:** [jutc-buses.md:41](C:/Roam/Goride/.claude/worktrees/vigorous-kapitsa-55c4c6/docs/plans/jutc-buses.md#L41), [jutc-buses.md:177](C:/Roam/Goride/.claude/worktrees/vigorous-kapitsa-55c4c6/docs/plans/jutc-buses.md#L177). JUTC's own clarification calls it “the Ocho Rios Route 611 (Half-Way Tree to Ocho Rios)” ([JUTC](https://jutc.gov.jm/jutc-clarifies-that-passengers-are-not-required-to-pay-for-boarding-numbers-on-route-611-following-circulation-of-tiktok-video)).

**What is wrong:** The route's displayed name says Spanish Town, but its stops end at Half Way Tree. The plan correctly spots the contradiction, then leaves the route unpublished under a mismatch warning. JUTC's own description and the stop list agree with each other: the destination is Half Way Tree / Ocho Rios, and the displayed name is the bad field.

**What would happen:** A real route with a coherent stop list remains blocked indefinitely even after a person checks every stop and confirms the fare. The warning tells staff to distrust the good part of the data.

**Fix:** Correct the route name to Half-Way Tree ↔ Ocho Rios using the JUTC notice, keep the stop list as the authority for order, and pass it through the normal stop-and-fare checks. Add a test that a display-name mismatch opens a name-correction case rather than a permanent publication block.

## Small items

### T1. The stop count and the unresolved 710 stop need one exact answer

**Where:** [jutc-buses.md:29](C:/Roam/Goride/.claude/worktrees/vigorous-kapitsa-55c4c6/docs/plans/jutc-buses.md#L29), [jutc-buses.md:42](C:/Roam/Goride/.claude/worktrees/vigorous-kapitsa-55c4c6/docs/plans/jutc-buses.md#L42), [jutc-buses.md:171](C:/Roam/Goride/.claude/worktrees/vigorous-kapitsa-55c4c6/docs/plans/jutc-buses.md#L171).

**What is wrong:** The 208-stop list has 158 stops referenced by routes. There are 159 references only because route 710 names `stop_st_thomas`, which is absent from the list; 50 stops, not 49, have no route. The plan states both “159 are on a route” and “710 uses a stop that isn't on the list” without resolving the loader's foreign key.

**What would happen:** A strict loader either fails on 710 or silently drops its middle stop; the work queue and test count disagree with reality.

**Fix:** Record 158 loaded route stops plus one explicitly unresolved `stop_st_thomas` reference with no invented pin; keep 710 blocked until that stop is supplied and checked. Do not load the 50 unreferenced stops into the checking queue. Correct the counts in the plan.

### T2. The timetable facts were not all checkable from the route data

**Where:** [jutc-buses.md:32-33](C:/Roam/Goride/.claude/worktrees/vigorous-kapitsa-55c4c6/docs/plans/jutc-buses.md#L32-L33), [jutc-buses.md:45](C:/Roam/Goride/.claude/worktrees/vigorous-kapitsa-55c4c6/docs/plans/jutc-buses.md#L45).

**What is wrong:** I verified the 159 route records, 128 distinct schedule links and that frequency/hours are empty. I did not verify “117 real text, 11 scans” or “114 end on 15 December” because that requires opening all 128 PDFs. They are presented as checked facts even though none is needed for this release.

**What would happen:** Those numbers can be repeated as settled facts when they are only a one-off sample, and nobody will know which PDFs failed text extraction when timetables return.

**Fix:** Either run and record the PDF check with the exact failures, or remove those two counts from “checked facts” and list them as unverified until the later timetable job. They should not gate this release.

### T3. “The bus page lists them all” contradicts hiding c1 and c2

**Where:** [jutc-buses.md:78-79](C:/Roam/Goride/.claude/worktrees/vigorous-kapitsa-55c4c6/docs/plans/jutc-buses.md#L78-L79).

**What is wrong:** Rule 6 says cash is the first fare, a card-only bus shows the card fare, and “the bus page lists them all”; rule 7 immediately says the two lower fares are kept but not shown. “All” cannot mean c1 and c2 on the public page.

**What would happen:** A builder can reasonably show four rows on the bus page, exposing the unconfirmed concession columns in the first release.

**Fix:** Say explicitly: “the public bus page lists the visible adult fares only — cash and SmartFare; c1 and c2 never appear.” Keep them in the internal fare history for later confirmation.

## Checked and fine — keep these

- **The main page facts are sound.** The route count is 159: 76 regular, 28 express, 32 premium express and 23 country (19 rural stage carriage plus 4 rural express). Routes have 3–7 main stops, 128 distinct timetable links, and no frequency or first/last-bus values. The 32 card-only routes are exactly the premium express routes, and JUTC's FAQ confirms that premium service accepts only SmartFare cards. Cash, card and the two concession columns sit on the route table, not at stop level.
- **The warning about wrong pins is right.** Spanish Town Square's supplied pin is 18.84 km from Spanish Town's centre, up beside Linstead, and all 21 routes that reference it use that wrong pin. Harbour City Mall's longitude is malformed. There are exactly 10 pairs of stops sharing one coordinate; six pairs also share the same name. The plan is right to trust a person's pin over JUTC's and never auto-apply a later JUTC move.
- **C1 and C2 deserve to stay hidden.** The route page itself only labels them “C1” and “C2”. JUTC announcements elsewhere call them Concession 1 (Seniors) and Concession 2 (Children, Students, Disabled), but the current Route 9 table has c1 J$20 and c2 J$25 while JUTC's Route 9 launch notice had Concession 1 at J$25 and Concession 2 at J$20. That is a reason to store them neutrally and ask JUTC, not to guess a label or show them. The plan's caution is correct.
- **Separate bus tables are justified.** A taxi route is exactly two towns with two endpoint ways and endpoint stands ([20261225212539_plug_routes_and_help.sql:38-71](C:/Roam/Goride/.claude/worktrees/vigorous-kapitsa-55c4c6/supabase/migrations/20261225212539_plug_routes_and_help.sql#L38-L71)). Squeezing ordered multi-stop journeys and loops into that shape would make the taxi rules harder to trust. Keep separate bus route, ordered-stop and fare-history tables; the fix needed is one canonical place/check state, not merging them into `places.route`.
- **The safety posture is right.** New tables are server-only; nothing is public until a person has checked the relevant stops; JUTC page changes are offered, never silently applied; a changed fare needs the owner; missing buses are never deleted automatically; the page body and timetables are not stored in the public repo; and launch is without times. Reusing the TA pattern of holding odd data and reviewing in groups is also the right starting point — it just needs the state, complete-page checks and resumable stages above.
- **The first release has the right cuts.** No timetables, live locations, ticket sales, card balances, mixed bus-and-taxi trips or rural school buses. Those can wait. The P0 bus page, Go integration and map checking are enough to test whether buses beside taxis is useful.

## Outside focus

None: the review stayed inside Dominion, Roam Plug, the shared places/explorer code they use and the JUTC public page.
