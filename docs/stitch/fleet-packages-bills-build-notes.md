# Bills and Open for sale drawings: build notes

Prompts written 1 Jan 2027. All 37 drawings came and were ported on 2 Jan 2027. They are in `docs/stitch/fleet-packages-bills-{web,phone,admin-web,admin-phone}/`.

Drawings: Roam Fleet desktop 6, phone 6 (`fleet-packages-bills-{web,phone}-prompt.txt`); Roam Fleet Admin desktop 12, phone 13 (`fleet-packages-bills-admin-{web,phone}-prompt.txt`). 37 in all.

| Drawing | Built in | Checked at (`e2e/fleet-packages-bills.spec.ts`) |
|---|---|---|
| Fleet 1 Bills | `plan/Bills.tsx` `List` | 1, 2, 8 |
| Fleet 2, 3 A late bill, a paid bill | `plan/Bills.tsx` `One` | 2, 3, 4 |
| Fleet 4 Told that a bill is late | `plan/PlanChip.tsx` `usePlanReminder` | 5, 7c |
| Fleet 5 Look only | `plan/PlanChip.tsx` `LookOnlyChip` | 6, 7 |
| Fleet 6, Admin last: nothing, waiting, wrong | both | 1, 4, 11 |
| Admin: Bills, one bill | `admin/packages/BillsTab.tsx` | 11 to 14, 18 |
| Admin: payment, more time, cancel, back to monthly | `admin/packages/BillsTab.tsx` pop-ups | 12 to 14 |
| Admin: a company's bills | `CompanyBills`, `CompanyPlanTab.tsx` | 15 |
| Admin: Open for sale, bank details | `admin/packages/SaleCard.tsx` | 16, 17 |

## Not drawn, built from the same parts
- Year ends: the same card as "Bill late".
- Make bills now, Cancel this payment, Stop selling, Only watch, Free days: the same small pop-up as the ones drawn.
- The printed bill (PDF): the same page as Roam Fleet's own reports.
- A bill of a company that was deleted: "Never paid", with Download only.

## On purpose
- The installed app shows no bills and no prices (store rules).
- A tablet has no drawing: it gets the computer's page in one column.
- The filter buttons stay teal, as on the other Packages tabs (drawn black).
- No signal keeps the words used everywhere in Roam Fleet.
- "Do these first" is amber, not red: nothing has gone wrong yet.
- Pop-ups with something typed in them don't close on a tap outside.

## In the installed app
`scripts/fleet-real-phone.config.ts` runs `e2e/fleetphone-plan.check.ts` on a real phone over USB: 6 of 6 passed on 2 Jan 2027.
