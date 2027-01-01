---
name: Control Tower
colors:
  surface: '#faf9ff'
  surface-dim: '#d7d9e6'
  surface-bright: '#faf9ff'
  surface-container-lowest: '#ffffff'
  surface-container-low: '#f1f3ff'
  surface-container: '#ebedfa'
  surface-container-high: '#e5e7f4'
  surface-container-highest: '#e0e2ef'
  on-surface: '#181b24'
  on-surface-variant: '#464555'
  inverse-surface: '#2d303a'
  inverse-on-surface: '#eef0fd'
  outline: '#777586'
  outline-variant: '#c7c4d7'
  surface-tint: '#4b48dc'
  primary: '#1b00b5'
  on-primary: '#ffffff'
  primary-container: '#3730c9'
  on-primary-container: '#b6b5ff'
  inverse-primary: '#c2c1ff'
  secondary: '#725c00'
  on-secondary: '#ffffff'
  secondary-container: '#fdd01c'
  on-secondary-container: '#6f5900'
  tertiary: '#2e2b72'
  on-tertiary: '#ffffff'
  tertiary-container: '#45438a'
  on-tertiary-container: '#b7b5ff'
  error: '#ba1a1a'
  on-error: '#ffffff'
  error-container: '#ffdad6'
  on-error-container: '#93000a'
  primary-fixed: '#e2dfff'
  primary-fixed-dim: '#c2c1ff'
  on-primary-fixed: '#0b006b'
  on-primary-fixed-variant: '#3129c4'
  secondary-fixed: '#ffe080'
  secondary-fixed-dim: '#edc200'
  on-secondary-fixed: '#231b00'
  on-secondary-fixed-variant: '#564500'
  tertiary-fixed: '#e2dfff'
  tertiary-fixed-dim: '#c3c0ff'
  on-tertiary-fixed: '#130d58'
  on-tertiary-fixed-variant: '#403e85'
  background: '#faf9ff'
  on-background: '#181b24'
  surface-variant: '#e0e2ef'
typography:
  display-lg:
    fontFamily: Barlow
    fontSize: 40px
    fontWeight: '800'
    lineHeight: 44px
    letterSpacing: -0.02em
  display-md:
    fontFamily: Barlow
    fontSize: 34px
    fontWeight: '800'
    lineHeight: 38px
    letterSpacing: -0.02em
  headline-lg:
    fontFamily: Barlow
    fontSize: 28px
    fontWeight: '800'
    lineHeight: 32px
    letterSpacing: -0.01em
  headline-md:
    fontFamily: Barlow
    fontSize: 22px
    fontWeight: '800'
    lineHeight: 28px
    letterSpacing: -0.01em
  headline-sm:
    fontFamily: Barlow
    fontSize: 20px
    fontWeight: '700'
    lineHeight: 26px
  title-md:
    fontFamily: Public Sans
    fontSize: 16px
    fontWeight: '700'
    lineHeight: 22px
  body-lg:
    fontFamily: Public Sans
    fontSize: 16px
    fontWeight: '400'
    lineHeight: 24px
  body-sm:
    fontFamily: Public Sans
    fontSize: 14px
    fontWeight: '400'
    lineHeight: 20px
  label-lg:
    fontFamily: Public Sans
    fontSize: 14px
    fontWeight: '600'
    lineHeight: 18px
  label-sm:
    fontFamily: Public Sans
    fontSize: 12px
    fontWeight: '600'
    lineHeight: 16px
rounded:
  sm: 0.25rem
  DEFAULT: 0.5rem
  md: 0.75rem
  lg: 1rem
  xl: 1.5rem
  full: 9999px
spacing:
  gutter: 0.75rem
  margin: 1rem
  space-xs: 0.25rem
  space-sm: 0.5rem
  space-md: 1rem
  space-lg: 1.25rem
  space-xl: 1.5rem
---

## Brand & Style

This design system powers the Roam Plug Admin mobile app, built for operations teams managing live field activity on a 390px-wide mobile viewport. Inspired by the control room behind a city's transit signs, the interface pairs a deep indigo wall board and glowing signal-yellow route lines with crisp white departure boards set against a pale lilac-blue canvas.

