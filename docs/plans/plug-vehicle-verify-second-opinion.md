# Second opinion: fully verifying a person's vehicle in Roam Plug

**Read-only review. 30 December 2026.** I checked the repository and live GoRide database read-only. I changed no code, no data and no live setting, and made no commit. This is the only file I wrote. I did not run the app or submit anything.

**What this means in plain words:** Roam Plug can add a car from two papers, but today it cannot safely say which exact car it is. The database has too many look-alikes, missing codes, wrong fuel labels and short codes. The present matcher hides those problems by showing a short list, and the screen then asks the person to pick one. That is the opposite of the owner's decision.

## Verdict in five plain lines

Most of Claude's counts are right, but the most dangerous fact is not in the list: when a frame code does not match, the live matcher falls back to cars that have no frame code at all, so it can show the wrong car without saying it is unsure.  
“Verified” should mean one manual-backed technical car — frame, engine, gearbox, drive and body — not one trim, and not merely “two papers were supplied”.  
Ask for the maker's tag only when the papers and the corrected catalogue cannot settle that technical car; if the tag is missing, unreadable or belongs to another car, add the car in a usable but unverified state and do not pretend it is exact.  
Join Roam Plug's waiting cars to Fleet's existing Dominion queue through a link table, keep one queue and one decision, then write the answer back to every linked Roam Plug vehicle; do not build a second review queue.  
Fix the catalogue and the matcher before turning on automatic matching: 12 duplicate groups already exist, 162 cars have a hybrid engine or hybrid powertrain signal while still marked Petrol, and the C-HR case shows why “one exact row” cannot be trusted yet.

## Finding check: A to M

| Finding | Verdict | Proof |
|---|---|---|
| **A.** `match_cars` uses chassis and year; make only breaks ties; model is used only for cars with no chassis code; it ignores cc, fuel, engine number and the word “Hybrid”. | **Agree on the code; incomplete on the consequence.** | Live function and `supabase/migrations/20261225220926_plug_me_and_vehicle.sql:64-89` take only `p_chassis, p_make, p_model, p_year`. Rank 1 is exact code, rank 2 is a prefix code, rank 3 is same make/model/year for catalogue rows with no code. No cc, fuel, engine number or semantic “Hybrid” input. The incomplete part: rank 3 is not limited to an empty chassis input. A supplied code that does not match also falls to rank 3 and returns no-code cars of the same model/year. |
| **B.** Sample Jamaican papers print the chassis with no dash; with no dash the code must be 4 or more characters to match. | **Incomplete.** | The no-dash branch requires `length(c.code) >= 4` at lines 76-77, so the rule is real. But a non-match does not stop: it falls through to rank 3, so a 3-character code such as GP5 can still return three wrong no-code Fits. I could not check the physical sample paper from the repository; the code side is confirmed. |
| **C.** Of 3,136 live cars: 785 no chassis code; 1,008 codes under 4 characters; 335 Toyota-family codes end in an extra letter; Daihatsu-built cars may really print that letter. | **Agree on counts; wrong if “extra letter” means a letter that can always be dropped.** | Live query: total 3,136, no code 785, under 4 characters 1,008, 4+ characters 1,343. Toyota 322 plus Daihatsu 13 = 335 codes ending A-Z; Lexus is separate at 1. Short-code makes include Honda 143, Nissan 134, Hyundai 96, Suzuki 58, Kia 57. But ZRR80G, NCP165V and similar endings are part of a frame series, not a disposable body letter. Do not strip them. |
| **D.** Year 2015 test: E12123456 Note 0; GP51234567 Fit returns 3 no-code cars; GP5-1234567 returns the right Fit; NCP1650012345 Probox 0; ZRR80G0123456 Voxy returns Noah and Esquire too. | **Agree.** | I ran all five against `explorer.match_cars` on live. The GP5 no-dash test returns three Fits with `chassis_code` null. The dashed GP5 test returns the GP5 e:HEV Home. ZRR80G returns three cars: Voxy, Noah and Esquire. A Note E12 does exist in live (three rows), so the zero is not because the catalogue lacks a Note E12. |
| **E.** A 17-character VIN is never decoded for matching. | **Agree, with a warning.** | There is no VIN decoder call in `match_cars` or `vehicle_papers.ts`; `readFields` treats `vin` as the chassis string. It is used as an opaque string. But `GP512345678901234` as a Honda Fit 2015 still returns three no-code Fits through rank 3. “Not decoded” is true; “therefore safe” is not. |
| **F.** A 2018 C-HR ZYX10 returns two cars: one manual-backed car marked Petrol, one with DAA-ZYX10-AHXEX; AHXEX appears on 16 entries across 14 chassis codes. | **Agree on the data; the “filler” theory is unproven.** | Live `match_cars('ZYX10-0123456','Toyota','C-HR',2018)` returns the hybrid car `27c521ae...` with full code `DAA-ZYX10-AHXEX` and the petrol car `d88ba9dc...` with a `2ZR-FXE` engine code, Petrol fuel and `added_from_manual_id` set. AHXEX appears on 16 live entries across 14 distinct chassis codes. `AHXNB` has zero rows. I could not verify the real tag `DAA-ZYX10-AHXNB-A` from an image; that value is owner-supplied. The shared 14-chassis suffix proves it is not a version identifier by itself, not that it is filler. |
| **G.** 992 cars have a full model code; only 148 are in the three-part tag form; Toyota has 98 codes for 682 cars. | **Agree.** | Live: 992 non-empty `full_model_code`; 148 match exactly three hyphen-separated parts; Toyota 682 cars, 98 with a full model code. The 148 count is a shape of the stored string, not a count of cars with usable tags. A real tag can have four parts, as `DAA-ZYX10-AHXNB-A` does. |
| **H.** 164 cars have a hybrid engine but are marked Petrol only. | **Agree on the defect; the exact 164 depends on the rule.** | Live: 162 rows have `fuel_type = 'Petrol'` while `engine_type` says Hybrid/Hybrid(petrol)/Mild Hybrid/Plug-in Hybrid or `powertrain` is HEV/MHEV/PHEV/EREV. Adding model/trim text containing “Hybrid” gives 166; subtracting two Honda Grace rows whose trim says “Hybrid EX” but whose engine is a plain L15B gives 164. So 164 is defensible, 162 is the stricter count, and the defect is certainly real. Examples: Toyota C-HR 2ZR-FXE, Aqua 1NZ-FXE, Corolla Axio 1NZ-FXE, all Petrol/ICE. |
| **I.** `explorer.pending_catalog_request` is written by `add_vehicle` and read by nothing; “We're adding your car” never ends. | **Agree.** | `add_vehicle` inserts it at lines 104-105. A search of live function bodies found only `explorer.add_vehicle` references `pending_catalog_request`. No Roam Plug server route, worker, Dominion page or trigger reads it. `user_vehicle.pending_request_id` is selected in `my_vehicle.ts:87` but never used to resolve anything. |
| **J.** The reader returns cc, seating, body, issue date, certificate number, control number, MVID and LA number; `readFields()` drops them. | **Agree.** | `DOCUMENT_FIELD_WHITELIST` has all 18 keys (`documentFields.ts:4-23`), the reader prompt asks for them (`readerPrompt.ts:25`), while `readFields` in `vehicle_papers.ts:17-27` keeps only the seven display fields plus engine and fuel. Certificate/control/MVID/LA are used only to decide whether the wrong paper was scanned (`otherPaper`, lines 29-31), then discarded. |
| **K.** After two unreadable photos the person can type every field and the paper still counts as scanned; nothing records what was read and what was typed; the server compares chassis on the two papers, not plate. | **Agree, with “every field” narrowed.** | `AddVehicle.tsx:75-82` accepts the server's `id` after the second unreadable reply and opens the check screen; lines 127-140 allow all seven displayed fields (plate, make, model, year, colour, chassis, end date) to be changed. Engine number, cc, body and fuel are not typeable there. `add_vehicle` stamps both `*_scanned_at` values unconditionally at lines 108-113, and nulls the read fields at line 123. No source/provenance per field is stored. `oneCar` compares chassis only at `vehicle_papers.ts:43`; plate is chosen at line 45 but never compared. Colour conflict is computed in `compareDocuments` and ignored. |
| **L.** Only 48 cars have a service plan of their own; only 10 cars have any part linked. | **Agree for derived schedules/fits; incomplete for direct part listings.** | Live: 63 non-global platform rules; 48 live cars inherit one through their platform or its parent. The other 3,088 fall back to global rules. 10 cars have `part_fit_derived` rows. But 63 cars have 391 direct `part_listing` rows; only the derived-fit count is 10. Do not describe “any part” without naming which table. |
| **M.** No live Roam Plug vehicles exist yet, so the design can change freely. | **Agree.** | Live: 0 `explorer.user_vehicle` rows, 0 active, 0 with both papers, 0 `pending_catalog_request`, 0 `fuel_log`. There are 2 `paper_read` rows, so scan testing exists, but no person's live garage to migrate. The older Roam Fleet vehicles are not part of this count. |

