# BU-ENG-65 replay — the traction battery's coolant on electric-drive cars only

Live project `csfllzzastacofsvcdsc`, read-only, 1 Dec 2026. The replay reads **every** live value (16,111 drafts in 501 books), re-places each one with the new rule (`drive battery` / `traction battery` / `駆動用電池` are electric-drive part words), and compares the result with the live `version_ids`. It writes nothing.

## The 2 waiting RAV4 2026 PHEV rows


Both are on `Toyota RAV4 2026 owner's manual` (book `aa95e878`, 型式 AXAP64, PHEV), evidence PDF p.622:

| key | value | applies_to | before | after |
| --- | --- | --- | --- | --- |
| `coolant_capacity_l` | 2.8 L | Drive battery coolant | no car | **AXAP64** |
| `coolant_type` | Toyota Genuine Drive Battery Coolant | Drive battery coolant | no car | **AXAP64** |

0 of them lands on a non-electric car (petrol / mild hybrid). The old rule turned the same remark into an unprovable note, so the two rows waited.

## Every value the new words change (old rule vs new rule)

Toyota RAV4 2026 owner's manual | coolant_capacity_l | Drive battery coolant | old rule: none | new rule: AXAP64/none/phev
Toyota RAV4 2026 owner's manual | coolant_type | Drive battery coolant | old rule: none | new rule: AXAP64/none/phev

That is **exactly 2** values; nothing else in the 16,111 moves because of BU-ENG-65.

## Every live value whose cars change (new rule vs live)

