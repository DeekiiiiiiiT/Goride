# Service work orders — plan

Rev 3 · 13 Dec 2026 · Roam Fleet + Roam Driver

**Goal in one sentence:** the fleet decides what a car needs, sends it to the driver as a work order, approves the shop's prices line by line before any work is done, chooses how the shop is paid, and checks the final bill against what it approved.

Stitch prompts: `docs/stitch/service-work-orders-driver-prompt.txt` (D1–D8) and `docs/stitch/service-work-orders-fleet-prompt.txt` (F1–F7).
Stitch screens (the spec): `Downloads/stitch_roam_driver_work_orders` (10) and `Downloads/stitch_roam_fleet_work_orders` (8).

## Rev 3 — built and tested (13 Dec)

All four money scenarios ran end to end in both apps (we pay the shop, send money to the driver, split, when things go wrong). Fixed along the way:
- Tax (GCT) follows the lines the fleet accepts; it is never answered on its own.
- A discount or credit comes off only the share the fleet pays for.
- Money never marked sent: the driver is paid back what the fleet accepts.
- Cancel is refused once money was sent and the final bill is in (log the bill instead, so only the change comes back).
- Log the service waits while the fleet has asked for another page; the list card says "Waiting for a page".
- The driver sees "Give back J$X" on the card, the done screen and a cancelled work order.
- No he/his wording on either side.

Still open: taking money owed back off a settlement automatically (Owed to drivers shows "Not back yet" until the owner marks it).

## Rev 2 — screen check (round 2)

**Keep: all 18 screens.** Every screen in both prompts was drawn and matches the plan. Nothing dropped.

**Build fixes (the look; Stitch drifted):**
1. Chip colours as the prompt says: "At the shop", "Soon", "Waiting", "Prices in — needs your OK" and "Final bill in" are **amber**, not pink/red (Driver screen 3, Fleet screens 1, 3, 5, 6). The blurry strip stays amber as in the app today.
2. Long job names wrap to a second line, never "Rear shock …" (Driver screen 6, Fleet screen 3).
3. New work order is a full-height side panel (Stitch drew it half-height).
4. Ignore the made-up page behind Fleet screens 2 and 4 (tabs "Service schedule / Shops / Vendors", "Export", "Month-to-date spend"). The real page behind them is Fleet screen 1.
5. Driver screen 7 (money coming) gets the same 4-step progress line as screens 3, 5, 6, 9.