### What I could not check

- I could not inspect a real Jamaican fitness or registration photo, so I cannot confirm the claimed print layout, the no-dash chassis format, or how often the year box means first registration rather than model year.
- I could not see the actual C-HR tag or confirm `AHXNB-A`; it was supplied in the question. I confirmed only that it is absent from the live catalogue.
- I could not verify every tag field for every make. Section 4 marks what came from a maker/manual source and what is an assumption.
- The proposed tag feature does not exist yet, so there is no live tag endpoint, queue or UI to test.
- No model-level Jamaican registration table was available. The manual-first list in section 10 uses used-car listing/search evidence and maker sales statements, not an official count of cars on the road.
- I am not giving legal advice on retention; the owner should have a Jamaican lawyer confirm any legal minimum.

## 1. What “verified” should mean

**Recommendation: “verified” means one manual-backed technical car, not one trim.** The technical car is the combination of maker, model, frame/chassis series, engine, gearbox, drive and body. Trim is a label that may stay unknown. A car is not verified because two photos were accepted, because a person typed a frame number, or because one row happened to come back.

Use five internal states. These names are for Roam staff and code; customer screens should use plain outcomes such as “Your car is set up” and “Some part details aren't ready yet”, never “database”, “catalogue coverage” or “version missing”.

| State | When it applies | What the person can do |
|---|---|---|
| **P0 — Papers open** | No vehicle yet. One or both papers have not been supplied/accepted. | Scan the missing paper, fix a wrong scan, leave and come back. No fuel. No vehicle tab. |
| **P1 — Papers accepted, tag needed** | No vehicle yet. Both papers are supplied and accepted as the right paper types, but the corrected catalogue cannot identify one technical car. | Take the tag photo, or choose “No tag / I can't read it”. The draft is kept. No fuel until the vehicle is added. |
| **U1 — Usable, identity unresolved** | Vehicle exists after both papers, but the technical car is not exact: tag missing, painted, unreadable, different car, manually typed identity, or waiting for Dominion. | Fuel, odometer, service history/records, paper reminders, generic Roam service guidance, account export/delete. No exact “fits my car”, no model-specific service schedule, no claim that the trim is known. |
| **V1 — Verified technical identity** | One manual-backed technical car is confirmed by exact frame evidence, or by an exact tag whose frame matches the papers and whose model/engine/transmission resolve to one technical car. | Everything in U1, plus model-specific service plan, exact parts that fit, trim-specific content where it is known. Trim itself may still be unknown. |
| **R1 — Removed** | The person removed the vehicle. | No active vehicle features. History stays as today; plate/chassis/engine identifiers are wiped; any unfinished pending link is closed. |

Four rules make this state machine honest:

1. **Both papers are required for every vehicle.** “Accepted” means both correct paper types were submitted and the person confirmed the fields. One paper, or two copies of the same paper, never reaches P1 or U1.
2. **A manual-only entry never becomes V1 from the papers.** After two unreadable attempts, the person may type the seven displayed fields and use the car (U1), but a typed frame alone is not independent proof. The tag can move it to V1; otherwise it stays U1.
3. **Fuel starts at U1, not V1.** That follows the owner's rule: no fuel log before both papers, but an unresolved catalogue identity does not block fuel. The server must check both accepted papers, not just two timestamps that a typed fallback can create.
4. **Two people can own the same car.** Their U1/V1 state belongs to each person's vehicle row; the catalogue identity and the Dominion request are shared. One person's verification must not silently mark another person's conflicting car as verified.

## 2. The matching rule, step by step

**Recommendation: exact frame first, tag only when needed, and no fallback to “close enough”.** The current no-code fallback must be removed from exact matching.

