# BU-ENG-55 / 56 / 52 — the old rule against the new, over every live value

Read-only replay, 1 Dec 2026. **Old rule:** `manualPlacement.ts` as deployed in `C:/Roam/Goride-bu25-deploy`
(SHA-256 `4F3A24F2…`, the copy the live ticks were produced by). **New rule:**
`packages/vehicle-catalog-core/src/manualPlacement.ts` after BU-ENG-55 / 56 / 52 (SHA-256 `BB7F6A61…`).
Every live `maintenance_manual_spec_row` was placed against its book's live scope (make + model(s), inside the
book's own years, gated exactly as the worker does) with the whole book's rows as siblings.

## Totals

- **15,838 live values, 478 books, 245 approved (status `active`).**
- **139 values change**: 0 gain a car, **132 stop ticking** and 7 keep some cars and lose one or two.
- 283 (value, car) pairs come off; 0 are added.
- **0 approved (active) values are rewritten.** The rule re-places drafts only (`retickDrafts` skips anything not `draft`; the check screen skips `active`; `planCarMatch` only ever adds cars to an approved value, and this change only removes). Three approved C-HR engine-oil values would wait if they were drafts — the owner's approval stands, so nothing changes.

## Per make / model

| Make / model | live values | values changed | stopped | pairs lost | examples |
| --- | ---: | ---: | ---: | ---: | --- |
| Toyota/Crown | 926 | 20 | 20 | 44 | `engine_oil_grade` null {"also":["0W-20","5W-30"],"value":"0W-16"} → (waits); `engine_oil_grade` null {"also":["5W-30"],"value":"0W-20"} → (waits) |
| Toyota/Prius | 842 | 15 | 15 | 30 | `fuel_grade` null {"also":["Bio-mixed gasoline (regular), ethanol blend ratio 10% or les"],"value":"Regular unleaded"} → (waits); `fuel_tank_capacity` null {"unit":"L","value":"43"} → (waits) |
| Toyota/Raize | 208 | 13 | 6 | 30 | `coolant_capacity_l` "Hybrid, gasoline engine" {"unit":"L","value":"4.1"} → A202A; `engine_oil_grade` null {"value":"0W-16"} → (waits) |
| Toyota/C-HR | 437 | 12 | 12 | 20 | `engine_oil_capacity_with_filter_l` null {"unit":"L","value":"4"} → (waits); `engine_oil_capacity_l` null {"unit":"L","value":"3.7"} → (waits) |
| Toyota/Aqua | 534 | 11 | 11 | 11 | `engine_oil_grade` null {"also":["0W-20","5W-30"],"value":"0W-16"} → (waits); `engine_oil_grade` null {"also":["5W-20","5W-30","10W-30"],"value":"0W-20"} → (waits) |
| Toyota/Camry Hybrid | 166 | 11 | 11 | 11 | `engine_oil_grade` null {"also":["5W-20","5W-30","10W-30"],"value":"0W-20"} → (waits); `engine_oil_capacity_l` null {"unit":"L","value":"4"} → (waits) |
| Toyota/Corolla Fielder | 681 | 9 | 9 | 14 | `engine_oil_grade` null {"also":["5W-20","5W-30","10W-30"],"value":"0W-20"} → (waits); `engine_oil_grade` null {"also":["SM 5W-30","SM 10W-30","SL 5W-20","SL 10W-30"],"value":"SM 0W-20"} → (waits) |
| Toyota/Corolla Axio | 728 | 9 | 9 | 22 | `engine_oil_grade` null {"also":["5W-20","5W-30","10W-30"],"value":"0W-20"} → (waits); `engine_oil_grade` null {"also":["5W-30","10W-30","5W-20"],"value":"0W-20"} → (waits) |
| Toyota/Camry | 306 | 9 | 9 | 9 | `engine_oil_capacity_with_filter_l` null {"unit":"L","value":"4.4"} → (waits); `engine_oil_capacity_l` null {"unit":"L","value":"4"} → (waits) |
| Toyota/Yaris | 402 | 7 | 7 | 7 | `engine_oil_grade` null {"also":["5W-30"],"value":"0W-20"} → (waits); `engine_oil_grade` null {"also":["5W-30"],"value":"0W-20"} → (waits) |
| Toyota/Corolla Touring | 446 | 5 | 5 | 13 | `engine_oil_grade` null {"also":["0W-20","5W-30"],"value":"0W-16"} → (waits); `engine_oil_grade` null {"also":["SN PLUS/RC","SN/RC","SM/EC","ILSAC"],"value":"0W-20"} → (waits) |
| Toyota/Probox | 562 | 4 | 4 | 21 | `transmission_fluid` null {"value":"Toyota Genuine Auto Fluid Type T-IV"} → (waits); `transmission_fluid` null {"value":"Toyota Genuine ATF Type T-IV"} → (waits) |
| Toyota/Vitz | 633 | 4 | 4 | 4 | `engine_oil_grade` null {"also":["0W-20","5W-20","5W-30","10W-30"],"value":"0W-16"} → (waits); `engine_oil_grade` null {"also":["0W-20","5W-30"],"value":"0W-16"} → (waits) |
| Toyota/Townace | 197 | 3 | 3 | 24 | `engine_oil_grade` null {"also":["10W-30"],"value":"5W-30"} → (waits); `engine_oil_grade` null {"also":["5W-30","10W-30"],"value":"0W-20"} → (waits) |
| Toyota/Corolla Cross | 177 | 3 | 3 | 3 | `transmission_fluid_capacity_l` null {"unit":"L","value":"3.7"} → (waits); `engine_oil_grade` null {"also":["0W-20","5W-30"],"value":"0W-16"} → (waits) |
| Toyota/Liteace | 82 | 2 | 2 | 16 | `engine_oil_grade` null {"also":["10W-30"],"value":"5W-30"} → (waits); `engine_oil_grade` null {"also":["ILSAC"],"value":"SN/RC"} → (waits) |
| Toyota/Succeed | 223 | 2 | 2 | 4 | `transmission_fluid` null {"value":"Toyota Genuine ATF Type T-IV"} → (waits); `transmission_fluid` null {"value":"Toyota Genuine Automatic Fluid Type T-IV"} → (waits) |

