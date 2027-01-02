# Packages by service drawings: check result and build notes

Checked 1 Jan 2027 against the two `fleet-packages-by-line-*-prompt.txt` files. 11 of 11 drawings are here: desktop 4, phone 7. Built the same day in `apps/fleet/src/admin/packages/`. The prompt text wins wherever a drawing differs.

| Drawing | Built in | Checked at |
|---|---|---|
| Packages: Rideshare, Rental (desktop, phone) | `PackagesPage.tsx` `PackagesTab`, `PackageCard` | e2e 1, 4 |
| Packages: Custom (desktop, phone) | `PackagesPage.tsx` `CustomCard` | e2e 23 |
| One package (desktop); Tools (phone) | `PackageEditor.tsx` | e2e 2, 5, 21 |
| Price, Lower price sheet (phone) | `PackagePrice.tsx` `Steps`, `StepSheet` | e2e 21 |
| What it comes to (desktop), Bill (phone) | `PackagePrice.tsx` `BillBoard` | e2e 22 |

## Left out or changed on purpose
- **New custom package** button: built with part 2 (`CustomPackage.tsx`).
- "a vehicle" keeps the price's size on every card (the Rental drawing shrinks it).
- Rental cards use the Rideshare drawing's icon tray, so names are never cut ("Mainten...").
- The chip between the rows says what goes together: "Fuel, Tolls and Driver pay go together".
- Best value is always gold, and always on Standard.
- The desktop menu, search box and bell stay as they are in the app.
- A tablet has no drawing. Beside the menu it has about a phone's width, so it gets the phone's cards.
- A custom package at one amount a month has no lower-price steps and no Bill.