- **Personality:** Modern, bright, confident, and quick to scan under operational pressure.
- **Target Audience:** Roam Plug administrators and dispatchers monitoring live statuses, schedules, and field tickets on the move.
- **Emotional Response:** Clarity, control, and immediate legibility—every screen reads like a well-organized transit board where status and next actions are unmistakable at a glance.
- **Design Style:** Corporate / Modern with high-contrast transit-board hierarchy. Clean tonal surfaces, generous touch targets, and structured card containers replace visual clutter with purposeful, scannable order.

## Colors

The palette balances a calm, pale lilac-blue canvas with high-contrast indigo anchors and signal-yellow highlights for live transit telemetry.

### Core Surfaces & Text
- **Canvas:** `#eceefb` (pale lilac-blue) — primary app background and top bar surface.
- **Cards:** `#ffffff` (crisp white) — departure boards, tickets, and primary content containers.
- **Inputs & Quiet Boxes:** `#f5f6fe` — form fields, neutral chips, and subtle recessed containers.
- **Quiet Lines:** `#d9dcf3` — 1px list dividers and subtle structural separators.
- **Button & Input Borders:** `#6d70a0` — crisp 1.5px borders for secondary buttons and active/resting inputs.
- **Primary Text:** `#17154a` — high-contrast deep indigo for headings, names, and body copy.
- **Soft Text:** `#4c4d7c` — secondary labels, metadata, and muted states.

### Brand & Wall Board
- **Main Indigo:** `#3730c9` with `#ffffff` text (hover state `#2f29b0`) — primary actions and active controls.
- **Wall Board Gradient:** Deep indigo linear gradient from `#1f1b63` to `#322bb0` with `#ffffff` text — reserved for the live transit map panel and ticket header strips.
- **Signal Yellow:** `#ffd21f` with `#1a1852` dark indigo text — live transit line, active route indicators, and high-priority highlights.

### Semantic Status
- **Done / Good:** `#0f7040` text and icon on `#dcf5e7` surface.
- **Waiting:** `#8a4b00` text and icon on `#fff0d6` surface.
- **Problem / Alert:** `#b91c3b` text and icon on `#ffe3e9` surface.
- **Information / At the Shop:** `#0369a1` text and icon on `#dff1fd` surface.
- **Neutral / Not Done / Cancelled / No Answer:** `#4c4d7c` text and icon on `#f5f6fe` surface.

## Typography

The type system pairs **Barlow** for commanding transit-style headings and numeric readouts with **Public Sans** for crisp, legible body copy and UI labels. Monospace fonts are strictly avoided.

- **Headings & Big Numbers (`Barlow`):** Page titles use `22px–28px` Extra Bold (`800`), card titles use `20px` Bold (`700`), and key operational metrics use `34px–40px` Extra Bold (`800`). All numeric figures—counts, timestamps, and metrics—must apply `font-variant-numeric: tabular-nums` so columns and live counters align cleanly without jitter.
- **Body & Labels (`Public Sans`):** Standard body copy is `16px` Regular (`400`), list item names are `16px` Bold (`700`), supporting metadata is `14px` Regular (`400`), and status chips or compact labels use `14px` Semibold (`600`).

## Layout & Spacing

Designed for a **390px-wide mobile viewport**, the layout uses a **fluid 4-column grid** with `16px` (`1rem`) outer margins and `12px` (`0.75rem`) gutters. Elements span 1, 2, or 4 columns depending on density—full-width (`4` columns) for wall boards, departure boards, and tickets; `2` columns for side-by-side metric cards or dual action buttons.

- **Vertical Rhythm:** Maintain `16px` (`space-md`) between stacked cards and sections, `20px` (`space-lg`) for internal card padding on departure boards and wall boards, and `8px–12px` (`space-sm` to `0.75rem`) between tightly coupled elements like icons, titles, and status chips.
- **Responsive Adaptation:** While optimized for `390px` mobile screens, wider tablet or desktop viewports should center the `390px–440px` mobile column on the `#eceefb` canvas or expand to an 8- or 12-column grid with `24px` margins while preserving card proportions.

## Elevation & Depth

Hierarchy is achieved through **tonal layers** and **crisp structural contrast** rather than heavy drop shadows:

