# Dominion Parts revamp: Stitch drawing check (Phase 5)

Checked 19 Dec 2026: all 108 drawings (54 desktop, 54 phone) against both prompts and the plan.
- Desktop: `Downloads/stitch_roam_dominion_parts_database/stitch_roam_dominion_parts_database`
- Phone 1–23: `Downloads/stitch_roam_dominion_parts_showroom/stitch_roam_dominion_parts_showroom`
- Phone 24–54: `Downloads/stitch_roam_dominion_parts_database (PART 2/stitch_roam_dominion_parts_database`

## Result
- **Every screen is there:** 54 + 54. Every word and button from the prompts is in the drawings (text check on the code). The only gaps are ⋯ menus that are closed, which is fine.
- **No pictures of cars, people, hands or logos** anywhere (no image files at all). No monospace font, except phone screen 26.
- **The problems:** frame drift, chip colours, some made-up text, a few link-style buttons, and some broken layouts.

## Part A: the builder fixes these (no redraw needed)
The build takes these from the theme and the good screens, not from each drawing. They go into the build checklist (§14 of the plan).

1. **Frame and section header:** copied from desktop Screens 1–2 and phone Screens 1–2, which are right. Later screens drifted:
   - desktop: tabs drawn as underlined links in the top bar, no "Parts database" title, "Apps" selected, group names missing, a made-up "MASTER DATA" line under "Dominion";
   - phone: a shop-style bar with a cart, "My garage" or "Saved parts".
   The builder uses the real Dominion frame and ignores all of this.
2. **Status chip colours:** from the theme, always. Confirmed / Ready / Up to date / Showing / Imported = mint with a tick. Needs checking / With a note / "91 need checking" = amber with a clock. Already on file / Hidden / Undone / Empty = slate. Drawings often show aqua, violet or pink.
3. **Area icon colours and maker tile gradients:** from the theme's area and maker lists. Many drawings show flat violet.
4. **Danger buttons:** white with a red border and red text. The final confirm in a dialog is solid red. Drawings often show pink-filled buttons.
5. **Dimmed pages behind dialogs and sheets:** the real page. Stitch made up fake pages there ("Verified OEM", "99.2% match confidence", "Priority 1–5", "rockauto.com", "Samira K", "Marcus V", "Toyota_Hilux_Brakes_2021.pdf"). None of it is built.
6. **Top search box:** stays "Search anything…". Drawings say "Search parts, OEM, SKU, VIN…".
7. **Touch targets:** at least 48 px on phone and 44 px on desktop. Names wrap and are never cut off with "…". Pages use the full width, and the dim layer covers the whole screen.

## Part B: ask Stitch for these (one screen at a time)
Open the screen in Stitch and paste the words exactly. 21 desktop, 19 phone.

### Desktop
| Screen | Problem | Paste this |
|---|---|---|
| 4 Which Toyota Roomy? | Three "Clear" buttons | `Use only one small secondary "Clear" button, at the right end of the filter panel. Remove the other two.` |
| 7 Part page | Brand names missing, numbers break onto 2 lines, buttons under the title | `In every number row show the brand name next to its letter circle and the full part name. Keep each part number on one line. Put the amber "1 needs checking · Review" chip, "Filter" and "Select" at the right end of the title row.` |
| 8 Select mode | Action bar covers the list | `Pin the "1 selected" action bar to the bottom of the page so it covers no rows.` |
| 10 Part sheet | Picture is cut off halfway | `Redraw the side sheet full height, top to bottom of the screen, over the whole dimmed page, showing every panel: Why it fits, Cars it fits, Other numbers for the same part (both small tables and their add buttons), See all parts in this group, Also called, and the sticky footer.` |
| 11 Why it fits | "Found by Roam" looks like a link | `Make "Found by Roam" a filled violet-tint pill chip, like the other chips.` |
| 13 All parts | Table cramped, Details cut off, no ⋯ | `Widen the table so each row fits on one line, with a full "Details" button and a round ⋯ button at the end of every row.` |
| 14 Edit a part | Brand fields have no labels and spill past the edge | `Label each brand field: Brand, Part number, Name, and a "Who made it" select showing "The car maker". Fit both brand rows inside the dialog, with the round remove button inside the edge. Centre the dialog with space above and below.` |
| 19 Step 1 The page | Maker tiles in wrong colours | `Fill each maker tile with its own gradient: Toyota coral to amber, Daihatsu pink to orange, Subaru and Suzuki sky to indigo, Honda blue to violet, Nissan teal to mint. Toyota keeps its white tick.` |
| 22 Trust for each car | Rows laid out differently | `Lay out all three car rows the same way: the car name on the left, the Confirmed / Needs checking switch on the right, and the "Why?" select under the third row.` |
| 23 Check and save | Made-up line | `Remove the "Matched to 3 vehicle variants" lines.` |
| 25 How to find the part number | Picture boxes look like buttons | `Make the four picture spots plain pale lavender boxes with no border, so they don't look like buttons.` |
| 30 Part types | Violet names look like links | `In "Sorted by Roam" and "Learned from you", show the part names as plain bold dark text, not violet.` |
| 34 Bulk upload, step 2 | Made-up title, explaining lines, extra buttons | `Remove the "Bulk upload" title, the line under it, the step subtitles, "Accepted formats…" and the template paragraph. Remove the top-right "Import history" and "Cancel" buttons. Keep only the step bar, the two panels, "Paste rows instead", "Back" and "Upload and check".` |
| 38 Done | Each number shown twice | `In each count tile show the number once, big, with a short label under it: "6" / "parts added", "40" / "part matches added", "2" / "parts updated", "2" / "rows left out".` |
| 39 Import history | Table spills out of its card | `Widen the table card to the full page width so every column fits inside it, including the actions column.` |
| 40 Import details | Sheet floats; numbers shown twice | `Attach the side sheet to the right edge, full height, rounded only on its left side. Show each count once with a short label ("48" / "rows").` |
| 44 Trusted sources | Made-up lookup rule counts | `Only sbparts.jp shows "Lookup rules (2)". On every other site the button just says "Lookup rules".` |
| 47 Lookup rule form | Jargon in the Notes box | `Leave the "Notes" box empty, with no placeholder text.` |
| 48 Test on a car | Last select cut off | `Make the fourth select wide enough to show "2WD · 1.0 L petrol" in full; make the first three narrower.` |
| 51 No match | Made-up line with jargon | `Remove the line under "Find a part"; show only the title and the big search box with its violet search icon.` |
| 54 Empty | Serif font, wrong frame, chips have no labels | `Redraw this screen at 1440 px in the same frame, fonts and style as Screen 2 (Plus Jakarta Sans and Inter). Each fact chip has a soft label on top (Country, Engine, Gearbox, Drive, Doors, Built, Frame) and the bold value under it.` |

