# Driver section — UX findings (all six experts, merged)

Roam Fleet → **Drivers list** (`/drivers`) and **one driver's page** (`/drivers/<id>`, all tabs and pop-ups).
Written 13 Dec 2026 from six DSH expert reviews, checked against the code.

## How to read this

- Six experts looked at the same section: speed and failures (**PERF**), accessibility (**A11Y**), forms and buttons (**FORM**), layout and look (**LAY**), words (**COPY**), and menus and links (**NAV**).
- When several experts found the same problem, it appears **once** here, with all their codes.
- Each item has **one fix**.
- **How bad:**
  - **High** = blocks a job, misleads about money, or hides something.
  - **Medium** = confusing or untidy.
  - **Low** = polish.
- **Test data** means the fake data on the test copy caused it. It is **not a live bug**.
- **Part 1** lists plain bugs. Fix them whether or not the screens get redesigned.
- **Part 3** is the input for the redesign plan.

---

## Part 1 — Plain bugs (fix regardless of the redesign)

These are broken behaviour, not design choices. They can go to code-reviewer now.

| # | Bug | Codes | How bad |
|---|---|---|---|
| B-01 | **"View History"** in a driver's row menu does nothing. The menu closes and nothing opens. | PERF-17, FORM-05, NAV-04 | High |
| B-02 | **"10 rows" picker** does nothing. The list always shows 10. | PERF-17, FORM-04, NAV-20 | High |
| B-03 | Searching or filtering from page 2 or later shows **"No drivers found"** even when drivers match. The list doesn't go back to page 1. | PERF-06, FORM-08 | High |
| B-04 | **Failed loads show zeros instead of an error.** Trips, the cash wallet, reconciliation, the roster ("No drivers"), notes, audit and invites all do this. A failure reads as "J$0.00", "0 hours" or "Great job, no cancellations". | PERF-02, 03, 07, 08, 10, 11 | High |
| B-05 | **Tier disagrees with itself.** The same driver shows Gold in the list, SILVER in the header and Bronze in Financials. The header falls back to "BRONZE" whenever the tier hasn't loaded (`DriverDetailHeader.tsx:161`). | COPY-12, LAY-09 | High |
| B-06 | **Diamond tier is coloured as Bronze**, and the Tier filter can't pick Diamond. | LAY-09, NAV-15 | Medium |
| B-07 | **"Acceptance rate" actually shows the completion rate** (completed ÷ trips, `DriverServiceQualityTab.tsx:101-108`). The headline also says "-" while the numbers below say 92%. | COPY-11 | High |
| B-08 | **Account menu says "John Doe, Fleet Manager"** for every user. The name is typed into the code in 2 places. | NAV-18 | Medium |
| B-09 | **"Back to Drivers" breaks the browser Back button.** After using it, browser Back returns you to the driver again. | NAV-06 | High |
| B-10 | **A wrong driver link shows a fake driver** called "Unknown · ACTIVE" with every tab. It should say the driver wasn't found. | NAV-05 | High |
| B-11 | **The Activity link shows a blank page** when Activity is switched off for the company. | NAV-03 | High |
| B-12 | **Delete transaction can fire twice**, and the row vanishes before the server confirms. | PERF-14 | High |
| B-13 | **"Save current filters…" forgets the tier and the search**, and applying the view resets the tier. | FORM-07 | Medium |
| B-14 | **Time filter → "Custom"** applies 18:00–06:00 straight away, before you press Apply. | PERF-19, FORM-17 | Medium |
| B-15 | **The Add Driver wizard throws away typed work** when closed with Escape or a click outside. It also overwrites the saved draft with blanks and drops the licence photos. | FORM-06 | High |
| B-16 | **Invite driver accepts a bad email** (for example "not-an-email") and creates the invite. | FORM-14 | Medium |
| B-17 | **The home address search shows stale results.** It searches on every key press, so an old answer can overwrite a newer one. | PERF-22 | Low |
| B-18 | **The licence date is one day apart** between the header (Mar 30) and Profile (Mar 29). Looks like a time-zone bug. | COPY-22 | Medium |
| B-19 | **Progress bars never receive their value**, so screen readers get no number. Shared `ui/progress.tsx`. | A11Y-12 | Medium |
| B-20 | **Courier rows can't be opened from the keyboard.** | A11Y-04 | High |
| B-21 | **Driver search ignores phone and licence number**, even though both show in the row. | NAV-07 | Medium |
| B-22 | **"Claim Existing Driver" pop-up can never open.** Nothing calls it, so it's dead code. | FORM (outside), COPY (outside) | Low |
| B-23 | **Payments Log columns don't line up.** "Description" and "Status" are always blank, and "Cash returned" sits under "Method". | LAY-19 | Low |
| B-24 | **Pending invites pop-up has two "Close" buttons.** | COPY (outside) | Low |
| B-25 | **Couriers search with no match says "No couriers yet. Invite your first courier"**, which is the wrong advice. | PERF-24 | Low |
| B-26 | **Couriers ↔ Drivers tab switch is skipped by browser Back.** | NAV-16 | Low |
| B-27 | **An unknown tab name stays in the address bar** while Overview shows. | NAV-19 | Low |

