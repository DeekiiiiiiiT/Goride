# Logos page (Dominion → Master data → Logos)

Job size: **Full** (new page, one migration). Copy: `C:/Roam/goride-logos-page`, branch `logos-page`.

## Where we stopped
- 1 Jan 2027: built and tested on test copy slot A. **Not live**, nothing pushed, no SQL run on production.
- Going live, in this order: the migration `20270101171720_company_logos.sql` (its logbook line only in the SQL that is run on production), then the merge (deploys `fleet-core`, `platform-catalog`, Dominion and Fleet web).
- Roam Driver and the Fleet phone app show logos after their next store build.
- Next: the owner drops in logo files. Claude can collect them from the companies' own sites, after a yes to each download.

## 1. Goal
**The owner puts every company's logo in one place, many at a time, and each app shows it.**
Success: drop 20 files named after their companies, check the matches, save, in under two minutes.

## 2. What was wrong
| Problem (live, read-only, 1 Jan 2027) | Fix |
|---|---|
| No logo anywhere: 0 of 119 car makers, 0 of 27 banks and gas stations | One page that shows what is missing and takes many files at once |
| Logos were added one at a time, in two separate places | Files find their company by name; a person checks before saving |
| Ride apps and parts brands had nowhere to keep one | `public.company_logo` |
| Fleet's car maker logo was switched off in the code (17 Dec) | Switched on, from the one list |
| Bank screens in Fleet and Driver had no logos | Added, with the bank icon when there is none |

## 3. How it works
- **Where a logo is kept:** car makers in `catalog_maker`, banks, gas stations and places in `places.brand` (as before, so Roam Plug and History keep working), ride apps and parts brands in `company_logo`. `company_logo_list()` reads all of them as one list; `company_logo_save()` writes to the right one.
- **Routes:** `GET /catalog/v1/logos` (any signed-in app, only companies with a logo), `GET` and `POST /admin/catalog/logos` (staff look, only the owner saves). Code: `_fleet-server/logo_routes.ts`.
- **Picture:** the page trims the empty edge and centres it on a white 512 × 512 PNG. An all-white logo is refused, because it would not show. The old file is deleted after the new one is saved.
- **Matching:** the whole file name must be the company's name or one of its other names. "first-global.png" is never matched to the gas station First. If two companies share a name, a person picks.
- **In the apps:** `@roam/roam-shared/logos` (`logoOf`, `LogoTile`). No logo, no signal or a broken picture shows the screen's own icon or letter.

## 4. Look
Dominion's Places look (`placesLook.css`), which already has its approved style, so no new drawing was made.

## 5. Removed or improved
- Removed `GET /parts/catalog-makers` (Fleet only, and its answer was not used on screen): `/catalog/v1/logos` replaces it.
- The logo buttons in Edit maker and Categories → Brand stay. They save to the same place.
- Fleet car cards: the maker logo fills its spot (it would have been 22 px).

## 6. Scenarios (`e2e/dominion-logos.spec.ts`, phone, tablet and desktop)
1. Every screen in light and dark: page, add, files, leave, one company. 2. Counts match the database; group and filter stay after a reload. 3. Search by any name; no match. 4. Loading, failed load, try again. 5. Nothing missing; nothing done. 6. Many files: matched, wrong match changed, two for one company, all white, not a picture, saved. 7. One company: change (old file deleted), remove asks first. 8. File refused on one company; small picture warning. 9. Failed save and no internet keep the file. 10. Closing with unsaved files asks. 11. Drop files on the page. 12. The apps get the logo; a fleet can't read or change the staff list. 13. Look-only teammate. 14. Menu and Back.
- Fleet (`e2e/company-logos-fleet.spec.ts`): bank accounts, add account, earnings, cars, list fails, picture fails.
- Driver (`e2e/driver-offline/company-logos.spec.ts`): my bank account, list fails, picture fails.
- Server: `logo_routes.test.ts` (9 tests).
- **Can't run on the test copy:** the real public file store (Cloudflare); the test copy uses its own.