## BU-ENG-55 — the section label becomes the car kind

Seven live values move, all in the five newer Raize books, and every one is a `ガソリン車` / `ハイブリッド車` label the
reader wrote short. No value gains a car.

| book | key | remark as read | before | after |
| --- | --- | --- | --- | --- |
| Toyota Raize 2026 owner's manual | coolant_capacity_l | `Hybrid, gasoline engine` | A210A, A202A, A201A | A202A |
| Toyota Raize 2022 owner's manual | battery_jis | `Gasoline` | A210A, A202A, A201A | A210A, A201A |
| Toyota Raize 2022 owner's manual | coolant_capacity_l | `Hybrid, gasoline engine` | A210A, A202A, A201A | A202A |
| Toyota Raize 2024 owner's manual | coolant_capacity_l | `Hybrid, gasoline engine` | A210A, A202A, A201A | A202A |
| Toyota Raize 2023 owner's manual | coolant_capacity_l | `Hybrid, gasoline engine` | A210A, A202A, A201A | A202A |
| Toyota Raize 2023 owner's manual | fuel_tank_capacity | `Gasoline` | A210A, A202A, A201A | A210A, A201A |
| Toyota Raize 2025 owner's manual | coolant_capacity_l | `Hybrid, Gasoline engine` | A210A, A202A, A201A | A202A |

The book's own words: 2205 PDF p.609 / printed p.605 prints `ラジエーター … ガソリン車 … WA-VE エンジン 4.2 / 1KR-VET エンジン 4.7 … ハイブリッド車 … ガソリンエンジン 4.1`; p.611 / printed p.607 prints `型式 ガソリン車 … M-42 / N-55 … ハイブリッド車 LN0`; p.606 prints `指定燃料 … ガソリン車 ハイブリッド車 … 36 33`.

