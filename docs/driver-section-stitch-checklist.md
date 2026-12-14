# Driver section — Stitch checklist

Web screens: docs/stitch/driver-section-fleet-web/<screen>/ (code.html + screen.png). Phone screens: docs/stitch/driver-section-fleet-phone/<screen>/. Look rules: each folder's roam_fleet/DESIGN.md.
A row is **Match** only with a screenshot of the live screen next to its screen.png. Status: Not started / Ported / Match / Gap (say what).

| # | Device | Stitch screen | Group | Code | Status |
|---|---|---|---|---|---|
| 1 | web | activity_failed_partly_failed_and_not_recorded | D | OverviewMetricsGrid, DistanceByPlatform, tabs/Overview,ServiceQuality,Activity, DriverDetailModals | Ported, not yet compared |
| 2 | web | activity_tab_desktop | D | OverviewMetricsGrid, DistanceByPlatform, tabs/Overview,ServiceQuality,Activity, DriverDetailModals | Match (compared with screen.png) |
| 3 | web | activity_tab_tablet | D | OverviewMetricsGrid, DistanceByPlatform, tabs/Overview,ServiceQuality,Activity, DriverDetailModals | Match (compared with screen.png, 14 Dec) |
| 4 | web | add_driver_step_1_check_the_details | B | AddDriver*.tsx, workforce/WorkforceInvitePanel.tsx, dashboard/DashboardAssignVehicleDialog.tsx | Ported, not yet compared |
| 5 | web | add_driver_step_1_upload_the_licence | B | AddDriver*.tsx, workforce/WorkforceInvitePanel.tsx, dashboard/DashboardAssignVehicleDialog.tsx | Match (compared with screen.png) |
| 6 | web | add_driver_step_2_details | B | AddDriver*.tsx, workforce/WorkforceInvitePanel.tsx, dashboard/DashboardAssignVehicleDialog.tsx | Ported, not yet compared |
| 7 | web | add_driver_step_3_proof_of_address_and_home | B | AddDriver*.tsx, workforce/WorkforceInvitePanel.tsx, dashboard/DashboardAssignVehicleDialog.tsx | Ported, not yet compared |
| 8 | web | add_note | C | DriverDetailHeader/Toolbar/DriverDetail.tsx, ui/PeriodWeekDropdown | Match (compared with screen.png) |
| 9 | web | assign_car | B | AddDriver*.tsx, workforce/WorkforceInvitePanel.tsx, dashboard/DashboardAssignVehicleDialog.tsx | Ported, not yet compared |
| 10 | web | cash_collected_detail_pop_up | D | OverviewMetricsGrid, DistanceByPlatform, tabs/Overview,ServiceQuality,Activity, DriverDetailModals | Match (compared with screen.png) |
| 11 | web | cash_detail_sheet | E | LogCashPaymentModal, CashWriteOffModal, RecordPayoutModal, CashWalletWeekDetail, Payout/SettlementPeriodDetail | Match (compared with screen.png) |
| 12 | web | cash_wallet_loading_failed_and_empty | F | FinancialSubTabs, Earnings/Expenses/Payout history, SettlementSummaryView, tabs/CashWallet,Profile, WeeklySettlementView | Ported — Gap: loading/failed not built (tab gets no flag); empty built |
| 13 | web | cash_wallet_payments_log_desktop | F | FinancialSubTabs, Earnings/Expenses/Payout history, SettlementSummaryView, tabs/CashWallet,Profile, WeeklySettlementView | Match (compared with screen.png) |
| 14 | web | cash_wallet_payments_log_tablet | F | FinancialSubTabs, Earnings/Expenses/Payout history, SettlementSummaryView, tabs/CashWallet,Profile, WeeklySettlementView | Match (compared with screen.png, 14 Dec) |
| 15 | web | cash_wallet_settlements_desktop | F | FinancialSubTabs, Earnings/Expenses/Payout history, SettlementSummaryView, tabs/CashWallet,Profile, WeeklySettlementView | Match (compared with screen.png) |
| 16 | web | cash_wallet_settlements_tablet | F | FinancialSubTabs, Earnings/Expenses/Payout history, SettlementSummaryView, tabs/CashWallet,Profile, WeeklySettlementView | Match (compared with screen.png, 14 Dec) |
| 17 | web | check_trips_and_money_match | D | OverviewMetricsGrid, DistanceByPlatform, tabs/Overview,ServiceQuality,Activity, DriverDetailModals | Match (compared with screen.png, 14 Dec) |
| 18 | web | document_preview | F | FinancialSubTabs, Earnings/Expenses/Payout history, SettlementSummaryView, tabs/CashWallet,Profile, WeeklySettlementView | Match (compared with screen.png, 14 Dec) |
| 19 | web | drivers_list_desktop_bulk_selected_set_inactive_confirm | A | list/DriversListView.tsx, DriversPage.tsx | Match (compared with screen.png, 14 Dec) |
| 20 | web | drivers_list_desktop_empty_fleet | A | list/DriversListView.tsx, DriversPage.tsx | Match (compared with screen.png, 14 Dec) |
| 21 | web | drivers_list_desktop_failed | A | list/DriversListView.tsx, DriversPage.tsx | Match (compared with screen.png, 14 Dec) |
| 22 | web | drivers_list_desktop_filtered_saved_views_open | A | list/DriversListView.tsx, DriversPage.tsx | Match (compared with screen.png, 14 Dec) |
| 23 | web | drivers_list_desktop_loaded | A | list/DriversListView.tsx, DriversPage.tsx | Match (compared with screen.png) |
| 24 | web | drivers_list_desktop_loading | A | list/DriversListView.tsx, DriversPage.tsx | Match (compared with screen.png, 14 Dec) |
| 25 | web | drivers_list_desktop_no_match | A | list/DriversListView.tsx, DriversPage.tsx | Match (compared with screen.png, 14 Dec) |
| 26 | web | drivers_list_desktop_save_view_dialog | A | list/DriversListView.tsx, DriversPage.tsx | Match (compared with screen.png, 14 Dec) |
| 27 | web | drivers_list_tablet_loaded | A | list/DriversListView.tsx, DriversPage.tsx | Match (compared with screen.png, 14 Dec) |
| 28 | web | driver_header_inactive_and_licence_expired_variants | C | DriverDetailHeader/Toolbar/DriverDetail.tsx, ui/PeriodWeekDropdown | Ported, not yet compared |
| 29 | web | driver_not_found_desktop | C | DriverDetailHeader/Toolbar/DriverDetail.tsx, ui/PeriodWeekDropdown | Match (compared with screen.png, 14 Dec) |
| 30 | web | driver_page_header_and_toolbar_desktop | C | DriverDetailHeader/Toolbar/DriverDetail.tsx, ui/PeriodWeekDropdown | Match (compared with screen.png) |
| 31 | web | driver_page_header_toolbar_and_overview_tablet | C | DriverDetailHeader/Toolbar/DriverDetail.tsx, ui/PeriodWeekDropdown | Match (compared with screen.png, 14 Dec) |
| 32 | web | driver_page_the_actions_menu_open | C | DriverDetailHeader/Toolbar/DriverDetail.tsx, ui/PeriodWeekDropdown | Match (compared with screen.png) |
| 33 | web | financials_earnings | F | FinancialSubTabs, Earnings/Expenses/Payout history, SettlementSummaryView, tabs/CashWallet,Profile, WeeklySettlementView | Match (compared with screen.png) |
| 34 | web | financials_expenses | F | FinancialSubTabs, Earnings/Expenses/Payout history, SettlementSummaryView, tabs/CashWallet,Profile, WeeklySettlementView | Match (compared with screen.png) |
| 35 | web | financials_loading_failed_and_empty | F | FinancialSubTabs, Earnings/Expenses/Payout history, SettlementSummaryView, tabs/CashWallet,Profile, WeeklySettlementView | Ported, not yet compared |
| 36 | web | financials_payout | F | FinancialSubTabs, Earnings/Expenses/Payout history, SettlementSummaryView, tabs/CashWallet,Profile, WeeklySettlementView | Match (compared with screen.png) |
| 37 | web | financials_reconciliation | F | FinancialSubTabs, Earnings/Expenses/Payout history, SettlementSummaryView, tabs/CashWallet,Profile, WeeklySettlementView | Match (compared with screen.png) |
| 38 | web | financials_settlement | F | FinancialSubTabs, Earnings/Expenses/Payout history, SettlementSummaryView, tabs/CashWallet,Profile, WeeklySettlementView | Match (compared with screen.png) |
| 39 | web | financials_settlement_tablet | F | FinancialSubTabs, Earnings/Expenses/Payout history, SettlementSummaryView, tabs/CashWallet,Profile, WeeklySettlementView | Ported, not yet compared |
| 40 | web | how_this_is_worked_out_panel | E | LogCashPaymentModal, CashWriteOffModal, RecordPayoutModal, CashWalletWeekDetail, Payout/SettlementPeriodDetail | Match (compared with screen.png, 14 Dec) |
| 41 | web | invite_driver_empty_bad_email_and_code_made | B | AddDriver*.tsx, workforce/WorkforceInvitePanel.tsx, dashboard/DashboardAssignVehicleDialog.tsx | Match (compared with screen.png) |
| 42 | web | log_cash_desktop | E | LogCashPaymentModal, CashWriteOffModal, RecordPayoutModal, CashWalletWeekDetail, Payout/SettlementPeriodDetail | Match (compared with screen.png) |
| 43 | web | overview_loading_failed_and_empty | D | OverviewMetricsGrid, DistanceByPlatform, tabs/Overview,ServiceQuality,Activity, DriverDetailModals | Ported — Gap: no "couldn't load" state (tab is never told a load failed) |
| 44 | web | overview_tab_desktop | D | OverviewMetricsGrid, DistanceByPlatform, tabs/Overview,ServiceQuality,Activity, DriverDetailModals | Match (compared with screen.png) |
| 45 | web | payout_detail_sheet | E | LogCashPaymentModal, CashWriteOffModal, RecordPayoutModal, CashWalletWeekDetail, Payout/SettlementPeriodDetail | Match (compared with screen.png, 14 Dec) |
| 46 | web | pay_driver_step_1 | E | LogCashPaymentModal, CashWriteOffModal, RecordPayoutModal, CashWalletWeekDetail, Payout/SettlementPeriodDetail | Gap: matches Stitch in code; not seen on screen (no week with money owed to open it) |
| 47 | web | pay_driver_step_2_the_final_check | E | LogCashPaymentModal, CashWriteOffModal, RecordPayoutModal, CashWalletWeekDetail, Payout/SettlementPeriodDetail | Ported, not yet compared |
| 48 | web | pending_invites_with_invites_and_empty | B | AddDriver*.tsx, workforce/WorkforceInvitePanel.tsx, dashboard/DashboardAssignVehicleDialog.tsx | Match (compared with screen.png) |
| 49 | web | period_earnings_breakdown_pop_up | D | OverviewMetricsGrid, DistanceByPlatform, tabs/Overview,ServiceQuality,Activity, DriverDetailModals | Match (compared with screen.png) |
| 50 | web | profile_tab_documents | F | FinancialSubTabs, Earnings/Expenses/Payout history, SettlementSummaryView, tabs/CashWallet,Profile, WeeklySettlementView | Match (compared with screen.png) |
| 51 | web | profile_tab_documents_tablet | F | FinancialSubTabs, Earnings/Expenses/Payout history, SettlementSummaryView, tabs/CashWallet,Profile, WeeklySettlementView | Match (compared with screen.png, 14 Dec) |
| 52 | web | profile_tab_notes | F | FinancialSubTabs, Earnings/Expenses/Payout history, SettlementSummaryView, tabs/CashWallet,Profile, WeeklySettlementView | Match (compared with screen.png) |
| 53 | web | profile_tab_personal_information | F | FinancialSubTabs, Earnings/Expenses/Payout history, SettlementSummaryView, tabs/CashWallet,Profile, WeeklySettlementView | Match (compared with screen.png) |
| 54 | web | remove_from_fleet | A | list/DriversListView.tsx, DriversPage.tsx | Match (compared with screen.png, 14 Dec) |
| 55 | web | service_quality_tab_desktop | D | OverviewMetricsGrid, DistanceByPlatform, tabs/Overview,ServiceQuality,Activity, DriverDetailModals | Match (compared with screen.png) |
| 56 | web | service_quality_tab_tablet | D | OverviewMetricsGrid, DistanceByPlatform, tabs/Overview,ServiceQuality,Activity, DriverDetailModals | Match (compared with screen.png, 14 Dec) |
| 57 | web | settlement_detail_sheet | E | LogCashPaymentModal, CashWriteOffModal, RecordPayoutModal, CashWalletWeekDetail, Payout/SettlementPeriodDetail | Match (compared with screen.png, 14 Dec) |
| 58 | web | settlement_week_picker_desktop | C | DriverDetailHeader/Toolbar/DriverDetail.tsx, ui/PeriodWeekDropdown | Match (compared with screen.png) |
| 59 | web | shared_states_reference_sheet | ref | reference only (states every group follows) | Reference only |
| 60 | web | undo_and_delete_confirms | D | OverviewMetricsGrid, DistanceByPlatform, tabs/Overview,ServiceQuality,Activity, DriverDetailModals | Ported, not yet compared |
| 61 | web | update_licence_pop_up | C | DriverDetailHeader/Toolbar/DriverDetail.tsx, ui/PeriodWeekDropdown | Match (compared with screen.png, 14 Dec) |
| 62 | web | write_off_cash | E | LogCashPaymentModal, CashWriteOffModal, RecordPayoutModal, CashWalletWeekDetail, Payout/SettlementPeriodDetail | Match (compared with screen.png) |
| 63 | phone | activity_failed_partly_failed_and_not_recorded_phone | D | OverviewMetricsGrid, DistanceByPlatform, tabs/Overview,ServiceQuality,Activity, DriverDetailModals | Ported, not yet compared |
| 64 | phone | activity_tab_phone | D | OverviewMetricsGrid, DistanceByPlatform, tabs/Overview,ServiceQuality,Activity, DriverDetailModals | Match (compared with screen.png, 14 Dec) |
| 65 | phone | add_driver_phone_steps_1_to_3 | B | AddDriver*.tsx, workforce/WorkforceInvitePanel.tsx, dashboard/DashboardAssignVehicleDialog.tsx | Ported, not yet compared |
| 66 | phone | add_note_phone | C | DriverDetailHeader/Toolbar/DriverDetail.tsx, ui/PeriodWeekDropdown | Match (compared with screen.png, 14 Dec) |
| 67 | phone | assign_car_phone | B | AddDriver*.tsx, workforce/WorkforceInvitePanel.tsx, dashboard/DashboardAssignVehicleDialog.tsx | Ported, not yet compared |
| 68 | phone | cash_collected_detail_pop_up_phone | D | OverviewMetricsGrid, DistanceByPlatform, tabs/Overview,ServiceQuality,Activity, DriverDetailModals | Ported, not yet compared |
| 69 | phone | cash_detail_sheet_phone | E | LogCashPaymentModal, CashWriteOffModal, RecordPayoutModal, CashWalletWeekDetail, Payout/SettlementPeriodDetail | Ported, not yet compared |
| 70 | phone | cash_wallet_loading_failed_and_empty_phone | F | FinancialSubTabs, Earnings/Expenses/Payout history, SettlementSummaryView, tabs/CashWallet,Profile, WeeklySettlementView | Ported — Gap: loading/failed not built (tab gets no flag); empty built |
| 71 | phone | cash_wallet_payments_log_phone | F | FinancialSubTabs, Earnings/Expenses/Payout history, SettlementSummaryView, tabs/CashWallet,Profile, WeeklySettlementView | Match (compared with screen.png, 14 Dec) |
| 72 | phone | cash_wallet_phone_settlements | F | FinancialSubTabs, Earnings/Expenses/Payout history, SettlementSummaryView, tabs/CashWallet,Profile, WeeklySettlementView | Ported, not yet compared |
| 73 | phone | check_trips_and_money_match_phone | D | OverviewMetricsGrid, DistanceByPlatform, tabs/Overview,ServiceQuality,Activity, DriverDetailModals | Match (compared with screen.png, 14 Dec) |
| 74 | phone | document_preview_phone | F | FinancialSubTabs, Earnings/Expenses/Payout history, SettlementSummaryView, tabs/CashWallet,Profile, WeeklySettlementView | Ported, not yet compared |
| 75 | phone | drivers_list_bulk_selected_with_the_set_inactive_confirm_on_top_phone | A | list/DriversListView.tsx, DriversPage.tsx | Ported, not yet compared |
| 76 | phone | drivers_list_failed_phone | A | list/DriversListView.tsx, DriversPage.tsx | Ported, not yet compared |
| 77 | phone | drivers_list_filtered_with_the_saved_views_menu_open_phone | A | list/DriversListView.tsx, DriversPage.tsx | Ported, not yet compared |
| 78 | phone | drivers_list_loading_phone | A | list/DriversListView.tsx, DriversPage.tsx | Ported, not yet compared |
| 79 | phone | drivers_list_phone_empty_fleet_and_no_match | A | list/DriversListView.tsx, DriversPage.tsx | Ported, not yet compared |
| 80 | phone | drivers_list_phone_loaded | A | list/DriversListView.tsx, DriversPage.tsx | Match (compared with screen.png) |
| 81 | phone | drivers_list_phone_row_menu_open | A | list/DriversListView.tsx, DriversPage.tsx | Match (compared with screen.png, 14 Dec) |
| 82 | phone | drivers_list_save_view_dialog_phone | A | list/DriversListView.tsx, DriversPage.tsx | Ported, not yet compared |
| 83 | phone | driver_header_inactive_and_licence_expired_variants_phone | C | DriverDetailHeader/Toolbar/DriverDetail.tsx, ui/PeriodWeekDropdown | Ported, not yet compared |
| 84 | phone | driver_not_found_phone | C | DriverDetailHeader/Toolbar/DriverDetail.tsx, ui/PeriodWeekDropdown | Ported, not yet compared |
| 85 | phone | driver_page_header_and_toolbar_phone | C | DriverDetailHeader/Toolbar/DriverDetail.tsx, ui/PeriodWeekDropdown | Match (compared with screen.png) |
| 86 | phone | driver_page_the_actions_menu_open_phone | C | DriverDetailHeader/Toolbar/DriverDetail.tsx, ui/PeriodWeekDropdown | Match (compared with screen.png, 14 Dec) |
| 87 | phone | financials_earnings_phone | F | FinancialSubTabs, Earnings/Expenses/Payout history, SettlementSummaryView, tabs/CashWallet,Profile, WeeklySettlementView | Match (compared with screen.png) |
| 88 | phone | financials_expenses_phone | F | FinancialSubTabs, Earnings/Expenses/Payout history, SettlementSummaryView, tabs/CashWallet,Profile, WeeklySettlementView | Match (compared with screen.png, 14 Dec) |
| 89 | phone | financials_loading_failed_and_empty_phone | F | FinancialSubTabs, Earnings/Expenses/Payout history, SettlementSummaryView, tabs/CashWallet,Profile, WeeklySettlementView | Ported, not yet compared |
| 90 | phone | financials_payout_phone | F | FinancialSubTabs, Earnings/Expenses/Payout history, SettlementSummaryView, tabs/CashWallet,Profile, WeeklySettlementView | Match (compared with screen.png, 14 Dec) |
| 91 | phone | financials_reconciliation_phone | F | FinancialSubTabs, Earnings/Expenses/Payout history, SettlementSummaryView, tabs/CashWallet,Profile, WeeklySettlementView | Match (compared with screen.png, 14 Dec) |
| 92 | phone | financials_settlement_phone | F | FinancialSubTabs, Earnings/Expenses/Payout history, SettlementSummaryView, tabs/CashWallet,Profile, WeeklySettlementView | Match (compared with screen.png, 14 Dec) |
| 93 | phone | how_is_this_worked_out_panel_phone | E | LogCashPaymentModal, CashWriteOffModal, RecordPayoutModal, CashWalletWeekDetail, Payout/SettlementPeriodDetail | Ported, not yet compared |
| 94 | phone | invite_driver_phone | B | AddDriver*.tsx, workforce/WorkforceInvitePanel.tsx, dashboard/DashboardAssignVehicleDialog.tsx | Ported, not yet compared |
| 95 | phone | log_cash_phone | E | LogCashPaymentModal, CashWriteOffModal, RecordPayoutModal, CashWalletWeekDetail, Payout/SettlementPeriodDetail | Match (compared with screen.png, 14 Dec) |
| 96 | phone | overview_loading_failed_and_empty_phone | D | OverviewMetricsGrid, DistanceByPlatform, tabs/Overview,ServiceQuality,Activity, DriverDetailModals | Ported — Gap: no "couldn't load" state (tab is never told a load failed) |
| 97 | phone | overview_tab_phone | D | OverviewMetricsGrid, DistanceByPlatform, tabs/Overview,ServiceQuality,Activity, DriverDetailModals | Match (compared with screen.png, 14 Dec) |
| 98 | phone | payout_detail_sheet_phone | E | LogCashPaymentModal, CashWriteOffModal, RecordPayoutModal, CashWalletWeekDetail, Payout/SettlementPeriodDetail | Ported, not yet compared |
| 99 | phone | pay_driver_step_1_phone | E | LogCashPaymentModal, CashWriteOffModal, RecordPayoutModal, CashWalletWeekDetail, Payout/SettlementPeriodDetail | Ported, not yet compared |
| 100 | phone | pay_driver_step_2_the_final_check_phone | E | LogCashPaymentModal, CashWriteOffModal, RecordPayoutModal, CashWalletWeekDetail, Payout/SettlementPeriodDetail | Ported, not yet compared |
| 101 | phone | pending_invites_phone | B | AddDriver*.tsx, workforce/WorkforceInvitePanel.tsx, dashboard/DashboardAssignVehicleDialog.tsx | Ported, not yet compared |
| 102 | phone | period_earnings_breakdown_pop_up_phone | D | OverviewMetricsGrid, DistanceByPlatform, tabs/Overview,ServiceQuality,Activity, DriverDetailModals | Ported, not yet compared |
| 103 | phone | profile_tab_phone_all_three_sub_tabs | F | FinancialSubTabs, Earnings/Expenses/Payout history, SettlementSummaryView, tabs/CashWallet,Profile, WeeklySettlementView | Match (compared with screen.png, 14 Dec) |
| 104 | phone | remove_from_fleet_phone | A | list/DriversListView.tsx, DriversPage.tsx | Ported, not yet compared |
| 105 | phone | service_quality_tab_phone | D | OverviewMetricsGrid, DistanceByPlatform, tabs/Overview,ServiceQuality,Activity, DriverDetailModals | Match (compared with screen.png, 14 Dec) |
| 106 | phone | settlement_detail_sheet_phone | E | LogCashPaymentModal, CashWriteOffModal, RecordPayoutModal, CashWalletWeekDetail, Payout/SettlementPeriodDetail | Ported, not yet compared |
| 107 | phone | settlement_week_picker_phone | C | DriverDetailHeader/Toolbar/DriverDetail.tsx, ui/PeriodWeekDropdown | Ported, not yet compared |
| 108 | phone | shared_states_reference_sheet_phone | ref | reference only (states every group follows) | Reference only |
| 109 | phone | undo_and_delete_confirms_phone | D | OverviewMetricsGrid, DistanceByPlatform, tabs/Overview,ServiceQuality,Activity, DriverDetailModals | Ported, not yet compared |
| 110 | phone | update_licence_pop_up_phone | C | DriverDetailHeader/Toolbar/DriverDetail.tsx, ui/PeriodWeekDropdown | Match (compared with screen.png, 14 Dec) |
| 111 | phone | write_off_cash_phone | E | LogCashPaymentModal, CashWriteOffModal, RecordPayoutModal, CashWalletWeekDetail, Payout/SettlementPeriodDetail | Ported, not yet compared |

Total: 111 screens. Compared side by side and matching: 29. The rest are ported from their Stitch file but not yet compared.
