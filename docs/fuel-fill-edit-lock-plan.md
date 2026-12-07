# Plan: who can edit or delete a fuel fill

6 Dec 2026. Started because the owner's $2,000 fill (typed into Fleet as Company paid) could not be fixed. Both Edit and Delete were greyed out.

## The rule

| Where the fill came from | Week still open | Week closed |
|---|---|---|
| **Typed into Fleet** (Add fuel → Known fill / Log expense / bulk) | Edit (reason asked) + Delete | Locked. Reopen the week to fix it |
| **Driver app** (phone) | Locked. If wrong: Reject in Review Queue before approval | Locked |
| **Gas card statement row** | Locked (comes from the bank) | Locked |

"Week closed" means the fill was settled in a closed week (`metadata.finalizedByReport` set, or `status = Finalized`).

## Why it's locked today

- Every saved fill gets a signature. The screen treats "has a signature" as locked: `FuelEntryDetailSheet.tsx:132` (`isSealed`) and `FuelTransactionsTable.tsx:355` (`isLocked`).
- So typed-in fills are locked the moment they are saved. That was never the intent.

## Gaps found

1. **No trusted "where it came from" mark.** `entrySource` is set by the screen, so a caller could set it to anything. The server already knows which it is at save time (`isDriverSubmitter`, `fuel_controller.tsx:4385`), but it doesn't store it.
2. **The server doesn't check delete.** `DELETE /fuel-entries/:id` (`fuel_controller.tsx:6464`) only checks permission. Only the screen blocks it. A settled fill could be deleted and leave its driver wallet lines behind.
3. **Changing "Paid with" isn't logged.** The correction log only records amount, litres, odometer, date, car, driver and station (`fuel_controller.tsx:4548`). A change from Petty cash to Owner would save, but with no reason and no history.
4. **No new signature after a fix.** After a correction the old signature no longer matches, so the integrity check (`fuel_controller.tsx:7270`) would flag the fill.

## Steps

### 1. Stamp where each fill came from (server)
- On create in `POST /fuel-entries`, the server sets `metadata.loggedFrom`. The value is `"driver_app"` when the caller is a driver or there's a phone capture, `"statement"` for gas card statement rows, and `"fleet"` otherwise. Anything the caller sends for this field is ignored.
- Old fills have no stamp. They're read with the existing rules in `resolveFuelEntrySourceCore`. Fills marked admin-manual or bulk-import count as `fleet`, and everything else counts as locked.
- One shared function, `fuelFillEditRight(entry)`, returns `edit_delete`, `locked_week_closed`, `locked_driver_app` or `locked_statement`. It lives in fuel-core with an edge mirror, like the payment-source rule.

### 2. Server enforces the rule
- **Edit (`POST /fuel-entries` on an existing fill):** if the right is not `edit_delete`, refuse with a plain message. If it is, a reason is required, the old version goes into `fuel_entry_corrections`, and the fill is signed again.
- Add `paymentSource`, `metadata.paymentSource` and `metadata.companyPaidFrom` to the correction fields.
- **Delete:** same check. Refuse when the week is closed or the fill isn't from Fleet. Write who deleted it and why to the audit log.

### 3. Screens (Fleet)
- `FuelEntryDetailSheet` and the row menu in `FuelTransactionsTable` use `fuelFillEditRight` instead of "has a signature".
- A locked fill shows why in one line: "Logged from the driver app: reject it in Review Queue if it's wrong", "Week closed: reopen the week to change it", or "From the gas card statement".
- Delete asks for a reason in an in-app dialog, not a browser pop-up.
- The driver app doesn't change: drivers never edit or delete.

### 4. Tests
- fuel-core: `fuelFillEditRight` covers each source with the week open and closed, including old fills with no stamp.
- Deno: edit/delete refused for driver-app, statement and closed-week fills; allowed for a Fleet fill with a reason; Paid with changes are logged; the fill is signed again after an edit.
- Fleet vitest: the detail sheet and row menu enable or disable correctly and show the right message.

### 5. Ship
- Build in the same clean copy (`C:/Roam/Goride-companypaid`), test, deploy fleet-fuel (plus fleet-core / fleet-pay if the shared code reaches them), then try it on localhost:3000.
- Then fix the owner's 5 Dec fill: Edit → Owner's own money → reason. "Owed to owner" should show J$2,000.

## Not changing
- Review Queue approve/reject for driver fills.
- How week close moves money.
- Signatures stay; they're just no longer what decides the lock.