**Check on live first.** The test copy can't tell whether these are real:

| # | What was seen | Codes |
|---|---|---|
| C-01 | "Period Earnings" shows 2 different numbers for the same week: J$56,980 on Overview, J$70,130 in Earnings History. | COPY (outside) |
| C-02 | Earnings "Breakdown by Platform" says "No completed trips" while Earnings History shows 28 trips. This could be the loading problem in R-07. | FORM (outside), PERF-09 |
| C-03 | A cash entry marked "Untagged — Edit to tag" can't be tagged: no week picker shows, and Update only says "Select a Settlement Week". This may come from the known Cash Wallet direct-link gap below. | FORM-03 |
| C-04 | "Couldn't load driver overview KPIs" and "Couldn't load driver trips" warnings appear on every driver page. The test copy's server was failing at the time. | LAY/NAV (outside) |

**Already being fixed in another session.** Opening Cash Wallet from a direct link shows no weeks. This is on branch `fleet-null-trim-wallet`, from the [fix-fleet-vehicles-crash](#local_02ce949b-8c63-4cda-b3bc-19c3de9dccae) session.

---

## Part 2 — Not live bugs (caused by the test copy's fake data)

- **FORM-01 "Remove from Fleet always fails (403)"** — **Cause: test data. Not a live bug.**
  - The fake drivers' ids didn't match their sign-in ids. The seed has been fixed since.
  - One real part stays: when the check fails, the pop-up has no "Try again" button. See R-27.
- **COPY-01 "Type testfleet-driver@local.test" in the Remove pop-up** — **Cause: test data. Not a live bug.**
  - The fake drivers had no names, so the box fell back to the email.
  - On live it asks for the driver's name. The wording "Something is still open" is still a words item (R-27).
- **Every driver shows Vehicle "Unassigned"** (LAY, outside) — **Cause: test data.**
  - The test copy's vehicle list was failing (500).
  - One real part stays: when the vehicle list fails, the page says nothing (R-07).
- **Every car is "Pending catalog — cannot assign"** (FORM-18) — **probably test data**, because the fake cars weren't approved yet.
  - The design point stays: when no car can be picked, the pop-up should say why and what to do (R-29).

**Not reviewed at all:**

- The **Activity** tab, because it's switched off on the test copy.
- The **Couriers** tab live, because the test company has no delivery line.
- **Write off** and **Pay driver** live, because no week had money owed. These were checked in code only.
- **Document preview** live, because the fake drivers have no documents.

---

## Part 3 — Redesign items

### 3.1 Phone fit and tab strips

**R-01 The driver's tabs run off a phone screen.** High · PERF-12, A11Y-01, LAY-01
- At 390 px wide, "Cash Wallet" and "Profile" are off-screen and can't be reached.
- The whole page also scrolls sideways.
- **Fix:** one tab strip that scrolls on its own, keeps the chosen tab in view, and has 44 px tall tabs on phones.

**R-02 The Cash Wallet payments table is cut in half on a phone.** High · PERF-13, LAY-02
- The Amount column (the money) can't be seen.
- **Fix:** below tablet width, show one card per entry: date and week on line 1, description on line 2, amount on the right.

**R-03 Financials sub-tabs spill out of their box.** High · LAY-03
- On a phone they paint over the period filter.
- **Fix:** one scrolling strip, with the period filter on its own line above it.

**R-04 Three different tab styles and two copies of the date picker in one flow.** Medium · LAY-15
- **Fix:** keep the pill style for the main tabs only.
- All sub-tabs (Financials, Cash Wallet, Profile) get one shared style that is clearly visible in dark mode.
- Remove the second "Financials period" chip, because the toolbar already sets the period.

**R-05 The driver toolbar breaks between phone and desktop widths.** Medium · LAY-14, PERF-19, A11Y-08
- "Add note" ends up alone on its own line.
- The time filter shrinks to an unlabelled clock icon.
- **Fix:**
  - "Back to Drivers" goes first.
  - All controls sit in one wrapping row underneath, all the same height.
  - The time filter always shows its words.

**R-06 Touch targets are too small.** Medium · PERF-25, A11Y-24, LAY-13
- Row icons, week buttons, Verify, the row menu and checkboxes are 12–36 px.
- **Fix:** every tap target is at least 44 px on phones. Checkboxes stay normal size with a 44 px tap area around them; they shouldn't become a big grey square.

### 3.2 Loading, failing and offline

**R-07 Every block needs 4 clear states: loading, loaded, empty and failed.** High · PERF-02, 03, 04, 07, 08, 09, 10, 11, 15, 21, 24; A11Y-20
- This is the design side of bug B-04.
- **Fix:**
  - While loading, show grey placeholder shapes. Never show "J$0.00", "0 hours", "No activity" or "Great job".
  - On failure, show "Couldn't load … — Try again" with a button, and dashes instead of numbers.
  - Show the empty message only for a real empty.
  - Screen readers hear "Loading drivers…".

**R-08 Losing the internet connection is silent.** High · PERF-01
- **Fix:** one calm banner on every screen, phones included: "You're offline. Showing what was last loaded." It changes to "Try again" when the connection is back.

**R-09 Changing the week wipes the tab back to placeholders.** Medium · PERF-05
- **Fix:** keep the old numbers on screen, dimmed, with a small "Updating…" note until the new week arrives.

**R-10 The Activity tab's error hides its own Period and filter controls.** Medium · PERF-16
- Export also fails silently.
- **Fix:** keep the controls, show the error underneath, and show a message when export fails.

**R-11 Motion is too long and ignores "reduce motion".** Low · PERF-18
- The page fades in for half a second, and "TERMINATED" pulses forever.
- **Fix:**
  - Use a short 0.2-second fade.
  - Nothing pulses for ever.
  - When the phone or computer asks for reduced motion, nothing animates.

**R-12 Big actions have no progress or partial-failure report.** Medium · PERF-23, FORM-02
- Examples: bulk status change for 40 drivers, and creating a driver.
- **Fix:**
  - Show "Updating 12 of 40…".
  - If some fail, show "Updated 31, 9 failed — Try again".
  - Show the server's real reason when creating a driver fails (PERF-26, FORM-15).

### 3.3 Drivers list

**R-13 The list shows who drivers are but not how they're doing.** High · LAY-04
- The subtitle promises earnings, and the numbers are already loaded, but no column shows them.
- **Fix:**
  - Add **Earnings (this period)**, **Trips** and **Acceptance** columns, right-aligned.
  - Narrow the Tier column.
  - Vehicle takes the leftover space.

**R-14 Bulk "Set Inactive" changes many drivers with no check.** High · FORM-02
- **Fix:** a confirm that names the count and the effect: "Set 10 drivers to Inactive? They stop getting trips." Then show progress (R-12).

**R-15 The list forgets its place.** High · NAV-01
- Search, filters, page and the chosen saved view are not kept in the link.
- **Fix:** keep them all in the address, so reload, copy-link and Back return the same list.

**R-16 The filter row is ragged.** Medium · LAY-10, LAY-08, COPY-20
- It mixes 2 control heights and wraps to 3 rows on a tablet.
- The selected "All" pill is black, or white in dark mode, next to an indigo button.
- **Fix:**
  - Give every filter control one height.
  - Use a clear 2-line layout below desktop: filters, then search.
  - Show the selected filter in the one accent colour.
  - The first option says "All statuses".
  - The search box says "Search by name, phone or email".

**R-17 Empty results give no way out.** Medium · FORM-19, NAV-22, LAY-12, COPY-17
- **Fix:** one designed empty state with an icon, one line and a button.
  - **No match:** "No drivers match "zzz"", with Clear search and Clear all filters.
  - **Empty fleet:** "No drivers yet", with an Invite driver button.
- Keep the column headers still when the list is empty.

**R-18 Row actions disappear at tablet width and are unlabelled.** Medium · LAY-05, A11Y-03, A11Y-05, A11Y-25
- **Fix:**
  - Keep the actions column pinned on the right.
  - Name every icon button ("View Andre Campbell", "More actions for Andre Campbell").
  - The table must stay a real table for screen readers.

**R-19 The row's small details are 10 px grey and cut off.** Medium · LAY-11, A11Y-10, COPY-21
- **Fix:** at least 12 px, darker grey, and human wording: "Licence TC000107919 · Expires 30 Mar 2027". Drop "Since …" from the row.

**R-20 The phone list hides "Dispatch blocked".** High · COPY-10
- **Fix:** the phone card shows the same "Dispatch blocked — licence expired" chip as the desktop row.

**R-21 Saved views.** Medium · PERF-27, FORM-20, COPY-19
- Deleting a view is instant, with no undo.
- The feature has 4 names.
- **Fix:**
  - Delete, then show "View deleted · Undo".
  - Call it "Saved views" everywhere.
  - The save pop-up lists exactly what it will save (this needs bug B-13 fixed).

**R-22 Duplicate and unclear row menu items.** Low · NAV-21, FORM-21
- "View Analysis" does the same as the eye icon.
- "Add note" opens the driver instead of a note box.
- **Fix:**
  - Rename "View Analysis" to "Open driver".
  - "Add note" opens a small note pop-up, both from the row and from the driver's page.

### 3.4 Driver page — header

**R-23 The header shows raw IDs.** High · COPY-03, LAY-21
- Examples: "ID: a7e50001-…", "Uber UUID", "InDrive UUID".
- **Fix:** remove the UUID lines. Show one short "Account ID …900003" with a copy button.
- "Member since" stays on one line, and the hero goes to 3 columns only on wide screens.

**R-24 "TERMINATED" in red capitals, pulsing.** High · COPY-04, PERF-18
- It sits next to a banner about "terminated assets" and "data drift".
- **Fix:**
  - Badge: "Inactive", calm and not pulsing.
  - Banner: "This driver is inactive. Collect and switch off their fuel card. Any cash they still hold can still be logged here."

**R-25 The rating is too pale to read.** High · A11Y-09
- Amber on white measures 2.1:1.
- **Fix:** darker amber for the number. The star can stay bright.

**R-26 Tier looks the same for every tier on the driver page.** Medium · LAY-09
- **Fix:** one shared tier badge for list and page, with Platinum, Diamond, Gold, Silver and Bronze each in its own colour.
- Normal case ("Gold"), never capitals.
- This needs bug B-05 fixed first.

**R-27 Remove from fleet and Assign car exist only on the list.** High · NAV-02, FORM-01 (real part), COPY-01 (wording)
- **Fix:**
  - The driver's page gets a "⋮" menu with **Assign car** and **Remove from fleet**, using the same pop-up as the list.
  - The vehicle in the header links to that car.
  - The Remove pop-up gets a "Try again" button when its check fails.
  - Use plain words: "This driver still has things open. To confirm, type their name."
  - Escape closes it (A11Y-23), and its button is styled as dangerous.

### 3.5 Overview tab

**R-28 Cards and their pop-ups explain the database, not the driver.** High · COPY-05, COPY-16, LAY-22
- Examples: "ledger_event:*", "payments_driver.csv", "read model", "Cash washed", "Rider Cx".
- **Fix:**
  - Use plain titles and one plain sentence per card (see the Glossary).
  - Put the technical detail behind a "How is this worked out?" link.
  - The earnings pop-up must not cut its last row.
  - An empty platform says "No Uber trips this period".

**R-29 The card grid has an empty hole.** Medium · LAY-16
- 5 cards sit in 3 columns, on Overview and Service Quality.
- **Fix:** no empty cell. Either one card spans the row, or use a layout of 4 or 2.

**R-30 Money doesn't line up.** Medium · LAY-17, A11Y-19
- **Fix:**
  - Every money figure uses even-width digits and is right-aligned under its heading.
  - The card title is the heading, not the number.

**R-31 The KPI card's hidden name hides the amount.** Medium · A11Y-21
- **Fix:** a screen reader hears "Period earnings: J$5,519.63. Open breakdown".
- Move the small ⓘ out of the clickable card.

### 3.6 Financials, Service Quality, Cash Wallet, Profile

**R-32 Finance words no manager uses.** Medium · COPY-15
- Examples: "Ledger Gross", "True Settlement", "Net Take-Home", "1. 2. 3. Bottom line".
- **Fix:** use the Glossary words, with plain headings such as "Fare", "Cash" and "Who owes whom".

**R-33 Service Quality labels.** Medium · COPY-24, COPY-32
- **Fix:**
  - Labels: "Rating", "Trips completed", "Trips accepted", "Cancellations".
  - Targets: "Target 95%" and "Target under 5%", with no ">" or "<".
  - Each row shows a date, not a trip id.
  - Drop "Great job!".

**R-34 Cash Wallet buttons all look the same.** Medium · FORM-11, LAY-18
- "Write off" looks as safe as "Details".
- Money buttons are green while other main buttons are indigo.
- A disabled "Record Payout" looks broken.
- **Fix:**
  - One main button colour.
  - Green only means "settled".
  - Write off is styled as dangerous.
  - A disabled button says why ("Nothing owed this week").

**R-35 Paying a driver is one click with the full balance already filled in.** Medium · FORM-10
- **Fix:** a final check: "Pay Andre J$5,836.20 by bank transfer for Nov 2 – Nov 8?"

**R-36 The Delete and Undo pop-ups don't say what they remove.** High · FORM-09, COPY-08
- **Fix:** name the amount, week and effect, with a button that matches.
  - "Undo this payout? J$5,836.20 goes back onto what the fleet owes for Nov 2 – Nov 8." → **Undo payout**
  - The same pattern for Undo write-off and Delete entry.

**R-37 Cash Wallet warnings talk about deployments.** High · COPY-06, COPY-07
- Example: "redeploy fleet-server".
- **Fix:**
  - "We couldn't save this cash. Try again. If it keeps failing, contact support."
  - Drop the "server update is deployed" note.

**R-38 The Cash Wallet tables aren't real tables, and "Financial Records" crowds its switch on a phone.** Medium · A11Y-11, LAY-20
- **Fix:**
  - Use real tables with column headings.
  - On a phone, the heading goes on its own line and the switch goes full width underneath.

**R-39 Licence expiry can't be updated, but the app says to update it.** Medium · FORM-13, COPY-23
- The driver stays blocked with no way out.
- **Fix:**
  - The licence card gets an "Update licence" button that opens a small form: number, expiry and photo.
  - Wording: "This driver's licence has expired. They can't take trips until it's renewed."

**R-40 Document preview has 3 gaps.** Low · PERF-21, FORM-22
- It shows no loading state, no error, and can't show PDFs.
- **Fix:**
  - Show a spinner, then the document at a fixed size.
  - Show "Couldn't load — Open in new tab" if it fails.
  - PDFs show as PDFs.

**R-41 Notes problems.** Medium · FORM-12, PERF-20, FORM-23d
- "Assign to (user id)" is a free-text box.
- "Add note" doesn't put the cursor in the box.
- Read-only details look editable.
- **Fix:**
  - Pick the person from a list.
  - "Add note" puts the cursor in the box.
  - Read-only fields look read-only.
  - Users who can't write notes are told why.

**R-42 The platform filter stays on for tabs where it changes nothing.** Medium · FORM-16
- **Fix:** like the time filter, it shows as paused, with "Applies to Overview and Service Quality only".

**R-43 The Trip ↔ Ledger diagnostic button sits in the main toolbar.** High · COPY-09
- It is developer tooling and shows raw JSON.
- **Fix:** move it out of the manager's view into an admin or support menu. If it stays, rename it "Check trips and money match" and give the result in words.

### 3.7 Pop-ups, forms and adding people

**R-44 Add Driver form.** Medium · A11Y-17, FORM-15, FORM-23c, COPY-26
- Labels aren't attached to their boxes.
- "Required" is only a red star.
- Errors come one at a time in a pop-up message.
- **Fix:**
  - Attach every label to its box and write "(required)" in words.
  - Mark all missing fields at once, next to each field, and jump to the first.
  - "Back" returns to the front-photo check.
  - Use the plain messages from COPY-26.

**R-45 Invite and Pending invites.** Medium · FORM-19, FORM-23a, COPY-28
- **Fix:**
  - The empty state has an "Invite driver" button.
  - "Cancel invite" asks first or offers undo.
  - Dialog wording: "Create invite code".
  - Drop "Roam Tag" from the driver wording.

**R-46 Assign car with nothing assignable.** Medium · FORM-18
- **Fix:** when no car can be picked, show one message saying why and a link to where it's fixed.
- Say "Approval pending" instead of "Pending catalog".

**R-47 Pop-ups don't return focus.** Medium · A11Y-15, A11Y-13
- When a pop-up closes, the keyboard focus doesn't go back to the button that opened it.
- The week picker ignores Escape and has 25 tab stops.
- **Fix:**
  - Focus goes back to the opening button.
  - The week picker closes with Escape and moves with the arrow keys.

**R-48 Platform filter menu.** Medium · A11Y-07
- A screen reader can't tell which platforms are ticked.
- **Fix:** use proper tick-box menu items.

### 3.8 Getting around

**R-49 Sub-tabs and the Cash Wallet view are not in the link.** Medium · NAV-09, NAV-10, NAV-11
- **Fix:** each sub-tab has its own address, for example `/financial/settlement`, `/profile/notes` and `?view=ledger`, so reload and Back keep it.

**R-50 Opening a driver from Driver Settlements lands on Overview.** Medium · NAV-12
- **Fix:** it opens Cash Wallet on the week you clicked.

**R-51 The top search only searches vehicles.** Medium · NAV-13
- Typing a driver's name goes to Vehicles.
- **Fix:** names and phones go to Drivers and plates go to Vehicles. Otherwise label it "Search vehicles".

**R-52 Vehicles never links to its driver.** Medium · NAV-14
- **Fix:** the driver's name on a car opens that driver.

**R-53 On a phone, the bottom section bar sits below the screen.** High · NAV-08
- **Fix:** pin it inside the screen.

**R-54 Top jobs take too many clicks.** Medium · NAV top jobs
- **Fix:**
  - The row menu gets **Log cash**, **Pay driver** and **This week**, which open straight on the right week (see table below).
  - The driver's page gets Assign car and Remove (R-27).

**R-55 It's never clear where you are.** Low · NAV-23, NAV-24, A11Y-22, A11Y-16
- **Fix:**
  - The browser tab title reads "Andre Campbell · Drivers · Roam Fleet".
  - Add a "Skip to content" link.
  - Give the two menus different names.
  - The Drivers/Couriers switch must work properly with screen readers.

### 3.9 Look, colour and dark mode (across the section)

**R-56 Almost no control shows where keyboard focus is.** High · A11Y-02
- **Fix:** a clear 2 px indigo ring on every button, box, tick-box and menu, in both themes.

**R-57 Dark mode has no single surface scale.** Medium · LAY-06
- Cards are darker than the page, and the header card is the same colour as the page.
- **Fix:** page darkest, cards one step lighter, raised rows one step lighter again, using one colour family.

**R-58 The main button's text goes dark in dark mode.** Medium · LAY-07, A11Y-10
- "Add Driver" is nearly black on indigo.
- **Fix:** white text on every indigo button in both themes.

**R-59 Text too pale.** Medium · A11Y-10
- This covers grey small print, the green "License clear" badge, the green "Clear" label and the dimmed time filter.
- **Fix:** every piece of text reaches the normal readable contrast in both themes.

**R-60 Labels and names screen readers need.** High · A11Y-06, A11Y-14
- The filter drop-downs have no names.
- Avatar photos have no description.
- **Fix:**
  - Every filter has a fixed name ("Filter by status").
  - Avatar photos are marked as decoration.

**R-61 The page breaks at 200 % text size.** Medium · A11Y-18
- **Fix:** the pager and the phone cards wrap instead of cutting text off.

### 3.10 Words across the section

**R-62 One action, many names.** Medium · COPY-13, COPY-14, COPY-18, COPY-29, COPY-30, COPY-31, COPY-34, COPY-02, COPY-25, COPY-27, COPY-33
- **Fix:**
  - Use the Glossary below everywhere.
  - Use sentence case on every button ("Add driver", "Pay driver").
  - Show money as **J$5,836.20** and negatives as **−J$**.
  - Week ranges use an en dash: "Nov 2 – Nov 8, 2026".
  - Write "…" everywhere, not "...".
  - Paging reads "Page 1 of 1" and "Previous / Next".
  - Every error says what to do next.
  - Export shows a message and uses plain column names.

---

## Glossary — one word per thing

| Thing | Use | Never |
|---|---|---|
| A person on the roster | **Driver** | asset, resource, profile |
| Driving permit | **Licence** (one spelling) | License |
| Cash the driver still has | **Cash still held** | outstanding cash, cash collected, cash with driver |
| Cash handed in | **Cash returned** | cash logged, cash received |
| Fleet pays the driver | **Pay driver** (the record is a *payout*) | Record Payout, Net Take-Home |
| Company forgives cash | **Write off cash** (record: *write-off*) | Write Off |
| Money the fleet owes | **Fleet owes** | net payout owed |
| Money the driver owes | **Driver owes** | fleet cash cut |
| Monday–Sunday | **Settlement week** | pay week, financials period |
| Week label | **Nov 2 – Nov 8, 2026** | ISO dates, hyphen |
| Licence problem | **Dispatch blocked** / **Licence expired** | TERMINATED, blocker |
| No car | **Unassigned** | no vehicle |
| Notes to chase | **Follow-ups due** | overdue notes |
| Filter presets | **Saved views** | views, filter views |
| Tier | **Gold / Silver / Bronze / Diamond / Platinum** | GOLD, SILVER |
| Money | **J$5,836.20** | $5,836.20, 5836.2 |
| Logging cash | **Log cash** | Log Cash Payment, Log New Payment |

---

## Top jobs — clicks today vs proposed (starting on `/drivers`)

| Job | Today | Proposed |
|---|---|---|
| Add a note | 1 | 1 (opens a note pop-up) |
| Check a driver's week | 2–3 | 1 (row menu → This week) |
| Log cash | 3 | 2 (row menu → Log cash, week already picked) |
| Pay a driver | 3 | 2 (row menu → Pay driver, week already picked) |
| Assign a car | 4 | 2 from the driver's page |
| Remove a driver | 4 | 2 from the driver's page |
| Open a driver from Settlements | 1, but lands on the wrong tab | 1, lands on Cash Wallet for that week |

---

## Keep these — the experts said they already work well

- **Log cash, Write off and Record payout pop-ups:**
  - real "Saving…" state
  - no double submit
  - typed work kept on failure
  - clear errors
  - "Confirm receipt" wording
- **Activity tab:**
  - placeholders
  - Try again
  - "…" instead of 0
  - honest "data as of" footer
- **Settlement sub-tab:** "Updating fuel deductions…" while it refreshes.
- **Money cards** show "—" and "Ledger incomplete" instead of J$0.00 when data is missing.
- **Grey placeholder shapes** match the real content, so the first load doesn't jump.
- **The period sits in the link** (`?from=…&to=…`), and every main tab has its own address.
- **Browser Back** walks the tabs sensibly, and the list keeps its search when you come back.
- **The phone list** turns into cards with 44 px controls.
- **The week picker** isn't clipped, and its month and year buttons are 44 px.
- **The Remove pop-up:**
  - names the blocker ("Cash is still held — J$24,850.00")
  - starts on Cancel
  - keeps the button off until the name is typed
- **Status is never colour alone.** Every chip has a word.
- **Charts** have a text version for screen readers.
- **Spacing rhythm:**
  - 24 px between blocks
  - 24 px card padding
  - 16 px gaps
  - calm light-mode surfaces
- **"Record payout"** explains in plain words that it doesn't count as cash collected.