**Added from the check (gaps the screens showed):**
6. **Final bill banner tells the whole story, not the net.** Fleet screen 6 says "J$1,800.00 more" but that hides J$4,000.00 of unapproved charges offset by a J$2,200.00 job not done. The strip reads: "2 lines need your answer · J$4,000.00 not approved · 1 job not done (J$2,200.00)".
7. **What "Question" does.** A questioned line is held. The driver's work order shows "The fleet is asking about: Brake fluid flush". Fleet later presses **Accept** or **Not paying for this**. "Log the service" turns on once every red line is Accepted or Not paying. A Not-paying line is never paid back to the driver and is noted on the service.
8. **"I paid a different amount"** (Driver screen 8) opens an amount box under the choice (not drawn; same box as today's who-paid screen).
9. **Approve the prices:** a job on the work order that the quote doesn't mention shows as a grey row "Not on the quote — ask the driver" (not drawn; built from the price line row).
10. Owed to drivers: a pay-back date can never be before the work order (Stitch's sample row did this; data only).

**Settled by the screens (section 7 below):** the driver sees the approved lines with amounts, the approved total, and the **names only** of lines left out ("Not this time — tell the shop not to do this today"); never the shop's prices for lines left out, never any price before the fleet answers. "Owed to drivers" lives under **Money**, with the tile on the Work orders tab.

---

## 1. How it works, in plain words

1. **Fleet sees the car needs a service.** The due list already comes from the maker's book and the Roam rules (overdue, due soon, next visit).
2. **Fleet sends a work order to the driver.** The jobs are filled in from the due list; Fleet can add or remove jobs, tick **"Also do a full inspection"**, write a note for the mechanic, and optionally name the shop. The driver's phone shows it straight away.
3. **The driver takes the car in** and shows the mechanic the work order on his phone. He taps **"I'm at the shop"**.
4. **The mechanic checks the car and prices it.** The driver scans the quote. The reader reads it like any other paper.
5. **Fleet approves line by line.** Each line has a tick. Lines the mechanic found that were not on the work order are marked **"Found by the mechanic"**. The total changes as you tick. Lines left unticked go to the car's **work to do later**; nothing is lost.
6. **Fleet chooses how the shop is paid**, then confirms (see section 2).
7. **The driver sees the answer**: the jobs to do, the jobs not to do, the approved total and how it's being paid. He tells the shop.
8. **The work is done.** The driver scans the final bill. The app compares it with what was approved. If it matches, Fleet logs the service in one tap; anything extra is shown in red for Fleet to accept or question.

A repair that could not wait for a work order (a breakdown, a flat on the road) still uses today's **Scan service papers**. It is shown to Fleet as **"Repair without a work order"**.

---

## 2. The money — one choice, made by Fleet, before the work

When Fleet approves the quote it picks one of four ways to pay. The driver only ever spends money the fleet approved.

| Fleet's choice | What happens | What the driver sees |
|---|---|---|
| **We pay the shop** | Fleet pays the shop itself (cash, card, transfer). When the final bill comes in, it is logged as a fleet cost. | "The fleet is paying the shop. You pay nothing." |
| **We send money to the driver** | Fleet sends the approved amount to the driver's bank (or hands cash). Fleet marks **Money sent**; the driver taps **Money received**, then pays the shop. | "J$19,300.00 is coming to you. Tap Money received when it's in your account." |
| **Driver pays now, we pay him back** | For when the fleet is short of funds. The driver pays the shop. The amount goes on Fleet's **Owed to drivers** list with a pay-back date: **on his next settlement** or **by a date**. | "You pay the shop J$19,300.00. The fleet pays you back on your settlement of Fri 18 Dec." |
| **Split** | Fleet pays part (any of the ways above) and the driver pays the rest; the driver's part goes on Owed to drivers. | "The fleet pays J$10,000.00. You pay J$9,300.00 and get it back on Fri 18 Dec." |

**After the final bill:**
- Bill **matches** what was approved → nothing more to do.
- Bill **lower** than the money sent to the driver → the difference is shown as **"Driver to return J$…"**, taken from his next settlement unless Fleet writes it off.
- Bill **higher**, or has jobs that weren't approved → the extra lines are red. Fleet either **accepts** them (they're added to the same payment choice) or **questions them**. A questioned line is never paid back to the driver until Fleet accepts it.
- Driver paid and the bill is lower than he said → only the bill is paid back.

**Owed to drivers** is one list (F6): who is owed, how much, for which car and work order, and when it is due. Paying it is one button: **Paid on settlement** (it becomes a line on his settlement week, the same pay-back line used today) or **Paid by bank** (recorded in Bank & Cards as a driver payment). Each work order can only ever be paid back once.

**Optional spending limit** (F7, off by default): "If the driver can't reach us, he may approve up to J$5,000.00 himself." When on, the driver sees **"Approve it myself"** on the waiting screen only while the quote is within the limit; Fleet sees those approvals marked **"Approved by the driver"**.

---

## 3. Every screen

### Roam Driver

#### D1 · My car kit — Service card — **CHANGES**
- When a work order is open, the card's top shows it first: **"Work order from the fleet"**, the date it was sent, the step chip, the first two jobs, and a primary **"Open work order"**.
- Under it, unchanged: the due list, **"Scan service papers"** (renamed in the helper line to "A repair that couldn't wait? Photograph the bill."), **"Report a car problem"**.

#### D2 · Work order — what to tell the shop — **NEW**
- Header "Work order", line "Sent by the fleet · Mon 14 Dec".
- The jobs in plain words, one row each, with why: "Engine oil and filter — overdue, maker's book", "Front brake pads — due in about 600 km", "Air filter — at this service".
- A highlighted row when ticked by Fleet: **"Full inspection — ask the mechanic to check the whole car and price anything he finds."**
- The fleet's note to the mechanic, and the shop if Fleet named one.
- Primary **"I'm at the shop"** (before) → then primary **"Scan the shop's prices"**.

#### D3 · Scan the shop's prices — **REUSES** today's scan screen
- Same page tiles, Retake/Remove, blur warning. Title "Scan the shop's prices", helper "Photograph the quote or estimate before any work starts." No who-paid question (nothing is paid yet). Send.

#### D4 · Waiting for the fleet — **NEW**
- "Prices sent to the fleet · 10:42 AM". Chip "Waiting for the fleet". One line: "Ask the shop to wait. Don't start any work until the fleet answers."
- If the spending limit is on and the quote fits: secondary **"Approve it myself"** with the limit in words.

#### D5 · Approved — tell the shop — **NEW**
- Green strip "The fleet approved the work".
- **Do these** (green ticks): each job with its approved amount. **Not this time** (grey): the lines left out, "The fleet will plan these for later."
- Approved total, big.
- **How it's paid** card: one of the four sentences in section 2.
- Primary **"Work is done — scan the final bill"**.

#### D6 · Money is coming to you — **NEW** (only for "We send money to the driver")
- "J$19,300.00 is coming to you", sent date if Fleet marked it sent.
- Primary **"Money received"**, secondary **"Not received yet"** (tells the fleet).

#### D7 · Scan the final bill — **REUSES** today's scan screen
- Title "Scan the final bill". The who-paid question is gone — Fleet already decided. If the driver was to pay, one line: "Did you pay J$19,300.00?" Yes / I paid a different amount (type it).

#### D8 · Work order done — **NEW**
- "Done · logged by the fleet". What was done, the total, and — if he's owed money — "J$19,300.00 to be paid back on Fri 18 Dec" with the link **"Open my settlement"**.

### Roam Fleet

#### F1 · Maintenance → Work orders tab — **CHANGES**
- The tab already shows stages (Needs a decision / Waiting to go in / At the garage / Done). New stages in this order: **Sent to driver · At the shop · Prices in — needs your OK · Approved · Final bill in · Done**.
- "Prices in" and "Final bill in" rows get an amber dot and a primary button on the row (**"Approve prices"**, **"Check final bill"**).
- Primary **"New work order"** at the top of the tab.

#### F2 · New work order — **NEW** (side panel)
- Car picker (plate + name + driver). The driver it goes to is the car's driver, shown, changeable.
- **Jobs** filled from the car's due list with the reason chip (Overdue / Due soon / At this service); untick to leave out; **"Add a job"** search.
- **Toggle: "Also do a full inspection"** with helper "The mechanic checks the whole car and prices what he finds. You choose what to pay for."
- Note to the mechanic (optional). Shop (optional).
- Primary **"Send to driver"**. Secondary "Save as draft".

#### F3 · Approve the prices — **NEW** (the core screen)
- Left: the quote photo(s), same viewer as Check one paper.
- Right: the lines read off the quote, each with a tick, the amount, and a chip: **"On the work order"** or **"Found by the mechanic"** (amber). Lines the reader wasn't sure of show "Not sure" with the amount editable.
- Jobs on the work order that the quote doesn't mention: grey row "Not on the quote — ask the driver".
- A sticky total: "Approved J$19,300.00 of J$37,300.00 · 2 lines go to work to do later".
- **"How will the shop be paid?"** — four choice rows (section 2). The driver-pays and split rows ask for the pay-back: **"On his next settlement (Fri 18 Dec)"** or **"By a date"**.
- Primary **"Approve and tell the driver"**. Secondary **"Ask for a new quote"** (with a reason). Danger **"Cancel work order"**.

#### F4 · Money sent to the driver — **NEW** (small dialog)
- Amount (approved total, editable), **From** (bank account or Cash, from Bank & Cards), date. Primary **"Mark money sent"**. Shows "Driver confirmed received · Tue 15 Dec" once he taps it.

#### F5 · Check the final bill — **NEW**
- Left: final bill photo. Right: **Approved vs Bill** table, line by line — green tick when equal, red when higher or not approved, grey when an approved job isn't on the bill ("Not done — back to work to do later").
- Totals: Approved J$19,300.00 · Bill J$19,300.00 · Difference J$0.00.
- Red lines each get **Accept** / **Question**.
- Primary **"Log the service"** (opens Log service already filled — the existing Check one paper flow). Secondary **"Ask for another page"**.

#### F6 · Owed to drivers — **NEW** (Money area, or a card on Maintenance)
- Rows: driver, car, work order date, amount, due ("On settlement Fri 18 Dec" / "By Mon 21 Dec" / red "Late — due Thu 10 Dec").
- Totals tile: "Owed to drivers J$27,600.00 · 1 late".
- Row buttons: **"Paid on settlement"**, **"Paid by bank"**. Also lists **"Driver to return"** rows (money sent was more than the bill).

#### F7 · Work order settings — **NEW** (small card in Maintenance settings)
- Toggle "Let drivers approve small quotes themselves" + limit amount. Off by default.
- Toggle "Ask for a full inspection on every work order" (default off).

---

## 4. Scenarios — one answer each

| Situation | What happens |
|---|---|
| Driver can't reach the fleet at the shop | D4 says don't start work. With the spending limit on and the quote within it, he may approve himself. Otherwise he waits or comes back. |
| Mechanic finds more after work starts | Driver scans the new prices on the same work order (D2 shows "Scan more prices"). F3 opens again with only the new lines to approve. |
| Shop's final bill is higher than approved | F5 red lines; Fleet accepts or questions. Nothing extra is paid back until accepted. |
| Final bill lower than money sent | "Driver to return J$…" on F6; taken from his next settlement unless written off. |
| An approved job wasn't done | F5 grey row; it goes back to work to do later. |
| Parts not in stock / car stays at the shop | Fleet sets "At the shop — waiting for parts" (existing stage); the existing off-road days count. |
| Driver went to a different shop | Allowed; the quote shows the shop. Fleet sees it on F3. |
| Fleet cancels the work order | Driver sees "Cancelled by the fleet" with the reason. If money was sent, it shows on F6 as "Driver to return". |
| Driver's car changes before the work | The work order belongs to the car; Fleet re-sends it to the new driver (F2 driver field). |
| No signal at the shop | Scans queue on the phone like today ("Waiting for signal"). |
| Part still under warranty | F3 shows the existing warranty notice on that line before approving. |
| Quote is the final bill (shop did the work straight away) | F3 offers "This is already the final bill" → goes to F5. Money choice still asked. |
| Repair without a work order | Today's Scan service papers flow, shown as "Repair without a work order". |

---

## 5. Data

**Reused:**
- `public.maintenance_work_orders` — already has `status` (open, scheduled, in_shop, awaiting_parts, completed, cancelled), `opened_at`, `approved_by`, `approved_at`, `priority`, `source`, `cancel_reason`, `off_road_at`, `back_on_road_at`, `provider`. Today only completed/cancelled rows exist (52 rows) — nothing sends one to a driver yet.
- `public.maintenance_work_order_lines` — already has `recommended` (found by the mechanic) and `declined` (not approved), `from_found_line_id`.
- `fleet.service_papers` + reader — quote and final bill are papers; the reader, pages, blur warning and Check one paper are reused.
- Pay-back to the driver — the existing settlement correction line (`maintenance_payback`) and Bank & Cards driver payments.
- Driver card — `GET /maintenance-driver-car` already returns "the open work order if any".

**New columns on `maintenance_work_orders`:** `sent_to_driver_id`, `sent_at`, `inspection_requested`, `note_to_mechanic`, `at_shop_at`, `approved_total`, `pay_method` (fleet_pays_shop / money_to_driver / driver_pays_back / split), `fleet_amount`, `driver_amount`, `payback_due` (settlement / date), `payback_due_date`, `money_sent_at`, `money_sent_from`, `money_received_at`, `approved_by_driver`.
**New column on `maintenance_work_order_lines`:** `approved` (null = not decided, true, false) and `quoted_amount`.
**New column on `fleet.service_papers`:** `work_order_id`, `paper_role` (quote / final).
**New table `fleet.driver_money_owed`:** one row per work order that leaves money between fleet and driver (owed to driver, or driver to return), with amount, due, state (open / paid_settlement / paid_bank / written_off), and the movement it was paid by. Unique per work order + direction, so it is never paid twice.
**New statuses:** `sent` (Sent to driver), `quote_in`, `approved`, `final_in` — added to `workOrderStage` and the board.

---

## 6. Build order

1. **Server:** the columns, statuses and `driver_money_owed`; routes to send, mark at shop, attach a quote/final paper, approve lines + payment choice, mark money sent/received, close. Tests first.
2. **Fleet F2 + F1:** create and send a work order; the board shows the new stages.
3. **Driver D1 + D2 + D3 + D4:** see the work order, at the shop, scan the prices, wait.
4. **Fleet F3 + F4:** approve the prices and choose the payment.
5. **Driver D5 + D6:** the answer and money received.
6. **Driver D7 + D8, Fleet F5:** final bill and check against approved → existing Log service.
7. **Fleet F6:** Owed to drivers, paid on settlement / by bank.
8. **Fleet F7:** settings (spending limit, inspection by default) — last, optional.

Each step: build → /code-review → test link → owner tests → live.

---

## 7. Settled in review (Rev 2)

1. **The driver sees money.** He sees the approved lines with amounts and the approved total, and the names (no prices) of lines left out, so he can tell the shop. Never prices before the fleet answers.
2. **Owed to drivers** lives under Money (next to Bank & Cards), with a tile on the Work orders tab.