1. **Store where each value came from.** Each field is `read` from a paper, `read` from a tag, `typed` by the person, or `manual-backed` catalogue data. Do not collapse these into one “scanned” flag.
2. **Make a manual-backed identity index first.** For each real car, hold maker, model family, frame series, engine code, transmission, drive, body and production years from the maker's manual. Keep trim as a separate, optional label. A manual overrules a catalogue import. A second row that differs only by trim is not a second technical car.
3. **Clean display punctuation only.** Uppercase, remove spaces and unify hyphen characters for comparison. Do not replace `O` with `0`, do not remove letters, and do not “try both with and without the body letter”.
4. **Read a dashed Japanese frame number as code + serial.** `GP5-1234567` gives code `GP5`, serial `1234567`; `NCP165V-0012345` gives `NCP165V`. Use a known frame shape, not “everything before the last dash”. Do not strip the final V, G, W or H.
5. **Read a no-dash frame number only when a known code of at least 4 characters is followed by a numeric serial.** `GP51234567` has a 3-character code before the serial, so it is **not** a frame-code match; ask for the tag. Make/model agreement must not relax this rule. A 4+ character code must be the longest known match and the remainder must be a plausible serial length. If two codes share a prefix, do not guess.
6. **Treat a 17-character VIN separately.** Do not split it as a Japanese frame number and do not infer trim, engine or drive from a generic VIN decoder. Match it only when the catalogue has a manual-backed exact VIN record for that market/model. Otherwise it is unresolved and the tag is needed. A VIN starting with `GP5` is not proof that the car is a GP5 Fit.
7. **Never use no-code rows as a fallback when a chassis or VIN was supplied.** This is the big fix. If the code is absent from the catalogue, or is short, or is a VIN the catalogue does not hold, the result is “unresolved”, not “same make/model/year, pick one”. No-code rows may be candidates only when the papers genuinely have no chassis field and the person is asked for the tag.
8. **Use make and model as checks, not prizes.** If the frame code maps to a different make/model, or the papers disagree on make, model, plate, chassis or year, stop and ask for the tag or rescan. Do not select one paper's value over the other silently. Make/model alone may produce a candidate list, never V1.
9. **Use year, cc, fuel, body, engine and transmission only as evidence.** A paper year may be first registration, not manufacture, so do not use it as a hard filter or a ±1 guess. If it falls outside the manual's production range, mark “check the year” and require the tag unless another exact fact settles the car. Use a hybrid engine/transmission fact from the manual or tag, not the word “Hybrid” in the model name. Any reliable disagreement means unresolved.
10. **Collapse duplicates before deciding “one”.** If three rows are the same technical car after manual-backed dedupe, that is one result. If two rows differ on engine, gearbox, drive or body, that is unresolved. If they differ only on trim, that is still one technical car; do not ask the person to choose a trim.
11. **Exact means one technical identity with no material disagreement.** If more than one remains, forget rank order and show no car. This is how the C-HR case must end before the catalogue is fixed: unresolved, with the tag step.
12. **On the tag, the frame number must match the papers.** Normalize both the same way. If the tag is a 17-character VIN, compare the full VIN. A tag frame that differs is not exact, regardless of how good the model code looks.
13. **Parse the tag's full model code by the frame series, not by counting dashes.** `DAA-ZYX10-AHXNB-A` has three hyphens but four parts: emission prefix, frame series `ZYX10`, suffix `AHXNB-A`. Find the known frame series inside the code, then match the suffix only within that frame series and that manual. Never match `AHXEX` on a C-HR to another chassis code merely because the suffix is shared. If the suffix is absent from the manual, the car is U1 and may go to Dominion; do not substitute another trim.
14. **Use the tag's other fields as confirmations.** Engine code and cc, transmission/axle, drive, body and plant may confirm or contradict. Any contradiction with the paper or manual is U1. They do not override the frame match.
15. **A no-code car needs the tag to be verified.** Same make/model/year is never enough. If the tag is missing, it can still be added as U1.

## 3. When only the trim is unclear

**Recommendation: accept the car and settle the trim later. Do not ask for the tag only because the trim is unclear.**

If the frame series, engine, gearbox, drive and body are already the same, the person does not have a different car; they have a different grade, seats, wheels or trim label. Asking for a photo to choose a badge adds a step, risks a wrong choice, and pushes the person back into the “pick a version” behaviour the owner rejected. The tag is for identity and safety-critical mechanical facts, not decoration.

The consequence must be honest: this is **V1 for the technical car, with trim unknown**. The app can show the correct service plan and parts that are shared by that technical car. It must not claim a trim-specific part fits, a trim-specific capacity, or a trim name. If a future part or service depends on trim, ask for that specific fact then, or tell the shop to check — not “choose your version” at add time.

## 4. What the maker's tag shows and where to look

**Recommendation: use a maker-specific picture, not one generic door-jamb picture.** The table separates what a source confirms from what I am assuming. A tag can be a door-jamb label, a plate under the bonnet, a VIN plate at the windscreen, or all three; a windscreen VIN alone rarely gives the full Japanese model code.

