# Catalogue market: one market per car, proven or asked

**Status:** design only. Nothing below has been applied — no code change, no migration, no deploy.
**Date:** 28 November 2026.
**Scope:** Dominion (`apps/admin`) manuals + vehicle catalogue, and the maintenance-manual server (`supabase/functions/_fleet-server`). Fleet/Driver are affected only through the schedules the same rule functions feed.

**The rule from the owner, in one line:** the manual is law; the catalogue is the list of cars; a printed value goes only on the catalogue cars whose market the book speaks for; a car whose market is not proven stays `market unknown` and the owner is asked once.

---

## How this was verified

- **Read-only SQL** against the live project `csfllzzastacofsvcdsc` (GoRide) at 2026-11-28 23:45–23:55 UTC. Every count in this document was run, not estimated; the exact statements are in the appendix so they can be re-run.
- **Code read** at branch `parts-auto-match` (HEAD `f95bbf69f`), files named per question with line numbers.
- **The live database changed while this was being read.** At 23:50:59 UTC a fifth book appeared — "Toyota C-HR 2017 owner's manual", market `JP`, id `4f3269da-803c-41d7-9dd2-349101c6be27`, status `reading` (7 pages queued). So the brief's "3 books are JP, 1 is GEN" is now **4 JP + 1 GEN**. The table below is the state at 23:52 UTC.

| Book | Market | Doc | Cars it is for | Spec rows | Rules |
|---|---|---|---|---|---|
| Toyota Roomy 2019 owner's manual `8d01c2c7` | JP | owner's | Roomy 2018-11 → 2020-08 | 36 | 0 |
| Toyota Roomy 2021 owner's manual `a9a56b3f` | JP | owner's | Roomy 2020-09 → | 42 | 0 |
| Toyota Roomy — Maintenance list (Japan, June 2021) `155b08f1` | JP | schedule | Roomy 2020-09 → | 0 | 27 |
| Toyota C-HR owner's manual `82eb6ba9` | GEN | owner's | C-HR 2016 → 2023 | 43 | 0 |
| Toyota C-HR 2017 owner's manual `4f3269da` | JP | owner's | C-HR 2016-12 → 2023 | 0 (reading) | 0 |

---

## Today, verified point by point

1. **`maintenance_manual.market` exists and is enforced**: `maintenance_manual_market_check` allows only `JM, GEN, JP, OTHER`. Five books: four JP, one GEN (above).
2. **`vehicle_catalog.market` exists and is empty**: `select market, count(*) … group by 1` returns one row, `(blank) = 2681`. No column default, no check constraint, no index, and **no code writes it** — the only reference in the repo is the column's own declaration and one comment (`supabase/migrations/20261127114140_mm_manual_table_market.sql:5`).
3. **The "outside the EU" shortcut** lives in:
   - `supabase/functions/_fleet-server/maintenance_manual_specs_prompt.ts:387` `MARKET_WORDS`, `:393` `marketOf()`, `:474-479` the `"ours"/"other"` branches of `tickVersions()`, `:563-566` the note "Printed for cars sold in the EU…". Comment at `:391`: *"Roam's cars are sold outside the EU (Jamaica)"*.
   - `apps/admin/src/components/admin/maintenance-master/manuals/specsFormat.ts:96` `MARKET_WORDS`, `:111` `marketOf()`, `:147-153` the same branches in `ticksFromLabel()`.
   - `apps/admin/src/components/admin/maintenance-master/manuals/CheckSpecsView.tsx:103-104` `otherMarketOf()` (which recovers the decision by regexing the English note text `/Printed for cars sold in (.+?)\./`), `:309-310` the "Other market" chip, `:399-423` the "Your cars are sold outside the EU" panel and its **Leave it out** button.
   - The decision is also baked into live data: `docs/maintenance_chr_gearbox_market_LIVE_apply.sql:6` set the C-HR's "Except EU area" fuel row on *every* car with the note "Roam's cars are sold outside the EU".
4. **Which cars a book covers** — four different, disagreeing answers:
   - `maintenance_manual_job_db.ts:257-302` `loadVersions()` — platform + children, filtered by make + model, **no market, no years**, limit 200.
   - `maintenance_manual_routes.ts:159` `plainFamilyVersions()` and `:225` `toSpecVersion()` — same reach, no market, limit 200; `SpecVersion` has no market field.
   - `maintenance_manual_routes.ts:244-271` `bookCars()` — `select("*")` filtered by **make + model only** (ignores platform entirely), then years; limit 300. Used by `missingVehiclesOf()` (`:283`) and by add-missing-vehicle (`:1667`).
   - `maintenance_manual_missing.ts:55-76` `findMissingVehicles()` and `:107-157` `buildMissingVehicle()` — years + make/model; `SHAPE_FIELDS` (`:79-95`) has **no market**, so a car built from a book gets no market.
5. **The database functions** (`pg_get_functiondef`, read live):
   - `maintenance_manual_fits_car(manual, car)` — checks **make + model only**. No years, no platform, no market. So a 2016 book "fits" a 2023 car of the same model, and a JP book fits a US car.
   - `maintenance_rule_fits_car(task_name, manual, car)` — make/model + year months + remark words (turbo, 2WD/4WD, CVT, manual, engine code). **No market.**
   - `maintenance_manual_spec_approve(spec, versions, actor)` — platform/`extra_platform_ids` + make/model + year overlap, then writes `vehicle_catalog.engine_oil_capacity_l|coolant_capacity_l|fuel_tank_capacity`, `vehicle_tyre`, `vehicle_bulb`, or `catalog_spec_value`. **No market.**
   - `maintenance_manual_spec_current(manual)` — returns "the catalogue's current value" for every car of the book's platform **and its child platforms only** (no make/model, no `extra_platform_ids`), so the payload is wider than the cars the screen shows. Harmless today because the screen filters by ticked ids (`CheckSpecsView.tsx:117-120`), noted as a risk in §10.
   - `mm_market_rank(market)` — `JM 1, GEN 2, JP 3, OTHER 4, none 9`, used only as the tie-break in `mm_pick_part_rule()` after specificity.
6. **Evidence on the rows** (see §3 for counts): `full_model_code` is populated on 1,030 rows, of which 404 start with a hyphenated prefix; Japanese type prefixes (`CBA-`, `DBA-`, `3BA-`, `6AA-`, `5BA-`, …) are the only market evidence in the table.
7. **Two real-data apps touch this**: Fleet (`apps/fleet`) and Driver read catalogue data only through edge routes and never read `market` (verified: the only `.market` hit in `apps/fleet/src` is `formatJmdMoney(str(m.marketValue))` in `vehicleDocumentDisplay.ts:164`). Dominion shows the *document's* market only (`CountryChip`, `MarketPill`).
8. **The fleet's schedules use the same fit functions**: `mm_pick_part_rule()` → `maintenance_rule_fits_car()` → `mm_market_rank()`, so the market rule in §4 changes what the Fleet app's due list computes for the two cars that came from books. That is the main deployment risk (§10).
9. **The repo already decided the opposite of this goal, deliberately**: `docs/maintenance-enterprise-rebuild-review.md:321, :539, :468` (decision MER-06): *"Market is a property of the manual and the rule, never of the car — writing JM on a car built for Japan is false data."* This design keeps the reason (never write a market you cannot prove) and reverses the conclusion only where proof exists or the owner answers (§2, §3).

