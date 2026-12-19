# Roam Driver redesign — UX review findings

**Read this first:** these are the findings that shaped the redesign prompts. They are **review-only**; no app code was changed. The test copy at `http://127.0.0.1:5182` was checked live as a fleet driver at **393 × 852**, in dark and light. Code checks were read-only in the `driver-redesign` worktree. Screenshots were kept outside the repo and deleted after the walk.

**Scope checked:** fleet-driver, rideshare-only screens mapped in [driver-redesign-progress.md](driver-redesign-progress.md). That includes Home, passenger-ride overlays, Trips, manual Start Trip, Earnings, Fleet Settlement, Expenses (fuel, tolls, repair/other), My Vehicle, Vehicle Handover, Car kit, reports, service papers, work orders, Profile, Fleet invites, Documents, Tolls to dispute, Settings and account deletion. **Not checked as build scope:** independent-only Tax Center and Insurance, delivery/courier screens, passenger-app screens, driver admin portal, and the notification feature (which does not exist yet).

**Scope decisions from the review**

- **Keep** fleet Start Trip in the fleet redesign: it is a fleet-only manual walk-up trip on Home and already has offline designs. It is kept visibly separate from passenger rides and does not read as Roam trip earnings.
- **Keep** Tolls to dispute in scope: it is a fleet-only Uber underpayment flow in the real menu when the company flag is on.
- **Cut from the drawing** independent-only Tax Center and Insurance Center, delivery/courier surfaces, Roam Rides passenger screens and the driver admin portal.
- **Do not invent** a notification screen: the bell is a toast-only placeholder. The redesign removes it until a real list and read state exist.
- **Reuse, do not redraw:** the opening 33 blocks and offline 34 blocks. Offline hand-over captions are the exception for wording alignment (below).

## Journey and edge-case notes (pm-journeys)

| Journey | What works | Where it leaks or stops | Design response |
|---|---|---|---|
| Start a passenger ride | Request → accept → en route → arrived → on trip → payment is covered by live overlays and survives refresh on the saved copy | **Arrived has no Cancel and no alternate way to start when a PIN cannot be supplied**; expired request offers have no clear exit; some controls are "coming soon" toasts | Add Cancel to Arrived, reuse one cancel sheet, give expired offers a clear end state; wire Call/Navigate/Message or remove the control |
| Log fuel or a repair bill | Photo-first fuel, toll reader and receipt reader avoid typed money; offline queue exists | **Camera kill during a receipt resumes into Fuel**, losing the chosen Maintenance/Other category; the list never shows Maintenance/Other after save | Persist category with the draft; default Expenses to All and display all four categories |
| Hand over the car | Photo + odometer + kit go as one queued item; My Vehicle has a hand-over row offline | If the first eligibility read fails, the hook writes `needsCheckIn=false`, so the forced hand-over disappears; only a later successful read recovers it | Keep an unknown/retry state and the saved requirement; never treat a failed read as "no hand-over due" |
| Send a service paper or follow a repair | Scan → who paid → sent → paper list → work order states exist | No "Open my settlement" link on paper detail in its actual host; old states and two report funnels can look alike; many "one big page" loaders | Keep kit and car-problem reports distinct; expose the settlement explainer without a dead link; use section 01 loading patterns |
| Get paid and check cash | Earnings, cash settlement and weekly earnings use server totals; Read-only saved copy exists | Two surfaces are both called "Earnings", with no cross-link; settlement money labels are hard to scan; many money strings use "$" not "J$" | Name them "Roam trip earnings" and "Weekly earnings"; link the cash card to settlement; always J$ |
| Leave a fleet | In-fleet card, blockers, typed-name guard and Accept/Decline exist | **The blocker state asks the person to type their name while still saying blockers remain**; Confirm leave is then clickable even though nothing was cleared; this reads as a trick | Blocked state has no confirm action; after blockers clear, show the name step on its own |

---

## Navigation — expert findings

