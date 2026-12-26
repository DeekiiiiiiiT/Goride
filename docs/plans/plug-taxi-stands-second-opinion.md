# Roam Plug taxi stands: second opinion

## 1. Verdict

**Go after fixes.** Walking Spanish Town is the right first move. Using **Add a place** for it is not, yet.

**Checked —** the current flow would lose part of your work: your note and photo stay on the review item and are **not** copied onto the approved stand. A new pin within 50 m of a verified stand is also **attached to that stand automatically**, and a route with more than one stand silently picks the “nearest” one using the phone’s position.

Walk once, after changing the capture and the stand shape. Then publish only routes you have confirmed. Do not publish the rest to make the numbers look better.

## 2. What must be fixed or built before I walk, in order

Steps 1 and 2 are the gate for the walk. Steps 3 and 4 are the gate for publishing. Do not link routes before step 3 is done.

1. **Settle what a stand is.** Use one place for the whole taxi park or rank, with named **boarding points** inside it. Each boarding point gets its own pin, photo, landmark and routes. A simple stand with one waiting place stays one place, with no children. This is not built today: the code links a route straight to one place and has no parent/child stand or separate boarding point ([route tables](C:/Roam/goride-plug-revamp-plan/supabase/migrations/20261225212539_plug_routes_and_help.sql#L66-L72), [route_stand use](C:/Roam/goride-plug-revamp-plan/supabase/migrations/20261225212539_plug_routes_and_help.sql#L107-L111)).
2. **Build a small staff survey flow in Dominion, not a new app.** Reuse the existing map pin, stand page, photo and route screens. It must let you capture a park and its boarding points, check which stands are close, and save one draft for each boarding point until there is signal. Save the fields as structured data: park, boarding point, landmark, local name, pin accuracy, photo, route, taxi kind and fare. The public **Add a place** flow has one shared draft, needs signal to send, allows 20 pins in a clock hour, and has no route or fare fields ([draft key](C:/Roam/goride-plug-revamp-plan/apps/plug/src/app/Add.tsx#L15-L17), [sending](C:/Roam/goride-plug-revamp-plan/apps/plug/src/app/Add.tsx#L36-L45), [hourly limit](C:/Roam/goride-plug-revamp-plan/supabase/functions/explorer/index.ts#L200-L208), [pin limit](C:/Roam/goride-plug-revamp-plan/supabase/functions/explorer/index.ts#L584-L585)).
3. **Make the record survive approval and merging.** Approval must copy the chosen photo and “how to find it”/landmark onto the stand. Today approval only handles name, type and pin state; the note and photo stay in the proposal/evidence ([ReviewPage:103](C:/Roam/goride-plug-revamp-plan/packages/platform-ops-ui/src/places/review/ReviewPage.tsx#L103), [approval code](C:/Roam/goride-plug-revamp-plan/supabase/functions/explorer/places_review_admin.ts#L158-L185)). Also, merging must move route links. Today **merge_place** moves prices, evidence and facilities but not `route_stand` ([merge code](C:/Roam/goride-plug-revamp-plan/supabase/migrations/20261221235732_fuel_s2_station_rules.sql#L932-L960)); a merged stand leaves its routes pointing at a non-public place. Fix this, or refuse a merge that has routes.
4. **Fix how a stranger is sent to a boarding point.** The route page must show the boarding point a person chose and checked, with its landmark and photo. It must not choose by “nearest” when there are several. The current code sorts stands by the phone’s position and silently uses the nearest ([nearest](C:/Roam/goride-plug-revamp-plan/apps/plug/src/app/trips.tsx#L18), [route choice](C:/Roam/goride-plug-revamp-plan/apps/plug/src/app/Go.tsx#L144)), then opens maps to raw coordinates ([directions](C:/Roam/goride-plug-revamp-plan/apps/plug/src/app/Go.tsx#L149)). At the same time, keep the 50 m check as a **warning** for staff, not an automatic identity. Do not lower it to 10 m (answer 4).

## 3. My checklist for the walk

Use this in the staff survey flow. Do not put fares only in a free-text note.

- [ ] **Place:** park/rank name, town, boarding point; the words taxi men use for it.
- [ ] **Find it:** side of the road, bay or sign, landmark, and a walking hint from the entrance.
- [ ] **Pin:** stand at the waiting spot; read the accuracy; mark if the pin is only the entrance/area.
- [ ] **Photos:** wider view from the approach, plus close-up of the sign/bay. **No faces or number plates.**
- [ ] **Routes:** for each destination, confirm it leaves from this spot; taxi kind; usual fare in J$; whether that is for one person.
- [ ] **When:** days and hours; any time the taxi does not run.
- [ ] **Return:** ask where it leaves at the other end and the fare back. Leave it “not checked” until confirmed there.
- [ ] **Date and source:** when checked, and who confirmed by role (taxi man, dispatcher, sign). No names or phone numbers in the public note.

**Ask the taxi men, in these words:**

1. “If my friend comes here for **[place]**, where exactly do they stand?”
2. “What do you call this spot? Is this the only place for **[place]**?”
3. “Is **J$[amount]** the usual fare — for one person? When does it start and finish?”
4. “Where does it stop at the other end, and what is the fare coming back?”
5. “Has this spot or fare changed since last year?”

## 4. Answers to the 11 questions

### 1. Is walking and pinning the right way?

**My opinion —** Walking is right. Pinning every stand from the phone as the main record is not. Make one survey walk of the taxi area, write the boarding points, routes and what you saw, then let staff link and check it. Pin only the waiting spot, after moving the pin on the map and confirming the landmark.

**Checked —** Add a place already has a Taxi stand type ([kinds.ts:48](C:/Roam/goride-plug-revamp-plan/apps/plug/src/app/kinds.ts#L48)). But its note is optional and capped at 300 characters, its photo is optional, and neither is carried onto the stand after approval ([Add.tsx:79-101](C:/Roam/goride-plug-revamp-plan/apps/plug/src/app/Add.tsx#L79-L101), [stand output](C:/Roam/goride-plug-revamp-plan/supabase/migrations/20261225203834_plug_nearby.sql#L18-L25), [stand photo](C:/Roam/goride-plug-revamp-plan/supabase/migrations/20261225232409_dominion_routes_and_countries.sql#L457-L463)). The public flow can create a taxi stand, but it cannot yet produce the record you need.

### 2. Many separate stands, or one taxi park with spots inside?

**My opinion —** One **taxi park/rank** place, with named **boarding points** inside where taxis wait in different places. A stranger first finds the named park, then looks for “the blue booth by the market gate” or “Bay B”. Do not invent numbers. Use the number or name painted there or the words the taxi men use, plus a landmark. Routes attach to the boarding point, not just the park.

Make the parent optional: a single stand with one waiting place is just a stand. This also fits bus stations and other countries’ stages and ranks.

**Checked —** One place can have many routes leaving from it ([stand page](C:/Roam/goride-plug-revamp-plan/supabase/migrations/20261225232409_dominion_routes_and_countries.sql#L457-L463)), and one route way can list more than one stand ([readChange](C:/Roam/goride-plug-revamp-plan/supabase/functions/explorer/routes_admin.ts#L86-L93)). There is no parent park, boarding point, or “walk to Bay B” today. With several stands on one route, the app chooses the nearest by phone location (answer 3). So the model needs changing before Spanish Town’s bays go in.

### 3. How do we make sure a person is sent to the right one?

**My opinion —** Never let the phone pick the nearest among several boarding points. The route result should say **“Board at: [Park] — [boarding point]”**, show its photo and “how to find it”, and send maps to the park entrance unless staff have confirmed the point’s pin closely. The app can say “You are at the park; look for …”. A wide approach photo, a close sign photo, and the local name are worth more than a coordinate 10 m away.

For the pin, use two checks: you place it on the map while standing there, and a second person or an office check agrees. Record the accuracy and a flag for “exact spot” or “entrance only”. If the pin is not precise, say so and do not base directions on it.

**Checked —** The route screen takes the first stand from `nearest` ([Go.tsx:144](C:/Roam/goride-plug-revamp-plan/apps/plug/src/app/Go.tsx#L144)); the ways list does the same ([Go.tsx:94-100](C:/Roam/goride-plug-revamp-plan/apps/plug/src/app/Go.tsx#L94-L100)), and the button opens maps to raw coordinates ([Go.tsx:149](C:/Roam/goride-plug-revamp-plan/apps/plug/src/app/Go.tsx#L149)). The server gets location rounded to two decimal places ([Go.tsx:19](C:/Roam/goride-plug-revamp-plan/apps/plug/src/app/Go.tsx#L19)), so it cannot choose a 20 m spot; the phone makes that choice locally. Add a place accepts an accuracy up to 100 m ([server check](C:/Roam/goride-plug-revamp-plan/supabase/functions/explorer/index.ts#L586-L587)); that is not a tight enough proof for a 20 m gap.

### 4. Is lowering 50 metres to 10 metres right?

**My opinion — No.** Ten metres is inside the phone’s 5–20 m error. It would still auto-attach some wrong pins and still miss some real duplicates. Keep 50 m only as “check these nearby places”. For taxi stands, stop treating any radius as identity: show staff the nearby stands with photo and landmark and make them choose **Same place** or **Different boarding point**. That decision must also stop the phone flow attaching a later pin automatically.

**Checked — where the distance is used:**

- The taxi stand type gets a default geofence of 50 m ([nearby migration:8](C:/Roam/goride-plug-revamp-plan/supabase/migrations/20261225203834_plug_nearby.sql#L8)).
- The nearby function returns `effective_geofence_m` as the place’s own geofence, otherwise the type default, otherwise 150 ([places schema:249,265](C:/Roam/goride-plug-revamp-plan/supabase/migrations/20261028170000_places_phase1_schema.sql#L236-L266)).
- **POST /pins** uses that fence to attach a new phone pin to an existing verified place of the same type, and marks the proposal as a merge ([index.ts:614-624](C:/Roam/goride-plug-revamp-plan/supabase/functions/explorer/index.ts#L614-L624), [index.ts:702-705](C:/Roam/goride-plug-revamp-plan/supabase/functions/explorer/index.ts#L702-L705)). It does not honour the “these are different places” record ([place_admin.ts:273-281](C:/Roam/goride-plug-revamp-plan/supabase/functions/explorer/place_admin.ts#L273-L281)).
- **duplicateHits** uses the same fence for verified, pending and learnt same-type places ([place_admin.ts:257-282](C:/Roam/goride-plug-revamp-plan/supabase/functions/explorer/place_admin.ts#L257-L282)). It supplies the duplicate hint in places admin ([nearby](C:/Roam/goride-plug-revamp-plan/supabase/functions/explorer/place_admin.ts#L304-L317), [spot](C:/Roam/goride-plug-revamp-plan/supabase/functions/explorer/place_admin.ts#L319-L339)) and during a places file check ([place_admin.ts:1038-1057](C:/Roam/goride-plug-revamp-plan/supabase/functions/explorer/place_admin.ts#L1038-L1057)).
- **Verification** calls that duplicate check and refuses with “Open duplicate” ([place_admin.ts:250-254](C:/Roam/goride-plug-revamp-plan/supabase/functions/explorer/place_admin.ts#L250-L254), [place_admin.ts:693-711](C:/Roam/goride-plug-revamp-plan/supabase/functions/explorer/place_admin.ts#L693-L711)). At 10 m, two close stands can both pass without the “same or different?” decision.
- The review map draws its circle using the same displayed value ([ReviewDetail.tsx:74](C:/Roam/goride-plug-revamp-plan/packages/platform-ops-ui/src/places/review/ReviewDetail.tsx#L74)).
- **Do not change the shared field globally.** The same `effective_geofence_m` is used by Fleet fuel-station matching ([fuel_station_check.ts:156-168](C:/Roam/goride-plug-revamp-plan/supabase/functions/_fleet-server/fuel_station_check.ts#L156-L168), [fuel_station_match.ts:145-150](C:/Roam/goride-plug-revamp-plan/supabase/functions/_fleet-server/fuel_station_match.ts#L145-L150), [fuel_station_match.ts:174-184](C:/Roam/goride-plug-revamp-plan/supabase/functions/_fleet-server/fuel_station_match.ts#L174-L184)) and displayed in station checks ([station_checks_admin.ts:177-184](C:/Roam/goride-plug-revamp-plan/supabase/functions/explorer/station_checks_admin.ts#L177-L184)). A fuel station’s 150 m or 300 m fence is for matching fuel stops and must stay separate. Both duplicate checks also fall back to 50 if the value is missing ([index.ts:622](C:/Roam/goride-plug-revamp-plan/supabase/functions/explorer/index.ts#L622), [place_admin.ts:269](C:/Roam/goride-plug-revamp-plan/supabase/functions/explorer/place_admin.ts#L269)); leave that fallback alone too.

There is already a table for staff saying two places are different ([place_not_duplicate](C:/Roam/goride-plug-revamp-plan/supabase/migrations/20261222012949_fuel_s3_station_tools.sql#L5-L18)). Use that decision; do not replace it with a smaller circle.

### 5. What exactly should I collect so I only go once?

**My opinion —** Collect five things for each boarding point, and they are all in the checklist above: (1) what the place and spot are called locally; (2) the pin, accuracy, side/entrance/landmark; (3) one approach photo and one sign photo; (4) every route leaving from that spot, with its taxi kind and fare per person or per car; (5) whether the way back and its fare were confirmed at the other end. Ask about days, hours and anything that changes the fare. Confirm the fare with a second driver or a posted sign where you can.

**Checked —** The stand already has Name, “How to find it”, Hours and one photo ([StandPage.tsx:23-25](C:/Roam/goride-plug-revamp-plan/apps/admin/src/components/admin/routes/StandPage.tsx#L23-L25), [StandPage.tsx:64-68](C:/Roam/goride-plug-revamp-plan/apps/admin/src/components/admin/routes/StandPage.tsx#L64-L68)). Route kind is one choice for the whole route, while fare is separate for each direction ([route table](C:/Roam/goride-plug-revamp-plan/supabase/migrations/20261225212539_plug_routes_and_help.sql#L38-L49), [fare table](C:/Roam/goride-plug-revamp-plan/supabase/migrations/20261225212539_plug_routes_and_help.sql#L74-L86)). There is no field for “per person”, luggage, or a night surcharge, so keep those in the survey note until the fare rule is clear. Do not put several fares into the stand note as the only record.

### 6. Is “Add a place” good enough, or is a staff-only screen worth building?

**My opinion —** Build the small staff survey flow. The saving is not mainly the screen; it is not walking the same area twice and not sending people to the wrong bay.

**Checked —** Add a place is a good public suggestion form, but a poor field form for this job: one draft key and one photo ([Add.tsx:15-17](C:/Roam/goride-plug-revamp-plan/apps/plug/src/app/Add.tsx#L15-L17)), sends only while online ([Add.tsx:39](C:/Roam/goride-plug-revamp-plan/apps/plug/src/app/Add.tsx#L39)), 20 pins per clock hour ([index.ts:200-208](C:/Roam/goride-plug-revamp-plan/supabase/functions/explorer/index.ts#L200-L208), [index.ts:584-585](C:/Roam/goride-plug-revamp-plan/supabase/functions/explorer/index.ts#L584-L585)), no route/fare list, and approval does not carry the note and photo onto the stand. The parts for the staff flow already exist: a staff “New stand” picker with map pin and “How to find it” ([StandPicker.tsx:23-39](C:/Roam/goride-plug-revamp-plan/apps/admin/src/components/admin/routes/StandPicker.tsx#L23-L39)), a stand page with photo/hours, and a route panel that chooses stands, kind, fare and return ([RoutePage.tsx:68-118](C:/Roam/goride-plug-revamp-plan/apps/admin/src/components/admin/routes/RoutePage.tsx#L68-L118)). So the build is focused: add the missing survey fields, parent/boarding points, multiple saved drafts, and the “same/different” decision. Do not build a second map or photo service.

### 7. How should the way back be handled when the other stand is not pinned yet?

**My opinion —** Leave the way back unpublished and absent from the guide until a person at the other end confirms three things: it runs, where it leaves from, and the usual fare. Keep any “I heard it goes back” as a staff-only lead. Do not copy the outward fare into the return as “checked”.

**Checked —** The database already keeps each way separate and only shows a way that is published with a fare and a stand ([live_way](C:/Roam/goride-plug-revamp-plan/supabase/migrations/20261225212539_plug_routes_and_help.sql#L90-L97)); the trip’s “Other way” link exists only when the opposite way is live ([plug_trip:124-126](C:/Roam/goride-plug-revamp-plan/supabase/migrations/20261225212539_plug_routes_and_help.sql#L124-L126)). But the edit panel prefills the return fare with the current fare when you turn on “It goes back too” ([RoutePage.tsx:70](C:/Roam/goride-plug-revamp-plan/apps/admin/src/components/admin/routes/RoutePage.tsx#L70), [RoutePage.tsx:113-114](C:/Roam/goride-plug-revamp-plan/apps/admin/src/components/admin/routes/RoutePage.tsx#L113-L114)), and the database accepts that as a staff-checked fare ([save_way](C:/Roam/goride-plug-revamp-plan/supabase/migrations/20261225232409_dominion_routes_and_countries.sql#L236-L244)). That is too easy to turn a guess into “checked”. Make the return fare blank until someone types a confirmed amount. Until then, the return stays off the guide.

### 8. How should the missing schemes and the “Kingston” rows be handled?

**Schemes — my opinion:** Do not add names to the town list just to make the upload accept them. Keep them out of the first publish, and record them as a separate “local destinations” job. If they become first-class areas later, use real community boundaries and a real centre from the map source — not a hand-drawn circle or Spanish Town’s centre. Then they still need a confirmed boarding point and fare.

**Schemes — checked:** In the [Fares workbook](<C:/Users/deeki/Documents/App and Web design/Roam/Roam Architecture/Roam Plug/Jamaica_Parish_Route_Fares.xlsx>) `All Routes`, rows 101–162 are 62 trips **into** Spanish Town; Angels Estate, Ensom City, Eltham Park, Tredegar Park and Innswood are among the origins. The [Services workbook](<C:/Users/deeki/Documents/App and Web design/Roam/Roam Architecture/Roam Plug/Jamaica_Parish_Route_Services.xlsx>) has 87 rows touching Spanish Town. The app treats towns as map areas with a centre ([plug_towns](C:/Roam/goride-plug-revamp-plan/supabase/migrations/20261225232409_dominion_routes_and_countries.sql#L442-L455)); the loader matches route ends to those areas ([route_file.ts:64-79](C:/Roam/goride-plug-revamp-plan/supabase/functions/explorer/route_file.ts#L64-L79)) and rejects a route whose two ends become the same town ([route_file.ts:134](C:/Roam/goride-plug-revamp-plan/supabase/functions/explorer/route_file.ts#L134)). `geo.town_name` is only an alternate spelling; it does not create a local destination ([town_name table](C:/Roam/goride-plug-revamp-plan/supabase/migrations/20261225232409_dominion_routes_and_countries.sql#L25-L36)). So simply aliasing a scheme to Spanish Town would not create a usable route.

**Kingston — my opinion:** Do not map the 36 rows to a town centre or to “Downtown”. Put them in a “destination unclear” list and ask the source or the operator which terminal or part of Kingston each group uses. They are not ready for the guide.

**Kingston — checked:** All 36 exact-“Kingston” rows are in the Services workbook, not the Fares workbook, and all say Rural Stage Carriages — for example row 25 and rows 195–203. None in the Fares workbook has destination exactly “Kingston”. The row gives an origin, the word “Kingston”, and no terminal or street. Choosing any one place would invent the missing fact.

### 9. How do we keep stands and fares correct without walking every town?

**My opinion —** Use dated checks plus trusted local confirmation. A taxi man, dispatcher or local verifier can confirm a fare or a moved stand by phone or photo; staff record who confirmed it and when, and the owner still publishes. Do not make the owner travel for every change. Use the existing “Fare is wrong” and “Something’s wrong” reports as the trigger for a recheck. Prioritise the most-used and oldest-checks, not every town on a calendar.

**Checked —** Fares already keep the date checked and the “Still right today” path exists ([RoutePage.tsx:108-111](C:/Roam/goride-plug-revamp-plan/apps/admin/src/components/admin/routes/RoutePage.tsx#L108-L111)). The route page shows that date ([Go.tsx:150](C:/Roam/goride-plug-revamp-plan/apps/plug/src/app/Go.tsx#L150)). A fare report never changes the fare by itself; it goes to Dominion ([fare reports](C:/Roam/goride-plug-revamp-plan/supabase/migrations/20261225212539_plug_routes_and_help.sql#L276-L290), [decision code](C:/Roam/goride-plug-revamp-plan/supabase/migrations/20261225232409_dominion_routes_and_countries.sql#L320-L341)). Stands do not have a “last confirmed on” date in their editor ([StandPage fields](C:/Roam/goride-plug-revamp-plan/apps/admin/src/components/admin/routes/StandPage.tsx#L23-L25)). Also, deciding a place report as “used” only closes the report; it does not move or remove the place automatically ([routes_admin.ts:196-204](C:/Roam/goride-plug-revamp-plan/supabase/functions/explorer/routes_admin.ts#L196-L204)). Staff must act on the stand before closing it.

### 10. How does this grow past Spanish Town when I cannot walk every town?

**My opinion —** Build a repeatable local-survey model: one local verifier per town, one checklist, staff who enter and check, owner who publishes, and a spot-check by someone else. Start in Spanish Town; then add towns by demand and available local help, one complete town at a time. The park-plus-boarding-point shape works for bus stations, matatu stages and ranks elsewhere. Use local names as labels and keep the internal model the same.

**Checked —** Transport kinds already come from the country pack and the route screens use that list ([SuggestRoute](C:/Roam/goride-plug-revamp-plan/apps/plug/src/app/trips.tsx#L91), [RoutePage](C:/Roam/goride-plug-revamp-plan/apps/admin/src/components/admin/routes/RoutePage.tsx#L103)). Staff can edit and check, while publishing and taking down are owner-only ([routes_admin.ts:27](C:/Roam/goride-plug-revamp-plan/supabase/functions/explorer/routes_admin.ts#L27), [publish route](C:/Roam/goride-plug-revamp-plan/supabase/functions/explorer/routes_admin.ts#L174-L180)). That is the right base for local verifiers; do not give away the publish right.

### 11. What have we missed?

**My opinion — these are the gaps that will bite first:**

1. **The evidence does not reach the stand at approval.** Note and photo stay on the review item; they do not become the stand’s detail or photo (answer 1). Fix before the walk.
2. **Merging a stand can break its routes.** The merge function moves prices and evidence but not route links (answer 2). Do not link routes before this is fixed; refuse a merge of a linked stand otherwise.
3. **GPS can send someone to the wrong bay.** Nearest-stand selection should go (answer 3). A photo and landmark are not decoration; they are the navigation.
4. **A long walk can lose entries.** Add a place keeps one draft and one photo, needs signal to send, and stops at 20 pins in a clock hour ([Add.tsx:27-29](C:/Roam/goride-plug-revamp-plan/apps/plug/src/app/Add.tsx#L27-L29), [Add.tsx:39](C:/Roam/goride-plug-revamp-plan/apps/plug/src/app/Add.tsx#L39), [index.ts:584-585](C:/Roam/goride-plug-revamp-plan/supabase/functions/explorer/index.ts#L584-L585)). The staff flow needs one saved draft per boarding point.
5. **Photos can show people and plates.** The server strips hidden time and place from the JPEG ([index.ts:543-560](C:/Roam/goride-plug-revamp-plan/supabase/functions/explorer/index.ts#L543-L560)); it does not blur faces or number plates. Stand photos are shown by direct media links, so treat them as public ([photo.ts](C:/Roam/goride-plug-revamp-plan/apps/plug/src/live/photo.ts#L1-L3)). Frame the sign/booth, keep faces and plates out, crop or blur before upload, and ask permission if a person will be recognisable. Do not store a driver’s name, phone or plate in the public note. Do not stand in the roadway to get the shot.
6. **“Something’s wrong” is not an automatic fix.** A staff decision just closes the report (answer 9). For a moved or closed stand, staff must also move the pin or take the stand off the map.
7. **A fare is not always just one number per car.** The data has one amount and currency, with no per-person or extra-charge rule ([fare table](C:/Roam/goride-plug-revamp-plan/supabase/migrations/20261225212539_plug_routes_and_help.sql#L74-L86)). Ask “for one person?”; do not publish a fare whose basis you do not know.
8. **A route with several linked stands still needs one clear instruction.** Do not attach three nearby spots to one route and hope “nearest” works. Attach the route to the specific boarding point(s) where it actually waits, and show them as named choices.

## 5. What can wait

- More towns and countries, and any new language.
- Live taxi counts, waiting counts, booking, payments or roadside pickups.
- Bulk-loading or bulk-publishing stands and routes.
- A dedicated local-verifier account type. Staff accounts with a recorded source are enough for the first town.
- Automated face or plate blurring. Good framing and a manual crop are enough to begin.
- A general review-age expiry. Start with a checked date, reports and local confirmation.
- Points rewards or contributor levels for stands.
- A polished public page for every park. First make the route instructions correct.

## 6. Questions only I can answer

I could not check these from the code or workbooks. They need you or someone on the ground.

1. What do people in Spanish Town call each taxi area, and what do the taxi men call each waiting spot?
2. Which waiting spots are really separate boarding points, and what visible sign, bay letter, colour or landmark identifies each one?
3. Which routes leave from each spot? Does any route use more than one spot, or move spot by time of day?
4. For each route: what is the usual fare, is it for one person or the whole taxi, and does luggage, night or a holiday change it?
5. Which routes run back, from exactly where at the other end, in what taxi kind, and for what fare?
6. What days and hours does each spot operate, and when are there usually no taxis?
7. Who locally can confirm a fare or a moved stand later, and how should staff record that confirmation without putting their personal details in the public app?
8. Which local schemes must be in the first release, and which can wait for a separate local-destination design?
9. For the 36 “Kingston” rows: which terminal or part of Kingston does each origin use, and who at the source can confirm it?
10. Are the photos safe to publish — no faces, plates, phone numbers, or anything that identifies a driver?
