# Step 4b / G9 — every live bulb name, and the position code it maps to

Read-only, live GoRide database, 3 Dec 2026 (before the paste). Source: `public.maintenance_manual_spec_row`
where `kind = 'bulb'`, distinct `key`, grouped by the mapping in
`private.mm_bulb_position_for(key, applies_to)` (migration `supabase/migrations/20261203172734_mm_step4b_bulbs.sql`).

**Result: 402 printed names. 393 map to one of the 38 positions; 9 names (29 rows) are "unknown lamp" and wait.**
No name is guessed, and none of the 48 `vehicle_bulb.position` spellings is left over.

The same rule, and 185 of these spellings pinned as a test table, are in
`packages/vehicle-catalog-core/src/bulbPosition.test.ts` and `supabase/tests/mm_step4b_bulbs_CHECK.sql`.

## The 9 unknown lamps (the value waits with "Roam does not know the lamp 'X'")

| printed name | rows |
|---|---|
| Interior | 11 |
| Exterior | 7 |
| LED illumination beam | 5 |
| Ornament illumination | 1 |
| Ornament light | 1 |
| Rear seat center armrest lamp | 1 |
| Rear seat center armrest light | 1 |
| Second seat | 1 |
| Third seat | 1 |

`Interior` and `Exterior` are the lamp table's own group words (no lamp is named), and the rest are lamps Roam has no
position for yet. Adding one is a one-line `INSERT` into `public.bulb_position` plus one line in the mapping.

## The 402 names, by code

`code — rows — printed name`