### NAV-01 Pages are not URLs; refresh and Back lose the place — High
- **Seen:** live + code
- **Where:** [DriverShell.tsx:89](../apps/driver/src/components/layout/DriverShell.tsx#L89-L96), [DriverShell.tsx:275](../apps/driver/src/components/layout/DriverShell.tsx#L275-L351), [DriverShell.tsx:570](../apps/driver/src/components/layout/DriverShell.tsx#L570-L573)
- **Now:** every main tab is stored only in `useState`; the URL remains `/` after opening Home, Earnings, Trips, Profile, Expenses, Settings and every subpage. Reloading resets to Home; browser Back exits rather than returning to the previous tab/sheet. Only `/car-kit` is read from the path.
- **Fix:** make the main page, tab/filter/selected record part of the route history (one route helper per page); keep dialogs as history entries that close on Back; reloading a copied URL must reopen the same view.
- **Touches:** [DriverShell.tsx:89](../apps/driver/src/components/layout/DriverShell.tsx#L89-L96), [Navigation rules](driver-redesign-progress.md#build-order-and-prompt-files).

### NAV-02 Four "coming soon" controls are dead ends — Medium
- **Seen:** live + code
- **Where:** [DriverShell.tsx:438](../apps/driver/src/components/layout/DriverShell.tsx#L438); [TripDetailsSheet.tsx:209](../apps/driver/src/components/trips/TripDetailsSheet.tsx#L209); [EnRoutePickupPanel.tsx:228](../apps/driver/src/components/rides/EnRoutePickupPanel.tsx#L228); [OnTripPanel.tsx:233](../apps/driver/src/components/rides/OnTripPanel.tsx#L233)
- **Now:** Notifications, Call, Safety and "I had an issue with this trip" only show a toast saying something is "coming soon". They look like real controls and leave the person with nothing done.
- **Fix:** remove or hide the bell and any placeholder control from the redesign; keep only Call/Navigate/Message/Get help once each has a real phone, navigation or help destination. No "coming soon" buttons.
- **Top-job effect:** one tap that promises a safety/support route and delivers a toast is worse than no button.

### NAV-03 Home for a non-pilot driver is a passive dead end — High
- **Seen:** live + code
- **Where:** [DriverHomeDashboard.tsx:130](../apps/driver/src/components/home/DriverHomeDashboard.tsx#L130-L134), [DriverHomeDashboard.tsx:175](../apps/driver/src/components/home/DriverHomeDashboard.tsx#L175-L179)
- **Now:** the live account shows the same unavailable sentence twice (under the status orb and in a card below): "Passenger trips aren't available for your account yet. Ask your fleet if you should be on the dispatch pilot." There is no button, no request path, no explanation of what to do. The screen around it still displays stats and a purple Start Trip button.
- **Fix:** show one calm "Passenger trips aren't available for you yet" card with one working "Get help" action (the existing help destination); do not repeat the message or leave it as text-only advice.
- **Seen on 393 dark/light:** `01-home.png`, `16-home-light.png` during the walk (temporary, not shipped).

### NAV-04 Two destinations both look like "Earnings" and have no link — Medium
- **Seen:** live + code
- **Where:** [DriverShell.tsx:289](../apps/driver/src/components/layout/DriverShell.tsx#L289-L314); [FleetSettlementPage.tsx:115](../apps/driver/src/components/fleet/FleetSettlementPage.tsx#L115-L135); [IndependentEarningsPage.tsx:55](../apps/driver/src/components/independent/IndependentEarningsPage.tsx#L55-L129)
- **Now:** the bottom tab "Earnings" shows Roam trip earnings (cash/digital/debt, cash in hand, activity). The menu's Fleet Settlement has a tab also called "Earnings" with Earned/Deductions/Net from another source. Both look like the same money; neither links to the other.
- **Fix:** keep both jobs but name them differently in the UI ("Roam trip earnings" vs "Weekly earnings"), add the cash-card link from Earnings to Cash settlement, and put a one-line cross-link/description on both screens.
- **Prompt response:** section 03 screens 1–5; section 02's cash result links back to cash settlement in builder notes.

### NAV-05 Back buttons ignore where you came from — Medium
- **Seen:** code
- **Where:** [DriverShell.tsx:297](../apps/driver/src/components/layout/DriverShell.tsx#L297-L314), [DriverShell.tsx:295](../apps/driver/src/components/layout/DriverShell.tsx#L295-L296), [DriverShell.tsx:350](../apps/driver/src/components/layout/DriverShell.tsx#L350-L351)
- **Now:** Expenses Back always goes Home; Fleet Settlement Back always goes Earnings; Documents and Fleet invites always go Profile. If you opened them from the menu or from Home, Back does not return there. Details/drawers on some pages are modal overlays with their own Close, while Trips details is another pattern.
- **Fix:** use one navigation stack: Back/Dismiss closes the top overlay, then returns to the exact opener (including its search/filter/scroll); "Back to X" remains a labelled secondary action only when there is a different intended parent.
- **Prompt response:** section prompts use consistent secondary Back and explicit Back labels; URL work is in FOR CLAUDE, not a new drawing.

### NAV-06 The top bar changes identity and actions between tabs — Medium
- **Seen:** live + code
- **Where:** [DriverShell.tsx:396](../apps/driver/src/components/layout/DriverShell.tsx#L396-L445), [DriverShell.tsx:456](../apps/driver/src/components/layout/DriverShell.tsx#L456-L488)
- **Now:** Home and utility pages show Menu; Trips and Profile hide Menu and show an initial avatar plus a bell; Earnings has refresh and an avatar; some tabs lose the wordmark. Profile is also reachable from a top-left initial circle, which can be mistaken for the menu button.
- **Fix:** draw and build the shared app frame in every file (48px Menu left, wordmark centre, theme + saved-items right; bottom bar Home/Earnings/Trips/Profile) and remove the avatar/bell shortcuts; Profile stays on the bottom bar.
- **Prompt response:** all nine prompt files repeat the same APP FRAME block.

### NAV-07 Trips hides saved history after 30 days with no path to older saved trips — Medium
- **Seen:** code
- **Where:** [IndependentTripsPage.tsx:40](../apps/driver/src/components/independent/IndependentTripsPage.tsx#L40-L42); [useIndependentTrips.ts:56](../apps/driver/src/hooks/useIndependentTrips.ts#L56-L98)
- **Now:** the phone keeps up to 8 weeks / 100 trips, but the page filters everything older than 30 days before showing anything; the date picker cannot bring those older trips back. "Showing last 30 days" sounds like a limit, not a choice.
- **Fix:** let the date filter cover the full saved range and add an "All saved trips" quick option beside "Last 30 days"; show the real range when "All" is active.
- **Prompt response:** section 02 Screen 2 and its FOR CLAUDE.

### NAV-08 Direct `/car-kit` URL bypasses the fleet car-kit switch — Low
- **Seen:** code
- **Where:** [DriverShell.tsx:89](../apps/driver/src/components/layout/DriverShell.tsx#L89-L95); [DriverShell.tsx:337](../apps/driver/src/components/layout/DriverShell.tsx#L337-L343); [MyVehicle.tsx:73](../apps/driver/src/components/independent/MyVehicle.tsx#L73-L120)
- **Now:** My Vehicle checks the fleet inventory flag before showing "My car kit", but opening `/car-kit` directly starts the car-kit page regardless. The same feature can appear or disappear by how you entered.
- **Fix:** run the same feature-flag guard in the `/car-kit` branch and show the common "This isn't switched on for your company" block with Back; do not let a URL bypass the switch.
- **Prompt response:** section 06 FOR CLAUDE; the prompt does not draw the hidden bypass state.

---

## Layout — expert findings

### LAY-01 Two visual systems are live at once: slate/blue old screens and emerald/mint new screens — High
- **Seen:** live + code
- **Where:** [DriverShell.tsx:373](../apps/driver/src/components/layout/DriverShell.tsx#L373-L392); [DriverShell.tsx:540](../apps/driver/src/components/layout/DriverShell.tsx#L540-L545); [IndependentProfilePage.tsx:493](../apps/driver/src/components/independent/IndependentProfilePage.tsx#L493)
- **Now:** Home, Earnings and Trips use slate surfaces, blue headings, 10px uppercase micro-labels, a pulsing teal status orb, and a purple/blue gradient Start Trip button. Fleet Settlement, Expenses, Car kit and Settings add further blue/indigo card variants. The opening and offline work is already emerald/mint/manrope-appearance, so moving between opening → Home looks like two different products. Light mode keeps slate-900 text-blue headers, not the warm mint canvas.
- **Fix:** apply the BRAND IDENTITY tokens and the shared cards/chips/buttons to **every** in-scope screen; replace raw `#004ac6`, `blue-*`, `indigo-*`, `bg-white`/`text-slate-*`, and the purple Start Trip gradient; the new prompt files are the spec, not a new palette.
- **Why High:** the owner's whole app is being redesigned; this is the difference users notice first across every tab.

### LAY-02 Information labels are often 10–11px all-caps; too small to scan on a phone — Medium
- **Seen:** live + code
- **Where:** [DriverHomeDashboard.tsx:31](../apps/driver/src/components/home/DriverHomeDashboard.tsx#L31), [DriverHomeDashboard.tsx:143](../apps/driver/src/components/home/DriverHomeDashboard.tsx#L143-L156); [DriverShell.tsx:600](../apps/driver/src/components/layout/DriverShell.tsx#L600); [IndependentProfilePage.tsx:179](../apps/driver/src/components/independent/IndependentProfilePage.tsx#L179-L190)
- **Now:** measured live: bottom-nav labels are 11px; Home's card labels ("TODAY'S EARNINGS", "ACCEPTED", "RATING") are 10px; Profile uses 11px ID and 10px status chips; the name is forced uppercase. This is below the brief's 13px helper/12px minimum and below comfortable phone reading.
- **Fix:** one type scale across the redesign: 28px page title, 18–22px section, 16px body, 15px labels, 13px helper/chip, 13px bottom-nav labels; sentence case only, names in their normal case, tabular numbers.
- **Prompt response:** BRAND IDENTITY's 12px helper floor plus every new screen's 28/22/17/16/15/14/13px choices.

### LAY-03 Home has two competing stories and no single focus — Medium
- **Seen:** live + code
- **Where:** [DriverMintHome.tsx:64](../apps/driver/src/components/home/DriverMintHome.tsx#L64-L90); [DriverHomeDashboard.tsx:83](../apps/driver/src/components/home/DriverHomeDashboard.tsx#L83-L181)
- **Now:** for the live account the eye goes to the large pulsing status orb, the huge low-contrast unavailable text, and the gradient Start Trip button; "Today's Earnings" and "Online time" sit in tiny cards at the top. On a pilot-ready screen the Start Trip button still sits above the rideshare status. The same unavailable message is repeated in two cards.
- **Fix:** one hierarchy: page title → online/rides status hero → two key numbers → one compact car row → secondary manual Start Trip card. Show the unavailable message once and remove the decorative orb.
- **Prompt response:** section 01 Screen 1–3.

### LAY-04 Long Expenses lists are an undifferentiated wall of identical rows — Medium
- **Seen:** live + code
- **Where:** [DriverExpenses.tsx:2383](../apps/driver/src/components/fleet/DriverExpenses.tsx#L2383-L2477)
- **Now:** the live Tolls filter rendered dozens of "Cash toll · … · J$… · Dec 18, 2026 · Logged" rows with the same date and no day headings, grouping or "Show more". The current code keeps up to 200 rows and maps all of them in one list. The specific duplication looks test-data-driven (**Cause: test data**), but the list still loses all scanability at real volume.
- **Fix:** group by day with a small day total, show the 5 most recent rows by default and a "Show all N logs" secondary control; keep status chips in a consistent right column; never fill the screen with all rows at once.
- **Prompt response:** section 04 Screens 1–3 and FOR CLAUDE.

### LAY-05 Empty and error blocks vary in size, so content jumps when they replace lists — Medium
- **Seen:** code
- **Where:** [IndependentTripsPage.tsx:117](../apps/driver/src/components/independent/IndependentTripsPage.tsx#L117-L124); [DriverExpenses.tsx:2374](../apps/driver/src/components/fleet/DriverExpenses.tsx#L2374-L2382); [FleetSettlementPage.tsx:136](../apps/driver/src/components/fleet/FleetSettlementPage.tsx#L136-L146)
- **Now:** Trips draws a centered spinner and dashed empty block; Expenses draws a single spinner line and plain text; Fleet Settlement swaps the whole page for a centered spinner. The same "loading/empty/failed" thing has a different footprint on each page, so the layout and eye position change between tabs.
- **Fix:** use the single shared state family in section 01: skeleton blocks matching the real card heights for loading; one centred icon/title/body/next-step block for empty; one calm error card with Try again; no full-page spinners. Keep the frame and header in place.
- **Prompt response:** section 01 Screens 5–8 plus page-specific words in every FOR CLAUDE.

---

## Forms and interactions — expert findings

### FORM-01 "Request Change" in Personal Information only shows a toast; the person still cannot change their details — Medium
- **Seen:** live + code
- **Where:** [IndependentProfilePage.tsx:443](../apps/driver/src/components/independent/IndependentProfilePage.tsx#L443-L450), [IndependentProfilePage.tsx:484](../apps/driver/src/components/independent/IndependentProfilePage.tsx#L484-L491)
- **Now:** both personal-detail and saved-bank "Request Change" buttons call `toast.message('Change requests are reviewed by support')` or "Contact support…"; no form, no ticket, no destination opens. Name/email/phone aren't editable; empty bank fields do have a real Save.
- **Fix:** remove the toast-only buttons. Keep personal details read-only with one plain "To change these, contact your fleet" line; let bank fields be edited and saved once, then show masked read-only values with the same contact line. If a real change-request form is added later, it must have fields and a send action before the button reappears.
- **Prompt response:** section 07 Screen 3.

### FORM-02 Maintenance and Other lose their category name on the next step — Medium
- **Seen:** live + code
- **Where:** [DriverExpenses.tsx:2556](../apps/driver/src/components/fleet/DriverExpenses.tsx#L2549-L2557), [DriverExpenses.tsx:2976](../apps/driver/src/components/fleet/DriverExpenses.tsx#L2976-L3145)
- **Now:** both "Maintenance" and "Other" open a page titled "Expense Details", step 2 of 2, with the same fields. The chosen category is not visible; only the old step heading differs ("Fuel Details" vs "Expense Details"). Going Back returns to the category picker but the person must remember what they chose.
- **Fix:** keep the chosen category as a clear chip/title on the form (e.g. "Receipt details · Maintenance") and provide a secondary "Change category" control that returns to the picker without clearing the receipt; show the chosen category in the success row too.
- **Prompt response:** section 04 Screen 14 and Screen 5.

### FORM-03 A camera kill while adding a repair receipt sends the draft into the Fuel flow — High
- **Seen:** code
- **Where:** [DriverExpenses.tsx:130](../apps/driver/src/components/fleet/DriverExpenses.tsx#L130-L144), [DriverExpenses.tsx:284](../apps/driver/src/components/fleet/DriverExpenses.tsx#L284-L287)
- **Now:** the camera resume handler maps `receipt` to a state that does not carry the saved category and then defaults to Fuel; because fuel is photo-first, the driver returns in the Fuel flow. A receipt being added as Maintenance/Other can resume under the wrong category, and the draft loses which job it was for.
- **Fix:** store the selected category with the receipt draft and resume to that category/step; if the category is missing, ask with the category picker rather than silently choosing Fuel. Keep the saved receipt photo and type.
- **Prompt response:** section 04 Screen 5 and FOR CLAUDE; this is a build fix, not a new drawn screen.

### FORM-04 Expenses has no "All" state, and saved Maintenance/Other rows never appear — Medium
- **Seen:** live + code
- **Where:** [DriverExpenses.tsx:297](../apps/driver/src/components/fleet/DriverExpenses.tsx#L297), [DriverExpenses.tsx:419](../apps/driver/src/components/fleet/DriverExpenses.tsx#L419-L423), [DriverExpenses.tsx:722](../apps/driver/src/components/fleet/DriverExpenses.tsx#L722-L746), [DriverExpenses.tsx:2269](../apps/driver/src/components/fleet/DriverExpenses.tsx#L2269-L2272)
- **Now:** the initial view says "Tap Fuel or Tolls", draws no rows, then sets a one-way filter: tapping the selected tile cannot clear it and there is no All. Meanwhile the data loader collects Maintenance and Other rows, but the display filter only admits Fuel/Tolls, so a saved repair bill never appears in the driver's list.
- **Fix:** default to an "All" segmented filter that shows Fuel, Tolls, Maintenance and Other; allow switching back to All at any time; keep the four category totals as shortcuts. One filter rule, one row renderer.
- **Prompt response:** section 04 Screens 1–3.

### FORM-05 "Leave fleet" asks for a name while blockers still exist — Medium
- **Seen:** live + code
- **Where:** [DriverFleetInvitesPage.tsx:120](../apps/driver/src/components/fleet/DriverFleetInvitesPage.tsx#L120-L156)
- **Now:** live, after tapping Leave fleet: "Something is still open. Type your name to leave." with blockers ("A fleet vehicle is still assigned", "Cash is still held from trips — J$135500.00") and an input + "Confirm leave" that becomes enabled as soon as the name matches, even though nothing is resolved. The message tells a person they can leave by typing while also saying they can't leave yet.
- **Fix:** while blockers exist, show the blocked state with a plain list and no name field or confirm action (back/get help only). After blockers are gone, show the name confirmation with its own clear title and disabled reason. Never enable the final leave button while blockers remain.
- **Prompt response:** section 07 Screens 5–6.

### FORM-06 Destructive account flow has no clear back-out at the final step — Low
- **Seen:** code
- **Where:** [delete-account.tsx:241](../packages/ui/src/delete-account.tsx#L241-L424); [DriverSettingsPage.tsx:34](../apps/driver/src/components/settings/DriverSettingsPage.tsx#L34-L48)
- **Now:** the shared dialog does have a confirm step and a back path, but its wording is generic across apps and the fleet driver's Settings screen has no visible link explaining that saved phone items block deletion until they are sent. The user can be surprised by an earlier refusal screen with no route back to the account screen.
- **Fix:** make the info screen explain saved items before the check, keep "Keep my account" as the clear secondary action at both steps, and return to Settings with focus restored if refused; do not offer deletion while the outbox cannot be read.
- **Prompt response:** section 09 Screen 3 plus FOR CLAUDE; offline screen 9 covers the refusal.

---

## Writing and microcopy — expert findings

### COPY-01 Money shows "$" on most screens, not "J$" — High
- **Seen:** live + code
- **Where:** [DriverHomeDashboard.tsx:17](../apps/driver/src/components/home/DriverHomeDashboard.tsx#L17-L19), [rides.ts:770](../packages/types/src/rides.ts#L770-L779); live Home, Earnings, Fleet Settlement, Expenses and Profile
- **Now:** live Home says "$0.00"; Earnings, settlement, expense totals and rows, and cash collection say "$…" while opening/offline design use "J$4,820.00". `formatMoneyMinor` formats JMD with the locale's `$` symbol; another formatter adds a bare `$` in settlement rows. With US dollars in the same product, this is ambiguous at a glance.
- **Fix:** route every money string through one display formatter that always prefixes **J$**, with thousands separators and two decimals, in both themes; do not accept bare `$` in any driver screen.
- **Prompt response:** every new prompt uses J$ only.

### COPY-02 "Dispatch pilot" is program jargon; the unavailable message is repeated — High
- **Seen:** live + code
- **Where:** [DriverHomeDashboard.tsx:130](../apps/driver/src/components/home/DriverHomeDashboard.tsx#L130-L134), [DriverHomeDashboard.tsx:176](../apps/driver/src/components/home/DriverHomeDashboard.tsx#L175-L179)
- **Now:** "Passenger trips aren't available for your account yet. Ask your fleet if you should be on the dispatch pilot." The second sentence repeats the first and "dispatch pilot" is internal. "Offline / walk-up — Fleet Settlement only, not Roam Earnings" is a dense label for a button.
- **Fix:** say "Passenger trips aren't available for you yet." then "Ask your fleet to turn them on for your account." Keep it once. Label manual Start Trip's helper "For a walk-up trip you take yourself. Goes to Fleet Settlement, not Roam earnings." Use "Passenger trips" or "Roam trips" consistently.
- **Prompt response:** section 01 Screen 3; section 02 Screen 14; section 01 Screen 1 (i).

### COPY-03 Settlement cash cards mix all-caps labels, "outstanding" and a "cleared 0%" line that reads contradictory — Medium
- **Seen:** live + code
- **Where:** [FleetCashSettlementTab.tsx:47](../apps/driver/src/components/fleet/settlement/FleetCashSettlementTab.tsx#L47-L81), [FleetCashSettlementTab.tsx:170](../apps/driver/src/components/fleet/settlement/FleetCashSettlementTab.tsx#L170-L242)
- **Now:** live: "Cash with you / OUTSTANDING / $135,500.00 / Cash still with you / Details / CASH RECEIVED… CASH RETURNED… PAID TO YOU… Cash position cleared / 0% · $135,500.00 still owed." "Cleared", "still owed" and "still with you" are three ways of saying the cash position; 0% cleared next to a full amount is easy to misread as "nothing counted".
- **Fix:** one plain status sentence and one figure: "J$10,020.00 still to hand back" with "65% paid back so far" and amounts in sentence case; keep a chip word + icon (Cash with you / Fleet owes you / Cleared) and remove OUTSTANDING. Apply the same words to Weekly earnings.
- **Prompt response:** section 03 Screens 2–5.

### COPY-04 Title Case and ALL-CAPS buttons break the app's sentence-case voice — Medium
- **Seen:** live + code
- **Where:** [DriverExpenses.tsx:2549](../apps/driver/src/components/fleet/DriverExpenses.tsx#L2549-L2557), [DriverExpenses.tsx:2593](../apps/driver/src/components/fleet/DriverExpenses.tsx#L2593); [TripTimer.tsx:523](../apps/driver/src/components/trips/TripTimer.tsx#L523); [IndependentProfilePage.tsx:180](../apps/driver/src/components/independent/IndependentProfilePage.tsx#L180)
- **Now:** live shows "Log New Expense", "Select Category", "Expense Details", "Scan Toll Receipt", "Review Toll Details", "START TRIP", "ANDRE CAMPBELL", "ROAM TRIP EARNINGS", "CASH WITH YOU" beside sentence-case "Save expense" in the same product. The opening file's voice is sentence case.
- **Fix:** sentence-case every title, field label, button, tab and status; keep all-caps only for no on-screen labels (or very small eyebrow labels if the brand uses them); names display as typed ("Andre Campbell"), never uppercased.
- **Prompt response:** all new prompts use sentence case inside screen text; small eyebrow labels are limited and 13px.

### COPY-05 The Profile shows an internal-looking `ID: DRV-A7E50` — Medium
- **Seen:** live + code
- **Where:** [IndependentProfilePage.tsx:120](../apps/driver/src/components/independent/IndependentProfilePage.tsx#L120), [IndependentProfilePage.tsx:179](../apps/driver/src/components/independent/IndependentProfilePage.tsx#L179-L190), [IndependentProfilePage.tsx:442](../apps/driver/src/components/independent/IndependentProfilePage.tsx#L442-L449)
- **Now:** the live Profile hero shows "ANDRE CAMPBELL / ID: DRV-A7E50" and Personal Information shows "Driver ID / DRV-A7E50" in a monospace field. It looks like a database key, and the person has no use for it there.
- **Fix:** remove the ID from the Profile hero and the personal-information sheet; if support ever needs a reference, put it behind a "Get help" detail clearly labelled "Give this to support", never as the name subtitle.
- **Prompt response:** section 07 Screens 1–3; section 09 only shows a human confirmation summary.

### COPY-06 Some errors are vague or blame-free but give no next step — Medium
- **Seen:** live + code
- **Where:** [DriverExpenses.tsx:771](../apps/driver/src/components/fleet/DriverExpenses.tsx#L771); [IndependentProfilePage.tsx:447](../apps/driver/src/components/independent/IndependentProfilePage.tsx#L447); [TripDetailsSheet.tsx:209](../apps/driver/src/components/trips/TripDetailsSheet.tsx#L209)
- **Now:** toast-only phrases such as "Support for trip issues is coming soon", "Change requests are reviewed by support" and the generic "expense_list_read_failed" throw do not say what the person can do next, and the last one is not user-facing language at all.
- **Fix:** use the exact action-led patterns in the prompts: "Couldn't load your expenses. Try again.", "To change your name, email or phone, contact your fleet." and a real "Get help with this trip" destination. Never expose an error key or a coming-soon promise.
- **Prompt response:** every section's FOR CLAUDE state words; section 01 Screens 6–7.

---

## Accessibility — expert findings

### A11Y-01 The saved-items icon is almost invisible in light mode — High
- **Seen:** live + code
- **Where:** [OfflineStatusIndicator.tsx:22](../apps/driver/src/components/offline/OfflineStatusIndicator.tsx#L22-L38)
- **Now:** light mode, Home at 393px: the saved-items button has `text-indigo-100` on the white header (`rgb(224,231,255)`-like on `#fff`), about **1.1:1**; the wifi/cloud icon nearly disappears. It is a key status/open-items control and has no visible label. The icon's `title` is not read on phones.
- **Fix:** use a dark emerald/ink icon on the light header (measured contrast at least 3:1 for the icon and 4.5:1 for any count), an explicit warm badge with a numeral, and a visible "Saved items" or "2 waiting" label in the app frame; meet the same in dark with #85f8c4 on #0b2019.
- **Prompt response:** section 01 APP FRAME; the new frame gives a labelled 48px saved-items control in both themes.

### A11Y-02 The left menu is a custom drawer with no dialog name, focus trap, or labelled close — High
- **Seen:** live + code
- **Where:** [DriverShell.tsx:607](../apps/driver/src/components/layout/DriverShell.tsx#L607-L629)
- **Now:** the menu is a `div` with an absolute overlay, not a dialog; there is no `role="dialog"`, `aria-modal`, label, focus trap or Escape handler. Focus stays behind the scrim, and the close X has no accessible name. The overlay does have `onClick`, but no keyboard path.
- **Fix:** use the project's accessible sheet/dialog primitive for the menu: label "Menu", move focus to the first item or close button on open, trap focus, close on Escape and scrim, return focus to the Menu button, and give the X `aria-label="Close menu"`.
- **Prompt response:** section 01 Screen 4 and the shared APP FRAME/accessibility notes.

### A11Y-03 The Trips search box has only a placeholder, no label — Medium
- **Seen:** live + code
- **Where:** [IndependentTripsPage.tsx:72](../apps/driver/src/components/independent/IndependentTripsPage.tsx#L72-L78)
- **Now:** live input reports `aria-label: null` and no `<label>`; it is just `placeholder="Search trips..."` with a small icon. A screen reader announces an unnamed search field, and the hint vanishes when typing. The helper search also filters inside `pickup/dropoff/status` but never by date; that is a separate expectation.
- **Fix:** add a visible label "Search trips" above or an explicit programmatic label tied to the field; keep the placeholder as an example ("Pickup or drop-off"); associate the date filter button with the active range.
- **Prompt response:** section 02 Screen 1–2.

### A11Y-04 Header icon buttons are 40px and some have no accessible name — Medium
- **Seen:** live + code
- **Where:** [DriverShell.tsx:397](../apps/driver/src/components/layout/DriverShell.tsx#L397-L405), [DriverShell.tsx:438](../apps/driver/src/components/layout/DriverShell.tsx#L438-L443), [DriverShell.tsx:468](../apps/driver/src/components/layout/DriverShell.tsx#L468-L488)
- **Now:** live controls measure roughly 42.5 × 42.5px on a 393px viewport (CSS 40px: `h-10 w-10` or `p-2` + 24px icon); the menu close X and the back arrow on Expenses have no aria-label (the latter shows as an empty button). 40px is below the project's 48px target, and the 44px floor.
- **Fix:** make every icon-only control 48 × 48px (icon 24px inside); label close, back, refresh, theme and saved items with specific names; keep at least 8px between tap targets. Do not use `title` as the only name.
- **Prompt response:** APP FRAME in all prompts; every screen block states 48x48px controls.

### A11Y-05 The settlement breakdown dialog has no Escape key handler or focus trap; live Escape did nothing — High
- **Seen:** live + code
- **Where:** [FleetCashSettlementTab.tsx:303](../apps/driver/src/components/fleet/settlement/FleetCashSettlementTab.tsx#L303-L318)
- **Now:** the details overlay is a portal with `role="dialog"` and `aria-modal="true"`, but no keydown handler, no initial focus, no focus loop and no focus return. On the live test copy, opening Details and pressing Escape left the dialog open; keyboard focus can move behind the scrim. There are also three close affordances (scrim, X, Close) without a single managed focus model.
- **Fix:** use the accessible dialog/sheet primitive (focus trap, labelled heading, Escape closes, scrim closes only when idle, focus returns to Details, body scroll locked). Repeat for both settlement detail sheets and every custom overlay; all close controls have distinct names.
- **Prompt response:** section 03 Screens 3 and 5 and FOR CLAUDE.

---

## Perceived speed and resilience — expert findings

### PERF-01 A failed first hand-over check hides the hand-over requirement — High
- **Seen:** code
- **Where:** [useWeeklyCheckIn.ts:53](../apps/driver/src/hooks/useWeeklyCheckIn.ts#L53-L67), [useWeeklyCheckIn.ts:117](../apps/driver/src/hooks/useWeeklyCheckIn.ts#L117-L120)
- **Now:** `applySavedAnswer()` sets `needsCheckIn(false)` when no saved answer exists; `checkStatus()` calls it on any fetch failure. If the first eligibility request fails, the forced Vehicle Handover never opens and My Vehicle shows no hand-over row. A network error is quietly treated as "no hand-over due" — the exact failure the offline plan calls out.
- **Fix:** keep `needsCheckIn` as unknown and retryable when the read fails and no saved answer exists; always show the My Vehicle hand-over entry with "Check again" until a real server answer says not needed. Never write a false "not needed" from a failed fetch.
- **Prompt response:** section 05 FOR CLAUDE; My Vehicle Screen 1/2 and hand-over flow.

### PERF-02 The shell and settlement replace the whole page with a spinner — Medium
- **Seen:** live + code
- **Where:** [DriverShell.tsx:206](../apps/driver/src/components/layout/DriverShell.tsx#L206-L215); [FleetSettlementPage.tsx:136](../apps/driver/src/components/fleet/FleetSettlementPage.tsx#L136-L146)
- **Now:** while the driver profile loads, the entire shell (top bar, bottom bar, page title) is replaced by a centred spinner + "Loading profile..."; Fleet Settlement does the same with a spinner for its whole body. Content jumps in after load, controls disappear while waiting, and the bottom bar vanishes. The shared `SavedCopyNote` has a nicer pattern, but these branches bypass it.
- **Fix:** render the frame and page title immediately, put skeleton cards in the exact body shapes, keep the bottom bar visible, and only show a spinner for small buttons; after the first load, refresh in place without returning to skeletons. Honor a 150–200ms delay and reduce-motion.
- **Prompt response:** section 01 Screens 5–8; each prompt's loading notes.

### PERF-03 One failed expense source throws away the other successful lists — High
- **Seen:** code
- **Where:** [DriverExpenses.tsx:491](../apps/driver/src/components/fleet/DriverExpenses.tsx#L491-L528), [DriverExpenses.tsx:771](../apps/driver/src/components/fleet/DriverExpenses.tsx#L771)
- **Now:** the five reads (transactions, fuel by driver, fuel by vehicle, stations, cash tolls) each catch their own error and return `[]`, but set a shared `readFailed`. At the end, if any one failed, the function throws and the page shows the single error state; the fuel and toll rows that did load are discarded from the driver's view. A slow/failed station list can therefore blank fuel and toll logs too.
- **Fix:** keep a failure flag per block; render the blocks that succeeded, show the section-01 error card with "Try again" only where a block failed, and never let a failure in one block replace the other block's data. The full expense list should not show partial totals as if complete; label the missing block.
- **Prompt response:** section 04 FOR CLAUDE; section 01 Screens 5–8.

### PERF-04 The toll list renders up to 200 matching rows at once with no paging or grouping — Medium
- **Seen:** live + code
- **Where:** [DriverExpenses.tsx:2383](../apps/driver/src/components/fleet/DriverExpenses.tsx#L2383-L2477), [DriverExpenses.tsx:773](../apps/driver/src/components/fleet/DriverExpenses.tsx#L773-L775)
- **Now:** live Tolls filter painted 80+ repeated rows down one scroll; the code keeps up to 200 rows and maps every one of them into the view at once. There is no first-page limit, lazy "load more", grouping or virtualization. The repeated 18 Dec rows are mostly **Cause: test data** (the test copy's seed), but the 200-row all-at-once render is an app layout/performance gap at real volume.
- **Fix:** fetch/render only a bounded recent page (for example 20 rows); group by day with day totals; load the next page with a "Show older logs" button; keep existing rows while loading more; never re-render the whole list on each filter change.
- **Prompt response:** section 04 Screens 1–3 + FOR CLAUDE.

### PERF-05 Save and send results are often a toast only, so the result can be missed — Medium
- **Seen:** live + code
- **Where:** [DriverExpenses.tsx:1799](../apps/driver/src/components/fleet/DriverExpenses.tsx#L1799-L1813), [DriverExpenses.tsx:1147](../apps/driver/src/components/fleet/DriverExpenses.tsx#L1147-L1150), [DriverExpenses.tsx:1303](../apps/driver/src/components/fleet/DriverExpenses.tsx#L1303-L1308)
- **Now:** after saving a fuel, toll, split fill or maintenance entry, success is announced in a top toast and the row returns to the list; no persistent "Saved on this phone" / "Sent — your fleet will check it" next-step card appears. If the toast is hidden or missed, the person has to hunt for the row. Failure feedback also relies on the same transient layer in several branches.
- **Fix:** after Save, show the inline status on the new row (or a short result sheet when the flow ends), and keep a persistent inline error above the primary button until fixed. Toasts can be an extra, never the only place the result or the way to retry lives.
- **Prompt response:** section 04 FOR CLAUDE; offline prompt already uses explicit saved sheets.

---

## Checked and fine — keep these

- The offline prompt already handles no-signal saved copies, waiting-to-send, needs-a-look, sign-out lock, storage-full and no-delete rules; do not rework those behaviours.
- Fuel photo-first, cash toll photo→review and fleet receipt fields already obey the no-typed-money rule in the live UI; keep the fields read-only after redesign.
- The token/colour contrast in the **new opening/offline** palette passes where used (mint #85f8c4 on dark #04130e, deep ink on #00a86b); the new prompts keep those exact tokens. Contrast issues above are in the old slate/blue screens and one hard-coded `text-indigo-100`.
- Destructive flows that already have guards: Leave fleet, Delete account, Clear on only unsaved receipt/file upload, manual fare discard. Keep the guards; do not give them to logged money or saved work.
- No people, car photos or company logos are drawn in the new prompts. The only mark is the Roam Driver flowing-R; photo/map spots are neutral boxes with outline icons.
- No tablet or desktop screen is requested; all new files are phone 390 wide with a single dark frame per screen and the existing light tokens in BRAND IDENTITY.

## Top 10 to fix first

1. **NAV-01** — pages are not URLs; reload/Back lose your place.
2. **A11Y-01** — saved-items icon is nearly invisible in light mode.
3. **FORM-03** — a camera kill can send a repair receipt into Fuel and lose its category.
4. **PERF-03** — one failed expense source blanks the other successful lists.
5. **PERF-01** — a failed first hand-over check hides a required hand-over.
6. **A11Y-02** — the left menu has no dialog name, focus trap or labelled close.
7. **A11Y-05** — the settlement breakdown dialog has no Escape handler or focus trap.
8. **COPY-01** — money is shown as "$" on main screens instead of "J$".
9. **NAV-03** — a non-pilot Home is a text-only dead end.
10. **LAY-01** — old slate/blue/purple screens sit beside the new emerald design.

## Source map for follow-up

- Inventory and prompt links: [driver-redesign-progress.md](driver-redesign-progress.md)
- Opening design source of truth: [app-opening-driver-phone-prompt.txt](stitch/app-opening-driver-phone-prompt.txt)
- Offline reused set: [driver-offline-driver-phone-prompt.txt](stitch/driver-offline-driver-phone-prompt.txt)
- Shared states live in [section 01 FOR CLAUDE](stitch/driver-redesign-01-home-phone-prompt.txt) with each section's own wording.
- These findings never edited app code; no repository secret or test-copy password is written here.
