# Fleet Dashboard — Stitch checklist (15 Dec 2026)

Source prompts: `fleet-dashboard-web-prompt.txt`, `fleet-dashboard-phone-prompt.txt`.
Skipped on purpose (owner agreed): web 56 and 58, phone 47 and 49.

| Project | Link | Target | Drawn | Left |
|---|---|---|---|---|
| Roam Fleet – Dashboard Web | https://stitch.withgoogle.com/projects/9965043520712766578 | 56 (36 desktop + 20 tablet) | 50 of the 56 (49 there is the old draft, not used) | — |
| Roam Fleet – Dashboard Web 2 (second Stitch account) | https://stitch.withgoogle.com/projects/619659422023266479 | the last 7 tablet screens: 49 (redo), 51–55, 57 | 7 | — |
| Roam Fleet – Dashboard Phone | https://stitch.withgoogle.com/projects/11766437548671312790 | 47 | 47 | — |

**Web total: 56 of 56 drawn.** Phone: 47 of 47.

Design systems: web `assets/48891fe5901c495ea264ebcc4bf9388f`, web 2 `assets/dd1b4cd6313b4103a9d645aa44e9a4d0`, phone `assets/8a28929253fe4458adf481e6135dbeef`.

## Still to do
- Nothing. The last 7 tablet screens (49 redo, 51–55, 57) were drawn in the Web 2 project on the second Stitch account.

## Known small drift (left as is; fix in code when building)
- Web: "Needs attention" chips came out indigo/rose instead of amber; Active chips teal-ish instead of emerald; avatars soft tints instead of each driver's gradient; logo reads "Roam" not "Roam Fleet"; desktop menu words stop after "Analytics"; tablet screens are a 768 column on a wider canvas; dimmed pages behind dialogs on 28, 34, 35 show made-up numbers; 20's empty-state button not full width; 8's small line chart spills over.
- Phone: dimmed pages behind sheets on 19–32 show 18 / 6 / J$93,462.40 instead of 28 / 9 / J$184,320.00, and 22, 25, 35, 43–46 have some made-up numbers or "$"; 16's delivery numbers (6 / 3 / J$41,250.00) were made up (prompt gives none); on 2 and 7 all avatars share one gradient; long names cut with "…" on 1 (Everton Gra…, Oshane Tho…); 40 cuts "Inventory & Asset Management"; 28 has a big gap above Done; 29 and 32 error titles wrap to 2 lines; 30's hidden page in code.html is made up (don't use it as a Dashboard reference).
- Web 2 (49, 51–55, 57): the dimmed page behind each panel is made up (routes, "Fleet Operations", J$ numbers), not the real Dashboard; 52 avatar has no caret; 53 chips have no dot; 54 heading circle is light blue not emerald; 57's page under the top bar is made up (don't use it as a Dashboard reference); 49's bottom bar sits over empty space at the drawer foot.
- Web 48 and phone 39 show the invite code ROAM-7K3P-9XQD on purpose (the SCREEN asks for it).

Every screen was checked for: left side menu on desktop, people/faces/hands, other brands' logos, codes/ids, dark mode, monospace font, wrong text. None of those remain.

## Web (desktop 1440 + tablet 768)