---

## 1. Market list

**Recommendation: one closed list of seven codes, shared by manuals, rules and cars.**

| Code | Means |
|---|---|
| `JP` | Japan (the maker's Japanese edition / Japanese type-designated car) |
| `EU` | European Union / Europe (the maker's European edition) |
| `US` | United States (includes a row printed for "North America" when the book says so) |
| `GCC` | Gulf Co-operation Council countries (UAE, Saudi Arabia, Qatar, Kuwait, Bahrain, Oman) |
| `AU` | Australia (and New Zealand only when a row says so) |
| `GEN` | **general export** — the maker's "general countries" build, sold where it has no edition of its own |
| `JM` | Jamaica / the Caribbean market (kept because the app is Jamaican and the upload form already offers it) |

- `OTHER` is **retired**, not renamed: it meant "I don't know which country", which is the guess the owner forbids. There are **0** rows using it in `maintenance_manual` (only the four books above) and **0** in `maintenance_task_templates`, so no data moves.
- The identify prompt (`maintenance_manual_identify.ts:316, 337`) and `toMarket()` (`:89-97`) must return one of the seven, or `null` so the upload form asks. Today `toMarket()` maps **"gcc" and "europe" to `GEN`** — every Gulf and European book on the system is recorded as "export", which is exactly how the C-HR's European book ended up `GEN`.

**What GEN/export means for matching:** GEN is a real market, not a wildcard. A `GEN` book fills `GEN` cars — cars built to the general-export specification — and nothing else: never an unknown car, never a JP/EU/US/GCC/AU car. A row can narrow to a sub-region of the book's own market (the European edition's "EU area" / "Except EU area" lines), but a row can never place a value outside the book's market (§4).

---

## 2. Where a car's market lives

**Recommendation: on the catalogue version only — `vehicle_catalog.market`, one value per version. Nothing on `vehicle_platform`. Nothing on `catalog_spec_value`.**

- **Why the version and not the family:** a platform holds the JP, EU and US versions of one model (the C-HR family `8f6366ab` = NGX10, and the catalogue has nine C-HR versions with different engines and transmissions). The market is a property of the build, and the printed values differ by build. A family-level market would be true for some versions and false for others.
- **Why not the manual/rule-only model we have today:** the manual's market says what the *document* is; a book can only verify a car if both are known. Without a car market there is no "right market" to test against, which is the goal.
- **One car sold in several markets → it becomes several catalogue versions, one per market.** A single row cannot be verified by two books, and the whole point is that the printed number differs. This needs one index change: `idx_vehicle_catalog_variant_identity` does **not** include `market` today, so two rows identical except their market would collide; the index gains `lower(coalesce(market,''))` (§8).
- **Provenance is part of the truth.** `market` alone cannot answer "was this proven or guessed", so each row also records how and by whom it was set: `market_source` (`jp_type_code` | `owner` | `manual` | `import`), `market_evidence` (e.g. `CBA-` on the model code), `market_set_by`, `market_set_at`. A backfill re-run only ever touches rows with `market_source = 'jp_type_code'`; an owner's answer is never overwritten by a script.
- **`maintenance_manual.market` stays as it is** (the document's market, NOT NULL, one value) and `maintenance_task_templates.market` keeps copying it (`trg_mtt_market_from_manual`). Those describe the document and the rule, not the car.

---

## 3. Backfill: what proves a car's market, counted

**Recommendation: one evidence rule only — a Japanese type-designation prefix on `full_model_code`. It fills 396 of 2,681 rows (14.8%). The other 2,285 (85.2%) stay `market unknown`. No other rule is safe today, so none is added.**

### The rule

```
full_model_code  ~ '^(E|M|GF|GH|TA|UA|CBA|ABA|DBA|DAA|ZAA|LA|LDA|3BA|4BA|5BA|6BA|7BA|5AA|6AA|KK|PB|PDG|SDG|KC|KS)-'
  →  market = 'JP', market_source = 'jp_type_code', market_evidence = the matched prefix
```

The prefix is the Japanese emission-regulation / type-designation code that MLIT issues for a car registered in Japan (`DBA-M900A-GBME` = DBA code + M900A chassis + GBME grade). It is issued per build, in Japan, and cannot appear on an export-only build. The list above is only the codes that (a) are real type-designation codes and (b) exist in this catalogue — nothing is invented.

### What each candidate rule would fill

| Rule | Rows | Verdict |
|---|---|---|
| **`full_model_code` JP type prefix (the rule above)** | **396 (14.8%)** | **Used** |
| `emissions_prefix` is a JP code | 380 | **Rejected.** The column is not reliable: 15 rows disagree with `full_model_code`, and it also holds bare chassis codes (`AH`, `CA`, `CB`, `CD`, `CE`, `CF`, `CG`, `EK`, `EF`, `EG`, `SJ`, `SY`, `SL`, `SB1`, `EU`). One Honda Accord row carries the literal value `EU` — reading it would mark a Japanese Accord as a European car. |
| `chassis_code` has a JP type prefix | 0 real, 2 false | **Rejected.** 1,918 rows have a chassis code; only **11** carry any hyphenated prefix at all, and the only two that match `^E-` are **Aixam e-City / e-Coupe** (`chassis_code = 'e-City'`). A chassis code is a bare code (no hyphen), so there is nothing to key on. |
| `model_code` | 0 | Empty on every row. |
| `description` | 16 rows | Engine/gearbox words only ("1KR-FE · CVT · 2WD"); no market. |
| `source` / `import_batch_id` | 2,507 with a batch | Provenance of the import, not of the market: one CSV batch holds JP, EU and Korean cars. |
| `chassis_serial_from` | 16 rows | No market semantics. |
| Maker-level assumption ("Toyota = JP") | 238 | **Rejected by the owner's rule.** Toyota sells the same model in JP, EU, US, GCC and AU. |

### The result

| Market | Rows | Share |
|---|---|---|
| `JP` | 396 | 14.8% |
| `EU`, `US`, `GCC`, `AU`, `GEN`, `JM` | 0 | 0% — no evidence exists in any column today |
| **unknown (`NULL`)** | **2,285** | **85.2%** |
| Total | 2,681 | 100% |

By prefix: `DBA` 148, `6AA` 45, `DAA` 36, `CBA` 33, `5BA` 25, `TA` 19, `GF` 16, `E` 15, `3BA` 12, `ZAA` 7, `6BA` 6, `LA` 5, `GH` 5, `ABA` 5, `5AA` 4, `4BA` 2, `7BA` 2, `LDA` 2, `KS` 2, `KK`/`PB`/`PDG`/`SDG`/`KC`/`M`/`UA` 1 each — 11 makers: Toyota 99, Honda 86, Nissan 46, Lexus 42, Volkswagen 35, Suzuki 30, Jaguar 20, Subaru 20, Mazda 9, Hino 7, DS 2.

Two rows that *look* Japanese but are deliberately left unknown, because the code is not on the verified list: **Honda Acty `GD-HA6`** and **Subaru Sambar `GD-TV1`** (kei trucks). Six Proton rows (`P2-`, `P7-`) are excluded for the same reason. Those **8 rows** stay unknown until the owner confirms a code — that is the rule working, not a gap.

### What the unknowns mean in practice

The 2,285 unknown rows are not 2,285 questions:

| Grouping | Count |
|---|---|
| distinct make+model | 1,225 |
| …where every car is JP | 102 |
| …where no car is JP | 1,093 |
| …mixed (some JP, some not) | 30 |
| distinct model families (`vehicle_platform`) | 1,208 (310 hold at least one JP car) |

The question is asked **per family, when a book for that family is checked** (§7), so the owner sees one question per book, not one per car. The backfill itself never asks anything.

---

## 4. Matching rules

**Recommendation: one function, four lines of logic, used by the check screen, the server's pre-ticking and the database's fit functions. A row never places a value outside the book's own market; a market remark is read against that market; an unknown car never matches anything.**

```
ticked(car) =
  1. car.market is NULL                       → never ticked (unknown is not "some other market")
  2. the row prints no market remark           → car.market must equal book.market
  3. the row's remark names the book's market  → the book's cars (a sub-region note, not a different
                                                 market: an EU book's "EU area" and "Except EU area"
                                                 are both EU cars)
  4. the row's remark names any other market,
     a region Roam has no code for, or both a
     market and its exclusion in one line      → no car is ticked; the owner is asked once
```

### The phrase table (closed; anything else is "named but unknown")

A market remark is read **against the book's own market**. Every phrase below resolves to the book's market when the book *is* that market; a phrase that names a market other than the book's means the page and the book disagree, and then nothing is ticked until the owner resolves it.

| The page prints | In a book whose market is | Ticks |
|---|---|---|
| `EU area`, `EU countries`, `Europe`, `European market` | `EU` | `EU` cars |
| `Except EU area`, `Outside the EU`, `non-EU`, `Other than EU`, `UK / Norway / Switzerland / Turkey` | `EU` | **`EU` cars** — the European edition also covers the European countries outside the EU. Roam has one `EU` code, so this line never reaches JP, US, GCC, AU, GEN or JM cars. |
| `US models`, `USA`, `United States`, `North America` | `US` | `US` cars |
| `Gulf countries`, `GCC`, `Middle East` | `GCC` | `GCC` cars |
| `Australia`, `Australian models` | `AU` | `AU` cars |
| `Japan`, `Japanese models` | `JP` | `JP` cars |
| `General export`, `Export` | `GEN` | `GEN` cars |
| any of the above, **in a book of another market** (e.g. `EU area` in a GEN book) | — | **no car is ticked**: the page names a different edition from the book. The row says so and the owner is asked once. |
| a country/region not in this table (`Canada`, `Korea`, `China`, `Taiwan`, `India`, `Russia`, `South America`, …) | — | **no car is ticked**; the row says which market it names and the owner is asked once |
| **both a market and its exclusion in one remark** (`EU area: EN228; Except EU area: unleaded gasoline only`) | — | **no car is ticked**: the reader merged two printed lines into one row, so the row contradicts itself. The row says *"the page prints two markets in one line — split it"* and the values are kept in the book until it is re-read or split by hand. |

The last three lines matter: a row that names another market, or Canada, or two markets at once, is not silently given the book's market. It waits. (The C-HR already has one such merged row — see §9, item 2.)

**One consequence to expect inside an EU book:** `EU area` and `Except EU area` both tick the same EU cars, so two rows for the same key (the EN228 fuel and the RON 95 fuel) can target the same cars with different values. Roam's one `EU` code cannot tell which European country a car went to, so the check screen shows the pair together — *"the page prints two values for European cars: EU-area EN228, and the countries outside the EU RON 95"* — and the owner keeps the one that matches their cars. Only one value per key can be active on a car.

### The specific cases the owner asked about

- **"EU area" / "Except EU area"** — both resolve to the book's market, which must be `EU`: `Except EU area` means the European countries **outside** the EU (UK, Norway, Switzerland, Turkey…), not "the whole world except Europe". In the C-HR's European book it therefore ticks **EU cars only** — of which this catalogue has **none** — and never a JP, US, GCC, AU, GEN or JM car. In a book that is not the European edition, both phrases tick nothing and the owner is asked. The C-HR's third fuel row prints both in one line and is handled by the "both" line above.
- **"US models", "Gulf countries", "Australia"** — the row ticks only cars of the book's own market when the book is `US` / `GCC` / `AU`. A book of another market that prints such a line ticks **nothing** (rule 4): the printed value belongs to a different edition, and Roam does not move it onto the cars it happens to have.
- **Blank-market cars** — never ticked by any row, including "Except EU area": unproven is not proof of anything. They show as a question on the check screen; one answer covers the family (§7). Until then the value stays in the book, which is what "kept in the book" already means today.
- **How a JP book vs a GEN book decides** — a JP book fills JP cars; a GEN book fills GEN cars. Neither fills the other's, and neither fills an unknown car. That is the change the owner is buying: the C-HR's oil capacity, printed by the European edition with no remark, is no longer put on Japanese cars — the JP C-HR book (`4f3269da`, currently reading) is.
- **Market never overwrites a value.** It decides *placement* only. Once cars are ticked, the manual's value overwrites the catalogue's (unchanged: `maintenance_manual_spec_approve` + `mm_spec_history`).
- **Schedules use the same rule.** `maintenance_rule_fits_car` gets the same market gate, so a JP note's rule stops at a US car. `mm_market_rank` stays as the tie-break, but after the gate it can only compare two rules of the *same* market, so it decides between two books of one market (newer wins, then id).

---

## 5. What replaces the "outside the EU" shortcut, file by file

**Recommendation: one canonical rule module in `packages/vehicle-catalog-core`, a Deno mirror in `_fleet-server` with a drift test (the repo's existing mirror pattern), and every caller importing one of the two. The English note text stops being an API.**

The canonical file goes in `packages/vehicle-catalog-core` rather than `packages/roam-shared` because it is catalogue logic, that package already exists with its own vitest setup, and **Dominion already depends on it and imports it in eleven files** — so the screen side needs no new wiring at all. The edge still cannot import it (`npm:` imports only), so the mirror is built exactly the way `enterprise_modules.ts` (mirror of `@roam/platform-settings`) and `evaluate_run_mirror.ts` (mirror of `finance-core`) already are, drift test included.

### The canonical module — `packages/vehicle-catalog-core/src/market.ts` (new)

```ts
export const MARKET_CODES = ["JP","EU","US","GCC","AU","GEN","JM"] as const;
export type Market = (typeof MARKET_CODES)[number];

/** The Japanese type-designation prefixes that prove JP (see §3). */
export const JP_TYPE_PREFIXES = ["E","M","GF","GH","TA","UA","CBA","ABA","DBA","DAA","ZAA",
  "LA","LDA","3BA","4BA","5BA","6BA","7BA","5AA","6AA","KK","PB","PDG","SDG","KC","KS"] as const;

/** The market a catalogue row proves for itself, or null. */
export function marketOfCar(car: { full_model_code?: string | null }):
  { market: Market; source: "jp_type_code"; evidence: string } | null;

/** The markets a printed remark names, read against the book's own market.
 *  An EU book's "Except EU area" names EU (the European countries outside the EU are still the
 *  European edition). A phrase naming another edition returns no market and says which one. */
export function marketsNamedBy(
  remark: string | null,
  bookMarket: Market | string | null,
): { include: Market[]; otherEdition: Market | null; unknown: string[]; merged: boolean } | null;

/** The one rule. */
export function marketFits(args: {
  bookMarket: Market | string | null;
  remark: string | null;
  carMarket: Market | string | null;
}): {
  fits: boolean;
  why: "no-market" | "book" | "remark" | "other-edition" | "unknown-remark" | "merged" | "unknown-car";
};

export function marketLabel(m: string | null | undefined): { label: string; flag: string };
```

Add the new exports to `packages/vehicle-catalog-core/src/index.ts` (the package root already re-exports `versionDifferenceLabel`). **No other wiring is needed:** `apps/admin/package.json` already declares `"@roam/vehicle-catalog-core": "workspace:*"` and eleven Dominion files import it today (e.g. `VehiclesStitchFlow.tsx:3`), so `import { marketFits } from "@roam/vehicle-catalog-core"` resolves with no tsconfig path and no dependency change. Fleet does not import it (Fleet reads the edge routes), so nothing changes there.

### The mirror — `supabase/functions/_fleet-server/catalogue_market.ts` (new)

Header: `/** Deno mirror of @roam/vehicle-catalog-core/src/market.ts — the edge cannot import the package. */`, same exports, same constants. Plus `catalogue_market.drift.test.ts`, modelled on `evaluate_run_mirror.drift.test.ts:31-45`: it reads both files with `Deno.readTextFile` (`join(here, "../../../packages/vehicle-catalog-core/src/market.ts")`) and asserts `MARKET_CODES`, `JP_TYPE_PREFIXES` and the phrase table are identical, and that the imported runtime values equal the parsed text.

### Per file

| File | Removed | Replaced by |
|---|---|---|
| `_fleet-server/maintenance_manual_specs_prompt.ts` | `MARKET_WORDS` (:387), `marketOf()` (:393-397), the `"ours"/"other"` branch of `tickVersions` (:474-479), the "Printed for cars sold in the EU…" note (:563-566) | `marketFits` from the mirror. `SpecVersion` gains `market`; `tickVersions(appliesTo, versions, { bookMarket })`. New notes: *"This book is EU; no car of this family is EU yet — the owner is asked once."*, *"The page names GCC, but this book is JP — the value is printed for another edition."*, *"These cars have no proven market: …, …."* |
| `_fleet-server/maintenance_manual_missing.ts` | — | `buildMissingVehicle` copies the book's market onto the new row (§6); `findMissingVehicles` passes `{ bookMarket }`. |
| `_fleet-server/maintenance_manual_job_db.ts:257-302` | no market in `loadVersions` | select `market` and put it on `SpecVersion`. |
| `_fleet-server/maintenance_manual_routes.ts` | version assembly `:1789-1800` has no market; upload message `:725` names four codes | pass `market` into `plainFamilyVersions`/`toSpecVersion`; market validation message lists the seven; add the "ask once" route (§7). |
| `_fleet-server/maintenance_manual_identify.ts:32, 89-97, 316, 337` | `MARKETS = ["JM","GEN","JP","OTHER"]`; `gcc`/`europe` → `GEN` | the seven codes; `JP|EU|US|GCC|AU|GEN|JM`; unresolved → `null`. |
| `apps/admin/…/manuals/specsFormat.ts` | `MARKET_WORDS` (:96), `marketOf()` (:111-115), the branch at `:147-153` | `marketFits` from `@roam/vehicle-catalog-core`; `TickVersion` gains `market`; `ticksFromLabel(appliesTo, versions, bookMarket)`. Dominion and the edge now run **the same file** (the package) or its tested mirror — not two hand-kept copies. |
| `apps/admin/…/manuals/CheckSpecsView.tsx` | `otherMarketOf()` (:103-104 — deletes the regex-on-prose), the "Other market" chip (:309-310), the EU panel + Leave it out (:399-423) | the market question banner, `This book is EU, these cars are JP` / `Printed for another edition` / `For EU cars` chips, and the market on every version chip (:448, :476). |
| `apps/admin/…/manuals/manualsApi.ts:30-42` | `Market = "JM"\|"GEN"\|"JP"\|"OTHER"`, 4-row `MARKETS`, `marketLabel` | re-export the seven from the shared module; `MarketPill`/`CountryChip` unchanged. |
| `apps/admin/…/manuals/ManualModelPage.tsx:50, 120` | local `MARKET_RANK = {JM:1,GEN:2,JP:3,OTHER:4}` | the shared display order (§8). |

**Why the note text stops being read:** today the server encodes the decision in an English sentence and Dominion recovers it by regex (`CheckSpecsView.tsx:104`), so changing a wording silently changes behaviour. After this change the screen receives a structured field (`market_remark: { include, other_edition, unknown, merged }` + `book_market` + `car_market`) in the manual detail payload, and the sentences are only for reading.

---

## 6. A car added from a book takes the book's market

**Recommendation: yes, and today it does not — that is a bug the change fixes.** `buildMissingVehicle()` assembles the new row from `SHAPE_FIELDS` (`maintenance_manual_missing.ts:79-95`) plus engine fields; `market` is not among them, and `add-missing-vehicle` (`maintenance_manual_routes.ts:1646`) inserts that row as-is.

Verified in the live data: the two cars the feature has produced both have an empty market.

| Car | Built from | `added_from_manual_id` | `market` |
|---|---|---|---|
| Toyota Roomy `220597fc` 1KR-VET 2018-11 → 2020-08 | Roomy 2019 owner's manual | `8d01c2c7` | **NULL** |
| Toyota C-HR `c39e6810` 8NR-FTS 2WD MT | C-HR owner's manual | `82eb6ba9` | **NULL** |

The change, in `buildMissingVehicle` / the route:

```
row.market          = manual.market        -- the book that describes the vehicle
row.market_source   = 'manual'
row.market_evidence = 'Added from ' || manual.title || ' (page ' || p_printed || ')'
row.market_set_by   = the actor
row.market_set_at   = now()
```

This is not a guess: the manual says the vehicle it describes is sold in the book's market, and it is the only car of that build the catalogue has. The approve function's family check then passes for it (§8), and `maintenance_rule_fits_car` keeps the book's rules on it — which today it does only because there is no market gate.

---

## 7. Dominion screens

**Recommendation: the market appears in four places, is set in two, and the same one answer does all the work.**

| Where | What shows now | What it shows after |
|---|---|---|
| Library → document page (`ManualDocumentPage.tsx:131, 175, 191`) | country chip, "Who the book was written for" | unchanged, plus a line "this book can fill **N** of the family's **M** cars" with the reason when N < M |
| Library → model page (`ManualModelPage.tsx:232`) | country chip per copy | plus each catalogue version's market beside its years (`2016–2019 · 2WD · 1.2 turbo · **JP**`), and `Market unknown` in amber |
| **Check screen** (`CheckSpecsView.tsx`) | header country chip; "Other market" chip; the EU panel | header country chip; per row `This book is EU, these cars are JP` / `Printed for another edition` / `For EU cars` / `Market unknown`; **and the question banner** (below) |
| **Car page** (`VehicleSpecificationSheet` → `VehicleCarSpecsSection`) | the maker's tyres/bulbs/fluids | a `Market` row: `JP · proven by CBA- on the model code` or `Market unknown — set it` with the seven codes |

### Asking the owner once

The banner sits above the spec list on the check screen, only when the book's family has cars whose market is not proven:

> **3 cars in this family have no proven market.** Roam will not guess: a printed value cannot go on a car whose market is unknown.
> Which market were they sold in?  `[Japan] [Europe] [United States] [GCC] [Australia] [General export] [Jamaica]`
> *This answer is recorded against the cars (who, when, why) and can be changed later.*

One click → `POST /maintenance-manuals/:id/cars-market` `{ platform_id, only_unknown: true, market }` → sets `market`, `market_source='owner'`, `market_set_by/at` on those cars, writes the usual history row, then re-ticks every draft spec row of the book (the same re-tick `add-to-family` already does at `maintenance_manual_routes.ts:1535-1551`) and returns the refreshed detail. The owner never answers the same family twice; the answer survives re-reads because it is on the car, not on the draft.

Two smaller rules that keep it honest:
- The banner never appears for a book whose family has no unknown cars (so the Roomy 2021 book, once its 1KR-VET car is answered, never asks again).
- The car page offers the same action for a single car (`vehicle_id` instead of `platform_id`), for a car the owner knows but no book covers.

### Where the market is *not* editable

The catalogue edit dialog (`VehicleCatalogEditDialog.tsx`) keeps its fields as they are; the market is set by evidence or by this answer, not by free typing. The upload form keeps its required market choice (`UploadManualDialog.tsx:243`), which is the other half of the truth.

---

## 8. Database

**Recommendation: three small migrations, one of them a data backfill; no RLS or grant change at all.**

### Migration 1 — columns, constraints, index (schema only, no data)

```sql
-- vehicle_catalog: keep the existing column, make it explicit.
alter table public.vehicle_catalog
  add column if not exists market_source   text,
  add column if not exists market_evidence text,
  add column if not exists market_set_by   uuid references auth.users (id) on delete set null,
  add column if not exists market_set_at   timestamptz;

alter table public.vehicle_catalog
  add constraint vehicle_catalog_market_check
    check (market is null or market in ('JP','EU','US','GCC','AU','GEN','JM')) not valid;
alter table public.vehicle_catalog validate constraint vehicle_catalog_market_check;   -- all null: instant

alter table public.vehicle_catalog
  add constraint vehicle_catalog_market_source_check
    check (market is null or market_source in ('jp_type_code','owner','manual','import')) not valid;
alter table public.vehicle_catalog validate constraint vehicle_catalog_market_source_check;

-- The document's market: replace the four-code list with the seven.
alter table public.maintenance_manual drop constraint maintenance_manual_market_check;
alter table public.maintenance_manual add  constraint maintenance_manual_market_check
  check (market in ('JP','EU','US','GCC','AU','GEN','JM'));
alter table public.maintenance_task_templates drop constraint maintenance_task_templates_market_check;
alter table public.maintenance_task_templates add constraint maintenance_task_templates_market_check
  check (market is null or market in ('JP','EU','US','GCC','AU','GEN','JM'));

-- Finding the cars of one market in one family.
create index if not exists vehicle_catalog_market_platform_idx
  on public.vehicle_catalog (platform_id, market) where market is not null;

-- One row per market: the identity index must allow two builds that differ only by market.
drop index if exists public.idx_vehicle_catalog_variant_identity;
create unique index idx_vehicle_catalog_variant_identity on public.vehicle_catalog (
  lower(trim(make)), lower(trim(model)), lower(coalesce(trim_series,'')),
  lower(coalesce(full_model_code,'')), lower(coalesce(catalog_trim,'')),
  lower(coalesce(emissions_prefix,'')), lower(coalesce(trim_suffix_code,'')),
  lower(coalesce(chassis_code,'')), lower(coalesce(engine_code,'')),
  lower(coalesce(engine_type,'')), production_start_year,
  coalesce(production_start_month::integer,1), coalesce(production_end_year,9999),
  coalesce(production_end_month::integer,12), lower(coalesce(drivetrain,'')),
  lower(coalesce(fuel_type,'')), lower(coalesce(fuel_category,'')), lower(coalesce(fuel_grade,'')),
  lower(coalesce(transmission,'')), lower(coalesce(vehicle_class,'car')),
  lower(coalesce(final_drive,'')), lower(coalesce(starter_type,'')),
  lower(coalesce(front_tire_size,'')), lower(coalesce(rear_tire_size,'')),
  lower(coalesce(front_brake_type,'')), lower(coalesce(rear_brake_type,'')),
  lower(coalesce(market,''))                       -- new: §2, one row per market
);
```

The new index is strictly *less* restrictive than the old one, so the rebuild cannot fail on existing data.

### Migration 2 — the functions (the gate)

| Function | Change |
|---|---|
| `maintenance_manual_fits_car(p_manual_id, p_catalog_id)` | add `and nullif(btrim(vc.market),'') is not null and upper(btrim(vc.market)) = upper(btrim(m.market))`. **Also close the gap in "Today" item 5**: add the year-overlap and platform/`extra_platform_ids` check that `spec_approve` already has, so "does this book fit this car" has one answer. |
| `maintenance_rule_fits_car(p_task_name, p_manual_id, p_catalog_id)` | same market gate, before the remark tests. |
| `maintenance_manual_spec_approve(p_spec_id, p_version_ids, p_actor)` | add the market gate to the per-version `IF NOT EXISTS` check (platform + make/model + years already there), with the hint *"A value can only be written to a car of the book's market."* |
| `mm_market_rank(p_market)` | the seven codes; keep `9` for null. After the gate it only breaks ties between same-market books, so its order is now a display order: `JP 1 · JM 2 · GEN 3 · EU 4 · US 5 · GCC 6 · AU 7`. |
| `maintenance_manual_spec_current(p_manual_id)` | **not changed** in this step; its wider reach is noted in §10. |

Every `create or replace function` keeps `security definer` + `set search_path to ''`, and the existing `revoke … / grant execute … to authenticated, service_role` lines are re-issued exactly as the previous migrations do (`docs/maintenance_schedule_rules_LIVE_apply.sql:89-90`).

### Migration 3 — the backfill (data only)

One `update … from (values …) as w(prefix)` over `vehicle_catalog` matching the 26 prefixes, setting the four market columns, `where market is null`. 396 rows. Then the same file (in the **pasted** copy only) ends with the verification `select market, market_source, count(*) … group by 1,2` and the logbook line, per CLAUDE.md.

### RLS and grants

**No change.** All four tables are already server-only for signed-in users, verified live:

- `vehicle_catalog` → policy `vehicle_catalog_no_direct_access` (ALL, `authenticated`, using+check)
- `maintenance_manual` → `maintenance_manual_no_direct`
- `maintenance_manual_spec_row` → `maintenance_manual_spec_row_no_direct`
- `vehicle_platform` → `vehicle_platform_no_direct`

New columns inherit the table's column-level grants, and every read goes through the edge service role, so there is no policy, no grant and no view to touch. The two new routes (the cars' market and the book's market) reuse `assertCatalogWriteResponse` / `assertCatalogGovernResponse` (the same gates as upload and approve), so the "who may answer" question is already settled.

### Disk IO (CLAUDE.md rules)

- The largest statement touches **2,681 rows in one small table**, one `update` of 396; no ledger table is read or written, no `select *`, no `OFFSET`, no exact count on the ledger, no org/date-range concern.
- Index work: one btree on 2,681 rows and one 27-column unique index rebuilt on the same rows — no temp-file risk, nothing like the ledger's volume.
- **Nothing** touches `log_temp_files`, role memory, `pgss-daily-reset`, `ledger-io-snapshots-hourly`, or compute size.
- The verification queries are single aggregate reads on `vehicle_catalog`; they may be run any number of times.

---

## 9. Effect on the C-HR book already checked

**Recommendation: none of its 42 approved values is deleted, but none of its 43 rows can be placed on these cars any more — the book is Toyota Europe's edition, its market becomes `EU`, and the JP book `4f3269da` replaces it on the JP cars.** This is the case that shows why the rule matters, so it is spelled out in numbers.

Facts (live): book `82eb6ba9`, recorded market `GEN`, 2016–2023, **43 spec rows — 42 active, 1 draft**; ticked on **4** of the catalogue's 9 C-HR versions (`CBA-NGX10`, `CBA-NGX50`, `3BA-NGX10`, and the MT `NGX10`); its text prints `EU area: EN228; Except EU area: unleaded gasoline only`, i.e. it is **Toyota Europe's** edition, sold for the European market (EU countries plus the European countries outside the EU).

The 9 C-HR versions and their proven market after §3:

| Version | `full_model_code` | Proven market |
|---|---|---|
| `d3164227` CBA-NGX10 1.2T 2WD CVT | `CBA-NGX10-AHXEX` | JP |
| `3a167c66` CBA-NGX50 1.2T 4WD CVT | `CBA-NGX50-AHXEX` | JP |
| `945784c0` 3BA-NGX10 1.2T 2WD CVT | `3BA-NGX10-AHXEX` | JP |
| `c39e6810` NGX10 1.2T 2WD **MT** | *null* | **unknown** |
| DAA-ZYX10, DBA-ZGX10, 6AA-MAXH10, 6AA-ZYX11, 6AA-ZYX20 (5 more) | JP prefixes | JP |

What changes, value by value (43 rows: 42 active, 1 draft; 3 of them print a market remark). After the book is recorded as `EU`, **no row of it can tick a car of this family**, because the family has 8 JP versions and 1 unknown — and not one EU version:

1. **The 40 rows with no market remark** (oil 3.7 L / 4.0 L with filter, oil grade 0W-20, coolant 6.7 L and 6.4 L, transmission fluids 7.5/7.4/2.4 L, differential, transfer, brake fluid, fuel tank 50 L, all tyres, all bulbs, battery) — **0 cars ticked**: rule 2, the book is `EU` and no car is `EU`. The check screen shows *"This book is the European edition, and these cars are JP (or market unknown). Upload the JP book, or answer the market question."*
2. **The merged fuel row** — `applies_to = "EU area: EN228; Except EU area: unleaded gasoline only"`, `active`, 4 cars, value *"Unleaded gasoline conforming to European standard EN228 only"* — **0 cars ticked**: it names a market and its exclusion in one line (§4). It is left out with the rest of the book in step 4.
3. **The `Except EU area` fuel row** (RON 95 or higher, `active`, **4 cars today — 3 JP and the unknown-market MT car**) — **0 cars ticked**, and it must come **off** those cars: `Except EU area` means the European countries outside the EU (UK, Norway, Switzerland, Turkey), which are `EU` cars in Roam's vocabulary, never JP. This is the row the old "outside the EU" shortcut wrote onto JP cars; the JP book's own fuel line replaces it.
4. **The `EU area` fuel row** (`draft`, 0 cars) — still **0 cars**: Roam has no EU-market C-HR version for it to sit on.
5. **The catalogue's own values** (the 3.7 L etc. now on those 4 cars) are **not overwritten or removed** by this change. They stay until the JP book's rows are approved and overwrite them — the manual-is-law behaviour, now from the right book.
6. **The 106 (spec, car) approved pairs** on JP-proven cars from this book: **all 106 lose their car** — every row of the book is placed on nothing after the correction, so no pair survives. `mm_spec_history` keeps every old value auditable; nothing is deleted.
7. **The book's recorded market changes to `EU`** (it is Toyota Europe's edition; `GEN` was wrong — `toMarket()` maps "europe" to `GEN` today, §1). There is no route to change a book's market after upload, so this needs one (§10 Release A, `PATCH /maintenance-manuals/:id/market`) or a one-off paste. It does not rescue any row (the family has no EU cars); it makes the record true and lets the book place its values if EU versions are ever added.
8. **The other already-checked families are fine**: the Roomy books are `JP` and their cars are `JP`; 125 approved pairs stay. The only casualty is the 1KR-VET Roomy `220597fc` (**unknown market, 29 approved pairs**) which the 2019 JP book no longer fills until the owner answers "Japan" for that car — one click, and it is the car the book itself proved exists.

**Net effect:** nothing is lost, nothing is overwritten, all 106 placed pairs of the European book come off the JP cars (including the `Except EU area` fuel line), and the JP book already reading (`4f3269da`) is the one that places their values from now on.

---

## 10. Build order, tests, risks

**Steps 1 and 2 change no behaviour; then one release that must not be split (Release A: backfill + the ask-once route + the gate); then the screens; then the owner's re-place.** Deno tests are `deno test` under `supabase/functions/_fleet-server`; vitest is `apps/admin` / `packages/vehicle-catalog-core`.

### Step 0 — the numbers, before any code (today)
Run the appendix queries; save the output in this file. No change.

### Step 1 — the shared rule module + the mirror (no behaviour change)
`packages/vehicle-catalog-core/src/market.ts`, `market.test.ts`, and the re-export in `src/index.ts`; `_fleet-server/catalogue_market.ts`, `catalogue_market.drift.test.ts`.
**Tests:** every prefix parses to `JP` and nothing else does (`AH`, `CA`, `EU`, `e-City`, `P2-`, `GD-` all `null`); **"Except EU area" in an EU book resolves to `EU` and to no other market**, and in a GEN/JP/US book resolves to nothing plus an "other edition" reason; `EU area` → EU only in an EU book; a phrase naming another market → `other-edition`; `Canada` → `unknown`; a remark naming both EU and not-EU → `merged`; `marketFits` truth table, including `carMarket = null` → never fits for every book market and every remark; drift test green.
**Risk:** low — nothing imports it yet.

### Step 2 — the database schema (migration 1)
**Tests:** re-run the counts (still 0 with a market); inserting two rows that differ only by market succeeds, and a duplicate still fails; `market = 'OTHER'` is rejected; `market = 'JP'` with `market_source = 'owner'` is accepted; the old identity index is gone and the new one is used (`explain` an upsert).
**Risk:** the index rebuild is the only structural change; 2,681 rows, seconds.

### Release A — backfill + the ask-once route + the gate, in one deploy

One release, because any half of it is worse than none: the gate stops every book from placing on unproven cars, so the backfill must already be in place; and the unknown cars can only be answered once the route exists.

What ships together:
- **Migration 3 — the backfill** (data only): 396 rows to `JP`, `market_source = 'jp_type_code'`.
- **Migration 2 — the functions**: `maintenance_manual_fits_car`, `maintenance_rule_fits_car`, `maintenance_manual_spec_approve` and `mm_market_rank` get the market gate.
- **Edge code**: `catalogue_market` wired into `tickVersions`, `loadVersions`, `plainFamilyVersions`, `toSpecVersion`, the detail payload, and `buildMissingVehicle` (a car added from a book gets the book's market, §6).
- **`POST /maintenance-manuals/:id/cars-market`** — the owner's one answer for a family (or one car), §7.
- **`PATCH /maintenance-manuals/:id/market`** — the book's own market, needed for the C-HR correction (§9 item 7); today only the upload sets it.

**Tests (Deno):** `tickVersions` with `bookMarket` JP/GEN/EU and a remark each time, plus a blank-market car (never ticked); **`Except EU area` in an EU book ticks EU cars only — a JP car is never ticked**; `EU area` in a GEN book ticks nothing; the two existing suites that encode the old shortcut must be rewritten — `maintenance_manual_specs.test.ts:473-483` ("a market is not a version") becomes "a market remark only ever ticks the book's own market, and a blank car is never ticked"; `maintenance_manual_spec_approve` raises for a car of another market; add-missing-vehicle returns a car whose `market = book.market` and `market_source = 'manual'`; the ask-once route writes only `only_unknown` cars, records who/when/why, refuses a code outside the seven, re-ticks the book's drafts, and is a no-op the second time; the book-market route changes only that column and re-ticks.
**Rolled-back live test on a copy (never production):** approve one JP row on a JP car (ok), one on an unknown car (must raise), one EU row on a JP car (must raise); then `PATCH` the C-HR book to `EU` and confirm its 42 rows tick 0 cars.

**If any part of Release A ships alone, these are the cars that lose Fleet schedule rules:** exactly **three Roomy cars** — `3ed7c48e` (5BA-M900A, 2WD, 1KR-FE), `007d4cad` (3BA-M900A, 2WD, 1KR-VET) and `ddf1d527` (5BA-M910A, 4WD, 1KR-FE), all built 2020-09 onwards. They are the only cars the June 2021 Roomy note's 27 rules reach today (`maintenance_rule_fits_car('Engine oil', …, car)` returns true for exactly these three, verified live). So:

| Ships alone | Effect |
|---|---|
| **The gate without the backfill** | Those 3 Roomy cars have no market, so the note's 27 rules stop reaching them and the Fleet app falls back to Roam policy for oil, filters, fluids and the rest. **This is the one combination that must never happen.** |
| The gate + backfill without the ask-once route | **No Fleet rule loss today** (the only manual-owned rules are the Roomy note, and its 3 cars are JP after the backfill; `220597fc` is outside the note's dates and the C-HR has no rules). But 29 Roomy spec pairs and the C-HR MT's values stay unplaceable, and the next book that lands on an unknown car cannot be placed at all. |
| The backfill alone, or the ask-once route alone | Harmless: nothing reads the market yet. |
| Add-missing-vehicle without the market copy | Cars built from books are born unknown, so they would lose their book's rules the moment the gate is live. Ship it inside Release A. |

### Step 3 — Dominion screens (no server change)
`specsFormat.ts` imports the shared rule; `CheckSpecsView.tsx` loses `otherMarketOf`, the chip and the EU panel, gains the three market states and the version-chip market; `manualsApi.ts` re-exports the seven.
**Tests (vitest):** `specsFormat.test.ts` rewritten from `:86-105` ("reads gearbox and market remarks like the server") to assert parity with the shared module using the **same fixture** the Deno test uses (this is the drift guard for the screen) — including "Except EU area in an EU book ticks EU cars and no JP car"; the buttons *Approve all* / *Approve the matching* exclude `Market unknown` and `This book is …` rows; a render test for the banner with 3 unknown cars and for its absence with 0.

### Step 4 — re-place the C-HR (owner action, after `4f3269da` finishes reading)
1. Set the European book `82eb6ba9` to market `EU` (`PATCH /maintenance-manuals/:id/market`, from Release A).
2. Open the JP C-HR check and **Approve all Roam is sure of** — the JP book now places the values on the 8 JP versions.
3. Back on the European book, leave out **all 42 active rows** it can no longer place — **including the `Except EU area` RON 95 row that currently sits on 4 cars (3 JP + the unknown-market MT car)** (§9 item 3) and the merged EN228 row. One screen, one pass, no SQL.
**Tests:** after the step, `select … where s.manual_id = '82eb6ba9'` has **no row placed on any car** (0 of 106 pairs), every C-HR car's `engine_oil_capacity_l`, tyres and bulbs come from `4f3269da`, and the Fleet app's Roomy schedules are unchanged.

### The risks that matter

| Risk | Why | Mitigation |
|---|---|---|
| **The Fleet app's due list changes the moment the gate ships** | `mm_pick_part_rule` → `maintenance_rule_fits_car`; a JP note's rule stops at a car with no market. Exactly **3 Roomy cars** (2020-09 →) are reached by the only note with rules today | Release A is one deploy: backfill first, then the gate, then the answer route. The backfill alone is what keeps those 3 cars JP and their 27 rules intact (§10, Release A table). |
| **C-HR data goes "unplaced" and looks like a regression** | All **106** already-approved pairs lose their car (values stay) | Do step 4 in the same working session; the screen's wording must say the values are kept and the book is the European edition, not that the values were wrong. |
| **"Except EU area" is read as "the whole world except Europe"** | That is the old shortcut's reading; the owner's correction (28 Nov) is that it means **Europe outside the EU** (UK, Norway, Switzerland, Turkey) and ticks EU cars only | The phrase table (§4), `marketFits` and both test suites assert it: in an EU book it returns `EU` and no other market; in a non-EU book it returns nothing. |
| **A JP type prefix on a European badge surprises** | VW 35, Jaguar 20, DS 2 rows are marked JP | Correct (JP-spec builds), but show the evidence (`market_evidence`) beside the market everywhere, so the owner sees "why JP" without asking. |
| **`emissions_prefix` is tempting** | 380 rows are populated and it is named like the answer | The design never reads it, and the shared module has a test that it is not used as evidence. |
| **`bookCars()` ignores the platform and caps at 300** | `maintenance_manual_routes.ts:244-256` — make/model only | Out of scope for the market, but the same cars decide the ticks; add a test that a family with >300 cars is refused or paged rather than silently trimmed. |
| **`maintenance_manual_spec_current` returns every car of the platform** | `:1789-1800` + the function's own reach | Harmless today (the screen filters by ticked ids) but it makes the payload bigger than the answer; worth fixing inside Release A if cheap. |
| **A new market code arrives (Korea, Canada)** | The list is closed and the phrase table says `unknown` | The row waits and the owner is asked; adding a code is a one-line change in the shared module + a constraint value, tested by the drift test. |
| **`market` becomes a free-text habit** | The catalogue edit dialog could grow the field | Keep it out of `VehicleCatalogEditDialog`; the only writers are the backfill, add-missing-vehicle, and the owner's one answer. |

---

## Appendix — the read-only statements behind every number

```sql
-- 1. All markets blank (2,681 rows)
select coalesce(nullif(btrim(market),''),'(blank)') as market, count(*)
from public.vehicle_catalog group by 1 order by 2 desc;

-- 2. The evidence rule: 396 rows
with w(p) as (values ('E'),('M'),('GF'),('GH'),('TA'),('UA'),('CBA'),('ABA'),('DBA'),('DAA'),
  ('ZAA'),('LA'),('LDA'),('3BA'),('4BA'),('5BA'),('6BA'),('7BA'),('5AA'),('6AA'),
  ('KK'),('PB'),('PDG'),('SDG'),('KC'),('KS'))
select upper(substring(btrim(full_model_code) from '^([A-Za-z0-9]{1,4})-')) as prefix,
       count(*), string_agg(distinct make, ', ' order by make)
from public.vehicle_catalog
where upper(substring(btrim(full_model_code) from '^([A-Za-z0-9]{1,4})-')) in (select p from w)
group by 1 order by 2 desc;

-- 3. The rows the rule leaves alone but that look Japanese
select make, model, full_model_code, chassis_code from public.vehicle_catalog
where full_model_code ~ '^(P2|P7|GD)-';

-- 4. Why emissions_prefix is not evidence (15 rows disagree with the model code)
select count(*) from public.vehicle_catalog
where nullif(btrim(emissions_prefix),'') is not null
  and upper(substring(btrim(full_model_code) from '^([A-Za-z0-9]{1,4})-'))
      is distinct from upper(btrim(emissions_prefix));

-- 5. The questions, grouped (1,225 / 102 / 1,093 / 30)
with w(p) as (values ('E'),('M'),('GF'),('GH'),('TA'),('UA'),('CBA'),('ABA'),('DBA'),('DAA'),
  ('ZAA'),('LA'),('LDA'),('3BA'),('4BA'),('5BA'),('6BA'),('7BA'),('5AA'),('6AA'),
  ('KK'),('PB'),('PDG'),('SDG'),('KC'),('KS')),
ev as (select make, model,
  (upper(substring(btrim(coalesce(full_model_code,'')) from '^([A-Za-z0-9]{1,4})-')) in (select p from w)) as jp
from public.vehicle_catalog),
g as (select make, model, count(*) n, count(*) filter (where jp) jp from ev group by 1,2)
select count(*) groups, count(*) filter (where jp = n) all_jp,
       count(*) filter (where jp = 0) none_jp,
       count(*) filter (where jp > 0 and jp < n) mixed
from g;

-- 6. Cars added from a book have no market (2 rows, both null)
select id, make, model, full_model_code, market, added_from_manual_id
from public.vehicle_catalog where added_from_manual_id is not null;

-- 7. Approved values sitting on JP-proven cars, by the book's market
with w(p) as (values ('E'),('M'),('GF'),('GH'),('TA'),('UA'),('CBA'),('ABA'),('DBA'),('DAA'),
  ('ZAA'),('LA'),('LDA'),('3BA'),('4BA'),('5BA'),('6BA'),('7BA'),('5AA'),('6AA'),
  ('KK'),('PB'),('PDG'),('SDG'),('KC'),('KS'))
select m.market as book_market, count(*) as approved_pairs,
       count(distinct s.manual_id) books,
       string_agg(distinct c.make || ' ' || c.model, ', ') models
from public.maintenance_manual_spec_row s
join public.maintenance_manual m on m.id = s.manual_id
cross join lateral unnest(s.version_ids) as vid
join public.vehicle_catalog c on c.id = vid
where s.status = 'active'
  and upper(substring(btrim(coalesce(c.full_model_code,'')) from '^([A-Za-z0-9]{1,4})-')) in (select p from w)
group by 1;

-- 8. The C-HR versions and their codes
select full_model_code, chassis_code, emissions_prefix, production_start_year,
       production_end_year, drivetrain, engine_code, transmission
from public.vehicle_catalog where make='Toyota' and model='C-HR'
order by production_start_year, full_model_code;
```