### Phone
For the phone screens with the wrong frame (13, 18, 42, 44, 50, 51, 52), start the paste with this line:
`Use the same top bar and header as the Find parts home screen: ☰ on the left, the violet logo tile and "Dominion" in the middle, the round "DT" avatar on the right. No cart, no garage, no "Saved parts".`
Then add the screen's own words below.

| Screen | Problem | Paste this (after the frame line where marked ★) |
|---|---|---|
| 13 All parts ★ | Made-up "Vehicles / Saved parts / Settings" tabs; quick chips wrap onto 3 lines | `Under it: "Vehicles ›" chip, "Parts database", amber "91 need checking", tab pills with "All parts" selected. Put the quick chips in one row that scrolls sideways, with a fade at the right edge.` |
| 14 Edit a part | Extra text lines and jargon | `Remove the "Other choices…" lines under each select. Leave the Note box empty, with no placeholder.` |
| 15 Car family | "5 vehicles" looks like a link | `Remove the violet "5 vehicles" text from the "Cars in this family" heading.` |
| 17 Raw tables | Made-up areas | `Use only real areas: change "Wipers & glass" and "Engine & filters" to "Filters".` |
| 18 Add parts home ★ | Made-up tabs | `Under it: "Vehicles ›" chip, "Parts database", amber "91 need checking", tab pills with "Add parts" selected.` |
| 19 Step 1 The page | Text links; plain maker tiles | `Make "How to find the part number" a secondary button with an (i) icon, and each "Change" a small secondary button with a border. Fill every maker tile with its own maker gradient and a white name.` |
| 20 Step 2 Cars | Text link | `Make "Tick all" a small secondary button with a border.` |
| 21 Step 3 Parts | Text link | `Make "Can't find the part type? Ask for it" a small secondary button with a border.` |
| 25 How to find the part number | Sheet floats | `Attach the sheet to the bottom edge of the screen, with "Got it" as its sticky footer.` |
| 26 Paste several numbers | Typewriter font | `Show the numbers in Plus Jakarta Sans semibold, not a typewriter font.` |
| 27 Ask for a part type | Sheet greyed out and floating | `Draw the sheet bright white glass on top of the dimmed page, attached to the bottom edge.` |
| 30 Part types | Three main buttons | `Keep "+ New part type" as the only violet filled button. Make "Create" and "Save part type" white secondary buttons with violet text and a border.` |
| 42 Problems ★ | Made-up "Parts / Problems / Areas" tabs | `Under it: "Vehicles ›" chip, "Parts database", amber "91 need checking", tab pills with "Problems" selected.` |
| 44 Trusted sources ★ | Made-up tabs; desktop dropdown menu; bare "9" and "0" | `Under it: the section header with "Trusted sources" selected. Show the sbparts.jp ⋯ menu as a small bottom sheet with a grab handle and 56 px rows, "Remove site" in coral. Write the chips as "9 pages confirmed" and "0 pages confirmed".` |
| 46 Lookup rules | Half height; dropdown menu | `Make the sheet full height. Show the "Edit" / "Turn off" menu as a small bottom sheet with 56 px rows, not a dropdown over the card.` |
| 49 Loading | Drawn inside a phone outline | `Draw the skeleton page edge to edge with the real top bar, not inside a phone outline.` |
| 50 Couldn't load ★ | Cart | (frame line only) |
| 51 No match ★ | "My garage" tab and garage sentence | `Remove "My garage" and the line under the title; show the title only. Add the section header with "Find parts" selected.` |
| 52 Not allowed ★ | Cart | (frame line only) |

## Fine as drawn (no ask)
- **Desktop:** 1, 2, 3, 5, 6, 9, 12, 15, 16, 17, 18, 20, 21, 24, 26, 27, 28, 29, 31, 32, 33, 35, 36, 37, 41, 42, 43, 45, 46, 49, 50, 52, 53. Some have Part A items only.
- **Phone:** 1–12, 16, 22–24, 28, 29, 31–41, 43, 45, 47, 48, 53, 54. Some have Part A items only.