- **Tonal Layering:** The `#eceefb` canvas sits at the base, while `#ffffff` cards and `#1f1b63`–`#322bb0` wall boards rise cleanly above it through color contrast alone. Quiet recessed areas (`#f5f6fe`) sit flush within cards.
- **Hairline Dividers & Borders:** List rows inside departure boards are separated by `1px` `#d9dcf3` dividers. Interactive secondary buttons and input fields use `1.5px` `#6d70a0` borders to signal tappability without visual weight.
- **Ambient Shadows:** Keep shadows minimal or omitted; when used for floating overlays, apply an extra-diffused, low-opacity indigo-tinted shadow (`#17154a` at `6%–8%` opacity) so the interface retains its flat, crisp transit-sign clarity.

## Shapes

This design system uses a **Rounded** shape language (`roundedness: 2`) that softens operational density into approachable, tactile containers:

- **Large Panels (`28px`):** Wall boards and ticket cards use `28px` corner radii to anchor primary focal points.
- **Departure Boards (`20px`):** List containers and standard cards use `20px` corner radii.
- **Picture Tiles (`14px`):** Square icon/illustration tiles inside list rows use `14px` corner radii.
- **Buttons & Inputs (`12px`):** Primary/secondary buttons and text inputs use `12px` corner radii for a sturdy, clickable feel.
- **Chips & Round Controls (`9999px`):** Status chips and the top bar's circular back button use full-pill or circular geometry.

## Components

### Top Bar
- **Dimensions & Surface:** `56px` tall, solid `#eceefb` canvas-colored background.
- **Content:** Circular back button on the left; screen title centered or aligned beside it in `22px` Extra Bold `Barlow` (`#17154a`).

### Wall Board
- **Container:** `28px` rounded panel with a deep indigo gradient (`#1f1b63` to `#322bb0`) and `#ffffff` text.
- **Transit Map:** Features a thick `8px` signal-yellow (`#ffd21f`) transit line with round station nodes ringed by a `4px` `#ffffff` border.

### Departure Board (Lists)
- **Container:** `#ffffff` card with `20px` corner radius.
- **Rows:** Minimum `72px` tall, separated by `1px` `#d9dcf3` dividers.
- **Row Anatomy:** Starts with a `14px` rounded soft-tinted picture tile, followed by the item name in `16px` Bold `Public Sans` (`#17154a`), and ends with a status chip and right-pointing chevron (`#4c4d7c`).

### Ticket
- **Container:** `#ffffff` card with `28px` corner radius and a deep indigo (`#1f1b63` to `#322bb0`) top strip.
- **Perforation Details:** Small semicircular notches cut into both left and right edges where the indigo strip meets the white card body, paired with a dashed `#d9dcf3` divider and matching side notches further down the ticket.

### Chips
- **Shape & Type:** Full-pill (`9999px` radius), `14px` Semibold `Public Sans` with a leading `16px` icon.
- **Variants:**
  - **Done:** `#0f7040` text/icon on `#dcf5e7` with a check icon.
  - **Waiting:** `#8a4b00` text/icon on `#fff0d6` with a clock icon.
  - **At the shop:** `#0369a1` text/icon on `#dff1fd`.
  - **Not done / Cancelled / No answer:** `#4c4d7c` text/icon on `#f5f6fe`.

### Buttons
- **Dimensions:** `48px` tall, `12px` corner radius, `16px` Bold `Public Sans` label.
- **Primary:** `#3730c9` fill with `#ffffff` text (`#2f29b0` on hover/press).
- **Secondary:** `#ffffff` fill with `1.5px` `#6d70a0` border and `#17154a` text.

### Input Fields
- **Styling:** `#f5f6fe` fill, `1.5px` `#6d70a0` border, `12px` corner radius, `48px` minimum height, and `16px` `Public Sans` text (`#17154a` input, `#4c4d7c` placeholder).

### Checkboxes & Radio Buttons
- **Styling:** `20px–24px` touch-friendly controls with `1.5px` `#6d70a0` borders when unselected, transitioning to `#3730c9` fill with `#ffffff` check/dot when selected.

### Illustration & Iconography
- **Picture Tiles:** Use flat, friendly, full-color vector-style object illustrations on soft-tinted `14px` rounded tiles. Never use photographs of people or faces.