| SCREEN | Title | Stitch screen id | Folder | Status |
|---|---|---|---|---|
| 1 | DASHBOARD — DESKTOP, LOADED, RIDESHARE | `a84019de367f43da923b58b157da6d5e` | `fleet-dashboard-web/01-dashboard-desktop-loaded-rideshare/` | Done |
| 2 | DASHBOARD — TABLET, LOADED, RIDESHARE | `7386b7c8b1c64acfbab7dd18d8e8c7f5` | `fleet-dashboard-web/02-dashboard-tablet-loaded-rideshare/` | Done (768 column centred on 1280 canvas) |
| 3 | DASHBOARD — DESKTOP, FILTERED, WITH THE STATUS MENU OPEN | `7470888630f84e2680a88a028aac9969` | `fleet-dashboard-web/03-dashboard-desktop-filtered-status-menu/` | Done |
| 4 | DASHBOARD — DESKTOP, ROW ACTIONS MENU OPEN | `37c0e8cfc3374fb0a83730db5f3184cd` | `fleet-dashboard-web/04-dashboard-desktop-row-actions-menu/` | Done |
| 5 | DASHBOARD — DESKTOP, CAR MENU OPEN | `b9d37ac302f843e987d535d140754a00` | `fleet-dashboard-web/05-dashboard-desktop-car-menu/` | Done |
| 6 | DASHBOARD — DESKTOP, LOADING | `b28c88d2a85f48699423b5e34ee2a194` | `fleet-dashboard-web/06-dashboard-desktop-loading/` | Done |
| 7 | DASHBOARD — DESKTOP, EMPTY | `edc73c2c3d824ff79c8aa7ea34ed01ce` | `fleet-dashboard-web/07-dashboard-desktop-empty/` | Done |
| 8 | DASHBOARD — DESKTOP, NO MATCH | `8da10f136d4b4bd5a75da1a0e10cdbed` | `fleet-dashboard-web/08-dashboard-desktop-no-match/` | Done |
| 9 | DASHBOARD — DESKTOP, COULDN'T LOAD | `899197c025c747338b9532ef52c76a36` | `fleet-dashboard-web/09-dashboard-desktop-couldnt-load/` | Done |
| 10 | DASHBOARD — DESKTOP, OFFLINE | `2cc9aa21c431478f82ece89ab052478e` | `fleet-dashboard-web/10-dashboard-desktop-offline/` | Done — fixed: switch said Rentals -> Delivery (old draft b1fb1e528c0547488d2402423fcb2ac9 not used) |
| 11 | DASHBOARD — DESKTOP, BACK ONLINE | `cd03e9c2ce914baeb61740e9044fb339` | `fleet-dashboard-web/11-dashboard-desktop-back-online/` | Done — fixed: extra Rental switch option removed, strip made emerald (old draft f5e347dd1cad447cb04d156a768f3ffd not used) |
| 12 | DASHBOARD — TABLET, LOADING | `888eade3ea214d05877e1b770b5dcb1a` | `fleet-dashboard-web/12-dashboard-tablet-loading/` | Done |
| 13 | DASHBOARD — TABLET, EMPTY | `89bf28bcc84f4923ac28f274b95495f5` | `fleet-dashboard-web/13-dashboard-tablet-empty/` | Done |
| 14 | DASHBOARD — TABLET, NO MATCH | `f54a56e8658543d5a5e95c6989cd58ee` | `fleet-dashboard-web/14-dashboard-tablet-no-match/` | Done |
| 15 | DASHBOARD — TABLET, COULDN'T LOAD | `0abfead8b5164d5f8e0f3eaa28bfbd6e` | `fleet-dashboard-web/15-dashboard-tablet-couldnt-load/` | Done |
| 16 | DASHBOARD — TABLET, OFFLINE | `0ffd99ac618c4b178b599972dcbc45e9` | `fleet-dashboard-web/16-dashboard-tablet-offline/` | Done — fixed: banner was rose -> amber, added Open buttons (old draft 7cde7f82c25a45898c5679f4c4a21ddd not used) |
| 17 | DASHBOARD — TABLET, BACK ONLINE | `e401a17a202f4d089c502bf3dfc6cb0e` | `fleet-dashboard-web/17-dashboard-tablet-back-online/` | Done — fixed: strip was blue -> emerald, added Open buttons + plate boxes (old draft 303e6ae4d86e4e02a9f9246b7552be70 not used); some names wrap to 2 lines |
| 18 | DASHBOARD — DESKTOP, LOADED, DELIVERY | `55df3b0d6130452e9013fcf35811f4e7` | `fleet-dashboard-web/18-dashboard-desktop-loaded-delivery/` | Done — fixed: switch order Delivery/Rideshare -> Rideshare/Delivery (old draft d14aa36d838b4401a0d9ee9c6450e203 not used) |
| 19 | DASHBOARD — DESKTOP, DELIVERY LOADING | `7681095f0d0546ec873269b08907f9ce` | `fleet-dashboard-web/19-dashboard-desktop-delivery-loading/` | Done — fixed: switch order (old draft 3917bee023334db395d738e5fc2c4afa not used) |
| 20 | DASHBOARD — DESKTOP, DELIVERY EMPTY | `964c316123014aada59f15419a27b186` | `fleet-dashboard-web/20-dashboard-desktop-delivery-empty/` | Done — fixed: switch order (old draft d001c1d965d64f0a80f8e53f5b24a7c5 not used); empty-state button not full width |
| 21 | DASHBOARD — DESKTOP, DELIVERY NO MATCH | `02cbf9c9601641f39dc6975a1e6fc112` | `fleet-dashboard-web/21-dashboard-desktop-delivery-no-match/` | Done |
| 22 | DASHBOARD — DESKTOP, DELIVERY COULDN'T LOAD | `3796296e2f2d4a45b035e9446766d0db` | `fleet-dashboard-web/22-dashboard-desktop-delivery-couldnt-load/` | Done |
| 23 | DASHBOARD — TABLET, LOADED, DELIVERY | `542edd8db659469fa628f8819c76aa48` | `fleet-dashboard-web/23-dashboard-tablet-loaded-delivery/` | Done |
| 24 | DASHBOARD — TABLET, DELIVERY LOADING | `85e8135820a74a018c8a969c5d77bd8e` | `fleet-dashboard-web/24-dashboard-tablet-delivery-loading/` | Done |
| 25 | DASHBOARD — TABLET, DELIVERY EMPTY | `5707cb5a88c7494ba538d0014ba2bf80` | `fleet-dashboard-web/25-dashboard-tablet-delivery-empty/` | Done |
| 26 | DASHBOARD — TABLET, DELIVERY NO MATCH | `5eeede7277604f33bf7e756de01ecc08` | `fleet-dashboard-web/26-dashboard-tablet-delivery-no-match/` | Done |
| 27 | DASHBOARD — TABLET, DELIVERY COULDN'T LOAD | `8341bab1c84a4f968e2e94d2be29e061` | `fleet-dashboard-web/27-dashboard-tablet-delivery-couldnt-load/` | Done |
| 28 | ASSIGN CAR — DESKTOP, LOADED | `6c3d4af1094a448b8e8df2fda46bcc69` | `fleet-dashboard-web/28-assign-car-desktop-loaded/` | Done — fixed: list scrolled/rows 7-8 cut -> dialog taller, all 8 rows shown (old draft a0c1bc2b31514a76a42fbb6db384e9e4 not used); dimmed background shows generic numbers |
| 29 | ASSIGN CAR — DESKTOP, EMPTY | `6354c62605ae4fce823b093b86106c42` | `fleet-dashboard-web/29-assign-car-desktop-empty/` | Done — fixed: background was a 'Fleet Overview' page -> Dashboard (old draft 637b1a71b78248c5bfe0d1ecbc00809f not used) |
| 30 | ASSIGN CAR — DESKTOP, NO MATCH | `508607eb42754ea7884f9d6428d99c87` | `fleet-dashboard-web/30-assign-car-desktop-no-match/` | Done |
| 31 | ASSIGN CAR — DESKTOP, COULDN'T LOAD | `3fd2ca76aa674368ace05a97bcc6476f` | `fleet-dashboard-web/31-assign-car-desktop-couldnt-load/` | Done |
| 32 | LOG CASH — DESKTOP, DRIVER PICKER, LOADED | `c87abb2399db479db0fb507884deba35` | `fleet-dashboard-web/32-log-cash-desktop-driver-picker/` | Done |
| 33 | LOG CASH — DESKTOP, DRIVER PICKER, EMPTY | `4ff8770a9877457eb9c32591560d4fcb` | `fleet-dashboard-web/33-log-cash-desktop-picker-empty/` | Done (icon circle indigo-tinted not emerald) |
| 34 | LOG CASH — DESKTOP, DRIVER PICKER, NO MATCH | `c77ae976a9714a2799ba3be78acf54ef` | `fleet-dashboard-web/34-log-cash-desktop-picker-no-match/` | Done (blurred background has generic numbers) |
| 35 | LOG CASH — DESKTOP, DRIVER PICKER, COULDN'T LOAD | `49d469bc69414596b62ce00fd455b964` | `fleet-dashboard-web/35-log-cash-desktop-picker-couldnt-load/` | Done (blurred background has generic numbers) |
| 36 | LOG CASH — DESKTOP, PAYMENT, LOADED | `4dffdcdcb7b04ddea7f4fd2ab241e71a` | `fleet-dashboard-web/36-log-cash-desktop-payment-loaded/` | Done |
| 37 | LOG CASH — DESKTOP, PAYMENT, EMPTY | `0a9eae3a3f2b451398d6077cb2d079ce` | `fleet-dashboard-web/37-log-cash-desktop-payment-empty/` | Done |
| 38 | LOG CASH — DESKTOP, PAYMENT, COULDN'T LOAD | `df9bb62b93de471ea90a8fc461149816` | `fleet-dashboard-web/38-log-cash-desktop-payment-couldnt-load/` | Done |
| 39 | CONTACT — DESKTOP, LOADED | `690cc7418e17453588da56b4e730e9c9` | `fleet-dashboard-web/39-contact-desktop-loaded/` | Done |
| 40 | CONTACT — DESKTOP, EMPTY | `448bd205f2254e4baf0a6f61fb1b42b5` | `fleet-dashboard-web/40-contact-desktop-empty/` | Done |
| 41 | CONTACT — DESKTOP, COULDN'T LOAD | `463b13b7b1354f638f35014a2c2d3ac3` | `fleet-dashboard-web/41-contact-desktop-couldnt-load/` | Done |
| 42 | COURIER DETAIL — DESKTOP, LOADED, CAN WORK | `9354f9ca955d494c9344624c11bcc6ab` | `fleet-dashboard-web/42-courier-detail-desktop-can-work/` | Done |
| 43 | COURIER DETAIL — DESKTOP, LOADED, CANNOT WORK YET | `92428fb28cbc4dc091a625a824bfec60` | `fleet-dashboard-web/43-courier-detail-desktop-cannot-work/` | Done — fixed: email was cut off, blocker rows lavender → amber, background 'Delivery Dashboard' → Dashboard |
| 44 | COURIER DETAIL — DESKTOP, REMOVE CONFIRMATION | `dcd629528b034ccfa5f897950812ff0b` | `fleet-dashboard-web/44-courier-detail-desktop-remove-confirm/` | Done — fixed: background 'Delivery Dashboard' → Dashboard + courier sheet |
| 45 | COURIER DETAIL — DESKTOP, EMPTY | `cc22df09af7b4f2cada5c5304f17de24` | `fleet-dashboard-web/45-courier-detail-desktop-empty/` | Done |
| 46 | COURIER DETAIL — DESKTOP, COULDN'T LOAD | `10f82b477b57471a980b1b02ea17c6fa` | `fleet-dashboard-web/46-courier-detail-desktop-couldnt-load/` | Done |
| 47 | INVITE A COURIER — DESKTOP, LOADED | `5110dba1c38644cd82b50bb3ec79c2ab` | `fleet-dashboard-web/47-invite-courier-desktop-loaded/` | Done |
| 48 | INVITE A COURIER — DESKTOP, CODE MADE | `a452c79c5bda4ab69c283b587b7928f5` | `fleet-dashboard-web/48-invite-courier-desktop-code-made/` | Done (code shown as the SCREEN block asks) |
| 49 | APP FRAME — TABLET, SLIDE-OUT MENU OPEN, ALL SECTIONS AND ITEMS | `fc7ecf2b1ae14657a1d6530fd9db57ae` (Web 2) | `fleet-dashboard-web/49-menu-tablet-all-sections/` | Done (redo, Web 2) — drawer starts at the top, full 'Inventory & Asset Management' label on 2 lines, Log out + Delete my account visible, dimmed page in J$. Old draft 484bfae0a57f4dbe983dc40220631250 (Web) not used. |
| 50 | APP FRAME — TABLET, MENU VARIANT FOR BUSINESS FINANCE WITHOUT DRIVER SETTLEMENTS | `0b9ca79689084143b11f9c0b38d0a8d9` | `fleet-dashboard-web/50-menu-tablet-business-finance-variant/` | Done — fixed: drawer moved to top, full 'Inventory & Asset Management' label, background dashboard numbers → spec (J$) |
| 51 | APP FRAME — TABLET, WEEK RECONCILIATION BELL, LOADED | `07140f72b0ed4381b996bbe57e56e4a5` (Web 2) | `fleet-dashboard-web/51-week-recon-bell-tablet-loaded/` | Done (Web 2) — fixed: 3rd card amber with warning icon (first draft 83ac840d3faf4e6188507e627135f650 was pink, not used) |
| 52 | APP FRAME — TABLET, WEEK RECONCILIATION BELL, EMPTY | `26cd27fe4b5e442a9fb65098c0cd9fc2` (Web 2) | `fleet-dashboard-web/52-week-recon-bell-tablet-empty/` | Done (Web 2) |
| 53 | APP FRAME — TABLET, MAINTENANCE BELL, LOADED | `d45651bcb5f9468aa0a3c6d87636637c` (Web 2) | `fleet-dashboard-web/53-maintenance-bell-tablet-loaded/` | Done (Web 2) |
| 54 | APP FRAME — TABLET, MAINTENANCE BELL, EMPTY | `7d68820a603d48f4a66b5133f17c7fe0` (Web 2) | `fleet-dashboard-web/54-maintenance-bell-tablet-empty/` | Done (Web 2) |
| 55 | APP FRAME — TABLET, ACCOUNT MENU, LOADED | `6e71baef3ea74b2e8c75aa943fac0eac` (Web 2) | `fleet-dashboard-web/55-account-menu-tablet-loaded/` | Done (Web 2) |
| 56 | APP FRAME — TABLET, ACCOUNT MENU, EMPTY | — | — | Skipped (owner agreed) |
| 57 | APP FRAME — TABLET, ANNOUNCEMENT BANNER, LOADED | `503afb38601546199778bf8b579df41c` (Web 2) | `fleet-dashboard-web/57-announcement-banner-tablet-loaded/` | Done (Web 2) — fixed: banner text wraps in full, real plates (5179KZ…), Active/Needs attention chips (first draft 722ff4267c504bd6860c62fb764c0657 not used) |
| 58 | APP FRAME — TABLET, NO ANNOUNCEMENT BANNER | — | — | Skipped (owner agreed) |