books 501; drafts 16111; approved (never touched) 245; values changed 193; pairs gained 125; pairs lost 151 
**0 approved values are touched** (245 approved rows were read and skipped; the worker re-places drafts only). Most of the 193 are stale live links on books not re-placed since the earlier placement rules — each is listed, with its old and new cars, so the owner can see that none is caused by the new words:
Toyota Crown 2019 owner's manual | fluid engine_oil_grade | {"also":["0W-20","5W-30"],"value":"0W-16"} | - | old: GWS224/Multi-CVT/hev, AZSH20/eCVT/hev, AZSH21/eCVT/hev | new: none
Toyota Crown 2019 owner's manual | fluid engine_oil_grade | {"also":["5W-30"],"value":"0W-20"} | - | old: GWS224/Multi-CVT/hev, AZSH20/eCVT/hev, AZSH21/eCVT/hev | new: none
Toyota Prius 2026 owner's manual | fuel fuel_grade | {"also":["Bio-mixed gasoline (regular), ethanol blend ratio 10% or les"],"value":"Regular unleaded"} | - | old: MXWH60/none/hev, ZVW60/none/hev | new: none
Toyota Prius 2026 owner's manual | fuel fuel_tank_capacity | {"unit":"L","value":"43"} | - | old: MXWH60/none/hev, ZVW60/none/hev | new: none
Toyota Prius 2026 owner's manual | fluid engine_oil_capacity_l | {"unit":"L","value":"3.9"} | - | old: MXWH60/none/hev, ZVW60/none/hev | new: none
Toyota Prius 2026 owner's manual | fluid engine_oil_capacity_with_filter_l | {"unit":"L","value":"4.2"} | - | old: MXWH60/none/hev, ZVW60/none/hev | new: none
Toyota Prius 2026 owner's manual | fluid engine_oil_grade | {"also":["0W-16","0W-20","5W-30"],"value":"0W-8"} | - | old: MXWH60/none/hev, ZVW60/none/hev | new: none
Toyota Crown 2013 owner's manual | fuel fuel_tank_capacity | {"unit":"L","value":"71"} | - | old: GRS210/6AT/ice, GRS211/6AT/ice, GRS214/8AT/ice | new: none
Toyota Corolla Sport 2025 owner's manual | fluid coolant_capacity_l | {"unit":"L","value":"1.5"} | Power control unit | old: ZWE219H/eCVT/hev | new: ZWE219H/eCVT/hev, ZWE213H/none/hev
Toyota Prius 2023 owner's manual | fuel fuel_grade | {"also":["Bio-blended gasoline (regular), ethanol max 10% or ETBE max "],"value":"Regular unleaded"} | - | old: MXWH60/none/hev, ZVW60/none/hev | new: none
Toyota Prius 2023 owner's manual | fuel fuel_tank_capacity | {"unit":"L","value":"43"} | - | old: MXWH60/none/hev, ZVW60/none/hev | new: none
Toyota Corolla Sport 2024 owner's manual | fluid coolant_capacity_l | {"unit":"L","value":"1.5"} | Power control unit | old: ZWE219H/eCVT/hev | new: ZWE219H/eCVT/hev, ZWE213H/none/hev
Toyota Voxy 2023 owner's manual | fluid coolant_capacity_l | {"unit":"L","value":"1.6"} | Power control unit | old: ZWR90W/eCVT/hev | new: ZWR90W/eCVT/hev, ZWR80W/none/hev
Toyota Corolla Fielder 2020 owner's manual | fluid engine_oil_grade | {"also":["5W-30"],"value":"0W-20"} | - | old: NZE164G/CVT/ice, NRE161G/CVT/ice | new: none
Toyota C-HR 2020 owner's manual | fuel fuel_grade | {"value":"Unleaded regular gasoline"} | - | old: none | new: NGX10/CVT/ice
Toyota C-HR 2020 owner's manual | fluid transmission_fluid | {"value":"Toyota Genuine CVT Fluid FE"} | - | old: none | new: NGX10/CVT/ice
Toyota C-HR 2020 owner's manual | bulb Interior — Luggage room lamp | {"bulb_ref":"Unknown","grade_note":"The page prints no bulb number for this lamp."} | - | old: none | new: NGX10/CVT/ice
Toyota C-HR 2020 owner's manual | fluid washer_capacity_l | {"unit":"L","value":"2.5"} | - | old: none | new: NGX10/CVT/ice
Toyota C-HR 2020 owner's manual | tyre front | {"size":"225/50R18 95V","wheel_size":"18x7J","pressure_kpa":230,"load_speed_index":"95V"} | Standard tyre | old: none | new: NGX10/CVT/ice
Toyota C-HR 2020 owner's manual | fluid coolant_capacity_l | {"unit":"L","value":"6.5"} | engine | old: none | new: NGX10/CVT/ice
Toyota C-HR 2020 owner's manual | tyre spare | {"size":"T145/90D16 106M","wheel_size":"16x4T","pressure_kpa":420,"load_speed_index":"106M"} | Emergency tyre | old: none | new: NGX10/CVT/ice
Toyota C-HR 2020 owner's manual | fluid engine_oil_grade | {"also":["5W-30"],"value":"0W-20"} | - | old: none | new: NGX10/CVT/ice
Toyota C-HR 2020 owner's manual | bulb Back-up lamp — Bulb type | {"bulb_ref":"Unknown","grade_note":"The page prints no bulb number for this lamp."} | - | old: none | new: NGX10/CVT/ice
Toyota C-HR 2020 owner's manual | bulb Interior — Front interior lamp/personal lamp | {"bulb_ref":"Unknown","grade_note":"The page prints no bulb number for this lamp."} | - | old: none | new: NGX10/CVT/ice
Toyota C-HR 2020 owner's manual | tyre front | {"size":"215/60R17 96H","wheel_size":"17x6 1/2J","pressure_kpa":230,"load_speed_index":"96H"} | Standard tyre | old: none | new: NGX10/CVT/ice
Toyota C-HR 2020 owner's manual | fluid brake_fluid | {"value":"Toyota Genuine Brake Fluid 2500H-A"} | - | old: none | new: NGX10/CVT/ice
Toyota C-HR 2020 owner's manual | bulb Front turn signal — Bulb type | {"bulb_ref":"Unknown","grade_note":"The page prints no bulb number for this lamp."} | - | old: none | new: NGX10/CVT/ice
Toyota C-HR 2020 owner's manual | bulb Interior — Vanity mirror lamp | {"bulb_ref":"Unknown","grade_note":"The page prints no bulb number for this lamp."} | - | old: none | new: NGX10/CVT/ice
Toyota C-HR 2020 owner's manual | fluid coolant_type | {"value":"Toyota Super Long Life Coolant"} | - | old: none | new: NGX10/CVT/ice
Toyota C-HR 2020 owner's manual | fluid transmission_fluid_capacity_l | {"unit":"L","value":"7.5"} | FF | old: none | new: NGX10/CVT/ice
Toyota C-HR 2020 owner's manual | bulb Rear fog lamp — Bulb type | {"bulb_ref":"Unknown","grade_note":"The page prints no bulb number for this lamp."} | - | old: none | new: NGX10/CVT/ice
Toyota C-HR 2020 owner's manual | tyre front | {"size":"225/45R19 92W","wheel_size":"19x7 1/2J","pressure_kpa":230,"load_speed_index":"92W"} | Standard tyre | old: none | new: NGX10/CVT/ice
Toyota C-HR 2020 owner's manual | tyre rear | {"size":"225/45R19 92W","wheel_size":"19x7 1/2J","pressure_kpa":230,"load_speed_index":"92W"} | Standard tyre | old: none | new: NGX10/CVT/ice
Toyota C-HR 2020 owner's manual | tyre rear | {"size":"215/60R17 96H","wheel_size":"17x6 1/2J","pressure_kpa":230,"load_speed_index":"96H"} | Standard tyre | old: none | new: NGX10/CVT/ice
Toyota C-HR 2020 owner's manual | bulb Licence plate lamp | {"bulb_ref":"Unknown","grade_note":"The page prints no bulb number for this lamp."} | - | old: none | new: NGX10/CVT/ice
Toyota C-HR 2020 owner's manual | bulb Interior — Rear interior lamp | {"bulb_ref":"Unknown","grade_note":"The page prints no bulb number for this lamp."} | - | old: none | new: NGX10/CVT/ice
Toyota C-HR 2020 owner's manual | tyre rear | {"size":"225/50R18 95V","wheel_size":"18x7J","pressure_kpa":230,"load_speed_index":"95V"} | Standard tyre | old: none | new: NGX10/CVT/ice
Toyota C-HR 2020 owner's manual | fuel fuel_tank_capacity | {"unit":"L","value":"50"} | - | old: none | new: NGX10/CVT/ice
Toyota C-HR 2020 owner's manual | bulb Rear turn signal — Bulb type | {"bulb_ref":"Unknown","grade_note":"The page prints no bulb number for this lamp."} | - | old: none | new: NGX10/CVT/ice
Toyota Succeed 2013 owner's manual | tyre front | {"size":"165R13-6PRLT","wheel_size":"13x5J","pressure_kpa":240} | 100kg or more load (or 4 or more occupants), FF automatic | old: NCP58G/4AT/ice, NCP51V/4AT/ice | new: none
Toyota Succeed 2013 owner's manual | tyre rear | {"size":"165R13-6PRLT","wheel_size":"13x5J","pressure_kpa":300} | 100kg or more load (or 4 or more occupants), FF automatic | old: NCP58G/4AT/ice, NCP51V/4AT/ice | new: none
Toyota Probox 2013 owner's manual | fluid transmission_fluid | {"value":"Toyota Genuine Auto Fluid Type T-IV"} | - | old: NCP55V/4AT/ice, NCP59G/none/ice, NCP52V/none/ice, NCP51V/4AT / MT/ice, NCP58G/none/ice, NCP50V/4AT / MT/ice | new: none
Toyota Crown 2018 owner's manual | fluid engine_oil_grade | {"also":["5W-30"],"value":"0W-20"} | - | old: GWS224/Multi-CVT/hev, AZSH20/eCVT/hev, AZSH21/eCVT/hev | new: none
Toyota Crown 2018 owner's manual | fluid engine_oil_grade | {"also":["0W-20","5W-30"],"value":"0W-16"} | - | old: GWS224/Multi-CVT/hev, AZSH20/eCVT/hev, AZSH21/eCVT/hev | new: none
Toyota Corolla Fielder 2022 owner's manual | fluid engine_oil_grade | {"also":["5W-30"],"value":"0W-20"} | - | old: NZE164G/CVT/ice, NRE161G/CVT/ice | new: none
Toyota Probox 2012 owner's manual | fluid transmission_fluid | {"value":"Toyota Genuine ATF Type T-IV"} | - | old: NCP55V/4AT/ice, NCP59G/none/ice, NCP52V/none/ice, NCP51V/4AT / MT/ice, NCP58G/none/ice, NCP50V/4AT / MT/ice | new: none
Toyota Probox 2018 owner's manual | fluid engine_oil_grade | {"also":["5W-20","5W-30","10W-30"],"value":"0W-20"} | - | old: NSP160V/CVT/ice, NCP165V/CVT/ice, NCP160V/CVT/ice | new: none
Toyota Corolla Sport 2021 owner's manual | fluid coolant_capacity_l | {"unit":"L","value":"1.4"} | Power control unit | old: ZWE219H/eCVT/hev, ZWE211H/eCVT/hev | new: ZWE219H/eCVT/hev, ZWE213H/none/hev, ZWE211H/eCVT/hev
Toyota Prius 2024 owner's manual | fuel fuel_grade | {"also":["Bio-mixed gasoline (regular), ethanol blend ratio 10% or les"],"value":"Regular unleaded"} | - | old: MXWH60/none/hev, ZVW60/none/hev | new: none
Toyota Prius 2024 owner's manual | fuel fuel_tank_capacity | {"unit":"L","value":"43"} | - | old: MXWH60/none/hev, ZVW60/none/hev | new: none
Toyota Corolla Sport 2023 owner's manual | fluid coolant_capacity_l | {"unit":"L","value":"1.5"} | Power control unit | old: ZWE219H/eCVT/hev | new: ZWE219H/eCVT/hev, ZWE213H/none/hev
Toyota Corolla Axio 2022 owner's manual | fluid engine_oil_grade | {"also":["5W-30"],"value":"0W-20"} | - | old: NRE161/CVT/ice, NZE164/CVT/ice | new: none
Toyota Crown 2021 owner's manual | fluid engine_oil_grade | {"also":["5W-30"],"value":"0W-20"} | - | old: GWS224/Multi-CVT/hev, AZSH20/eCVT/hev, AZSH21/eCVT/hev | new: none
Toyota Crown 2021 owner's manual | fluid engine_oil_grade | {"also":["0W-20","5W-30"],"value":"0W-16"} | - | old: GWS224/Multi-CVT/hev, AZSH20/eCVT/hev, AZSH21/eCVT/hev | new: none
Toyota Corolla Axio 2021 owner's manual | fluid engine_oil_grade | {"also":["5W-30"],"value":"0W-20"} | - | old: NRE161/CVT/ice, NZE164/CVT/ice | new: none
Toyota Voxy 2017 owner's manual | fluid coolant_capacity_l | {"unit":"L","value":"2.9"} | Inverter | old: ZWR80G/eCVT/hev | new: ZWR80W/none/hev, ZWR80G/eCVT/hev
Toyota Crown 2015 owner's manual | fuel fuel_tank_capacity | {"unit":"L","value":"71"} | - | old: GRS210/6AT/ice, GRS211/6AT/ice, GRS214/8AT/ice | new: none
Toyota Town Ace owner's manual | fluid differential_oil_capacity_l | {"unit":"L","value":"2.35"} | Rear | old: none | new: S403M/none/ice
Toyota Corolla Sport 2023 owner's manual | fluid coolant_capacity_l | {"unit":"L","value":"1.5"} | Power control unit | old: ZWE219H/eCVT/hev | new: ZWE219H/eCVT/hev, ZWE213H/none/hev
Toyota Corolla Sport 2025 owner's manual | fluid coolant_capacity_l | {"unit":"L","value":"1.5"} | Power control unit | old: ZWE219H/eCVT/hev | new: ZWE219H/eCVT/hev, ZWE213H/none/hev
Toyota Corolla Touring 2021 owner's manual | fluid engine_oil_grade | {"also":["0W-20","5W-30"],"value":"0W-16"} | - | old: ZRE212W/none/ice, NRE210W/none/ice, MZEA12W/none/ice | new: none
Toyota Voxy 2020 owner's manual | fluid coolant_capacity_l | {"unit":"L","value":"2.9"} | Power control unit | old: ZWR90W/eCVT/hev | new: ZWR90W/eCVT/hev, ZWR80W/none/hev
Toyota C-HR 2022 owner's manual | tyre spare | {"size":"T145/90D16 106M","wheel_size":"16x4T","pressure_kpa":420,"load_speed_index":"106M"} | - | old: none | new: NGX10/CVT/ice
Toyota C-HR 2022 owner's manual | tyre rear | {"size":"225/45R19 92W","wheel_size":"19x7 1/2J","pressure_kpa":230,"load_speed_index":"92W"} | - | old: none | new: NGX10/CVT/ice
Toyota C-HR 2022 owner's manual | tyre rear | {"size":"225/50R18 95V","wheel_size":"18x7J","pressure_kpa":230,"load_speed_index":"95V"} | - | old: none | new: NGX10/CVT/ice
Toyota C-HR 2022 owner's manual | fuel fuel_grade | {"also":["Bio-mixed gasoline (regular)"],"value":"Regular unleaded"} | - | old: none | new: NGX10/CVT/ice
Toyota C-HR 2022 owner's manual | bulb Front turn signal — Bulb type | {"bulb_ref":"Unknown","grade_note":"The page prints no bulb number for this lamp."} | - | old: none | new: NGX10/CVT/ice
Toyota C-HR 2022 owner's manual | bulb Luggage room lamp | {"bulb_ref":"Unknown","grade_note":"The page prints no bulb number for this lamp."} | - | old: none | new: NGX10/CVT/ice
Toyota C-HR 2022 owner's manual | bulb Rear interior lamp | {"bulb_ref":"Unknown","grade_note":"The page prints no bulb number for this lamp."} | - | old: none | new: NGX10/CVT/ice
Toyota C-HR 2022 owner's manual | fluid transmission_fluid | {"value":"Toyota Genuine CVT Fluid FE"} | - | old: none | new: NGX10/CVT/ice
Toyota C-HR 2022 owner's manual | fluid engine_oil_capacity_with_filter_l | {"unit":"L","value":"4"} | - | old: none | new: NGX10/CVT/ice
Toyota C-HR 2022 owner's manual | tyre front | {"size":"225/50R18 95V","wheel_size":"18x7J","pressure_kpa":230,"load_speed_index":"95V"} | - | old: none | new: NGX10/CVT/ice
Toyota C-HR 2022 owner's manual | fluid coolant_type | {"value":"Toyota Super Long Life Coolant"} | - | old: none | new: NGX10/CVT/ice
Toyota C-HR 2022 owner's manual | tyre front | {"size":"225/45R19 92W","wheel_size":"19x7 1/2J","pressure_kpa":230,"load_speed_index":"92W"} | - | old: none | new: NGX10/CVT/ice
Toyota C-HR 2022 owner's manual | bulb Front interior lamp/Personal lamp | {"bulb_ref":"Unknown","grade_note":"The page prints no bulb number for this lamp."} | - | old: none | new: NGX10/CVT/ice
Toyota C-HR 2022 owner's manual | fluid coolant_capacity_l | {"unit":"L","value":"6.5"} | engine | old: none | new: NGX10/CVT/ice
Toyota C-HR 2022 owner's manual | fuel fuel_tank_capacity | {"unit":"L","value":"50"} | - | old: none | new: NGX10/CVT/ice
Toyota C-HR 2022 owner's manual | tyre front | {"size":"215/60R17 96H","wheel_size":"17x6 1/2J","pressure_kpa":230,"load_speed_index":"96H"} | - | old: none | new: NGX10/CVT/ice
Toyota C-HR 2022 owner's manual | bulb Licence plate lamp | {"bulb_ref":"Unknown","grade_note":"The page prints no bulb number for this lamp."} | - | old: none | new: NGX10/CVT/ice
Toyota C-HR 2022 owner's manual | bulb Back-up lamp — Bulb type | {"bulb_ref":"Unknown","grade_note":"The page prints no bulb number for this lamp."} | - | old: none | new: NGX10/CVT/ice
Toyota C-HR 2022 owner's manual | fluid transmission_fluid_capacity_l | {"unit":"L","value":"7.5"} | FF | old: none | new: NGX10/CVT/ice
Toyota C-HR 2022 owner's manual | bulb Rear turn signal — Bulb type | {"bulb_ref":"Unknown","grade_note":"The page prints no bulb number for this lamp."} | - | old: none | new: NGX10/CVT/ice
Toyota C-HR 2022 owner's manual | fluid brake_fluid | {"value":"Toyota Genuine Brake Fluid 2500H-A"} | - | old: none | new: NGX10/CVT/ice
Toyota C-HR 2022 owner's manual | tyre rear | {"size":"215/60R17 96H","wheel_size":"17x6 1/2J","pressure_kpa":230,"load_speed_index":"96H"} | - | old: none | new: NGX10/CVT/ice
Toyota C-HR 2022 owner's manual | fluid washer_capacity_l | {"unit":"L","value":"2.5"} | - | old: none | new: NGX10/CVT/ice
Toyota C-HR 2022 owner's manual | fluid engine_oil_grade | {"also":["5W-30"],"value":"0W-20"} | - | old: none | new: NGX10/CVT/ice
Toyota C-HR 2022 owner's manual | bulb Vanity mirror lamp | {"bulb_ref":"Unknown","grade_note":"The page prints no bulb number for this lamp."} | - | old: none | new: NGX10/CVT/ice
Toyota C-HR 2022 owner's manual | fluid engine_oil_capacity_l | {"unit":"L","value":"3.7"} | - | old: none | new: NGX10/CVT/ice
Toyota C-HR 2022 owner's manual | bulb Rear fog lamp — Bulb type | {"bulb_ref":"Unknown","grade_note":"The page prints no bulb number for this lamp."} | - | old: none | new: NGX10/CVT/ice
Toyota Corolla Axio 2019 owner's manual | fluid engine_oil_grade | {"also":["5W-30"],"value":"0W-20"} | - | old: NRE161/CVT/ice, NZE164/CVT/ice | new: none
Toyota C-HR 2019 owner's manual | fluid coolant_capacity_l | {"unit":"L","value":"6.5"} | engine | old: none | new: NGX10/CVT/ice
Toyota C-HR 2019 owner's manual | bulb Rear interior lamp | {"bulb_ref":"Unknown","grade_note":"The page prints no bulb number for this lamp."} | - | old: none | new: NGX10/CVT/ice
Toyota C-HR 2019 owner's manual | bulb Rear turn signal / Hazard warning flasher (bulb type) | {"bulb_ref":"Unknown","grade_note":"The page prints no bulb number for this lamp."} | - | old: none | new: NGX10/CVT/ice
Toyota C-HR 2019 owner's manual | bulb Licence plate lamp | {"bulb_ref":"Unknown","grade_note":"The page prints no bulb number for this lamp."} | - | old: none | new: NGX10/CVT/ice
Toyota C-HR 2019 owner's manual | fluid coolant_type | {"value":"Toyota Super Long Life Coolant"} | - | old: none | new: NGX10/CVT/ice
Toyota C-HR 2019 owner's manual | tyre rear | {"size":"225/50R18 95V","wheel_size":"18x7J","pressure_kpa":230,"load_speed_index":"95V"} | Standard tyre | old: none | new: NGX10/CVT/ice
Toyota C-HR 2019 owner's manual | tyre front | {"size":"215/60R17 96H","wheel_size":"17x6 1/2J","pressure_kpa":230,"load_speed_index":"96H"} | Standard tyre | old: none | new: NGX10/CVT/ice
Toyota C-HR 2019 owner's manual | bulb Front turn signal / Hazard warning flasher (bulb type) | {"bulb_ref":"Unknown","grade_note":"The page prints no bulb number for this lamp."} | - | old: none | new: NGX10/CVT/ice
Toyota C-HR 2019 owner's manual | bulb Luggage room lamp | {"bulb_ref":"Unknown","grade_note":"The page prints no bulb number for this lamp."} | - | old: none | new: NGX10/CVT/ice
Toyota C-HR 2019 owner's manual | fuel fuel_tank_capacity | {"unit":"L","value":"50"} | - | old: none | new: NGX10/CVT/ice
Toyota C-HR 2019 owner's manual | tyre front | {"size":"225/45R19 92W","wheel_size":"19x7 1/2J","pressure_kpa":230,"load_speed_index":"92W"} | Standard tyre | old: none | new: NGX10/CVT/ice
Toyota C-HR 2019 owner's manual | bulb Rear fog lamp (bulb type) | {"bulb_ref":"Unknown","grade_note":"The page prints no bulb number for this lamp."} | - | old: none | new: NGX10/CVT/ice
Toyota C-HR 2019 owner's manual | bulb Back-up lamp (bulb type) | {"bulb_ref":"Unknown","grade_note":"The page prints no bulb number for this lamp."} | - | old: none | new: NGX10/CVT/ice
Toyota C-HR 2019 owner's manual | tyre spare | {"size":"T145/90D16 106M","wheel_size":"16x4T","pressure_kpa":420,"load_speed_index":"106M"} | Emergency tyre | old: none | new: NGX10/CVT/ice
Toyota C-HR 2019 owner's manual | tyre front | {"size":"225/50R18 95V","wheel_size":"18x7J","pressure_kpa":230,"load_speed_index":"95V"} | Standard tyre | old: none | new: NGX10/CVT/ice
Toyota C-HR 2019 owner's manual | fluid engine_oil_grade | {"also":["5W-30"],"value":"0W-20"} | - | old: none | new: NGX10/CVT/ice
Toyota C-HR 2019 owner's manual | bulb Vanity mirror lamp | {"bulb_ref":"Unknown","grade_note":"The page prints no bulb number for this lamp."} | - | old: none | new: NGX10/CVT/ice
Toyota C-HR 2019 owner's manual | fluid brake_fluid | {"value":"Toyota Genuine Brake Fluid 2500H-A"} | - | old: none | new: NGX10/CVT/ice
Toyota C-HR 2019 owner's manual | fuel fuel_grade | {"also":["Bio-mixed gasoline (regular)"],"value":"Regular unleaded"} | - | old: none | new: NGX10/CVT/ice
Toyota C-HR 2019 owner's manual | tyre rear | {"size":"225/45R19 92W","wheel_size":"19x7 1/2J","pressure_kpa":230,"load_speed_index":"92W"} | Standard tyre | old: none | new: NGX10/CVT/ice
Toyota C-HR 2019 owner's manual | fluid transmission_fluid_capacity_l | {"unit":"L","value":"7.5"} | FF | old: none | new: NGX10/CVT/ice
Toyota C-HR 2019 owner's manual | tyre rear | {"size":"215/60R17 96H","wheel_size":"17x6 1/2J","pressure_kpa":230,"load_speed_index":"96H"} | Standard tyre | old: none | new: NGX10/CVT/ice
Toyota C-HR 2019 owner's manual | fluid washer_capacity_l | {"unit":"L","value":"2.5"} | - | old: none | new: NGX10/CVT/ice
Toyota C-HR 2019 owner's manual | fluid transmission_fluid | {"value":"Toyota Genuine CVT Fluid FE"} | - | old: none | new: NGX10/CVT/ice
Toyota C-HR 2019 owner's manual | bulb Front interior lamp / Personal lamp | {"bulb_ref":"Unknown","grade_note":"The page prints no bulb number for this lamp."} | - | old: none | new: NGX10/CVT/ice
Toyota Succeed 2018 owner's manual | tyre rear | {"size":"155/80R14","wheel_size":"14x5J","pressure_kpa":230,"load_speed_index":"88/86N LT"} | 4WD, unladen | old: NCP160V/CVT/ice | new: none
Toyota Succeed 2013 owner's manual | tyre rear | {"size":"165R13-6PRLT","wheel_size":"13x5J","pressure_kpa":280} | Van, 100kg or more load (or 4 or more passengers) | old: NCP58G/4AT/ice, NCP51V/4AT/ice | new: none
Toyota Succeed 2013 owner's manual | tyre front | {"size":"175/65R14","wheel_size":"14x5.5J","is_optional":true,"pressure_kpa":220,"load_speed_index":"82S"} | Wagon | old: NCP58G/4AT/ice, NCP51V/4AT/ice | new: NCP58G/4AT/ice
Toyota Succeed 2013 owner's manual | tyre rear | {"size":"165R13-6PRLT","wheel_size":"13x5J","pressure_kpa":220} | Van, unloaded | old: NCP58G/4AT/ice, NCP51V/4AT/ice | new: NCP51V/4AT/ice
Toyota Succeed 2013 owner's manual | tyre front | {"size":"165R13-6PRLT","wheel_size":"13x5J","pressure_kpa":240} | Van, 100kg or more load (or 4 or more passengers), FF automatic | old: NCP58G/4AT/ice, NCP51V/4AT/ice | new: none
Toyota Succeed 2013 owner's manual | tyre front | {"size":"165R13-6PRLT","wheel_size":"13x5J","pressure_kpa":220} | Van, unloaded | old: NCP58G/4AT/ice, NCP51V/4AT/ice | new: NCP51V/4AT/ice
Toyota Succeed 2013 owner's manual | tyre front | {"size":"165/80R13","wheel_size":"13x5J","pressure_kpa":210,"load_speed_index":"83S"} | Wagon | old: NCP58G/4AT/ice, NCP51V/4AT/ice | new: NCP58G/4AT/ice
Toyota Succeed 2013 owner's manual | tyre rear | {"size":"175/65R14","wheel_size":"14x5.5J","is_optional":true,"pressure_kpa":220,"load_speed_index":"82S"} | Wagon | old: NCP58G/4AT/ice, NCP51V/4AT/ice | new: NCP58G/4AT/ice
Toyota Succeed 2013 owner's manual | tyre rear | {"size":"165R13-6PRLT","wheel_size":"13x5J","pressure_kpa":300} | Van, 100kg or more load (or 4 or more passengers), FF automatic | old: NCP58G/4AT/ice, NCP51V/4AT/ice | new: none
Toyota Succeed 2013 owner's manual | tyre rear | {"size":"165/80R13","wheel_size":"13x5J","pressure_kpa":210,"load_speed_index":"83S"} | Wagon | old: NCP58G/4AT/ice, NCP51V/4AT/ice | new: NCP58G/4AT/ice
Toyota Voxy 2016 owner's manual | fluid coolant_capacity_l | {"unit":"L","value":"2.9"} | Inverter | old: ZWR80G/eCVT/hev | new: ZWR80W/none/hev, ZWR80G/eCVT/hev
Toyota Prius 2026 owner's manual | fluid engine_oil_capacity_with_filter_l | {"unit":"L","value":"4.2"} | - | old: MXWH60/none/hev, ZVW60/none/hev | new: none
Toyota Prius 2026 owner's manual | fuel fuel_tank_capacity | {"unit":"L","value":"43"} | - | old: MXWH60/none/hev, ZVW60/none/hev | new: none
Toyota Prius 2026 owner's manual | fluid engine_oil_capacity_l | {"unit":"L","value":"3.9"} | - | old: MXWH60/none/hev, ZVW60/none/hev | new: none
Toyota Prius 2026 owner's manual | fuel fuel_grade | {"also":["Bio-blended gasoline (regular, ethanol max 10% or ETBE max 2"],"value":"Regular unleaded"} | - | old: MXWH60/none/hev, ZVW60/none/hev | new: none
Toyota Succeed 2018 owner's manual | tyre rear | {"size":"155/80R14","wheel_size":"14x5J","pressure_kpa":230,"load_speed_index":"88/86N LT"} | 4WD, unladen | old: NCP160V/CVT/ice | new: none
Toyota Corolla Fielder 2024 owner's manual | fluid engine_oil_grade | {"also":["5W-30"],"value":"0W-20"} | - | old: NZE164G/CVT/ice, NRE161G/CVT/ice | new: none
Toyota Corolla Touring 2019 owner's manual | fluid engine_oil_grade | {"also":["SN PLUS/RC","SN/RC","SM/EC","ILSAC"],"value":"0W-20"} | - | old: ZRE212W/none/ice, NRE210W/none/ice | new: none
Toyota Town Ace 2025 owner's manual | fluid coolant_capacity_l | {"unit":"L","value":"7.2"} | without rear heater | old: none | new: S403M/none/ice
Toyota Town Ace 2025 owner's manual | fluid coolant_capacity_l | {"unit":"L","value":"8.2"} | with rear heater | old: none | new: S403M/none/ice
Toyota RAV4 2026 owner's manual | fluid coolant_capacity_l | {"unit":"L","value":"2.8"} | Drive battery coolant | old: none | new: AXAP64/none/phev
Toyota RAV4 2026 owner's manual | fluid coolant_type | {"value":"Toyota Genuine Drive Battery Coolant"} | Drive battery coolant | old: none | new: AXAP64/none/phev
Toyota Corolla Sport 2021 owner's manual | fluid coolant_capacity_l | {"unit":"L","value":"1.4"} | Power control unit | old: ZWE219H/eCVT/hev, ZWE211H/eCVT/hev | new: ZWE219H/eCVT/hev, ZWE213H/none/hev, ZWE211H/eCVT/hev
Toyota Corolla Axio 2024 owner's manual | fluid engine_oil_grade | {"also":["5W-30"],"value":"0W-20"} | - | old: NRE161/CVT/ice, NZE164/CVT/ice | new: none
Toyota Prius 2025 owner's manual | fuel fuel_grade | {"also":["Bio-mixed gasoline (regular), ethanol blend ratio 10% or les"],"value":"Regular unleaded"} | - | old: MXWH60/none/hev, ZVW60/none/hev | new: none
Toyota Prius 2025 owner's manual | fuel fuel_tank_capacity | {"unit":"L","value":"43"} | - | old: MXWH60/none/hev, ZVW60/none/hev | new: none
Toyota Corolla Touring 2021 owner's manual | fluid engine_oil_grade | {"also":["0W-20","5W-30"],"value":"0W-16"} | - | old: ZRE212W/none/ice, NRE210W/none/ice, MZEA12W/none/ice | new: none
Toyota Corolla Fielder 2019 owner's manual | fluid engine_oil_grade | {"also":["5W-30"],"value":"0W-20"} | - | old: NZE164G/CVT/ice, NRE161G/CVT/ice | new: none
Toyota Crown 2018 owner's manual | fluid engine_oil_grade | {"also":["SN/RC","SM/EC","ILSAC"],"value":"0W-16"} | - | old: GWS224/Multi-CVT/hev, AZSH20/eCVT/hev, AZSH21/eCVT/hev | new: none
Toyota Crown 2018 owner's manual | fluid engine_oil_grade | {"also":["5W-30"],"value":"0W-20"} | - | old: GWS224/Multi-CVT/hev, AZSH20/eCVT/hev, AZSH21/eCVT/hev | new: none
Toyota Corolla Touring 2020 owner's manual | fluid engine_oil_grade | {"also":["0W-20","5W-30"],"value":"0W-16"} | - | old: ZRE212W/none/ice, NRE210W/none/ice, MZEA12W/none/ice | new: none
Toyota Succeed 2010 owner's manual | tyre front | {"size":"165R13-6PRLT","wheel_size":"13x5J","pressure_kpa":240} | Van, 100kg or more load (or 4+ occupants), FF automatic | old: NCP58G/4AT/ice, NCP51V/4AT/ice | new: none
Toyota Succeed 2010 owner's manual | tyre rear | {"size":"165R13-6PRLT","wheel_size":"13x5J","pressure_kpa":220} | Van, unloaded | old: NCP58G/4AT/ice, NCP51V/4AT/ice | new: NCP51V/4AT/ice
Toyota Succeed 2010 owner's manual | tyre rear | {"size":"165R13-6PRLT","wheel_size":"13x5J","pressure_kpa":300} | Van, 100kg or more load (or 4+ occupants), FF automatic | old: NCP58G/4AT/ice, NCP51V/4AT/ice | new: none
Toyota Succeed 2010 owner's manual | tyre front | {"size":"165R13-6PRLT","wheel_size":"13x5J","pressure_kpa":220} | Van, unloaded | old: NCP58G/4AT/ice, NCP51V/4AT/ice | new: NCP51V/4AT/ice
Toyota Succeed 2010 owner's manual | tyre rear | {"size":"165R13-6PRLT","wheel_size":"13x5J","pressure_kpa":280} | Van, 100kg or more load (or 4+ occupants) | old: NCP58G/4AT/ice, NCP51V/4AT/ice | new: none
Toyota Succeed 2010 owner's manual | tyre front | {"size":"165/80R13","wheel_size":"13x5J","pressure_kpa":210,"load_speed_index":"83S"} | Wagon, unloaded | old: NCP58G/4AT/ice, NCP51V/4AT/ice | new: NCP58G/4AT/ice
Toyota Succeed 2010 owner's manual | tyre front | {"size":"165/80R13","wheel_size":"13x5J","pressure_kpa":220,"load_speed_index":"83S"} | Wagon, 100kg or more load (or 4+ occupants) | old: NCP58G/4AT/ice, NCP51V/4AT/ice | new: none
Toyota Succeed 2010 owner's manual | tyre rear | {"size":"165/80R13","wheel_size":"13x5J","pressure_kpa":220,"load_speed_index":"83S"} | Wagon, 100kg or more load (or 4+ occupants) | old: NCP58G/4AT/ice, NCP51V/4AT/ice | new: none
Toyota Succeed 2010 owner's manual | tyre rear | {"size":"165/80R13","wheel_size":"13x5J","pressure_kpa":210,"load_speed_index":"83S"} | Wagon, unloaded | old: NCP58G/4AT/ice, NCP51V/4AT/ice | new: NCP58G/4AT/ice
Toyota Voxy 2017 owner's manual | fluid coolant_capacity_l | {"unit":"L","value":"2.9"} | Power control unit | old: ZWR80G/eCVT/hev | new: ZWR80W/none/hev, ZWR80G/eCVT/hev
Toyota Corolla Fielder 2021 owner's manual | fluid engine_oil_grade | {"also":["5W-30"],"value":"0W-20"} | - | old: NZE164G/CVT/ice, NRE161G/CVT/ice | new: none
Toyota Probox Van & Wagon 2010 owner's manual | fluid transmission_fluid | {"value":"Toyota Genuine ATF Type T-IV"} | - | old: NCP55V/4AT/ice, NCP59G/none/ice, NCP52V/none/ice, NCP51V/4AT / MT/ice, NCP58G/none/ice, NCP50V/4AT / MT/ice | new: none
Toyota Succeed 2016 owner's manual | tyre rear | {"size":"155/80R14","wheel_size":"14x5J","pressure_kpa":230,"load_speed_index":"88/86N LT"} | 4WD, unladen | old: NCP160V/CVT/ice | new: none
Toyota Succeed 2020 owner's manual | fluid coolant_capacity_l | {"unit":"L","value":"1.6"} | Inverter | old: none | new: NHP160V/none/hev
Toyota C-HR 2021 owner's manual | fluid engine_oil_capacity_with_filter_l | {"unit":"L","value":"4"} | - | old: none | new: NGX10/CVT/ice
Toyota C-HR 2021 owner's manual | tyre spare | {"size":"T145/90D16 106M","wheel_size":"16x4T","pressure_kpa":420,"load_speed_index":"106M"} | Emergency tyre | old: none | new: NGX10/CVT/ice
Toyota C-HR 2021 owner's manual | fluid coolant_type | {"value":"Toyota Super Long Life Coolant"} | - | old: none | new: NGX10/CVT/ice
Toyota C-HR 2021 owner's manual | tyre front | {"size":"225/45R19 92W","wheel_size":"19x7 1/2J","pressure_kpa":230,"load_speed_index":"92W"} | Standard tyre | old: none | new: NGX10/CVT/ice
Toyota C-HR 2021 owner's manual | bulb Rear fog lamp — Bulb type | {"bulb_ref":"Unknown","grade_note":"The page prints no bulb number for this lamp."} | - | old: none | new: NGX10/CVT/ice
Toyota C-HR 2021 owner's manual | bulb Back-up lamp — Bulb type | {"bulb_ref":"Unknown","grade_note":"The page prints no bulb number for this lamp."} | - | old: none | new: NGX10/CVT/ice
Toyota C-HR 2021 owner's manual | fluid washer_capacity_l | {"unit":"L","value":"2.5"} | - | old: none | new: NGX10/CVT/ice
Toyota C-HR 2021 owner's manual | bulb Interior — Luggage room lamp | {"bulb_ref":"Unknown","grade_note":"The page prints no bulb number for this lamp."} | - | old: none | new: NGX10/CVT/ice
Toyota C-HR 2021 owner's manual | fluid transmission_fluid | {"value":"Toyota Genuine CVT Fluid FE"} | - | old: none | new: NGX10/CVT/ice
Toyota C-HR 2021 owner's manual | tyre rear | {"size":"225/45R19 92W","wheel_size":"19x7 1/2J","pressure_kpa":230,"load_speed_index":"92W"} | Standard tyre | old: none | new: NGX10/CVT/ice
Toyota C-HR 2021 owner's manual | fluid transmission_fluid_capacity_l | {"unit":"L","value":"7.5"} | FF | old: none | new: NGX10/CVT/ice
Toyota C-HR 2021 owner's manual | tyre rear | {"size":"225/50R18 95V","wheel_size":"18x7J","pressure_kpa":230,"load_speed_index":"95V"} | Standard tyre | old: none | new: NGX10/CVT/ice
Toyota C-HR 2021 owner's manual | fluid coolant_capacity_l | {"unit":"L","value":"6.5"} | Engine | old: none | new: NGX10/CVT/ice
Toyota C-HR 2021 owner's manual | bulb Licence plate lamp | {"bulb_ref":"Unknown","grade_note":"The page prints no bulb number for this lamp."} | - | old: none | new: NGX10/CVT/ice
Toyota C-HR 2021 owner's manual | bulb Rear turn signal — Bulb type | {"bulb_ref":"Unknown","grade_note":"The page prints no bulb number for this lamp."} | - | old: none | new: NGX10/CVT/ice
Toyota C-HR 2021 owner's manual | fuel fuel_grade | {"also":["Bio-mixed gasoline (regular)"],"value":"Regular unleaded"} | - | old: none | new: NGX10/CVT/ice
Toyota C-HR 2021 owner's manual | fluid engine_oil_capacity_l | {"unit":"L","value":"3.7"} | - | old: none | new: NGX10/CVT/ice
Toyota C-HR 2021 owner's manual | bulb Interior — Front interior lamp/personal lamp | {"bulb_ref":"Unknown","grade_note":"The page prints no bulb number for this lamp."} | - | old: none | new: NGX10/CVT/ice
Toyota C-HR 2021 owner's manual | fluid engine_oil_grade | {"also":["5W-30"],"value":"0W-20"} | - | old: none | new: NGX10/CVT/ice
Toyota C-HR 2021 owner's manual | tyre front | {"size":"215/60R17 96H","wheel_size":"17x6 1/2J","pressure_kpa":230,"load_speed_index":"96H"} | Standard tyre | old: none | new: NGX10/CVT/ice
Toyota C-HR 2021 owner's manual | tyre front | {"size":"225/50R18 95V","wheel_size":"18x7J","pressure_kpa":230,"load_speed_index":"95V"} | Standard tyre | old: none | new: NGX10/CVT/ice
Toyota C-HR 2021 owner's manual | bulb Interior — Vanity mirror lamp | {"bulb_ref":"Unknown","grade_note":"The page prints no bulb number for this lamp."} | - | old: none | new: NGX10/CVT/ice
Toyota C-HR 2021 owner's manual | tyre rear | {"size":"215/60R17 96H","wheel_size":"17x6 1/2J","pressure_kpa":230,"load_speed_index":"96H"} | Standard tyre | old: none | new: NGX10/CVT/ice
Toyota C-HR 2021 owner's manual | bulb Front turn signal — Bulb type | {"bulb_ref":"Unknown","grade_note":"The page prints no bulb number for this lamp."} | - | old: none | new: NGX10/CVT/ice
Toyota C-HR 2021 owner's manual | fluid brake_fluid | {"value":"Toyota Genuine Brake Fluid 2500H-A"} | - | old: none | new: NGX10/CVT/ice
Toyota C-HR 2021 owner's manual | bulb Interior — Rear interior lamp | {"bulb_ref":"Unknown","grade_note":"The page prints no bulb number for this lamp."} | - | old: none | new: NGX10/CVT/ice
Toyota C-HR 2021 owner's manual | fuel fuel_tank_capacity | {"unit":"L","value":"50"} | - | old: none | new: NGX10/CVT/ice
Toyota Corolla Sport 2026 owner's manual | fluid coolant_capacity_l | {"unit":"L","value":"1.5"} | Power control unit | old: ZWE219H/eCVT/hev | new: ZWE219H/eCVT/hev, ZWE213H/none/hev
Toyota Crown 2020 owner's manual | fluid engine_oil_grade | {"also":["0W-20","5W-30"],"value":"0W-16"} | - | old: GWS224/Multi-CVT/hev, AZSH20/eCVT/hev, AZSH21/eCVT/hev | new: none
Toyota Crown 2020 owner's manual | fluid engine_oil_grade | {"also":["5W-30"],"value":"0W-20"} | - | old: GWS224/Multi-CVT/hev, AZSH20/eCVT/hev, AZSH21/eCVT/hev | new: none
Toyota Voxy 2015 owner's manual | fluid coolant_capacity_l | {"unit":"L","value":"2.9"} | Inverter | old: ZWR80G/eCVT/hev | new: ZWR80W/none/hev, ZWR80G/eCVT/hev
Toyota Corolla Axio 2020 owner's manual | fluid engine_oil_grade | {"also":["5W-30"],"value":"0W-20"} | - | old: NRE161/CVT/ice, NZE164/CVT/ice | new: none
Toyota Voxy 2017 owner's manual | fluid coolant_capacity_l | {"unit":"L","value":"2.9"} | Power control unit | old: ZWR80G/eCVT/hev | new: ZWR80W/none/hev, ZWR80G/eCVT/hev

## The drive-battery rows only

Toyota RAV4 2026 owner's manual | coolant_capacity_l | {"unit":"L","value":"2.8"} | new: AXAP64/none/phev
Toyota RAV4 2026 owner's manual | coolant_type | {"value":"Toyota Genuine Drive Battery Coolant"} | new: AXAP64/none/phev
`drive-battery values on a non-electric car: 0`.

## Runs


Package `@roam/vehicle-catalog-core`: 124 manualPlacement tests passed, including the new BU-ENG-65 block. The replay itself is not committed (it read live with the project's service key and was deleted after this file was written).