**One exception, kept on purpose.** The 2025 book prints the coolant *type* under both labels (`Gasoline` and `Hybrid`) with the **same** value; the petrol row was on all three cars. A label narrows a figure only when the book prints a different figure for the hybrid, so that row keeps every car it had (the hybrid's own row carries it too). This is why the 2025 `coolant_type` row is not in the list above.

## BU-ENG-52 / 56 — a no-remark row whose key the book prints again under an engine or gearbox heading

Every change here is a value with **no remark of its own** whose same-key sibling in the same book prints an engine code
(`WA-VE、WA-VEX` / `1KR-VET`, `2ZR-FXE`, …) or — for a transmission-fluid key — a gearbox (`Automatic transmission` /
`Hybrid transmission`). The page split that key's figures, so the blank row is not proved to be every car: it waits.

| kind / key | values changed | stopped | pairs lost | examples |
| --- | ---: | ---: | ---: | --- |
| fluid/engine_oil_grade | 86 | 86 | 185 | `Corolla Fielder` null → (waits); `Corolla Fielder` null → (waits) |
| fluid/engine_oil_capacity_l | 12 | 12 | 16 | `Camry Hybrid` null → (waits); `Prius` null → (waits) |
| fluid/engine_oil_capacity_with_filter_l | 12 | 12 | 16 | `Camry Hybrid` null → (waits); `Prius` null → (waits) |
| fuel/fuel_tank_capacity | 11 | 10 | 20 | `Prius` null → (waits); `Crown` null → (waits) |
| fuel/fuel_grade | 5 | 5 | 10 | `Prius` null → (waits); `Prius` null → (waits) |
| fluid/coolant_capacity_l | 5 | 0 | 10 | `Raize` "Hybrid, gasoline engine" → A202A; `Raize` "Hybrid, gasoline engine" → A202A |
| fluid/transmission_fluid | 5 | 5 | 22 | `Succeed` null → (waits); `Probox` null → (waits) |
| fluid/transmission_fluid_capacity_l | 2 | 2 | 3 | `Corolla Cross` null → (waits); `Corolla Touring` null → (waits) |
| battery/battery_jis | 1 | 0 | 1 | `Raize` "Gasoline" → A210A, A201A |

A sibling that names neither (a tyre's load condition, `Clutch fluid (manual transmission)` beside a brake-fluid row, a drive word) does not hold the blank row; the transmission rule is read only on a `transmission_fluid*` key.

## The Raize live check

- **208 live Raize values, 0 approved.** The 13 values the entry lists are exactly the 13 that change; the other **195 keep exactly their cars**.
- The 13 sat on **30 stored pairs**; after the fix **0** of them is on a car the book proves wrong. 19 of those pairs were a wrong car (the coolant 4.1 L on the two petrol cars x5, the fuel 36 L and the battery M-42 on A202A, 0W-16 on A210A x5, 0W-20 on A201A/A202A); the other 11 were right cars of the three groups whose value now waits (the 0W-16 / 0W-20 rows have no heading, so the owner places them).
- **195 right values: 195 identical car sets** (no gain, no loss).

| book | key | remark | value | stored cars | after the fix |
| --- | --- | --- | --- | --- | --- |
| Toyota Raize 2023 owner's manual | coolant_capacity_l | `Hybrid, gasoline engine` | {"unit":"L","value":"4.1"} | A210A 1KR-VET, A202A WA-VEX, A201A WA-VE | A202A |
| Toyota Raize 2022 owner's manual | battery_jis | `Gasoline` | {"note":"N-55 on cars with the electric parking brake","value":"M-42"} | A210A 1KR-VET, A202A WA-VEX, A201A WA-VE | A210A, A201A |
| Toyota Raize 2024 owner's manual | coolant_capacity_l | `Hybrid, gasoline engine` | {"unit":"L","value":"4.1"} | A210A 1KR-VET, A202A WA-VEX, A201A WA-VE | A202A |
| Toyota Raize 2022 owner's manual | engine_oil_grade | (none) | {"value":"0W-16"} | A210A 1KR-VET, A202A WA-VEX, A201A WA-VE | (waits for the owner) |
| Toyota Raize 2026 owner's manual | coolant_capacity_l | `Hybrid, gasoline engine` | {"unit":"L","value":"4.1"} | A210A 1KR-VET, A202A WA-VEX, A201A WA-VE | A202A |
| Toyota Raize 2025 owner's manual | engine_oil_grade | (none) | {"value":"0W-20"} | A210A 1KR-VET, A202A WA-VEX, A201A WA-VE | (waits for the owner) |
| Toyota Raize 2022 owner's manual | coolant_capacity_l | `Hybrid, gasoline engine` | {"unit":"L","value":"4.1"} | A210A 1KR-VET, A202A WA-VEX, A201A WA-VE | A202A |
| Toyota Raize 2025 owner's manual | engine_oil_grade | (none) | {"value":"0W-16"} | A210A 1KR-VET, A202A WA-VEX, A201A WA-VE | (waits for the owner) |
| Toyota Raize 2026 owner's manual | engine_oil_grade | (none) | {"value":"0W-16"} | A210A 1KR-VET, A202A WA-VEX, A201A WA-VE | (waits for the owner) |
| Toyota Raize 2023 owner's manual | engine_oil_grade | (none) | {"value":"0W-16"} | A210A 1KR-VET, A202A WA-VEX, A201A WA-VE | (waits for the owner) |
| Toyota Raize 2025 owner's manual | coolant_capacity_l | `Hybrid, Gasoline engine` | {"unit":"L","value":"4.1"} | A210A 1KR-VET, A202A WA-VEX, A201A WA-VE | A202A |
| Toyota Raize 2023 owner's manual | fuel_tank_capacity | `Gasoline` | {"unit":"L","value":"36"} | A210A 1KR-VET, A202A WA-VEX, A201A WA-VE | A210A, A201A |
| Toyota Raize 2024 owner's manual | engine_oil_grade | (none) | {"value":"0W-16"} | A210A 1KR-VET, A202A WA-VEX, A201A WA-VE | (waits for the owner) |

## Every value that changes

| book | key | remark | value | before | after |
| --- | --- | --- | --- | --- | --- |
| Toyota Corolla Fielder 2011 owner's manual | engine_oil_grade | (none) | {"also":["5W-20","5W-30","10W-30"],"value":"0W-20"} | NZE141G | (waits) |
| Toyota Corolla Fielder 2011 owner's manual | engine_oil_grade | (none) | {"also":["SM 5W-30","SM 10W-30","SL 5W-20","SL 10W-30"],"value":"SM 0W-20"} | NZE141G | (waits) |
| Toyota Aqua 2019 owner's manual | engine_oil_grade | (none) | {"also":["0W-20","5W-30"],"value":"0W-16"} | NHP10 | (waits) |
| Toyota Camry Hybrid 2012 owner's manual | engine_oil_grade | (none) | {"also":["5W-20","5W-30","10W-30"],"value":"0W-20"} | AVV50 | (waits) |
| Toyota Camry Hybrid 2012 owner's manual | engine_oil_capacity_l | (none) | {"unit":"L","value":"4"} | AVV50 | (waits) |
| Toyota Camry Hybrid 2012 owner's manual | engine_oil_capacity_with_filter_l | (none) | {"unit":"L","value":"4.4"} | AVV50 | (waits) |
| Toyota Townace 2018 owner's manual | engine_oil_grade | (none) | {"also":["10W-30"],"value":"5W-30"} | S412U, S402U, S412U, S402U, S402M, S402M, S412M, S412M | (waits) |
| Toyota Crown 2019 owner's manual | engine_oil_grade | (none) | {"also":["0W-20","5W-30"],"value":"0W-16"} | GWS224, AZSH20, AZSH21 | (waits) |
| Toyota Crown 2019 owner's manual | engine_oil_grade | (none) | {"also":["5W-30"],"value":"0W-20"} | GWS224, AZSH20, AZSH21 | (waits) |
| Toyota Prius 2026 owner's manual | fuel_grade | (none) | {"also":["Bio-mixed gasoline (regular), ethanol blend ratio 10% or les"],"value":"Regular  | MXWH60, ZVW60 | (waits) |
| Toyota Prius 2026 owner's manual | fuel_tank_capacity | (none) | {"unit":"L","value":"43"} | MXWH60, ZVW60 | (waits) |
| Toyota Prius 2026 owner's manual | engine_oil_capacity_l | (none) | {"unit":"L","value":"3.9"} | MXWH60, ZVW60 | (waits) |
| Toyota Prius 2026 owner's manual | engine_oil_capacity_with_filter_l | (none) | {"unit":"L","value":"4.2"} | MXWH60, ZVW60 | (waits) |
| Toyota Prius 2026 owner's manual | engine_oil_grade | (none) | {"also":["0W-16","0W-20","5W-30"],"value":"0W-8"} | MXWH60, ZVW60 | (waits) |
| Toyota Crown 2013 owner's manual | fuel_tank_capacity | (none) | {"unit":"L","value":"71"} | GRS210, GRS211, GRS214 | (waits) |
| Toyota C-HR 2019 owner's manual | engine_oil_capacity_with_filter_l | (none) | {"unit":"L","value":"4"} | NGX50, NGX10, NGX10 | (waits) |
| Toyota C-HR 2019 owner's manual | engine_oil_capacity_l | (none) | {"unit":"L","value":"3.7"} | NGX50, NGX10, NGX10 | (waits) |
| Toyota C-HR 2019 owner's manual | engine_oil_grade | (none) | {"also":["5W-30"],"value":"0W-20"} | NGX50, NGX10, NGX10 | (waits) |
| Toyota Corolla Axio 2011 owner's manual | engine_oil_grade | (none) | {"also":["5W-20","5W-30","10W-30"],"value":"0W-20"} | NZE161, NZE141, NZE164 | (waits) |
| Toyota Corolla Axio 2011 owner's manual | engine_oil_grade | (none) | {"also":["5W-30","10W-30","5W-20"],"value":"0W-20"} | NZE161, NZE141, NZE164 | (waits) |
| Toyota Crown 2022 owner's manual | engine_oil_grade | (none) | {"also":["5W-30"],"value":"0W-20"} | TZSH35 | (waits) |
| Toyota Aqua 2014 owner's manual | engine_oil_grade | (none) | {"also":["5W-20","5W-30","10W-30"],"value":"0W-20"} | NHP10 | (waits) |
| Toyota Camry Hybrid 2013 owner's manual | engine_oil_grade | (none) | {"also":["SN 5W-20","SN 5W-30","SN 10W-30","SM 5W-30","SM 10W-30"],"value":"SN 0W-20"} | AVV50 | (waits) |
| Toyota Camry Hybrid 2013 owner's manual | engine_oil_grade | (none) | {"also":["5W-20","5W-30","10W-30"],"value":"0W-20"} | AVV50 | (waits) |
| Toyota C-HR 2017 owner's manual | engine_oil_grade | (none) | {"also":["5W-20","5W-30"],"value":"0W-20"} | NGX50, NGX10, NGX10 | (waits) |
| Toyota Raize 2026 owner's manual | coolant_capacity_l | `Hybrid, gasoline engine` | {"unit":"L","value":"4.1"} | A210A, A202A, A201A | A202A |
| Toyota Raize 2026 owner's manual | engine_oil_grade | (none) | {"value":"0W-16"} | A210A, A202A, A201A | (waits) |
| Toyota Prius 2023 owner's manual | fuel_grade | (none) | {"also":["Bio-blended gasoline (regular), ethanol max 10% or ETBE max "],"value":"Regular  | MXWH60, ZVW60 | (waits) |
| Toyota Prius 2023 owner's manual | fuel_tank_capacity | (none) | {"unit":"L","value":"43"} | MXWH60, ZVW60 | (waits) |
| Toyota Aqua 2017 owner's manual | engine_oil_grade | (none) | {"also":["0W-20","5W-30"],"value":"0W-16"} | NHP10 | (waits) |
| Toyota Lite Ace / Town Ace 2010 owner's manual | engine_oil_grade | (none) | {"also":["10W-30"],"value":"5W-30"} | S412U, S402U, S412U, S402U, S402M, S402M, S412M, S412M | (waits) |
| Toyota Crown 2024 owner's manual | fuel_tank_capacity | (none) | {"unit":"L","value":"55"} | TZSH35 | (waits) |
| Toyota Crown 2024 owner's manual | engine_oil_grade | (none) | {"also":["5W-30"],"value":"0W-20"} | TZSH35 | (waits) |
| Toyota Corolla Fielder 2020 owner's manual | engine_oil_grade | (none) | {"also":["5W-30"],"value":"0W-20"} | NZE164G, NRE161G | (waits) |
| Toyota C-HR 2020 owner's manual | engine_oil_grade | (none) | {"also":["5W-30"],"value":"0W-20"} | NGX10 | (waits) |
| Toyota Succeed 2013 owner's manual | transmission_fluid | (none) | {"value":"Toyota Genuine ATF Type T-IV"} | NCP58G, NCP51V | (waits) |
| Toyota Probox 2013 owner's manual | transmission_fluid | (none) | {"value":"Toyota Genuine Auto Fluid Type T-IV"} | NCP55V, NCP59G, NCP52V, NCP51V, NCP58G, NCP50V | (waits) |
| Toyota Camry 2016 owner's manual | engine_oil_capacity_with_filter_l | (none) | {"unit":"L","value":"4.4"} | AVV50 | (waits) |
| Toyota Camry 2016 owner's manual | engine_oil_capacity_l | (none) | {"unit":"L","value":"4"} | AVV50 | (waits) |
| Toyota Camry 2016 owner's manual | engine_oil_grade | (none) | {"also":["5W-20","5W-30","10W-30"],"value":"0W-20"} | AVV50 | (waits) |
| Toyota Crown 2018 owner's manual | engine_oil_grade | (none) | {"also":["5W-30"],"value":"0W-20"} | GWS224, AZSH20, AZSH21 | (waits) |
| Toyota Crown 2018 owner's manual | engine_oil_grade | (none) | {"also":["0W-20","5W-30"],"value":"0W-16"} | GWS224, AZSH20, AZSH21 | (waits) |
| Toyota Vitz 2017 owner's manual | engine_oil_grade | (none) | {"also":["0W-20","5W-20","5W-30","10W-30"],"value":"0W-16"} | NHP130 | (waits) |
| Toyota Raize 2022 owner's manual | battery_jis | `Gasoline` | {"note":"N-55 on cars with the electric parking brake","value":"M-42"} | A210A, A202A, A201A | A210A, A201A |
| Toyota Raize 2022 owner's manual | engine_oil_grade | (none) | {"value":"0W-16"} | A210A, A202A, A201A | (waits) |
| Toyota Raize 2022 owner's manual | coolant_capacity_l | `Hybrid, gasoline engine` | {"unit":"L","value":"4.1"} | A210A, A202A, A201A | A202A |
| Toyota Corolla Fielder 2022 owner's manual | engine_oil_grade | (none) | {"also":["5W-30"],"value":"0W-20"} | NZE164G, NRE161G | (waits) |
| Toyota Probox 2012 owner's manual | transmission_fluid | (none) | {"value":"Toyota Genuine ATF Type T-IV"} | NCP55V, NCP59G, NCP52V, NCP51V, NCP58G, NCP50V | (waits) |
| Toyota Probox 2018 owner's manual | engine_oil_grade | (none) | {"also":["5W-20","5W-30","10W-30"],"value":"0W-20"} | NSP160V, NCP165V, NCP160V | (waits) |
| Toyota Camry Hybrid 2013 owner's manual | engine_oil_grade | (none) | {"also":["5W-20","5W-30","10W-30"],"value":"0W-20"} | AVV50 | (waits) |
| Toyota Camry Hybrid 2013 owner's manual | engine_oil_capacity_l | (none) | {"unit":"L","value":"4"} | AVV50 | (waits) |
| Toyota Camry Hybrid 2013 owner's manual | engine_oil_capacity_with_filter_l | (none) | {"unit":"L","value":"4.4"} | AVV50 | (waits) |
| Toyota Yaris 2021 owner's manual | engine_oil_grade | (none) | {"also":["5W-30"],"value":"0W-20"} | MXPA10 | (waits) |
| Toyota Corolla Fielder 2010 owner's manual | engine_oil_grade | (none) | {"also":["SM 5W-30","SM 10W-30","SL 5W-20","SL 10W-30"],"value":"SM 0W-20"} | NZE141G | (waits) |
| Toyota Corolla Fielder 2010 owner's manual | engine_oil_grade | (none) | {"also":["5W-20","5W-30","10W-30"],"value":"0W-20"} | NZE141G | (waits) |
| Toyota Prius 2024 owner's manual | fuel_grade | (none) | {"also":["Bio-mixed gasoline (regular), ethanol blend ratio 10% or les"],"value":"Regular  | MXWH60, ZVW60 | (waits) |
| Toyota Prius 2024 owner's manual | fuel_tank_capacity | (none) | {"unit":"L","value":"43"} | MXWH60, ZVW60 | (waits) |
| Toyota Corolla Axio 2022 owner's manual | engine_oil_grade | (none) | {"also":["5W-30"],"value":"0W-20"} | NRE161, NZE164 | (waits) |
| Toyota Crown 2021 owner's manual | engine_oil_grade | (none) | {"also":["5W-30"],"value":"0W-20"} | GWS224, AZSH20, AZSH21 | (waits) |
| Toyota Crown 2021 owner's manual | engine_oil_grade | (none) | {"also":["0W-20","5W-30"],"value":"0W-16"} | GWS224, AZSH20, AZSH21 | (waits) |
| Toyota Corolla Axio 2021 owner's manual | engine_oil_grade | (none) | {"also":["5W-30"],"value":"0W-20"} | NRE161, NZE164 | (waits) |
| Toyota Camry 2015 owner's manual | engine_oil_capacity_with_filter_l | (none) | {"unit":"L","value":"4.4"} | AVV50 | (waits) |
| Toyota Camry 2015 owner's manual | engine_oil_grade | (none) | {"also":["5W-20","5W-30","10W-30"],"value":"0W-20"} | AVV50 | (waits) |
| Toyota Camry 2015 owner's manual | engine_oil_capacity_l | (none) | {"unit":"L","value":"4"} | AVV50 | (waits) |
| Toyota Corolla Cross 2026 owner's manual | transmission_fluid_capacity_l | (none) | {"unit":"L","value":"3.7"} | ZVG13 | (waits) |
| Toyota Corolla Cross 2026 owner's manual | engine_oil_grade | (none) | {"also":["0W-20","5W-30"],"value":"0W-16"} | ZVG13 | (waits) |
| Toyota Raize 2024 owner's manual | coolant_capacity_l | `Hybrid, gasoline engine` | {"unit":"L","value":"4.1"} | A210A, A202A, A201A | A202A |
| Toyota Raize 2024 owner's manual | engine_oil_grade | (none) | {"value":"0W-16"} | A210A, A202A, A201A | (waits) |
| Toyota Vitz 2019 owner's manual | engine_oil_grade | (none) | {"also":["0W-20","5W-30"],"value":"0W-16"} | NHP130 | (waits) |
| Toyota Townace 2016 owner's manual | engine_oil_grade | (none) | {"also":["5W-30","10W-30"],"value":"0W-20"} | S412U, S402U, S412U, S402U, S402M, S402M, S412M, S412M | (waits) |
| Toyota Crown Crossover 2025 owner's manual | fuel_tank_capacity | (none) | {"unit":"L","value":"55"} | TZSH35 | (waits) |
| Toyota Crown Crossover 2025 owner's manual | engine_oil_grade | (none) | {"also":["5W-30"],"value":"0W-20"} | TZSH35 | (waits) |
| Toyota Crown 2015 owner's manual | fuel_tank_capacity | (none) | {"unit":"L","value":"71"} | GRS210, GRS211, GRS214 | (waits) |
| Toyota Yaris 2026 owner's manual | engine_oil_grade | (none) | {"also":["5W-30"],"value":"0W-20"} | MXPA10 | (waits) |
| Toyota Vitz 2017 owner's manual | engine_oil_grade | (none) | {"also":["0W-20","5W-30"],"value":"0W-16"} | NHP130 | (waits) |
| Toyota Corolla Touring 2021 owner's manual | engine_oil_grade | (none) | {"also":["0W-20","5W-30"],"value":"0W-16"} | ZRE212W, NRE210W, MZEA12W | (waits) |
| Toyota C-HR 2022 owner's manual | engine_oil_capacity_with_filter_l | (none) | {"unit":"L","value":"4"} | NGX10 | (waits) |
| Toyota C-HR 2022 owner's manual | engine_oil_grade | (none) | {"also":["5W-30"],"value":"0W-20"} | NGX10 | (waits) |
| Toyota C-HR 2022 owner's manual | engine_oil_capacity_l | (none) | {"unit":"L","value":"3.7"} | NGX10 | (waits) |
| Toyota Corolla Axio 2019 owner's manual | engine_oil_grade | (none) | {"also":["5W-30"],"value":"0W-20"} | NRE161, NZE164 | (waits) |
| Toyota Corolla Cross 2025 owner's manual | engine_oil_grade | (none) | {"also":["0W-20","5W-30"],"value":"0W-16"} | ZVG13 | (waits) |
| Toyota C-HR 2019 owner's manual | engine_oil_grade | (none) | {"also":["5W-30"],"value":"0W-20"} | NGX10 | (waits) |
| Toyota Succeed 2013 owner's manual | transmission_fluid | (none) | {"value":"Toyota Genuine Automatic Fluid Type T-IV"} | NCP58G, NCP51V | (waits) |
| Toyota Townace owner's manual | engine_oil_grade | (none) | {"also":["5W-30","10W-30"],"value":"0W-20"} | S412U, S402U, S412U, S402U, S402M, S402M, S412M, S412M | (waits) |
| Toyota Corolla Axio 2010 owner's manual | engine_oil_grade | (none) | {"also":["5W-20","5W-30","10W-30"],"value":"0W-20"} | NZE161, NZE141, NZE164 | (waits) |
| Toyota Corolla Axio 2010 owner's manual | engine_oil_grade | (none) | {"also":["5W-30","10W-30","5W-20"],"value":"0W-20"} | NZE161, NZE141, NZE164 | (waits) |
| Toyota Prius 2026 owner's manual | engine_oil_capacity_with_filter_l | (none) | {"unit":"L","value":"4.2"} | MXWH60, ZVW60 | (waits) |
| Toyota Prius 2026 owner's manual | fuel_tank_capacity | (none) | {"unit":"L","value":"43"} | MXWH60, ZVW60 | (waits) |
| Toyota Prius 2026 owner's manual | engine_oil_capacity_l | (none) | {"unit":"L","value":"3.9"} | MXWH60, ZVW60 | (waits) |
| Toyota Prius 2026 owner's manual | fuel_grade | (none) | {"also":["Bio-blended gasoline (regular, ethanol max 10% or ETBE max 2"],"value":"Regular  | MXWH60, ZVW60 | (waits) |
| Toyota Aqua 2016 owner's manual | engine_oil_grade | (none) | {"also":["0W-20","5W-20","5W-30","10W-30"],"value":"0W-16"} | NHP10 | (waits) |
| Toyota Crown 2022 owner's manual | engine_oil_grade | (none) | {"also":["5W-30"],"value":"0W-20"} | TZSH35 | (waits) |
| Toyota Raize 2023 owner's manual | coolant_capacity_l | `Hybrid, gasoline engine` | {"unit":"L","value":"4.1"} | A210A, A202A, A201A | A202A |
| Toyota Raize 2023 owner's manual | engine_oil_grade | (none) | {"value":"0W-16"} | A210A, A202A, A201A | (waits) |
| Toyota Raize 2023 owner's manual | fuel_tank_capacity | `Gasoline` | {"unit":"L","value":"36"} | A210A, A202A, A201A | A210A, A201A |
| Toyota Corolla Fielder 2024 owner's manual | engine_oil_grade | (none) | {"also":["5W-30"],"value":"0W-20"} | NZE164G, NRE161G | (waits) |
| Toyota Vitz 2010 owner's manual | engine_oil_grade | (none) | {"also":["0W-20"],"value":"API SM/EC, SL/EC or ILSAC certified"} | KSP90 | (waits) |
| Toyota Corolla Touring 2019 owner's manual | engine_oil_grade | (none) | {"also":["SN PLUS/RC","SN/RC","SM/EC","ILSAC"],"value":"0W-20"} | ZRE212W, NRE210W | (waits) |
| Toyota Corolla Touring 2019 owner's manual | transmission_fluid_capacity_l | (none) | {"unit":"L","value":"7.5"} | ZRE212W, NRE210W | (waits) |
| Toyota Yaris 2024 owner's manual | engine_oil_grade | (none) | {"also":["0W-20","5W-30"],"value":"0W-16"} | MXPA10 | (waits) |
| Toyota Yaris 2024 owner's manual | engine_oil_grade | (none) | {"also":["5W-30"],"value":"0W-20"} | MXPA10 | (waits) |
| Toyota Yaris 2025 owner's manual | engine_oil_grade | (none) | {"also":["5W-30"],"value":"0W-20"} | MXPA10 | (waits) |
| Toyota Crown Crossover 2026 owner's manual | fuel_tank_capacity | (none) | {"unit":"L","value":"55"} | TZSH35 | (waits) |
| Toyota Crown Crossover 2026 owner's manual | engine_oil_grade | (none) | {"also":["5W-30"],"value":"0W-20"} | TZSH35 | (waits) |
| Toyota Corolla Axio 2024 owner's manual | engine_oil_grade | (none) | {"also":["5W-30"],"value":"0W-20"} | NRE161, NZE164 | (waits) |
| Toyota Prius 2025 owner's manual | fuel_grade | (none) | {"also":["Bio-mixed gasoline (regular), ethanol blend ratio 10% or les"],"value":"Regular  | MXWH60, ZVW60 | (waits) |
| Toyota Prius 2025 owner's manual | fuel_tank_capacity | (none) | {"unit":"L","value":"43"} | MXWH60, ZVW60 | (waits) |
| Toyota Aqua 2017 owner's manual | engine_oil_grade | (none) | {"also":["API SN/RC","API SM/EC","ILSAC"],"value":"0W-16"} | NHP10 | (waits) |
| Toyota Corolla Touring 2021 owner's manual | engine_oil_grade | (none) | {"also":["0W-20","5W-30"],"value":"0W-16"} | ZRE212W, NRE210W, MZEA12W | (waits) |
| Toyota Corolla Fielder 2019 owner's manual | engine_oil_grade | (none) | {"also":["5W-30"],"value":"0W-20"} | NZE164G, NRE161G | (waits) |
| Toyota Yaris 2021 owner's manual | engine_oil_grade | (none) | {"also":["5W-30"],"value":"0W-20"} | MXPA10 | (waits) |
| Toyota Crown 2018 owner's manual | engine_oil_grade | (none) | {"also":["SN/RC","SM/EC","ILSAC"],"value":"0W-16"} | GWS224, AZSH20, AZSH21 | (waits) |
| Toyota Crown 2018 owner's manual | engine_oil_grade | (none) | {"also":["5W-30"],"value":"0W-20"} | GWS224, AZSH20, AZSH21 | (waits) |
| Toyota Corolla Touring 2020 owner's manual | engine_oil_grade | (none) | {"also":["0W-20","5W-30"],"value":"0W-16"} | ZRE212W, NRE210W, MZEA12W | (waits) |
| Toyota Corolla Fielder 2021 owner's manual | engine_oil_grade | (none) | {"also":["5W-30"],"value":"0W-20"} | NZE164G, NRE161G | (waits) |
| Toyota Probox Van & Wagon 2010 owner's manual | transmission_fluid | (none) | {"value":"Toyota Genuine ATF Type T-IV"} | NCP55V, NCP59G, NCP52V, NCP51V, NCP58G, NCP50V | (waits) |
| Toyota Aqua 2014 owner's manual | engine_oil_grade | (none) | {"also":["0W-20","5W-20","5W-30","10W-30"],"value":"0W-16"} | NHP10 | (waits) |
| Toyota Camry Hybrid 2011 owner's manual | engine_oil_capacity_with_filter_l | (none) | {"unit":"L","value":"4.4"} | AVV50 | (waits) |
| Toyota Camry Hybrid 2011 owner's manual | engine_oil_capacity_l | (none) | {"unit":"L","value":"4"} | AVV50 | (waits) |
| Toyota Camry Hybrid 2011 owner's manual | engine_oil_grade | (none) | {"also":["5W-20","5W-30","10W-30"],"value":"0W-20"} | AVV50 | (waits) |
| Toyota Lite Ace / Town Ace 2012 owner's manual | engine_oil_grade | (none) | {"also":["ILSAC"],"value":"SN/RC"} | S412U, S402U, S412U, S402U, S402M, S402M, S412M, S412M | (waits) |
| Toyota Camry 2015 owner's manual | engine_oil_capacity_with_filter_l | (none) | {"unit":"L","value":"4.4"} | AVV50 | (waits) |
| Toyota Camry 2015 owner's manual | engine_oil_capacity_l | (none) | {"unit":"L","value":"4"} | AVV50 | (waits) |
| Toyota Camry 2015 owner's manual | engine_oil_grade | (none) | {"also":["5W-20","5W-30","10W-30"],"value":"0W-20"} | AVV50 | (waits) |
| Toyota Aqua 2014 owner's manual | engine_oil_grade | (none) | {"also":["0W-20","5W-20","5W-30","10W-30"],"value":"0W-16"} | NHP10 | (waits) |
| Toyota Aqua 2014 owner's manual | engine_oil_capacity_with_filter_l | (none) | {"unit":"L","value":"3.7"} | NHP10 | (waits) |
| Toyota Aqua 2014 owner's manual | engine_oil_capacity_l | (none) | {"unit":"L","value":"3.4"} | NHP10 | (waits) |
| Toyota Aqua 2014 owner's manual | engine_oil_grade | (none) | {"also":["5W-20","5W-30","10W-30"],"value":"0W-20"} | NHP10 | (waits) |
| Toyota C-HR 2021 owner's manual | engine_oil_capacity_with_filter_l | (none) | {"unit":"L","value":"4"} | NGX10 | (waits) |
| Toyota C-HR 2021 owner's manual | engine_oil_capacity_l | (none) | {"unit":"L","value":"3.7"} | NGX10 | (waits) |
| Toyota C-HR 2021 owner's manual | engine_oil_grade | (none) | {"also":["5W-30"],"value":"0W-20"} | NGX10 | (waits) |
| Toyota Yaris 2023 owner's manual | engine_oil_grade | (none) | {"also":["5W-30"],"value":"0W-20"} | MXPA10 | (waits) |
| Toyota Raize 2025 owner's manual | engine_oil_grade | (none) | {"value":"0W-20"} | A210A, A202A, A201A | (waits) |
| Toyota Raize 2025 owner's manual | engine_oil_grade | (none) | {"value":"0W-16"} | A210A, A202A, A201A | (waits) |
| Toyota Raize 2025 owner's manual | coolant_capacity_l | `Hybrid, Gasoline engine` | {"unit":"L","value":"4.1"} | A210A, A202A, A201A | A202A |
| Toyota Aqua 2020 owner's manual | engine_oil_grade | (none) | {"also":["0W-20","5W-30"],"value":"0W-16"} | NHP10 | (waits) |
| Toyota Crown 2020 owner's manual | engine_oil_grade | (none) | {"also":["0W-20","5W-30"],"value":"0W-16"} | GWS224, AZSH20, AZSH21 | (waits) |
| Toyota Crown 2020 owner's manual | engine_oil_grade | (none) | {"also":["5W-30"],"value":"0W-20"} | GWS224, AZSH20, AZSH21 | (waits) |
| Toyota Corolla Axio 2020 owner's manual | engine_oil_grade | (none) | {"also":["5W-30"],"value":"0W-20"} | NRE161, NZE164 | (waits) |

## Runs

- `@roam/vehicle-catalog-core` vitest: **123 passed** (120 placement, incl. the new BU-ENG-55 / 56 blocks).
- Dominion `maintenance-master` vitest: **34 files / 375 passed**.
- `@roam/admin` typecheck: **0**.
- Deno in `C:/Roam/Goride-bu25-deploy` (rule + mirror + tests copied): placement + drift **27 passed / 0 failed**; specs **22 / 0**; worker specs + car match **20 / 0**; `deno check` of the worker and the manual routes clean.

