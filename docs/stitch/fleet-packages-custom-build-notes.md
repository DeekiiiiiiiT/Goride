# Custom packages and Contact sales drawings: check result and build notes

Checked 1 Jan 2027 against the four `fleet-packages-{custom,contact-sales}-{web,phone}-prompt.txt` files. 13 of 13 drawings are here: Fleet Admin desktop 3, phone 4; Roam Fleet desktop 3, phone 3. Built the same day. The prompt text wins wherever a drawing differs.

| Drawing | Built in | Checked at |
|---|---|---|
| Requests (desktop, phone) | `RequestsTab.tsx`, `CustomPackage.tsx` `AskedToCall` | e2e screens 12, 12b, 26 |
| A custom package (desktop), Tools and Price (phone) | `PackageEditor.tsx`, `CustomPackage.tsx` `WhoseIs` | e2e screens 26, 27, 27b |
| Who is it for (desktop, phone) | `CustomPackage.tsx` `PickCompany` | e2e screens 27 |
| Your plan, with Custom (desktop, phone) | `apps/fleet/src/plan/YourPlan.tsx` | e2e company 3b, 3c |
| Contact sales, Request sent (desktop, phone) | `apps/fleet/src/plan/ContactSales.tsx` | e2e company 3b |

## Left out or changed on purpose
- Made-up things behind the pop-ups (Fleet Pro, roadside cover, dollar prices) are not built.
- "Fuel, Tolls and Driver pay go together" stays, as in the first set; the new drawings leave it out.
- The phone's Tools, Price and Bill switch keeps the first set's look, so every package page has the same one.
- The two waiting cards are the same width; the drawing makes the first one wider, but either kind can come first.
- The tiles keep their soft colours and the "Not in this package" shelf keeps its look, as in the first set.
- Call sits at the right of the company card, with the note on its own line, so a long note never pushes it about.
- Tracking says "See your cars' real km", which is what it does.
- Your plan stays a tab of Settings on desktop, with the menu as it is.
- A tablet has no drawing. It gets the phone's company card and answered list.
