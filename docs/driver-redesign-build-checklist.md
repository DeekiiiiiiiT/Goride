# Roam Driver redesign (Cockpit) — build checklist

Every Stitch export folder → the code file(s) it changes → status. Code paths are under `apps/driver/src/`.
Exports: **P1** = `C:\Users\deeki\Downloads\stitch_roam_driver_cockpit part 1\stitch_roam_driver_cockpit`, **P2** = `C:\Users\deeki\Downloads\stitch_roam_driver_cockpit PART 2\stitch_roam_driver_cockpit`. Design system: `roam_driver_cockpit/DESIGN.md` (same in both).

Status words: **To build** → **Built** → **Checked** (side-by-side with Stitch + scenarios pass on the test copy).

## Part 2 check (18 Dec 2026)

- **Count:** 72 of 72 screen folders present (+ the design-system folder). Each has `code.html` + `screen.png`. Nothing missing → no Stitch prompt needed.
- **Rules:** no people, faces or hands; no car photos (My Vehicle uses an icon); no other company logos (Google Maps / Waze / Uber are plain words only); Cockpit look on every screen; little text. Jamaica places and J$ on all but the slips below.
- **Fix in code (no redraw):**
  1. Bare `$` (no J) on 4 screens: fuel needs-a-look (`$184.20`), start trip (`$184.50`), date filter (`$64.80` etc.), where-did-you-fuel (`$6,420`). Code always prints J$.
  2. San Francisco map / "742 Market St" / "450 Mission St" in blurred backgrounds of cancel-current-trip, cancel-this-ride, message-passenger. Code shows the real screen behind the sheet.
  3. Gauge arc cuts through the big amount (Earnings, all 3 Expenses gauges, Tolls to dispute) — same as part 1 Home. Code keeps the arc clear of the number.
  4. Text-only actions look like links (Cancel ride, Cancel this fill, View in Fleet Settlement, View in Roam trip earnings, Check if it's free, Fix what I paid, Somewhere else, Retake photo, Not now, Get help…). Owner rule: every action is a visible button → ghost button with border, red text for cancel.
  5. Work order cancelled uses a serif font → app font.
  6. Expenses filter has no "Maintenance" (All/Fuel/Tolls/Other) → add it. All is the default.
  7. Delete account has both "Go back" and "Keep my account" → keep one.
  8. Bottom-nav highlight: Expenses / Tolls to dispute screens light up Home → no tab lit for menu pages (they are not tabs).
  9. Blurred background fakes (Settings "Lumbar support / Seat climate", "48,291 km") are not built — the real page shows behind.
  10. En route / new request maps are dotted placeholders → real map component stays.

## Section 01 — Home, app frame and shared states (P1)

| # | Export folder | Code file(s) | Status |
|---:|---|---|---|
| 1 | `home_today_instrument_cluster` | `components/home/DriverMintHome.tsx`, `DriverHomeDashboard.tsx`, `rides/OnlineGaugeSlider.tsx`, `home/FleetStartTripLauncher.tsx` | Checked |
| 2 | `home_work_week_instrument_cluster` | `DriverHomeDashboard.tsx`, `home/DriverHomeEarningsHero.tsx` | Checked |
| 3 | `home_passenger_trips_unavailable` | `DriverHomeDashboard.tsx` non-pilot branch, `DriverMintHome.tsx` | Checked |
| 4 | `menu_command_rail` | `components/layout/DriverShell.tsx` drawer, `config/navigation.ts` | Checked |
| 5 | `home_shared_state_loading` | new shared state parts; used by `DriverShell.tsx`, `DriverExpenses.tsx`, `IndependentTripsPage.tsx` | Built — shared parts in components/cockpit/CockpitState.tsx; each page uses them in its own section |
| 6 | `expenses_shared_state_empty` | shared state parts | Built — shared parts in components/cockpit/CockpitState.tsx; each page uses them in its own section |
| 7 | `expenses_shared_state_couldn_t_load` | shared state parts | Built — shared parts in components/cockpit/CockpitState.tsx; each page uses them in its own section |
| 8 | `trips_shared_state_no_match` | shared state parts | Built — shared parts in components/cockpit/CockpitState.tsx; each page uses them in its own section |
| 9 | `location_access_cockpit_sensor_sheet` | `components/DriverBackgroundLocationDisclosure.tsx` | Checked |
| 10 | `home_announcement_light_rail` | `components/layout/AnnouncementBanner.tsx` | Checked |
## Section 02 — Trips, passenger rides and manual trips (P2)

| # | Export folder | Code file(s) | Status |
|---:|---|---|---|
| 11 | `trips_route_read_out` | `components/independent/IndependentTripsPage.tsx`, `components/trips/TripHistoryCard.tsx` | Checked |
| 12 | `trips_date_filter_range_dial` | `IndependentTripsPage.tsx` date filter | Checked |
| 13 | `trips_trip_details_fare_read_out_sheet` | `components/trips/TripDetailsSheet.tsx` | Checked |
| 14 | `new_ride_request_offer_hud` | `components/rides/DriverTripRequestOverlay.tsx`, `TripRequestOverlay.tsx` | Checked |
| 15 | `en_route_to_pickup_approach_hud` | `rides/DriverEnRouteOverlay.tsx`, `EnRoutePickupPanel.tsx` | Checked |
| 16 | `arrived_at_pickup_rendezvous_hud` | `rides/DriverArrivedPickupOverlay.tsx`, `ArrivedPickupPanel.tsx` | Checked |
| 17 | `enter_rider_s_pin_ignition_keypad_hud` | `rides/RiderPinEntry.tsx` | Checked |
| 18 | `dropping_off_passenger_drive_hud` | `rides/DriverOnTripOverlay.tsx`, `OnTripPanel.tsx` | Checked |
| 19 | `message_passenger_comms_panel` | `rides/DriverRideChatWrap.tsx`, `packages/ride-chat/src/RideChatSheet.tsx` | Checked |
| 20 | `cancel_this_ride_safe_stop_sheet` | `RideCancelSheet.tsx`, `EnRoutePickupPanel.tsx` cancel | Checked |
| 21 | `collect_cash_payment_hud` | `rides/DriverCashSettlementOverlay.tsx`, `CashSettlementScreen.tsx` | Checked |
| 22 | `cash_trip_complete_settlement_read_out` | `rides/DriverCashTripCompleteView.tsx` | Checked |
| 23 | `trip_complete_card_read_out` | `rides/DriverDigitalTripCompleteOverlay.tsx`, `DriverDigitalTripCompleteView.tsx` | Checked |
| 24 | `start_trip_manual_trip_sheet` | `home/FleetStartTripLauncher.tsx` | Checked |
| 25 | `manual_trip_in_progress_timing_hud` | `trips/TripTimer.tsx` | Checked |
| 26 | `enter_fare_received_fare_sheet` | `trips/TripFareDialog.tsx` | Checked |
| 27 | `cancel_current_trip_discard_confirm` | `trips/CancelTripDialog.tsx` | Checked |
| 28 | `discard_this_trip_fare_confirm` | `TripFareDialog.tsx` unsaved-close | Checked |

Section 02: 42 of 42 scenarios pass on the test copy (Trips list, search, date sheet, details, cash-waiting trip; every live-ride screen with a faked ride feed for the independent driver; manual trip start, stop, reload, cancel, fare, discard). New shared parts: `cockpit/CockpitSheet.tsx`, `cockpit/CockpitConfirm.tsx`, `rides/RideHud.tsx`, `rides/TripCompleteParts.tsx`, `trips/TripDateSheet.tsx`, `rides/rideServiceName.ts` (driver ride-type names: Standard / Comfort / XL, never another company's). Removed: `CashCollectionCard.tsx`, `TripActionPortal.tsx`, the drop-off More menu, the dead Safety and Call (no number) buttons.

## Section 03 — Earnings and Fleet Settlement (P2)

| # | Export folder | Code file(s) | Status |
|---:|---|---|---|
| 29 | `earnings_trip_computer` | `components/independent/IndependentEarningsPage.tsx` | Checked |
| 30 | `fleet_settlement_cash_balance_read_out` | `components/fleet/FleetSettlementPage.tsx`, `settlement/FleetCashSettlementTab.tsx` | Checked |
| 31 | `settlement_breakdown_balance_panel` | `FleetCashSettlementTab.tsx` breakdown | Checked |
| 32 | `fleet_settlement_weekly_earnings_trip_computer` | `settlement/FleetEarningsSettlementTab.tsx` | Checked |
| 33 | `earnings_week_breakdown_deduction_panel` | `FleetEarningsSettlementTab.tsx` detail | Checked |

Section 03: 27 of 27 scenarios pass on the test copy (Earnings for fleet and independent drivers with faked totals, Refresh, loading, failed read; Fleet Settlement with every week status faked from the test copy's own weeks — cash with you, fleet owes you, cleared, cash owed, moved, older open — both sheets, keyboard, loading, empty, failed read, real weeks in light mode, saved copy offline; wallet split row with a flag-on build). Saved-copy tests `e2e/driver-offline/l1-saved-copies.spec.ts`: 13 of 13 pass against this copy (Home checks pointed at the section 01 gauges). New shared part: `cockpit/weekRange.ts` ("Mon 14 – Sun 20 Dec 2026"). Removed: the top-bar Refresh on Earnings (it skipped the wallets; the page Refresh reads everything), the dotted cleared bar (the gauge shows it), bare-$ `plainAmount` helpers.

## Section 04 — Expenses (P2)

| # | Export folder | Code file(s) | Status |
|---:|---|---|---|
| 34 | `expenses_refuel_gauge_cluster` | `components/fleet/DriverExpenses.tsx` | Checked |
| 35 | `expenses_fuel_refuel_gauge` | `DriverExpenses.tsx`, `fuel-photo/FuelListBits.tsx` | Checked |
| 36 | `expenses_tolls_refuel_gauge` | `DriverExpenses.tsx` toll rows | Checked |
| 37 | `fuel_needs_a_look_sensor_retry_sheet` | `fuel-photo/FuelNeedsLookSheet.tsx` | Checked |
| 38 | `log_expense_quick_refuel_selector` | `DriverExpenses.tsx` category picker | Checked |
| 39 | `finish_your_fill_draft_read_out` | `fuel-photo/FuelPhotoFlow.tsx` resume | Checked |
| 40 | `fuel_odometer_capture` | `FuelPhotoFlow.tsx` odometer | Checked |
| 41 | `fuel_how_did_you_pay` | `FuelPhotoFlow.tsx` pay step | Checked |
| 42 | `fuel_gas_card_sheet` | `FuelPhotoFlow.tsx` Gas Card | Checked |
| 43 | `fuel_pump_or_receipt_photo` | `FuelPhotoFlow.tsx` pump/receipt | Checked |
| 44 | `where_did_you_fuel_station_sheet` | `FuelPhotoFlow.tsx` station question | Checked |
| 45 | `toll_scan_receipt` | `DriverExpenses.tsx` toll scan | Checked |
| 46 | `toll_review_details` | `DriverExpenses.tsx` toll review | Checked |
| 47 | `receipt_details_maintenance_or_other` | `DriverExpenses.tsx` entry details, `expenses/ReceiptUploader.tsx` | Checked |

Section 04: 39 of 39 scenarios pass on the test copy (list with real test-copy week: gauge, 4 category tiles, All/Fuel/Tolls/Maintenance/Other chips, first 5 rows + Show all, no tab lit, light mode; fuel flow: odometer, how you paid, Gas Card, pump, back arrows, resume draft, no-signal chip, save with no signal → Where did you fuel? sheet → held row; tolls: scan, review, Re-scan, Cancel, save with no signal; Maintenance receipt details; loading, failed read, needs-a-look sheet; iPad Air + desktop widths). Nothing was written to the test copy: saves ran with no signal in a throw-away browser. Owner tests updated to the new words (`e2e/driver-offline` flows, p0, p1-1-3, p1-6, l2, l6); the 4 read-only Expenses tests pass on this copy. Removed: the Log/View chooser sheet (`ManageExpensesSheet.tsx`; the list has its own Log expense button), the retention banner (`EvidenceRetentionNotice.tsx`; its words are the (i) on Receipt photo), "Details extracted" (it was shown before anything was read), helper lines under each pay choice. Fixed on the way: stations for "Where did you fuel?" load on any log screen (they only loaded through the chooser), a stale camera resume no longer reopens an old step from the menu, a needs-a-look row from the saved copy no longer crashes on its text date, reasons get their full stop. Independent drivers have no Expenses in their menu (unchanged rule). The older typed fuel form inside `DriverExpenses.tsx` (odometer scan, GPS lock, payment method, gas card / split details) is unreachable since photos-first is always on; left as is, worth deleting later.

## Section 05 — My Vehicle and hand-over (P2)

| # | Export folder | Code file(s) | Status |
|---:|---|---|---|
| 48 | `my_vehicle_vehicle_status_panel` | `components/independent/MyVehicle.tsx` | Checked |
| 49 | `vehicle_handover_odometer_sensor` | `components/fleet/WeeklyCheckInModal.tsx` CAPTURE | Checked |
| 50 | `vehicle_handover_check_the_reading` | `WeeklyCheckInModal.tsx` CONFIRM_AI | Checked |
| 51 | `vehicle_handover_manual_odometer_panel` | `WeeklyCheckInModal.tsx` MANUAL_ENTRY | Checked |

Section 05: 21 of 21 scenarios pass on the test copy (My Vehicle: title + Assigned chip, car panel, Colour / Odometer tiles, My car kit row, Report a car problem sheet, no hand-over row when none due, light mode; hand-over with "due" and the odometer reading faked, saved only with no signal: full-screen step 1, forced = no Back / Not now, Check the reading, Enter the odometer (Next off until a number, Back), Let my fleet read it, Kit check + Back, reload keeps the draft, Cancel this hand-over, no-signal photo, Finish → Saved on this phone / Waiting to send → My Vehicle row; phone light, iPad Air, desktop). Owner tests: 6 My Vehicle saved-copy tests pass; hand-over words updated in flows, p1-1-3, p1-7, l6 (those write the test copy, not run). The menu helper now taps only inside the menu (Home's car panel is also named "My Vehicle: …"). Added: Report a car problem on My Vehicle (same sheet as the car kit). Removed: the intro banner and "You don't need to type a number" (now the (i) on Kilometres), the second car name inside the kit step, the kit step's bottom Back (the arrow does it), the second Retake on Enter the odometer. Kept "Not now" on step 1 (Stitch says Cancel, but nothing is saved yet and it comes back). The kit list inside step 3 is section 06 (KitCheckPanel).

## Section 06 — Car kit, reports, service papers, work orders (P2)

| # | Export folder | Code file(s) | Status |
|---:|---|---|---|
| 52 | `my_car_kit_glovebox_panel` | `components/car-kit/CarKitPage.tsx`, `screens/Dk1MyCarKit.tsx`, `Dk1KitItemRows.tsx`, `service/CarServiceSection.tsx` | Checked |
| 53 | `my_reports_service_light_log` | `screens/Dk4MyReports.tsx`, `Dk4ReportsList.tsx` | Checked |
| 54 | `report_a_kit_problem_service_light_sheet` | `screens/Dk2ReportSheet.tsx` | Checked |
| 55 | `sent_shared_service_light_result` | `screens/Dk3ReportSent.tsx` + result branches | Checked |
| 56 | `update_your_report_service_light_sheet` | `screens/DkUpdateReportedItemSheet.tsx` | Checked |
| 57 | `report_a_car_problem_service_light_sheet` | `service/ReportProblemSheet.tsx` | Checked |
| 58 | `scan_service_papers_maintenance_log_scanner` | `service/ScanServicePapers.tsx` | Checked |
| 59 | `who_paid_the_shop_cost_split_panel` | `ScanServicePapers.tsx` WhoPaidScreen | Checked |
| 60 | `my_service_papers_maintenance_log` | `service/MyServicePapers.tsx` | Checked |
| 61 | `service_paper_details_maintenance_log_entry` | `MyServicePapers.tsx` PaperOpen | Checked |
| 62 | `work_order_your_work_order` | `service/DriverWorkOrderScreen.tsx` sent | Checked |
| 63 | `work_order_at_the_shop` | `DriverWorkOrderScreen.tsx` at_shop | Checked |
| 64 | `work_order_waiting_for_the_fleet` | `DriverWorkOrderScreen.tsx` quote_in | Checked |
| 65 | `work_order_approved` | `DriverWorkOrderScreen.tsx` approved | Checked |
| 66 | `work_order_final_bill_sent` | `DriverWorkOrderScreen.tsx` final_in | Checked |
| 67 | `work_order_service_done` | `DriverWorkOrderScreen.tsx` done | Checked |
| 68 | `work_order_cancelled` | `DriverWorkOrderScreen.tsx` cancelled | Checked |

**Section 06 (19 Dec):** My car kit gets a top bar (Back, title, My reports), a kit ring summary, Required / Also in this car cards with icons, and a Service coming up card (Next visit chips, Scan service papers, Report a car problem). My reports: All / Open / Resolved with counts, cards with a chip and View update. The kit report, update, and car problem screens are now Cockpit bottom sheets (chips, note, photo row, Close + send). Sent, Scan service papers, Who paid the shop?, My service papers, Service paper and the work order (all 7 states, 4-step bar) use Cockpit parts. Kit states (loading, no car, no kit list, couldn't send) rebuilt without the old dev state switcher. Removed: carKitItemUi.ts (unused), the hidden offline view in Sent, the duplicate Edit note / Resend buttons, the Report-something button that only reloaded. The dev-only hand-over capture screen (Dk5KitStep, ?capture=weekly-kit) is left as is. 34 of 34 scenarios pass; owner l4 kit tests 8 of 8 (tests that write the test copy not run).

## Section 07 — Profile, Fleet invites, Documents (P2)

| # | Export folder | Code file(s) | Status |
|---:|---|---|---|
| 69 | `profile_seat_memory` | `components/independent/IndependentProfilePage.tsx` | Checked |
| 70 | `profile_choose_roam_tag` | `IndependentProfilePage.tsx` Roam Tag form | Checked |
| 71 | `personal_information_seat_settings_sheet` | `IndependentProfilePage.tsx` personal sheet | Checked |
| 72 | `fleet_invites_access_panel` | `components/fleet/DriverFleetInvitesPage.tsx` | Checked |
| 73 | `leave_fleet_blocked` | `DriverFleetInvitesPage.tsx` blocker | Checked |
| 74 | `leave_fleet_name_confirmation` | `DriverFleetInvitesPage.tsx` name confirm | Checked |
| 75 | `documents_credential_panel` | `independent/IndependentProfileDocumentsPage.tsx`, `DriverProfileDocumentsList.tsx` | Checked |

**Section 07 (19 Dec):** Profile: big title, name card (initials, fleet name chip, rating + status chips), Roam Tag card (set: @tag + Copy; not set: Choose your Roam Tag box + Save, (i) for the rules), Fleet rows (Fleet invites with a gold "N waiting" chip, Documents, My Vehicle) and Account (Personal information). Personal information is a bottom sheet: details list with (i), Request change, Bank account fields, sticky Close + Save bank details. Fleet invites: in-a-fleet card (chip, fleet name, (i) for what the fleet sees, Leave fleet), Invites for you cards (Roam Tag invite chip, Accept invite / Decline). Leave fleet is a sheet: things still open (J$ amounts), Fleet access ends / Roam account stays, name box only when something is open, Keep me in this fleet + red Leave fleet, Try again when the check fails. Documents: one card per paper with a status chip (Valid / Renew soon / Needed, cloud icon offline). Removed: the Settings seat button drawn top right (Settings is in the menu), the ID line under the name (still in Personal information), the long fleet-access paragraph (now behind (i)), the per-row icon tiles on Profile. Scenarios: 25 of 25 pass (offline or faked answers, nothing written to the test copy); owner checks l3/l5/p1-6 for these screens 8 of 8.

## Section 08 — Tolls to dispute (P2)

| # | Export folder | Code file(s) | Status |
|---:|---|---|---|
| 76 | `tolls_to_dispute_recovery_read_out` | `components/tolls/TollDisputesPage.tsx` list | Checked |
| 77 | `dispute_this_toll_with_uber_recovery_console` | `TollDisputesPage.tsx` to_send | Checked |
| 78 | `did_you_send_it_in_uber_confirm_sheet` | `TollDisputesPage.tsx` confirm sheet | Checked |
| 79 | `toll_dispute_sent_read_out` | `TollDisputesPage.tsx` sent | Checked |

**Section 08 (19 Dec):** Tolls to dispute: arc gauge (J$ to recover, fills as tolls are sent), "N to send" + "J$ sent" chips, Ready to send cards (icon tile, plaza, plate, By date, J$ still owed, days chip — red at 2 days or fewer), (i) for the 9-day limit, Sent and waiting on Uber cards. One toll: toll card (Toll / Uber paid back / Still owed, days chip, By date, trip times), 3 numbered steps (Copy message, Open Uber app = green, Mark as sent), the who-pays note, Last day banner, Time is up box. Did you send it? is a bottom sheet (toll line, Message copied tick, Not yet / Yes, I sent it). Sent: big tick, Waiting on Uber chip with (i), card, Back to tolls. Home card restyled (gold edge, red days chip, Start). Removed: the step 2 and 3 helper paragraphs (step 2 help now behind (i)), the 9-day line under the summary (now (i)), "Marked as sent" box (the Sent hero says it). Scenarios: 18 of 18 pass (faked toll answers); owner l3 toll checks 3 of 3.

## Section 09 — Settings and account (P2)

| # | Export folder | Code file(s) | Status |
|---:|---|---|---|
| 80 | `settings_seat_controls` | `components/settings/DriverSettingsPage.tsx` | Checked |
| 81 | `navigation_drive_mode_sheet` | `settings/NavigationPreferenceSheet.tsx`, `NavigationPreferenceOptions.tsx` | Checked |
| 82 | `delete_your_account_system_reset_confirm` | `DriverSettingsPage.tsx`, `packages/ui/src/delete-account.tsx` | Checked |

**Section 09 (19 Dec):** Settings: big title, App → Navigation row (mint tile, current app), Account → Delete my account row (red tile, Needs signal offline), the unsent-items block restyled, Open Profile row. Navigation is a bottom sheet: (i), Google Maps / Waze tick rows, Done. Delete your account is one screen in the Driver look (new look="roam-driver" in the shared packages/ui DeleteAccountDialog; Fleet and Plug unchanged): warning circle, Can't be undone chip, Goes / Stays with your fleet boxes (Kept by law. You won't see them.), name · fleet card, Type DELETE box, Keep my account + red Delete my account with "Enter DELETE."; check-failed, owns-a-company and error states kept. Removed: the separate Continue → Confirm step (one screen now), the "Go back" button (same as Keep my account), the Settings seat button (Settings is in the menu), the "Set your Roam Tag…" line (now the Open Profile row). Scenarios: 15 of 15 pass (deletion check, delete and sign-out faked, so nothing reaches the test copy); owner p1-6 settings checks 2 of 2.

**Total: 82 screens · 82 built · 78 checked (section 01: 26 of 26, section 02: 42 of 42, section 03: 27 of 27, section 04: 39 of 39, section 05: 21 of 21, section 06: 34 of 34, section 07: 25 of 25, section 08: 18 of 18, section 09: 15 of 15 scenarios pass on the test copy, 19 Dec).**
