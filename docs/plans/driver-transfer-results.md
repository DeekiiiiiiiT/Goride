# Driver transfers: exact, short, over, or not in the bank

Follows docs/plans/driver-bank-payments.md. Second opinion checked 28 Dec 2026; owner said build.

## Rules
1. The bank's amount is the truth. One bank line and one driver payment are the same money, whatever each said.
2. Nothing from a driver is logged from a bank line while another bank payment of theirs is still not seen in the bank, until the person says it is other money.
3. A driver's "I sent it" of another amount can be accepted at the bank's amount in one save. The driver sees what arrived and the gap.
4. Extra money is kept. It is never put by itself on a week the driver did not name.
5. A payment already confirmed is corrected to the bank's amount in one save:
   - over: the extra is kept. No week changes, open or closed.
   - short: kept money goes first, then open weeks (the payment is reversed there and saved again at the lower amount), then closed weeks. A closed week is never touched: its part becomes a `correction` movement (minus) on the driver's newest open week.
   - nothing came / the bank sent it back: the same, down to zero. The driver's message becomes Not received, with the reason.
6. Weeks + kept + given back = what arrived + what closed weeks are short. Checked when the save commits.
7. "Not in the bank yet" from 3 covered days after the payment, "Not in the bank" from 10. A bank account counts only from its first statement on, so adding an account hides nothing. Drivers' waiting messages are listed too.
8. Kept money comes off what Roam Driver asks for. It is put on the week when the fleet confirms the payment.
9. Never guess: no line that names nobody is given to a driver by Roam when the amounts differ. The person picks in Find it or "A driver paid me".

## Undo
Unlinking a corrected payment keeps the corrected amount. Linking it to another line corrects it again. A sent-back payment is undone by unlinking its first line and logging that line again.

## Scenarios
Server and database (S), Roam Fleet (F), Roam Driver (D).

| # | Scenario |
|---|---|
| S1 | Confirmed 10,000, bank 9,500, week open: week owes 500 more, line linked, gap saved, message stays received |
| S2 | Confirmed, bank over: extra kept, week unchanged |
| S3 | Confirmed, bank short, week closed: closed week unchanged, correction of minus the gap on the open week |
| S4 | Closed week, over: extra kept, closed week unchanged |
| S5 | Short with kept money: kept goes first |
| S6 | Payment over an open and a closed week, short: open week takes it first |
| S7 | Closed week and no open week: refused, nothing changed |
| S8 | Same correction twice, or a stale amount: refused, nothing changed |
| S9 | Payments logged by hand (no transfer record) corrected the same way |
| S10 | Line logged while another payment of the driver is unseen: refused; accepted when named as other money |
| S11 | Message of another amount accepted at the bank's amount; refused without saying so |
| S12 | Never came: open week, closed week, waiting message |
| S13 | Bank sent it back: both lines settled, week owes again, message Not received |
| S14 | Unlink after a correction, then link again |
| S15 | Kept money: message amount less kept, two messages can't use the same kept money, applied on confirm |
| S16 | Not in the bank: 2 days no, 3 days yet, 10 days missing, new account with no statement hides nothing, messages listed |
| S17 | Other company can't do any of it; no right to collect is refused |
| F1 | Upload result lists Exact, Short by, Over by, needs a pick, Not in the bank |
| F2 | Suggested line with another amount: gap shown, one tap accepts |
| F3 | "A driver paid me": other amount payments listed; logging as other money must be said |
| F4 | Find it lists other amounts after the same amount |
| F5 | Tell driver: reason, sent, row gone |
| F6 | Check payment: a different amount came |
| F7 | "I paid a driver": the bank sent it back |
| F8 | Failure, loading, empty, no right; phone, tablet, desktop, dark |
| D1 | Arrived, short / arrived, extra kept |
| D2 | Kept money comes off the amount; all covered shows nothing to pay |
| D3 | Not received with the reason, send again |
| D4 | Kept changed while the page was open: asked to look again |