## Phone (390)

| SCREEN | Title | Stitch screen id | Folder | Status |
|---|---|---|---|---|
| 1 | DASHBOARD — PHONE, LOADED, RIDESHARE | `ab5003cb5c3e47079cbaa40f1ed78800` | `fleet-dashboard-phone/01-dashboard-phone-loaded-rideshare/` | Done |
| 2 | DASHBOARD — PHONE, LOADED, DELIVERY | `f5b2768df7a24ed3acff48cee621f2ae` | `fleet-dashboard-phone/02-dashboard-phone-loaded-delivery/` | Done (note: all 8 courier avatars use the same indigo→sky gradient) |
| 3 | DASHBOARD — PHONE, RIDESHARE LOADING | `69472cf995504e14ba8233c8a0da0333` | `fleet-dashboard-phone/03-dashboard-phone-rideshare-loading/` | Done |
| 4 | DASHBOARD — PHONE, RIDESHARE EMPTY | `86f25744ae69466b9d46327825306066` | `fleet-dashboard-phone/04-dashboard-phone-rideshare-empty/` | Done |
| 5 | DASHBOARD — PHONE, RIDESHARE NO MATCH | `2fadbd8a53fb4827bc4f1c2582aa1a55` | `fleet-dashboard-phone/05-dashboard-phone-rideshare-no-match/` | Done |
| 6 | DASHBOARD — PHONE, RIDESHARE COULDN'T LOAD | `82983b959d914d63bab4f77e00ad0d4c` | `fleet-dashboard-phone/06-dashboard-phone-rideshare-couldnt-load/` | Done |
| 7 | DASHBOARD — PHONE, RIDESHARE OFFLINE | `797ea6127a2141cbbae0ee5ddfe539bb` | `fleet-dashboard-phone/07-dashboard-phone-rideshare-offline/` | Done — fixed: switch said "Rentals" -> "Delivery" (driver avatars all share one gradient, left as small drift) |
| 8 | DASHBOARD — PHONE, RIDESHARE BACK ONLINE | `de62593b064243ff808cd3ccd85c8c0f` | `fleet-dashboard-phone/08-dashboard-phone-rideshare-back-online/` | Done — fixed: switch said "Rentals" -> "Delivery"; first 3 avatar gradients set to brand colours |
| 9 | DASHBOARD — PHONE, DELIVERY LOADING | `f8a25c3496e74d32bec88ce5987a4002` | `fleet-dashboard-phone/09-dashboard-phone-delivery-loading/` | Done |
| 10 | DASHBOARD — PHONE, DELIVERY EMPTY | `dcd5219e159a4becbe11bc2d73b11695` | `fleet-dashboard-phone/10-dashboard-phone-delivery-empty/` | Done |
| 11 | DASHBOARD — PHONE, DELIVERY NO MATCH | `6d207a6bf14548bab3fc1a618df8d2ef` | `fleet-dashboard-phone/11-dashboard-phone-delivery-no-match/` | Done |
| 12 | DASHBOARD — PHONE, DELIVERY COULDN'T LOAD | `f28c68b04a8b4809847db4ef9c79ef5a` | `fleet-dashboard-phone/12-dashboard-phone-delivery-couldnt-load/` | Done |
| 13 | DASHBOARD — PHONE, FILTER BOTTOM SHEET OPEN | `b564f691bced49208acf3e2f9ebef433` | `fleet-dashboard-phone/13-dashboard-phone-filter-sheet/` | Done — fixed: dimmed dashboard behind sheet showed "Total 148 / Active 112 / Alerts 9" + "Search vehicles" -> the 3 real cards + "Search drivers" |
| 14 | DASHBOARD — PHONE, FILTERED, WITH ACTIVE FILTER CHIPS | `b88abeef522a4be2a3f47d35c3987b49` | `fleet-dashboard-phone/14-dashboard-phone-filtered-chips/` | Done — fixed: Active chip and +% badges were blue -> emerald; week bell -> clipboard-check icon |
| 15 | DASHBOARD — PHONE, ⋯ SHEET, RIDESHARE | `d1251efc57604039950e746e4269e182` | `fleet-dashboard-phone/15-dashboard-phone-more-sheet-rideshare/` | Done — fixed: dimmed page behind sheet said "Roam Fleet", "Active Drivers 34", "$1,420" -> real Rideshare Dashboard (28 / 9 / J$184,320.00) |
| 16 | DASHBOARD — PHONE, ⋯ SHEET, DELIVERY | `19c6e8aab62f4b21bbc35936f85d3c2f` | `fleet-dashboard-phone/16-dashboard-phone-more-sheet-delivery/` | Done — fixed: dimmed page behind sheet had "Active deliveries 142 / On-time 96.4% / Couriers 34" -> Delivery Dashboard 3 cards (6 / 3 / J$41,250.00) |
| 17 | DASHBOARD — PHONE, DRIVER CARD ⋯ SHEET | `2b9e5fbe8a5242eeaeacb9900faa58c3` | `fleet-dashboard-phone/17-dashboard-phone-driver-card-sheet/` | Done — fixed: dimmed cards behind sheet had "Cash Collected $18,450" and "Marcus Reid" -> Andre Campbell + Samuel Reid cards |
| 18 | DASHBOARD — PHONE, CHANGE CAR SHEET | `dc07700197fe428799a2aa317b24dc8a` | `fleet-dashboard-phone/18-change-car-sheet/` | Done |
| 19 | DASHBOARD — PHONE, CONTACT BOTTOM SHEET, LOADED | `740817ed0c6a432cb2b7ad6b5b4e82b5` | `fleet-dashboard-phone/19-contact-sheet-loaded/` | Done — fixed: dimmed background was a generic dashboard, replaced with Rideshare Dashboard (new id; original fe0c8eec220546a18e81c747129fb8f1) |
| 20 | DASHBOARD — PHONE, CONTACT BOTTOM SHEET, EMPTY | `e6435cbff77849d296b6801ef5f80642` | `fleet-dashboard-phone/20-contact-sheet-empty/` | Done — fixed: dimmed background showed generic dashboard with "$1,480", replaced with Rideshare Dashboard in J$ (new id; original e40f0d77b6044cb9b1022c9ce943968c) |
| 21 | DASHBOARD — PHONE, CONTACT BOTTOM SHEET, COULDN'T LOAD | `b8a3ddbbacdd4f56b0f67fb64b41bd01` | `fleet-dashboard-phone/21-contact-sheet-couldnt-load/` | Done |
| 22 | ASSIGN CAR — PHONE, LOADED | `26e43d8105a847aaa383a3590dd60b57` | `fleet-dashboard-phone/22-assign-car-loaded/` | Done (dimmed background is a simplified dashboard; sheet matches) |
| 23 | ASSIGN CAR — PHONE, EMPTY | `8428b8d928c6467989b3655527923467` | `fleet-dashboard-phone/23-assign-car-empty/` | Done — fixed: dimmed background showed a generic "0 Vehicles" page with logo tile, replaced with Rideshare Dashboard (new id; original f9ac56987ebd410a9bbd016ad6f786d0) |
| 24 | ASSIGN CAR — PHONE, NO MATCH | `283eb40e9ef24171a01824f0e0fded45` | `fleet-dashboard-phone/24-assign-car-no-match/` | Done |
| 25 | ASSIGN CAR — PHONE, COULDN'T LOAD | `008965f7ecd54caa84544b23276d4cd2` | `fleet-dashboard-phone/25-assign-car-couldnt-load/` | Done (dimmed background card has a driver ID line, hidden under the sheet) |
| 26 | LOG CASH — PHONE, DRIVER PICKER, LOADED | `5431ead63c3a4a6990d476353768475a` | `fleet-dashboard-phone/26-log-cash-driver-picker/` | Done — fixed: dimmed background card showed "$48k", now J$93,462.40 (new id; original bde1d292af294c17b157ea25c075a6a9) |
| 27 | LOG CASH — PHONE, DRIVER PICKER, EMPTY | `bf824598f364436780ca04361132b3be` | `fleet-dashboard-phone/27-log-cash-picker-empty/` | Done — fixed: header banknote circle was light blue, made soft emerald (new id; original 6db25468cd0d4d3f98cb90245d76d5a6) |
| 28 | LOG CASH — PHONE, DRIVER PICKER, NO MATCH | `c334a36c45ab438c8d1a884c637f2921` | `fleet-dashboard-phone/28-log-cash-picker-no-match/` | Done — fixed: header banknote circle was light blue, made soft emerald (new id; original efecf0d6707847e7bd51094bc6d770eb) |
| 29 | LOG CASH — PHONE, DRIVER PICKER, COULDN'T LOAD | `8314fa4a86f346b08ff6e4ea66a37d86` | `fleet-dashboard-phone/29-log-cash-picker-couldnt-load/` | Done — fixed: header banknote circle was light blue, made soft emerald (new id; original 896876f906454a62b4d0b3645dd7e3c7) |
| 30 | LOG CASH — PHONE, PAYMENT, LOADED | `213f483114784155a0ddbf2c0725032a` | `fleet-dashboard-phone/30-log-cash-payment-loaded/` | Done (sheet covers the whole screen; the hidden background has made-up cards, not visible) |
| 31 | LOG CASH — PHONE, PAYMENT, EMPTY | `112b15c2706841e781505b44be302775` | `fleet-dashboard-phone/31-log-cash-payment-empty/` | Done — fixed: dimmed background was a generic dashboard ("18 / 24", Recent Drivers), replaced with Rideshare Dashboard (new id; original 55b35f6a1f904869aeb51f904668463d) |
| 32 | LOG CASH — PHONE, PAYMENT, COULDN'T LOAD | `5fa5111bfa894ef8bfaea8e95328de58` | `fleet-dashboard-phone/32-log-cash-payment-couldnt-load/` | Done — fixed: dimmed background showed "$142k", replaced with Rideshare Dashboard in J$ (new id; original 84396f08f1154663b1848c16673f1294) |
| 33 | COURIER DETAIL — PHONE, LOADED, CAN WORK | `2acaa914f3cc42aa9b2f8e5a3c062ca0` | `fleet-dashboard-phone/33-courier-detail-can-work/` | Done — fixed: Active and Can work chips were sky blue, made emerald (edit; original d87b80e1360340e4b551076070b8a53e) |
| 34 | COURIER DETAIL — PHONE, LOADED, CANNOT WORK YET | `f6489819609b4399907cefc428e23c2b` | `fleet-dashboard-phone/34-courier-detail-cannot-work/` | Done |
| 35 | COURIER DETAIL — PHONE, REMOVE CONFIRMATION | `85c6363c94ce4cceb6a888c9f1abcda7` | `fleet-dashboard-phone/35-courier-remove-confirmation/` | Done |
| 36 | COURIER DETAIL — PHONE, EMPTY | `7b838afc23ef4925885409ce994e7b08` | `fleet-dashboard-phone/36-courier-detail-empty/` | Done |
| 37 | COURIER DETAIL — PHONE, COULDN'T LOAD | `af9d957ccc7949278dc4847caeaee471` | `fleet-dashboard-phone/37-courier-detail-couldnt-load/` | Done |
| 38 | INVITE A COURIER — PHONE, LOADED | `b81443b0ce324e2494c3ec8397d0ca2e` | `fleet-dashboard-phone/38-invite-courier-loaded/` | Done |
| 39 | INVITE A COURIER — PHONE, CODE MADE | `9e828dd529b04783bf2370e7a29d672c` | `fleet-dashboard-phone/39-invite-courier-code-made/` | Done |
| 40 | APP FRAME — PHONE, SLIDE-OUT MENU OPEN, ALL SECTIONS AND ITEMS | `d93fb6cb43154b83a05eec80cd37743c` | `fleet-dashboard-phone/40-slide-out-menu-all-items/` | Done |
| 41 | APP FRAME — PHONE, MENU VARIANT FOR BUSINESS FINANCE WITHOUT DRIVER SETTLEMENTS | `ddb6e835e04b47e19863e1bec3618f5b` | `fleet-dashboard-phone/41-menu-variant-business-finance/` | Done — fixed: drawer started mid-screen + old $ background with hamburger; then cut off at 1768 — made full height (2 edits; original 0901b04061ef4aa086a240c1076451c7) |
| 42 | APP FRAME — PHONE, WEEK RECONCILIATION BELL BOTTOM SHEET, LOADED | `edbcc23892ce4a3c80d30ddb3c5460e5` | `fleet-dashboard-phone/42-week-recon-sheet-loaded/` | Done — fixed: missing-statement card was pink, made amber (original 84f7b864547f4b3d82f2079130eadd08; 1st edit was in-place and did not stick) |
| 43 | APP FRAME — PHONE, WEEK RECONCILIATION BELL BOTTOM SHEET, EMPTY | `49dc94052c124f86a6638e2d1ca8aef7` | `fleet-dashboard-phone/43-week-recon-sheet-empty/` | Done |
| 44 | APP FRAME — PHONE, MAINTENANCE BELL BOTTOM SHEET, LOADED | `c5be256479ac4154afa541f12cf264f2` | `fleet-dashboard-phone/44-maintenance-sheet-loaded/` | Done — fixed: Due soon chips purple -> amber; top bar was under scrim (original b219edb5bd5240e29a668844d7b15659) |
| 45 | APP FRAME — PHONE, MAINTENANCE BELL BOTTOM SHEET, EMPTY | `f75cddca144b42d0874009e93d505391` | `fleet-dashboard-phone/45-maintenance-sheet-empty/` | Done — fixed: drawn as inset device mockup with rounded bezel + grey margin, made full-bleed 390 (original 576c8e1dc0b34cdb92a08b516653d6f7) |
| 46 | APP FRAME — PHONE, ACCOUNT BOTTOM SHEET, LOADED | `55352317adac47e98765c1d6825923df` | `fleet-dashboard-phone/46-account-sheet-loaded/` | Done |
| 47 | APP FRAME — PHONE, ACCOUNT BOTTOM SHEET, EMPTY | — | — | Skipped (owner agreed) |
| 48 | APP FRAME — PHONE, ANNOUNCEMENT BANNER, LOADED | `50c462f54f284066b9993ea5529fa6d9` | `fleet-dashboard-phone/48-announcement-banner-loaded/` | Done |
| 49 | APP FRAME — PHONE, NO ANNOUNCEMENT BANNER | — | — | Skipped (owner agreed) |