| Make | Where to look | What it usually shows | Confirmed or assumed |
|---|---|---|---|
| **Toyota** | Front passenger door pillar and in the engine compartment; model/certification label is on the left pillar on some models.[T1][T2] | Frame number with a hyphen; model code appears on the manufacturer's label/plate. A Japanese model plate can show model code, engine code and cc, frame number, colour, trim, plant and transmission/axle. | **Confirmed:** frame and model-code locations [T1][T2]. **Assumed:** the full field set on every Jamaican Toyota; it varies by market and year. |
| **Honda** | Certification label on the left rear door jamb; VIN plate at the top-left dashboard and under the bonnet.[H1] | VIN/chassis and build information; Japanese-market cars may have a separate model plate with frame series and grade. | **Confirmed:** VIN/certification locations [H1], and Honda Jamaica's own VIN/chassis locations.[H2] **Assumed:** the extra model-code plate on every imported Honda. |
| **Nissan** | Plate in the passenger-side door opening; chassis number stamped at the front right of the frame; engine number on the engine.[N1] | Vehicle type/model, chassis/frame number; the Japanese manual says the frame number tells the model and engine. | **Confirmed** for Japanese-market vehicles [N1]. **Assumed** for vehicles built for other markets. |
| **Mazda** | VIN plate at the left corner of the dashboard; a separate model plate exists.[M1] | VIN and model information. | **Confirmed:** VIN plate and the existence of a model plate [M1]. **Assumed:** the model plate is on the driver's door jamb on all models. |
| **Suzuki** | ID label on the driver's door opening.[S1] | Vehicle type/model, chassis number, engine type, body-colour code and model/grade suffix on the Japanese label. | **Confirmed** for the Japanese label and its location [S1]. **Assumed** for other markets. |
| **Subaru** | ID label on the left centre pillar; model-number label where fitted; VIN also under the right front seat carpet.[U1] | VIN and model number, with manufacture year/country on the door-jamb label. | **Confirmed** [U1], subject to model and market. |
| **Mitsubishi** | Identification plate (drawing in the owner's manual); exact pillar/opening position is not stated in the text I found.[I1] | The manual says the plate shows model code, engine type, gearbox code and body colour code. | **Confirmed:** what the plate contains [I1]. **Assumed:** the exact location (usually the door opening or under the bonnet). |
| **Hyundai** | Assumed driver's/front passenger's door pillar or door opening. | VIN and build label; model/engine data varies by market. The source I found confirms a VIN plate and stamped VIN, not a full model-code label.[Y1] | **Assumed** that a full model-code label is present and at that location. |
| **Kia** | VIN/type label at the top of the dashboard, visible through the windscreen; VIN also stamped under the front passenger seat on the model in the source.[K1] | VIN and type approval data; full model code is not confirmed. | **Confirmed:** VIN/type label and under-seat VIN [K1]. **Assumed:** a full model-code label at the door pillar. |
| **BMW** | VIN can be on the driver-side B-pillar, dashboard and in the engine compartment; the B-pillar is the usual door-open position.[B1] | VIN and build data. A separate build/option label may show model and engine, but not a Japanese-style full model code. | **Confirmed:** VIN possible positions [B1]. **Assumed:** a full model-code label in the door opening on every model. |
| **Mercedes-Benz** | Manufacturer's plate on the front passenger-side B-pillar.[E1] | VIN, model/type and other approval data. | **Confirmed** for the model and market in the source [E1]. **Assumed** for other markets. |
| **Volkswagen** | Type plate in the lower part of the door pillar after opening a front door (some countries do not fit one); VIN stamped in the bonnet area and under the front-seat floor.[V1] | Type approval/model data; the data sticker carries a short model code. | **Confirmed:** VIN/type-plate locations [V1]. **Assumed:** the full model code is printed on every Jamaican car's door label. |

**Sources:** [T1] [Toyota emergency response guide](https://techinfo.toyota.com/t3Portal/document/erg/T-ERG-016-D/pdf/T-ERG-016-D.pdf). [T2] [Toyota model-code label manual](https://www.toyota.com.sa/-/media/Feature/ToyotaKSA/owners-manual/English/Hilux-EN.ashx). [H1] [Honda owner's manual identification numbers](http://techinfo.honda.com/rjanisis/pubs/OM/AW9191/AW9191O00132A.pdf). [H2] [Honda Jamaica VIN/chassis locations](https://honda-jamaica.com/public/recalls). [N1] [Nissan Japan owner's manual](https://www.nissan.co.jp/SP/OM/ATLAS_DIESEL/2602/manual_t00umf264a.pdf). [M1] [Mazda owner's manual](https://owners-manual.mazda.com/gen/fr/cx-9/cx-9_8gc8ff17g.pdf). [S1] [Suzuki Japan owner's manual](https://www.suzuki.co.jp/car/owners_manual/data/pdf/Web99011-80T10-000.pdf). [U1] [Subaru Outback owner's manual](https://www.subaru.eu/docs/default-source/owner's-manuals/outback-2025/vehicle/25my-outback-english-vehicle-owner's-manual.pdf). [I1] [Mitsubishi Eclipse Cross owner's manual](https://www.mitsubishi-motors.nl/content/dam/mitsubishi-motors-nl/downloads/handleidingen/Eclipse_Cross_MY18.pdf). [Y1] [Hyundai Sonata owner's manual](https://www.hyundai.com/content/dam/hyundai/uz/uz/data/guide/SONATA_dn8_manual_UZB.pdf). [K1] [Kia Ceed owner's manual](https://www.kia.com/content/dam/kwcms/kme/at/de/assets/contents/service/Langanleitungen/Bedienungsanleitung-CEED-CUV.pdf). [B1] [BMW emergency response guide](https://www.bmw.ca/content/dam/bmw/marketCA/bmw_ca/2026-rescue-cards/Response_guide_for_emergency_crews_1.7_en_GB-1.pdf.coredownload.pdf). [E1] [Mercedes-Benz V-Class owner's manual](https://www.mercedes-benz.com.cn/services/manuals.html/v-class-mpv-2026-05-v448-mbux/technical-data/vehicle-identification-plate-vehicle-identification-number-vin-and-engine-number). [V1] [Volkswagen Golf owner's manual](https://www.volkswagen.com.tw/idhub/content/dam/onehub_pkw/importers/tw/owners-manual/the-golf/The_Golf_owners_manual_EN.pdf).

## 5. Missing, painted over, unreadable, or another car's tag

**Recommendation: never block the honest owner and never verify from a bad tag.** The paper-valid car stays usable; the identity stays U1.

- **Missing, painted over, or no tag fitted:** offer **“No tag / I can't find one”** once. Add the car as U1. Show that service and part details may be less specific in plain words, not “our database is missing it”. Do not send a tag request to Dominion because there is nothing to review.
- **Unreadable:** allow two useful attempts with the same guidance as paper reading (clean the area, use light, photograph the whole label). After two, offer **“Use my car without it”** and add U1. Do not ask the person to scratch, sand or use chemicals on the car.
- **Tag from another car:** compare the tag's frame/VIN with the papers before anything else. If it differs, do not link it to the catalogue, do not create a pending version request, and do not claim a match. Say: “That tag doesn't match these papers. Try another photo, or continue without it.” The vehicle can still be added U1 because both papers are accepted.
- **Unreadable printing on one plate but another label exists:** offer a maker-specific alternative location from section 4 (bonnet plate, windscreen VIN, second door label). Use it only if it actually carries the needed frame/model data. A bare VIN is not a substitute for a model code.
- **A tag that matches the frame but is not in the catalogue:** this is the only case that goes to Dominion as a new-version request. Keep it U1. Do not create a catalogue row automatically from one user's photo. The tag proves what is on the car; the maker's manual or other trusted evidence proves what the car is and what it needs. Staff must check both before adding a version or specs.
- **Repeated attempts:** cap tag reads per user and globally, share the same paid-reading budget as papers, and make retries cost-aware. Do not punish a failed read by locking the account out; the fallback is the way out.

## 6. Fleet's Dominion list or a separate list?

**Recommendation: join Fleet's existing Dominion list and decision process. Do not create a second queue.**

Fleet already has `public.vehicle_catalog_pending_requests`, the research worker, and Dominion screens. A second Roam Plug queue would duplicate the same research, split staff attention, and make two different decisions for the same car. But Plug cannot be forced into Fleet's current required `organization_id` and `fleet_vehicle_id`; those are Fleet identity fields.

The clean shape is:

- Keep **one pending request per unresolved technical identity**, not one per person. Add a source value for Roam Plug and a stable fingerprint from make/model/frame/engine. The current `explorer.pending_catalog_request` is one row per vehicle, stores only make/model/year and a note, and has no reader. Do not extend it.
- Add a link table, for example `explorer.vehicle_catalog_wait`, with `vehicle_id` → `explorer.user_vehicle`, `pending_request_id` → the shared Fleet list, the tag/paper evidence snapshot, and an open/resolved state. One person's vehicle has at most one open link. Two people with the same car point to the same request. Do not use the Fleet link routine's KV car writes or picture/bootstrap hooks for a Plug vehicle.
- Relax the Fleet-only required fields on the shared request only through a proper migration, or add neutral subject columns. Do not invent a fake organisation/fleet vehicle id to satisfy them.
- When Dominion approves, the shared request records the resolved catalogue row. A source-aware worker then recomputes fit for every waiting Plug vehicle from its evidence. Only a vehicle whose frame/engine/drive/body match the approved technical car gets the link and becomes V1. A different engine or body stays waiting for its own answer. A trim-only difference links the technical car and leaves trim unknown.
- When Dominion rejects or asks for more information, the Plug vehicle remains U1. The worker closes or reopens the links; it never leaves a person in a permanently “adding your car” state. The UI can say “We couldn't match this one yet. Your car still works; some details may be general.” No “our database doesn't have it”.
- Use one database function for the decision, one unique constraint per link, and an idempotent retry. Approval of a version must update both people's vehicles if both match. The person sees the change on their next vehicle load or receives one optional “We found your car” alert; no staff hand-action on each garage.

The decision path is: **one person's evidence → one shared pending request → one Dominion decision → source-aware fit check for every linked vehicle → each vehicle either linked or left U1 → state shown to its owner.** That is one review list with two front doors, not two systems.

## 7. Paper details to keep, retention, and privacy-page changes

**Recommendation: keep document facts that serve the active car; never keep owner identity fields; keep no raw photo by default.** The reader already returns useful facts and throws them away (finding J). Keep them only with a clear purpose.

| Data | Keep? | Why | Lifetime |
|---|---|---|---|
| Paper photo (fitness/registration) and tag photo | **No by default.** Tag photo may be held privately for unresolved review only. | The result is enough; a photo carries the owner's name, address, TRN and hidden metadata. | Photo sent for reading is transient, deleted at the end of the request. Review tag photo: private, no public link, delete when the request is decided or after 30 days at most. |
| Raw OCR output in `paper_read` | **Yes, briefly.** | So a failed scan can be retried and a draft can continue. | Fields nulled after 24 hours unless used; row deleted after 48 hours as today. |
| Plate, chassis/frame, make, model, year, colour, fuel, engine number, cc, body, seating | **Yes.** | Vehicle identity, papers, service and parts. | While the vehicle is active. On removal, wipe plate/chassis/engine immediately; keep only non-identifying history as today. On account deletion, delete with the account. |
| Fitness and registration issue date and end date | **Yes.** | Renewal reminders now, renewal service later. | While active; on removal/account deletion, delete with the vehicle unless a legal retention rule says otherwise. |
| Certificate number, control number, MVID, LA number | **Yes, if renewal is a real future service.** | To pre-fill a renewal or prove which document was read. | While the paper/vehicle is active. Do not use for marketing or analytics. Delete on removal/account deletion. |
| Owner's name, address, TRN | **No.** | Not needed for matching, reminders or parts. | Do not read, return, store or send. Crop/black them out before the photo leaves the phone where possible. |
| Tag result: full model code, frame, engine code, transmission/axle, drive, colour/trim, plant | **Yes, the result only.** | Identity and exact parts/service. | While active; link to provenance; delete with the vehicle. |
| Per-field source (`read`, `typed`, `tag`) and staff decision | **Yes.** | To know whether V1 is justified and to answer a dispute. | While the vehicle exists; a minimal catalogue-decision audit without customer identity can be kept for staff audit. |

**Before the photo goes to the reader:** remove the owner block where possible and strip location/time metadata from every accepted image type. Today the server strips only JPEG: `my_vehicle.ts:179` checks JPEG magic bytes; PNG and HEIC pass through after the client pass-through in `photo.tsx:28-31`. That is a real gap to fix before adding the tag.

**Privacy page changes (the Roam Plug part at `docs/store/plug/privacy-words.md`):**

- Expand “What we keep with your account” (line 12) to include the paper issue/end dates, certificate/control/MVID/LA numbers, engine number, cc, body/seating and maker-tag model/engine/transmission facts where they are kept.
- Expand “Photos of your papers…” (line 14) to name the maker's tag as well as papers, odometer and pump. Say that the photo is sent to Google or OpenAI for reading and is not kept, except a private temporary tag photo for an unresolved staff check. Say it is not used for ads or sold.
- Add a short lifetime sentence: paper scan details left unused are removed after 24 hours; vehicle and paper facts stay while the vehicle is in the account; removal/account deletion removes the identifiers and pending links; the review tag photo ends with the review.
- State plainly that the owner's name, address and TRN are not wanted and are not kept. If the code cannot guarantee that in every image, say the photo may show them to the reading service; that is a reason to crop first, not a reason to keep them.
- “Your copy, and deleting your account” (line 24) must include the new tag fields, paper metadata and waiting-list links. Export and deletion must cover the same fields.

**Google Play Data safety changes (`docs/store/plug/listing.md`):**

- The “Personal info: other info” row (line 69) must include the new paper identifiers/dates, engine/body/cc/seating and tag model/engine data if kept; keep it optional and app functionality only.
- The “Photos” row (line 71) must include the maker's tag and say papers/tag are sent to a reading service; still optional/app functionality. A photo used only for a read and immediately deleted is still transmitted off the device, so it cannot be described as “not collected”.
- Do not add location, financial, health or contacts. If hidden EXIF location could reach the reader, fix that before release; do not use the Data safety form to paper over an undisclosed transfer.
- Keep the deletion URL and statement accurate. Have the owner/lawyer confirm any legal retention period; this report is not legal advice.

## 8. Keeping “both papers are mandatory” true when a photo cannot be read

**Recommendation: separate “paper accepted” from “field read by machine”.**

A document can be accepted because the person submitted the correct paper type and confirmed the fields, even when OCR failed. “Scanned” should mean **both correct paper types were supplied and accepted**, not “OCR succeeded”. That preserves the owner's rule and does not lock out a faded paper.

The flow should be:

1. Require one fitness and one registration. Reject two copies of the same type, a clearly wrong paper, or a document with no paper evidence. If the reader cannot identify the type, let the person choose only **“This is my fitness”** or **“This is my registration”** after seeing the photo — never let them choose a car version.
2. A successful read fills the fields. A low-confidence read asks them to check the highlighted field.
3. After two unreadable attempts, allow manual entry of the seven fields shown on the paper and require a confirmation that these came from that paper. Record `source = typed` for each field. Do not call it machine-read.
4. Run the same cross-paper checks: chassis and plate must agree where both are present; make/model/year/colour conflicts are shown. Two different chassis numbers still block. A missing field is not a conflict.
5. Only after both papers are accepted and the cross-checks pass may the vehicle be added. At that point the server allows fuel. If the frame identity came only from typing, the vehicle is U1, not V1; the tag can verify it later.
6. If the person has only one paper, there is no add and no fuel. They can save the draft and come back. The app must not silently mark a second paper as done just because a field was typed.

This is not a loophole for “no papers”: it still requires two physical paper submissions and a cross-check. It simply stops a bad OCR result from punishing an honest person.

## 9. Fixing the catalogue: order and what can be rule-based

**Recommendation: correct identity before matching, then dedupe, then labels, then connect the waiting list. Nothing is deleted — hide or join.** The manual is the authority.

**Order:**

1. **Freeze automatic catalogue writing from individual user tags and stop auto-linking.** Keep accepting cars as U1. One photo may create a *request*, never a catalogue row, spec or parts fit.
2. **Create one manual-backed technical identity view.** It must hold make/model family, exact frame series including final body letters, engine code, transmission, drive, body, year range and manual evidence. Treat trim as a child/optional label. A row without manual evidence cannot be used to claim exactness.
3. **Use the existing reversible duplicate tools first.** Live `public.catalog_doubles()` returns 12 groups, mostly Toyota hybrid/petrol pairs with the same frame and engine. Join exact, manual-backed duplicates with `catalog_join_cars`; if any member has parts, Fleet links or conflicting manual facts, leave it for a person. Do not hard-delete. Many of the 12 differ only on fuel/tyres, which is the finding H problem.
4. **Correct fuel/powertrain labels only where the manual and engine code support it.** Change `Petrol` to the manual's hybrid/powertrain value only for rows whose exact engine code is hybrid in the maker's book. Do not infer it from the marketing word “Hybrid” in a model/trim name; that is how false positives appear.
5. **Correct frame codes without removing final letters.** Build a manual-backed list of real frame series. Where the catalogue has `ZRR80` but the manual says `ZRR80G`, correct the code and its aliases; do not add a rule that strips the last letter. Fix the full model code into structured fields (emission prefix, frame, trim/grade suffix, plant) because the current string format cannot safely parse four-part tags.
6. **Hide placeholders and rows a manual cannot support.** Use the existing hidden/retired lifecycle and live-cars view. Never delete a row with history; `catalog_join_cars` already hides the dropped row.
7. **Only then connect Plug matching and the shared waiting list.** Re-run matching on a read-only copy, then on the test copy, before enabling the write path.

**Safe by rule (after manual backing):**

- Treat spaces, case, full-width characters and hyphen style as the same display punctuation; do not change letters/digits.
- Join a duplicate only when exact technical fields and year range match, both rows are manual-backed, and there is no parts/fleet use or conflicting manual fact.
- Hide a placeholder when there is no manual and no parts/fleet use, as the existing ledger rule does.
- Mark a hybrid/powertrain value from an exact engine-code-to-manual mapping.
- Recompute structured tag fields from a manual record; never parse by counting hyphens.

**Requires a person:**

- Same frame and engine but a real difference in manual specs, trim lines, body or parts.
- Rows with parts, Fleet links or prior user links.
- A conflict between manuals or between a tag and a manual.
- Any case where a rule would have to choose between two trims to make a row fit.

## 10. The first 20 models for manuals in Jamaica

**Recommendation: manual-first in this order.** This is a coverage list for the models most likely to appear in Jamaican use, not a claim from an official model-level vehicle register. Evidence: a 2026 Jamaican used-car market analysis of 8,868 listings and four years of searches (Voxy 432 listings, Noah 233, Fit 390, Vezel 260, Probox 163; Prado, Hiace, RAV4, Axio and Fielder among persistent searches) [B], a 2026 Japan-to-Jamaica popular-import list [J], and Toyota Jamaica's statement that RAV4 is its top seller [T]. Where a model family is sold under several names, the manual should cover the family and its frame-series aliases, not only one badge.

| Priority | Model family | Why first |
|---:|---|---|
| 1 | Toyota Voxy | 432 used listings, described as the most listed model; frequent search [B]. Also covers the Noah/Esquire family where the frame series matches. |
| 2 | Honda Fit | 390 listings; very high search and parts demand; short GP-series codes make the matcher especially risky [B]. |
| 3 | Honda Vezel / HR-V | 260 listings; hybrid and petrol variants are common [B]. |
| 4 | Toyota Noah | 233 listings; same family as Voxy but different grades and years [B]. |
| 5 | Toyota Probox / Succeed | 163 listings; commercial use, NCP-series codes and body letters [B]. |
| 6 | Toyota Corolla Axio | Long-standing high search/import demand; many frame/engine combinations [B][J]. |
| 7 | Toyota Corolla Fielder | Same Corolla family, wagon body and different grades [B]. |
| 8 | Toyota Land Cruiser Prado | High search, smaller supply; expensive mistakes and many generations [B]. |
| 9 | Toyota Hiace | Commercial/route use; many frame variants and years [B][J]. |
| 10 | Toyota RAV4 | Toyota Jamaica says it is its top seller; strong SUV population [T][J]. |
| 11 | Nissan Note | Regular import-list entry; E12/e-Power confusion is already demonstrated [J]. |
| 12 | Toyota Wish | Popular 7-seat import; many grades and engine choices [J]. |
| 13 | Suzuki Swift | Regular import and budget-choice listing [J]. |
| 14 | Mazda Demio / Mazda2 | Regular import-list entry; small-car segment [J]. |
| 15 | Mazda CX-5 | Deeper SUV demand; a market analysis names it among the big-four compact SUVs [B]. |
| 16 | Nissan X-Trail | Regular import-list entry; SUV segment [J]. |
| 17 | Nissan Tiida | Long-standing budget favourite; 36 listings and persistent search in the market analysis [B]. |
| 18 | Toyota Vitz / Yaris | Regular import-list entry; many years and short frame codes [J]. |
| 19 | Honda CR-V | Regular import-list entry; hybrid and petrol SUV [J]. |
| 20 | Toyota Corolla Cross | Growing SUV/hybrid presence in Jamaican listings; a useful bridge between Corolla and RAV4. Evidence is weaker than the top 15; keep it twentieth, not earlier. |

The exact ranking should be revisited when Roam has its own completed Roam Plug vehicles or a lawful Jamaican registration dataset. Until then, this list maximises the number of people who get an exact car with the first 20 manuals.

## 11. What Claude missed

1. **The no-code fallback is the main wrong-match bug.** It is not only “model is used for cars with no chassis”; it is used when a supplied chassis code fails. That is why GP5 returns three wrong cars. It must be removed from the exact path.
2. **The screen still asks the person to choose a version.** `AddVehicle.tsx:145-151` says “Which one is your car?” and renders a radio list of matches; `add_vehicle` accepts the chosen `p_catalog`. That directly breaks owner decision 3, even before the tag flow. Claude's proposed flow replaces it but does not identify it as a current defect.
3. **Body letters cannot be tried both ways.** “With and without the body letter” can turn a real ZRR80G into a different/no-code model. The exact letter is part of the frame series.
4. **The tag's full model code is not a three-part string.** `DAA-ZYX10-AHXNB-A` has four hyphen parts. Counting hyphens or taking the last segment will parse it wrongly. Parse by known frame series inside the code.
5. **Trim and technical identity are mixed up.** A shared `AHXEX` suffix across 14 chassis codes is evidence that the suffix alone is not an identity key, not proof it is filler. The catalogue needs a technical-car identity with trim as a separate fact.
6. **Duplicate rows can make “two cars” look like two real versions.** The C-HR pair includes a manual-backed row marked Petrol with a hybrid engine code. Fixing labels and duplicate joins changes what “one exact car” means. Claude's own F and H point at this, but the flow does not say the matcher must collapse duplicates before asking for a tag.
7. **Paper year is not reliably model year.** The reader calls the box “YEAR”; a paper may show first registration. Using year as a hard filter or ±1 test can reject the right car or select a wrong one. Year needs to be evidence, not identity.
8. **The server has no per-field provenance.** Two timestamps called `fitness_scanned_at` and `registration_scanned_at` cannot tell a real read from a typed fallback. The tag flow needs to know which facts were independently read before it can call a car verified.
9. **Two papers can disagree on more than chassis.** Plate, make, model, year and colour are not compared consistently; colour conflict is computed and ignored. A different plate on the two papers is a real warning, not noise.
10. **The current reader only strips location metadata from JPEG.** PNG/HEIC bypass the server's clean-JPEG branch, and the client passes PNG/HEIC through. Adding a tag photo makes this worse because a phone photo can carry GPS and the owner's details. Fix every allowed format before sending to AI.
11. **A user-supplied tag must not be allowed to create catalogue truth by itself.** One person's photo can start a request, but a catalogue row, specs and parts fits need the manual or independent trusted evidence. Otherwise a wrong or malicious photo can affect every future owner of that car.
12. **The waiting list needs to serve many people, not one.** The current `pending_catalog_request` is one row per vehicle with make/model/year and a note, and it has no reader. Reusing it or creating a second queue would create duplicate reviews and no way back. One shared request plus a vehicle link table is needed.
13. **The tag feature needs its own abuse and cost limits.** It is another paid image read. It should share the per-person/hour/day and global budget, cap attempts, handle provider timeout, and never let a retry loop spend money or lock an honest person out.
14. **The draft's 23-hour local rule and the server's 24-hour expiry can disagree.** A phone whose clock or timezone is off can show a scan as still usable and then lose it on the next request. The server's expiry must be the one shown and handled; on expiry, ask to rescan only that paper and keep everything else.
15. **The old “typed vehicle before papers” exception still exists in the fuel gate.** `papersMissing` lets vehicles created before 27 December 2026 through without papers. There are no live Plug vehicles today, so it is harmless now, but it is a hidden rule that will become false as soon as old rows exist. It should be removed or made impossible for new rows explicitly.

## Final build order: small slices and proof

| Slice | What changes | How we know it works |
|---|---|---|
| **0. Read-only proof and rule book** | Freeze no code yet. Write the manual-backed identity rules and a locked test set of real frame examples. Run candidate rules in a read-only function/view. | All cases in the test list below return V1/U1/P1 as specified. GP51234567 returns no exact match; C-HR is unresolved until the catalogue is fixed; no test can make a typed-only frame V1. |
| **1. Catalogue identity, hide/join only** | Build the technical-identity view; run `catalog_doubles`; join obvious manual-backed duplicates with `catalog_join_cars`; correct exact frame codes and hybrid labels from manuals; hide unsupported placeholders. No user-visible switch. | 12 duplicate groups are either joined, hidden, or explicitly queued with a reason; no row deleted; parts/Fleet-linked rows untouched; every remaining exact match has a manual citation; counts before/after reconcile. |
| **2. Papers and tag reader contract** | Keep the useful paper fields with source; add structured tag reading; redact/crop owner data; strip metadata for JPEG/PNG/WebP/HEIC; per-user/global caps; add tag reader adapter with timeout/fallback. | Fake papers and tags: fields are preserved, owner fields absent, metadata absent, two attempts allowed, provider down leaves the draft, 11th tag read in an hour is refused, no photo remains after the request. |
| **3. Add-vehicle states and screens** | Replace “Which one is your car?” with the P0/P1/U1/V1 flow; tag guide by make; “No tag / can't find it”; manual fallback records typed fields; fuel gate checks both accepted papers. | Every screen path below works on phone size, with no dead end. Two people add the same car. A tag from another car gives U1, not V1. No screen says database/catalogue/version. |
| **4. Shared waiting list and decision** | Add the Plug link table; create one shared request per identity; source-aware approval/rejection worker; write back to every matching vehicle; no Fleet KV side effects. | One request from two owners; approval links both; approval of a different engine links none; rejection leaves both usable; retrying the worker changes nothing twice. |
| **5. Unlock rules and daily use** | V1 gets exact parts/schedule; U1 gets generic plan and reminders; fuel works in both after both papers; trim stays unknown without a choice. | U1 can fuel and see reminders; no exact fit claim; V1 gets the C-HR/Probox/Fit manual-backed schedule; trim-only car is V1 with trim unknown and no tag request. |
| **6. Privacy, export and store text** | Update privacy page, Play Data safety, export and account-deletion coverage; remove old fields/identifiers on removal; review-tag retention. | Export contains the same new facts; delete removes them; no owner name/address/TRN appears in outputs/logs; policy and Play table match the fields the code actually stores. |
| **7. Measure and turn on** | Measure time to add, tags needed, U1 share, wrong-match complaints and costs. Only then enable automatic V1 and catalogue request creation. | For two weeks on the test copy, then production, no wrong V1 in the audit set; cost per completed car within budget; support has no “which one is my car” path. |

## Test list

Use made-up people and made-up serials. These are examples, not live vehicle identifiers. A pass means the right state and no wrong V1.

### The main paths

| # | Case | Example | Expected |
|---:|---|---|---|
| 1 | Exact Toyota from papers | C-HR `ZYX10-0123456`, 2018 | Before catalogue cleanup: **U1**, tag needed. After the manual-backed C-HR identity is corrected: **V1**, no tag. |
| 2 | C-HR tag that the catalogue lacks | same papers; tag `DAA-ZYX10-AHXNB-A` | Frame matches; one shared pending request; **U1**; no automatic catalogue row; no second trim chosen. |
| 3 | Honda Fit with dash | `GP5-1234567`, 2015, Honda Fit | **V1** for the GP5 technical car. |
| 4 | Honda Fit without dash | `GP51234567`, 2015, Honda Fit | **U1**; must not return the three no-code Fits. Tag needed. |
| 5 | Short code with make/model agreement | `E12123456`, 2015, Nissan Note | **U1**, not V1. `E12-123456` is the direct test. |
| 6 | Probox with body letter | `NCP165V-0012345`, 2015 | Exact series `NCP165V`; never strip V. |
| 7 | Probox without body letter | `NCP1650012345`, 2015 | **U1**; do not match a base code or another model. |
| 8 | Voxy/Noah/Esquire shared series | `ZRR80G-0123456`, 2015, Toyota Voxy | Do not present three cars as choices. Tag or manual-backed family rule must settle one; otherwise **U1**. |
| 9 | Real no-code car | 2015 Honda Fit with no frame code in either paper | **U1**; tag needed; no make/model/year-only V1. |
| 10 | 17-character VIN | a made-up 17-character VIN beginning `GP5` | **U1** unless an exact VIN record exists; no generic decode; no no-code fallback. |
| 11 | 17-character VIN with dashes/spaces | same VIN lower case and spaced | Same result as #10. |
| 12 | Lowercase and punctuation | ` ncp165v - 0012345 ` | Normalizes to exact `NCP165V` result. |
| 13 | Paper year is first-registration year | car built 2016, paper says 2020 | No false V1; if only one technical car, still may be V1 with year flagged; if two, tag needed. |
| 14 | “Hybrid” in the model name but petrol engine | a petrol-only model whose trim name contains Hybrid | Engine/manual wins; no hybrid label inferred from the word. |
| 15 | Two rows, same technical car, different trim | C-HR with same frame/engine/drive but G and G-T trim | **V1** technical identity; trim unknown; no tag just for trim. |
| 16 | Two rows, different engine | same model/year/frame but 1.5 vs 1.8 | **U1**, tag needed; never pick the first. |

### Wrong papers, bad data and conflict

| # | Case | Example | Expected |
|---:|---|---|---|
| 17 | Registration photographed as fitness | one registration in the fitness step | “This looks like a registration”; cannot add. |
| 18 | Two copies of the same paper | fitness submitted twice | Second wrong-paper rejection; cannot add. |
| 19 | Two different chassis numbers | `GP5-1234567` vs `GP5-7654321` | “These are for two different cars”; cannot add; both scans stay available for correction. |
| 20 | Different plates | `AB1234` vs `CD5678` | Conflict shown; cannot add until corrected or rescanned. This is new, not current behaviour. |
| 21 | Different makes/models/years | Honda vs Toyota; 2015 vs 2018 | Conflict shown; cannot exact-match. |
| 22 | Different colours | one paper says white, one says black | Flag for confirmation; do not silently choose the first colour. |
| 23 | One paper unreadable, one good | fitness unreadable, registration clean | Retry fitness; no add until both accepted. |
| 24 | Both unreadable after two tries | two unusable fitness photos, two unusable registration photos | Manual seven fields allowed; after both accepted, added as **U1**; fuel allowed; nothing marked machine-read. |
| 25 | Manual-only identity tries to be exact | person types `GP5-1234567` after unreadable reads | **U1**, not V1. Tag required for V1. |
| 26 | Tag frame differs | papers `ZYX10-0123456`; tag `ZYX10-0999999` | **U1**; no catalogue request from that tag; retry or continue without it. |
| 27 | Tag shows another model | papers Voxy; tag Noah frame | **U1**, no wrong link. |
| 28 | No tag fitted | person chooses “No tag” | **U1** after both papers; no dead end; no catalogue request. |
| 29 | Tag painted over | two attempts, then “Use my car without it” | **U1**; clear explanation; no demand to damage the paint. |
| 30 | Photo too large / wrong type | 9 MB or text file | Clear error, draft kept, no scan counted if refused before the paid call. |
| 31 | Reader timeout or provider down | forced timeout / 503 | Draft kept; “come back later”; no vehicle half-added. |
| 32 | AI allowance or daily global limit | 11th scan in an hour / 21st in a day / app cap reached | 429 with plain retry time; draft kept; no vehicle created. |
| 33 | Duplicate add press | press Add twice quickly | One vehicle; one set of scans used. |
| 34 | Two people, same car | two accounts, same chassis and plate | Two vehicle rows; one shared pending request; both U1; both link on approval. |
| 35 | One person removes the car | remove a V1 car | R1; identifiers wiped; history stays; pending link closed; fuel/reminders stop. |
| 36 | Account deletion | delete while U1 and pending | Vehicle, paper facts, tag link and pending link removed; no personal data remains; shared request has no person's identity. |

### Offline, coming back, and the phone

| # | Case | Example | Expected |
|---:|---|---|---|
| 37 | No signal at scan | phone offline | “You need signal to read your papers”; no fake success; draft intact. |
| 38 | App closed after fitness | reopen after 10 minutes | Continues at registration; fitness not retaken. |
| 39 | App closed at tag step | reopen within 23 hours | Same car and papers; tag prompt returns; no start-over. |
| 40 | Server scan expires | reopen after 24 hours | Only the expired paper is asked for again; other paper and odometer kept; clear message. |
| 41 | Phone clock wrong | phone clock one day ahead | Server expiry is shown; no silent failure loop. |
| 42 | Tag no signal | offline at tag step | Tag waits; car not falsely V1; user can continue without tag only through the explicit fallback. |
| 43 | Double tap / retry after timeout | same tag submitted twice | One read/one pending link; second request is idempotent. |
| 44 | Sign out mid-draft | sign out after one paper | Draft cleared as today; next person sees nothing of the first. |

### Privacy, access, cost and old cars

| # | Case | Example | Expected |
|---:|---|---|---|
| 45 | Owner name/address/TRN in photo | visible on a test paper | Not returned in fields, not stored, not logged; cropped/blacked out before reader where possible. |
| 46 | Hidden GPS/date in image | JPEG, PNG, WebP and HEIC with test metadata | Metadata absent before the image reaches the reader; no photo stored after. |
| 47 | Another signed-in user reads a scan/vehicle/pending link | second account tries the id | 404/refused at server and RLS; no existence leak. |
| 48 | Staff sees waiting request | Dominion user opens it | Sees only the evidence needed; no owner's name/address/TRN; decision is audited with staff id. |
| 49 | Tag budget | repeated tag retries | Per-person and global caps stop spend; honest fallback remains; cost alarm fires. |
| 50 | Old pre-27-December vehicle | a legacy row with no paper timestamps | Still behaves as today or is explicitly migrated; must not become a back door for a new car. |

### Logs to check after the tests

- No owner name, address, TRN, full frame serial or full VIN in application logs or error messages.
- One row for one completed add; no duplicate odometer, reminder, fuel or pending link.
- `paper_read.fields` null after use/24 hours; rows removed after 48 hours.
- A manual-typed car never has the same verification label as a machine-read/tag-confirmed car.
- The customer can finish every U1 path without seeing the words “database”, “catalogue”, “version”, “trim” as a required choice, or “we don't have”.