```
ashtray_illumination — 16 — Ashtray illumination
back_up_lamp — 355 — Back-up lamp
back_up_lamp — 14 — Back-up lamp — Bulb type
back_up_lamp — 3 — Back-up lamp — Without LED stop lamp
back_up_lamp — 3 — Back-up lamp (bulb type)
back_up_lamp — 1 — Back-up lights
back_up_lamp — 1 — Back-up lights (bulb type)
console_illumination — 1 — Centre console illumination — LED downlight
console_illumination — 1 — Console box lamp
console_illumination — 1 — Cup holder lamp
console_illumination — 1 — Multi tray lamp
deck_side_lamp — 4 — Deck side lamp left side (door linked)
deck_side_lamp — 3 — Deck side lamp left side (door-linked)
deck_side_lamp — 7 — Deck side lamp right side (with switch)
deck_side_lamp — 2 — Interior — Deck side lamp left side (door linked)
deck_side_lamp — 2 — Interior — Deck side lamp right side (with switch)
door_courtesy_lamp — 4 — Courtesy lamp
door_courtesy_lamp — 1 — Door courtesy illumination
door_courtesy_lamp — 56 — Door courtesy lamp
door_courtesy_lamp — 1 — Door courtesy lamp (bulb type)
door_courtesy_lamp — 3 — Door courtesy light
door_courtesy_lamp — 3 — Front door trim illumination
door_courtesy_lamp — 3 — Rear door trim illumination
door_mirror_illumination — 13 — Door mirror foot illumination
door_mirror_illumination — 3 — Door mirror foot lamp
door_mirror_illumination — 2 — Door mirror foot light
door_mirror_illumination — 18 — Door mirror illumination
door_mirror_illumination — 2 — Door mirror illumination (bulb type)
door_mirror_illumination — 1 — ドアミラー足元照明
door_pocket_illumination — 1 — Door pocket illumination
door_pocket_illumination — 1 — Door pocket light
footwell_illumination — 1 — Foot light
footwell_illumination — 6 — Footwell illumination
footwell_illumination — 3 — Front footwell illumination
front_fog — 7 — Fog lamp
front_fog — 58 — Front fog lamp
front_fog — 1 — Front fog lamp (bulb type: H16)
front_fog — 4 — Front fog lamp (halogen headlamp) — Halogen headlamp
front_fog — 4 — Front fog lamp (LED headlamp) — LED headlamp
front_fog — 7 — Front fog light
front_fog — 1 — Front fog lights (bulb type) — If equipped
front_fog — 1 — Halogen front fog lamp
front_personal_lamp — 1 — Front interior / personal lamp
front_personal_lamp — 2 — Front interior lamp (bulb type) / Personal lamp (bulb type)
front_personal_lamp — 2 — Front interior lamp / map lamp
front_personal_lamp — 2 — Front interior lamp / Map lamp
front_personal_lamp — 1 — Front interior lamp / personal lamp
front_personal_lamp — 1 — Front interior lamp / Personal lamp
front_personal_lamp — 1 — Front interior lamp / Personal lamp — Bulb type
front_personal_lamp — 4 — Front interior lamp/map lamp
front_personal_lamp — 1 — Front interior lamp/Map lamp
front_personal_lamp — 1 — Front interior lamp/personal lamp
front_personal_lamp — 2 — Front interior lamp/Personal lamp
front_personal_lamp — 1 — Front interior light/personal light
front_personal_lamp — 1 — Front interior lights/front personal lights
front_personal_lamp — 1 — Front interior lights/personal lights — If equipped
front_personal_lamp — 209 — Front personal lamp
front_personal_lamp — 1 — Front personal lamp — Front interior/personal light
front_personal_lamp — 2 — Front personal light
front_personal_lamp — 2 — Interior — Front interior lamp/personal lamp
front_personal_lamp — 2 — Interior — Front personal lamp
front_personal_lamp — 1 — Interior lamp/map lamp
front_personal_lamp — 7 — Map lamp
front_personal_lamp — 8 — Personal lamp
front_personal_lamp — 3 — Personal lamp — GX, AX
front_personal_lamp — 3 — Personal lamp — ZX
front_personal_lamp — 1 — Personal light — GX, AX
front_personal_lamp — 1 — Personal light — ZX
front_position — 3 — Clearance lamp
front_position — 3 — Front position lamp
front_position — 1 — Front position lamp — vehicles without LED headlamps
front_position — 1 — Front position lamp — Vehicles without LED headlamps
front_position — 1 — Position lamp — Halogen headlamp equipped vehicle
front_position — 1 — Position lamp — Halogen headlamp equipped vehicles
front_position — 1 — Width lamp
front_position — 1 — Width lamp — Halogen headlamp equipped vehicles
front_turn_signal — 2 — Front & side turn signal / hazard
front_turn_signal — 305 — Front turn signal
front_turn_signal — 3 — Front turn signal — Amber bulb
front_turn_signal — 1 — Front turn signal — bulb type
front_turn_signal — 20 — Front turn signal — Bulb type
front_turn_signal — 2 — Front turn signal — Front & side turn signal / hazard
front_turn_signal — 4 — Front turn signal — Front & side turn signal and hazard
front_turn_signal — 1 — Front turn signal — Front turn signal and emergency flashing light
front_turn_signal — 1 — Front turn signal — Front/side turn signal/hazard
front_turn_signal — 11 — Front turn signal — Halogen headlamp
front_turn_signal — 1 — Front turn signal — Halogen headlamp equipped vehicle
front_turn_signal — 1 — Front turn signal — with halogen headlamps
front_turn_signal — 3 — Front turn signal (bulb type)
front_turn_signal — 1 — Front turn signal / Emergency flasher (Amber bulb)
front_turn_signal — 1 — Front turn signal / hazard (vehicles with automatic high beam)
front_turn_signal — 3 — Front turn signal / hazard lamp (bulb type)
front_turn_signal — 1 — Front turn signal / Hazard warning flasher
front_turn_signal — 1 — Front turn signal / hazard warning flasher (bulb type)
front_turn_signal — 1 — Front turn signal / hazard warning flasher (vehicles with automatic high beam)
front_turn_signal — 1 — Front turn signal / hazard warning lamp
front_turn_signal — 1 — Front turn signal and emergency flasher lamp (bulb type)
front_turn_signal — 1 — Front turn signal and emergency flashing lamp (bulb type)
front_turn_signal — 1 — Front turn signal and hazard warning lamp (bulb type)
front_turn_signal — 3 — Front turn signal lamp (bulb type)
front_turn_signal — 1 — Front turn signal lights
front_turn_signal — 1 — Front turn signal lights (bulb type)
front_turn_signal — 1 — Front turn signal/flash lamp (bulb type)
front_turn_signal — 1 — Front turn signal/flasher
glove_box_lamp — 8 — Glove box lamp
glove_box_lamp — 5 — Glove box light
glove_box_lamp — 1 — Lower glove box lamp
headlamp_high_beam — 1 — Headlamp — +Hana specification vehicles, halogen headlight equipped vehicles (hi
headlamp_high_beam — 2 — Headlamp — +Hana specification, discharge headlamp equipped (high beam)
headlamp_high_beam — 1 — Headlamp — +Hana specification, discharge headlamp, high beam
headlamp_high_beam — 2 — Headlamp — +Hana specification, halogen headlamp equipped (high beam)
headlamp_high_beam — 1 — Headlamp — +Hana specification, halogen headlamp, high beam
headlamp_high_beam — 15 — Headlamp — Discharge headlamp, high beam
headlamp_high_beam — 1 — Headlamp — Discharge headlamp, high beam (halogen)
headlamp_high_beam — 1 — Headlamp — Discharge headlight vehicles, high beam
headlamp_high_beam — 1 — Headlamp — Discharge headlight, high beam
headlamp_high_beam — 2 — Headlamp — G's, high beam
headlamp_high_beam — 1 — Headlamp — Halogen headlamp-equipped vehicles, high beam
headlamp_high_beam — 7 — Headlamp — Halogen headlamp, high beam
headlamp_high_beam — 5 — Headlamp — high beam
headlamp_high_beam — 13 — Headlamp — High beam
headlamp_high_beam — 7 — Headlamp — High beam (bulb type: HB3)
headlamp_high_beam — 1 — Headlamp — High beam (bulb type)
headlamp_high_beam — 1 — Headlamp — High beam, vehicles without LED headlights
headlamp_high_beam — 1 — Headlamp — LED headlamp equipped cars, high beam
headlamp_high_beam — 1 — Headlamp — LED headlamp equipped vehicle, high beam
headlamp_high_beam — 3 — Headlamp — LED headlamp equipped vehicles, high beam
headlamp_high_beam — 1 — Headlamp — LED headlamp-equipped cars, high beam
headlamp_high_beam — 3 — Headlamp — LED headlamp-equipped vehicles, high beam
headlamp_high_beam — 25 — Headlamp — LED headlamp, high beam
headlamp_high_beam — 1 — Headlamp — LED headlamp, high beam (bulb type: HB3)
headlamp_high_beam — 1 — Headlamp — standard car, discharge headlamp, high beam
headlamp_high_beam — 4 — Headlamp — with discharge headlamp, high beam
headlamp_high_beam — 1 — Headlamp — with discharge headlamps, high beam
headlamp_high_beam — 2 — Headlamp — with discharge headlight, high beam
headlamp_high_beam — 3 — Headlamp — with halogen headlamp, high beam
headlamp_high_beam — 1 — Headlamp — with halogen headlamps, high beam
headlamp_high_beam — 1 — Headlamp (halogen headlamp-equipped vehicle), high beam — Halogen headlamp-equip
headlamp_high_beam — 7 — Headlamp (halogen headlamp) high beam — Halogen headlamp
headlamp_high_beam — 8 — Headlamp (high beam)
headlamp_high_beam — 3 — Headlamp (high beam) — Halogen headlamp
headlamp_high_beam — 23 — Headlamp high beam
headlamp_high_beam — 1 — Headlamp high beam — Discharge headlamp
headlamp_high_beam — 4 — Headlamp high beam — GR SPORT
headlamp_high_beam — 2 — Headlamp high beam — Halogen headlamp
headlamp_high_beam — 2 — Headlamp high beam — LED headlamp
headlamp_high_beam — 3 — Headlamp high beam — LED headlamp-equipped vehicles
headlamp_high_beam — 7 — Headlamp high beam (bulb type: HB3)
headlamp_high_beam — 2 — Headlamp high beam (vehicles with automatic high beam) (bulb type: HB3)
headlamp_low_beam — 1 — Headlamp — +Hana specification vehicles, halogen headlight equipped vehicles (lo
headlamp_low_beam — 2 — Headlamp — +Hana specification, discharge headlamp equipped (low beam)
headlamp_low_beam — 1 — Headlamp — +Hana specification, discharge headlamp, low beam
headlamp_low_beam — 2 — Headlamp — +Hana specification, halogen headlamp equipped (low beam)
headlamp_low_beam — 1 — Headlamp — +Hana specification, halogen headlamp, low beam
headlamp_low_beam — 15 — Headlamp — Discharge headlamp, low beam
headlamp_low_beam — 1 — Headlamp — Discharge headlamp, low beam (discharge)
headlamp_low_beam — 1 — Headlamp — Discharge headlight vehicles, low beam
headlamp_low_beam — 1 — Headlamp — Discharge headlight, low beam
headlamp_low_beam — 2 — Headlamp — G's, low beam
headlamp_low_beam — 1 — Headlamp — Halogen headlamp-equipped vehicles, low beam
headlamp_low_beam — 9 — Headlamp — Halogen headlamp, low beam
headlamp_low_beam — 1 — Headlamp — LED headlamp-equipped vehicles, low beam
headlamp_low_beam — 2 — Headlamp — LED headlamp, low beam
headlamp_low_beam — 1 — Headlamp — low beam
headlamp_low_beam — 8 — Headlamp — Low beam
headlamp_low_beam — 5 — Headlamp — Low beam (bulb type: H11)
headlamp_low_beam — 1 — Headlamp — Low beam (bulb type)
headlamp_low_beam — 1 — Headlamp — Low beam (discharge headlamp)
headlamp_low_beam — 5 — Headlamp — Low beam (discharge headlight)
headlamp_low_beam — 2 — Headlamp — low beam, discharge headlamp
headlamp_low_beam — 2 — Headlamp — Low beam, discharge headlamp
headlamp_low_beam — 1 — Headlamp — Low beam, discharge headlights
headlamp_low_beam — 2 — Headlamp — low beam, halogen headlamp
headlamp_low_beam — 2 — Headlamp — Low beam, halogen headlamp
headlamp_low_beam — 2 — Headlamp — low beam, halogen headlight
headlamp_low_beam — 2 — Headlamp — low beam, LED headlamp
headlamp_low_beam — 2 — Headlamp — Low beam, LED headlamp
headlamp_low_beam — 2 — Headlamp — low beam, LED headlight
headlamp_low_beam — 1 — Headlamp — Low beam, vehicles with LED headlights
headlamp_low_beam — 1 — Headlamp — standard car, discharge headlamp, low beam
headlamp_low_beam — 4 — Headlamp — with discharge headlamp, low beam
headlamp_low_beam — 1 — Headlamp — with discharge headlamps, low beam
headlamp_low_beam — 2 — Headlamp — with discharge headlight, low beam
headlamp_low_beam — 3 — Headlamp — with halogen headlamp, low beam
headlamp_low_beam — 1 — Headlamp — with halogen headlamps, low beam
headlamp_low_beam — 1 — Headlamp (halogen headlamp-equipped vehicle), low beam — Halogen headlamp-equipp
headlamp_low_beam — 7 — Headlamp (halogen headlamp) low beam — Halogen headlamp
headlamp_low_beam — 8 — Headlamp (low beam)
headlamp_low_beam — 3 — Headlamp (low beam) — Halogen headlamp
headlamp_low_beam — 16 — Headlamp low beam
headlamp_low_beam — 1 — Headlamp low beam — Discharge headlamp
headlamp_low_beam — 2 — Headlamp low beam — Halogen headlamp
headlamp_low_beam — 1 — Headlamp low beam (discharge headlamp, bulb type D4S)
headlamp_low_beam — 1 — Headlamp low beam (discharge headlamp)
headlamp_low_beam — 1 — Headlamp low beam (halogen headlamp, bulb type H11)
headlamp_low_beam — 1 — Headlamp low beam (halogen headlamp)
headlamp_low_high — 1 — Discharge headlamp low beam/high beam
headlamp_low_high — 1 — Discharge headlamp low beam/high beam (bulb type: D4S)
headlamp_low_high — 52 — Headlamp
headlamp_low_high — 2 — Headlamp — +Hana specification vehicles, discharge headlight equipped vehicles (
headlamp_low_high — 3 — Headlamp — Bulb type
headlamp_low_high — 3 — Headlamp — Diesel
headlamp_low_high — 3 — Headlamp — Discharge headlight-equipped vehicles
headlamp_low_high — 79 — Headlamp — Halogen headlamp
headlamp_low_high — 1 — Headlamp — Halogen headlamp (bulb type: H4)
headlamp_low_high — 1 — Headlamp — Halogen headlamp equipped cars
headlamp_low_high — 6 — Headlamp — Halogen headlamp equipped vehicle
headlamp_low_high — 16 — Headlamp — Halogen headlamp equipped vehicles
headlamp_low_high — 1 — Headlamp — Halogen headlamp equipped vehicles (bulb type: H4)
headlamp_low_high — 1 — Headlamp — Halogen headlamp-equipped cars
headlamp_low_high — 23 — Headlamp — Halogen headlamp-equipped vehicles
headlamp_low_high — 1 — Headlamp — Halogen headlamp, bulb type HIR2
headlamp_low_high — 1 — Headlamp — Halogen headlight vehicles
headlamp_low_high — 3 — Headlamp — Halogen headlight-equipped vehicles
headlamp_low_high — 1 — Headlamp — Halogen headlight, low beam/high beam
headlamp_low_high — 5 — Headlamp — LED headlamp
headlamp_low_high — 2 — Headlamp — LED headlamp except G's, low/high beam
headlamp_low_high — 3 — Headlamp — LPG
headlamp_low_high — 1 — Headlamp — standard car, halogen headlamp
headlamp_low_high — 2 — Headlamp — Standard car, halogen headlamp equipped
headlamp_low_high — 1 — Headlamp — Standard vehicles, halogen headlight equipped vehicles (high/low beam
headlamp_low_high — 1 — Headlamp — Vehicles with halogen headlamps
headlamp_low_high — 1 — Headlamp — with halogen headlamp, low beam/high beam
headlamp_low_high — 1 — Headlamp — with halogen headlamps
headlamp_low_high — 2 — Headlamp — with halogen headlight, low/high beam
headlamp_low_high — 1 — Headlights
headlamp_low_high — 1 — Headlights (halogen bulbs)
high_mounted_stop — 33 — High mounted stop lamp
high_mounted_stop — 3 — High mounted stop light
inside_handle_illumination — 1 — Inside door handle illumination
inside_handle_illumination — 5 — Inside handle illumination
inside_handle_illumination — 1 — Inside handle light
inside_handle_illumination — 1 — Interior door handle light
instrument_panel_illumination — 2 — Instrument panel and shift illumination
instrument_panel_illumination — 1 — Instrument panel shift illumination
licence_plate — 353 — Licence plate lamp
licence_plate — 4 — Licence plate lamp — Bulb type
licence_plate — 1 — Licence plate lamp — Truck
licence_plate — 1 — Licence plate lamp — Van
licence_plate — 1 — Licence plate lights
licence_plate — 1 — License plate lights
luggage_room_lamp — 2 — Back door lamp
luggage_room_lamp — 1 — Interior — Luggage compartment lamp (except LED type)
luggage_room_lamp — 4 — Interior — Luggage room lamp
luggage_room_lamp — 6 — Luggage compartment lamp
luggage_room_lamp — 6 — Luggage compartment lamp — Except LED type
luggage_room_lamp — 1 — Luggage compartment light
luggage_room_lamp — 1 — Luggage compartment light — If equipped
luggage_room_lamp — 3 — Luggage lamp
luggage_room_lamp — 145 — Luggage room lamp
luggage_room_lamp — 1 — Luggage room lamp (bulb type)
luggage_room_lamp — 53 — Trunk lamp
luggage_room_lamp — 1 — Trunk light
reading_lamp — 15 — Reading lamp
reading_lamp — 2 — Reading light
rear_fog — 96 — Rear fog lamp
rear_fog — 1 — Rear fog lamp — Bulb type
rear_fog — 1 — Rear fog lamp — Truck
rear_fog — 1 — Rear fog lamp — Without LED stop lamp
rear_fog — 4 — Rear fog light
rear_interior_lamp — 2 — Interior — Rear interior lamp
rear_interior_lamp — 91 — Rear interior lamp
rear_interior_lamp — 1 — Rear interior light
rear_interior_lamp — 1 — Rear interior light — If equipped
rear_personal_lamp — 1 — Rear interior / personal lamp
rear_personal_lamp — 1 — Rear interior/personal light
rear_personal_lamp — 7 — Rear personal lamp
rear_personal_lamp — 1 — Rear personal lamp — Rear interior/personal light
rear_personal_lamp — 2 — Rear personal lamp — Second seat
rear_personal_lamp — 2 — Rear personal lamp — Third seat
rear_personal_lamp — 1 — Rear personal lamp (bulb type) — Second seat
rear_personal_lamp — 1 — Rear personal lamp (bulb type) — Third seat
rear_turn_signal — 372 — Rear turn signal
rear_turn_signal — 3 — Rear turn signal — Amber bulb
rear_turn_signal — 1 — Rear turn signal — bulb type
rear_turn_signal — 22 — Rear turn signal — Bulb type
rear_turn_signal — 3 — Rear turn signal — Rear turn signal and hazard
rear_turn_signal — 1 — Rear turn signal (bulb type)
rear_turn_signal — 1 — Rear turn signal / Emergency flasher (Amber bulb)
rear_turn_signal — 3 — Rear turn signal / hazard
rear_turn_signal — 1 — Rear turn signal / Hazard flasher (amber bulb)
rear_turn_signal — 3 — Rear turn signal / hazard lamp
rear_turn_signal — 2 — Rear turn signal / hazard warning flasher
rear_turn_signal — 1 — Rear turn signal / Hazard warning flasher
rear_turn_signal — 2 — Rear turn signal / Hazard warning flasher (amber bulb)
rear_turn_signal — 1 — Rear turn signal / hazard warning lamp
rear_turn_signal — 1 — Rear turn signal and emergency flasher lamp
rear_turn_signal — 1 — Rear turn signal and emergency flashing lamp
rear_turn_signal — 1 — Rear turn signal and hazard warning lamp
rear_turn_signal — 1 — Rear turn signal lamp
rear_turn_signal — 2 — Rear turn signal lamp (bulb type)
rear_turn_signal — 1 — Rear turn signal lights
rear_turn_signal — 1 — Rear turn signal lights (bulb type)
rear_turn_signal — 1 — Rear turn signal/flash lamp
rear_turn_signal — 1 — Rear turn signal/flasher
rear_wheel_lamp — 3 — Rear wheel lamp
rear_wheel_lamp — 3 — Rear wheel lamp — Diesel
rear_wheel_lamp — 3 — Rear wheel lamp — LPG
room_lamp — 2 — Front interior lamp
room_lamp — 9 — Front room lamp
room_lamp — 14 — Front room lamp / personal lamp
room_lamp — 2 — Front room lamp/personal lamp
room_lamp — 1 — Front room lamp/Personal lamp
room_lamp — 2 — Interior — Room lamp
room_lamp — 1 — Interior — Room lamp (except LED type)
room_lamp — 9 — Interior lamp
room_lamp — 1 — Interior lamp (center/rear)
room_lamp — 1 — Interior light
room_lamp — 3 — Large dome lamp
room_lamp — 30 — Rear room lamp
room_lamp — 240 — Room lamp
room_lamp — 2 — Room lamp — center/rear
room_lamp — 2 — Room lamp — Center/Rear
room_lamp — 1 — Room lamp — Centre/rear
room_lamp — 2 — Room lamp — Diesel
room_lamp — 2 — Room lamp — Diesel, fluorescent
room_lamp — 2 — Room lamp — Diesel, incandescent
room_lamp — 6 — Room lamp — Except LED type
room_lamp — 3 — Room lamp — Front interior lamp/personal lamp
room_lamp — 1 — Room lamp — Front room lamp
room_lamp — 1 — Room lamp — Front room lamp/personal lamp
room_lamp — 3 — Room lamp — Front/Rear
room_lamp — 1 — Room lamp — Interior lamp/map lamp
room_lamp — 1 — Room lamp — LPG
room_lamp — 2 — Room lamp — LPG, incandescent
room_lamp — 1 — Room lamp — rear interior lamp
room_lamp — 4 — Room lamp — Rear interior lamp
room_lamp — 2 — Room lamp — Rear room lamp
room_lamp — 3 — Room lamp (center/rear)
room_lamp — 2 — Room lamp (centre/rear)
room_lamp — 2 — Room light
scuff_plate_illumination — 4 — Scuff plate illumination
shift_illumination — 6 — Shift illumination
shift_illumination — 2 — Shift lever illumination
shift_illumination — 2 — Shift light
side_marker — 2 — Front side marker
side_marker — 2 — Front side marker lamp
side_marker — 1 — Front side marker lights
side_marker — 1 — Rear side marker lights
side_marker — 17 — Side marker lamp
side_marker — 2 — Side marker lamp — Halogen headlamp
side_marker — 1 — Side marker lamp — LED headlamp
side_marker — 15 — Side marker lamp (bulb type)
side_turn_signal — 181 — Side turn signal
side_turn_signal — 4 — Side turn signal — door mirror mounted
side_turn_signal — 3 — Side turn signal — Door mirror mounted
side_turn_signal — 1 — Side turn signal — Door mirror-mounted
side_turn_signal — 4 — Side turn signal — fender mounted
side_turn_signal — 3 — Side turn signal — Fender mounted
side_turn_signal — 1 — Side turn signal — Fender-mounted
side_turn_signal — 2 — Side turn signal — Front & side turn signal / hazard
side_turn_signal — 2 — Side turn signal — Front & side turn signal and hazard
side_turn_signal — 1 — Side turn signal — Front/side turn signal/hazard
side_turn_signal — 4 — Side turn signal — Halogen headlamp
side_turn_signal — 1 — Side turn signal — Halogen headlamp equipped vehicle
side_turn_signal — 1 — Side turn signal — Halogen headlamp equipped vehicles
side_turn_signal — 3 — Side turn signal — Halogen headlamp-equipped vehicles
side_turn_signal — 1 — Side turn signal — Side turn signal and emergency flashing light
side_turn_signal — 1 — Side turn signal — Vehicles without LED headlamps
side_turn_signal — 1 — Side turn signal — with halogen headlamps
side_turn_signal — 2 — Side turn signal lights
side_turn_signal — 1 — Side turn signal/flasher
spot_lamp — 3 — Spot lamp
spot_lamp — 1 — Spot lamp — cars with the large dome lamp
spot_lamp — 1 — Spot lamp — with the large dome lamp
spot_lamp — 1 — Spotlight — cars with large dome lamp
spot_lamp — 1 — Spotlight — with large dome light
step_lamp — 3 — Center door step lamp — Diesel
step_lamp — 3 — Center door step lamp — LPG
step_lamp — 2 — Interior — Rear seat step lamp (right side)
step_lamp — 7 — Rear seat step lamp (right side)
step_lamp — 16 — Side step illumination
step_lamp — 17 — Slide door step lamp
step_lamp — 1 — Slide door step light
step_lamp — 1 — Step illumination
step_lamp — 6 — Step lamp
step_lamp — 2 — Step light
stop_lamp — 22 — Stop lamp
stop_lamp — 1 — Stop lamp — Without LED stop lamp
stop_tail — 2 — Stop lamp — Stop lamp/tail lamp
stop_tail — 2 — Stop lamp / tail lamp
stop_tail — 6 — Stop lamp & tail lamp
stop_tail — 7 — Stop lamp/tail lamp
stop_tail — 12 — Stop lamp/Tail lamp
stop_tail — 3 — Stop/tail lamp
stop_tail — 1 — Tail/Stop lamp
tail_lamp — 31 — Tail lamp
vanity_mirror_lamp — 2 — Interior — Vanity mirror lamp
vanity_mirror_lamp — 1 — Room lamp — Vanity light
vanity_mirror_lamp — 41 — Vanity lamp
vanity_mirror_lamp — 4 — Vanity light
vanity_mirror_lamp — 2 — Vanity lights — If equipped
vanity_mirror_lamp — 99 — Vanity mirror lamp
(unknown) — 7 — Exterior
(unknown) — 11 — Interior
(unknown) — 5 — LED illumination beam
(unknown) — 1 — Ornament illumination
(unknown) — 1 — Ornament light
(unknown) — 1 — Rear seat center armrest lamp
(unknown) — 1 — Rear seat center armrest light
(unknown) — 1 — Second seat
(unknown) — 1 — Third seat
```
