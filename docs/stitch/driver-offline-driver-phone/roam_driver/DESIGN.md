---
name: Roam Driver
colors:
  surface: '#061611'
  surface-dim: '#061611'
  surface-bright: '#2c3d36'
  surface-container-lowest: '#03110c'
  surface-container-low: '#0f1f19'
  surface-container: '#13231d'
  surface-container-high: '#1d2d27'
  surface-container-highest: '#283832'
  on-surface: '#d4e7de'
  on-surface-variant: '#bccabe'
  inverse-surface: '#d4e7de'
  inverse-on-surface: '#24342e'
  outline: '#869489'
  outline-variant: '#3d4a41'
  surface-tint: '#59de9b'
  primary: '#59de9b'
  on-primary: '#003921'
  primary-container: '#00a86b'
  on-primary-container: '#00331d'
  inverse-primary: '#006d43'
  secondary: '#68dba9'
  on-secondary: '#003825'
  secondary-container: '#26a476'
  on-secondary-container: '#003120'
  tertiary: '#83d7ae'
  on-tertiary: '#003825'
  tertiary-container: '#4ea27d'
  on-tertiary-container: '#003321'
  error: '#ffb4ab'
  on-error: '#690005'
  error-container: '#93000a'
  on-error-container: '#ffdad6'
  primary-fixed: '#78fbb6'
  primary-fixed-dim: '#59de9b'
  on-primary-fixed: '#002111'
  on-primary-fixed-variant: '#005232'
  secondary-fixed: '#85f8c4'
  secondary-fixed-dim: '#68dba9'
  on-secondary-fixed: '#002114'
  on-secondary-fixed-variant: '#005137'
  tertiary-fixed: '#9ff4ca'
  tertiary-fixed-dim: '#83d7ae'
  on-tertiary-fixed: '#002114'
  on-tertiary-fixed-variant: '#005237'
  background: '#061611'
  on-background: '#d4e7de'
  surface-variant: '#283832'
typography:
  headline-lg:
    fontFamily: Manrope
    fontSize: 28px
    fontWeight: '800'
    lineHeight: 34px
    letterSpacing: -0.02em
  headline-md:
    fontFamily: Manrope
    fontSize: 22px
    fontWeight: '700'
    lineHeight: 28px
    letterSpacing: -0.01em
  headline-sm:
    fontFamily: Manrope
    fontSize: 18px
    fontWeight: '700'
    lineHeight: 24px
  metric-lg:
    fontFamily: Manrope
    fontSize: 28px
    fontWeight: '800'
    lineHeight: 34px
    letterSpacing: -0.02em
  body-lg:
    fontFamily: DM Sans
    fontSize: 16px
    fontWeight: '400'
    lineHeight: 24px
  body-md:
    fontFamily: DM Sans
    fontSize: 14px
    fontWeight: '400'
    lineHeight: 20px
  label-lg:
    fontFamily: DM Sans
    fontSize: 17px
    fontWeight: '700'
    lineHeight: 22px
  label-md:
    fontFamily: DM Sans
    fontSize: 15px
    fontWeight: '600'
    lineHeight: 20px
  label-sm:
    fontFamily: DM Sans
    fontSize: 13px
    fontWeight: '500'
    lineHeight: 18px
  helper:
    fontFamily: DM Sans
    fontSize: 13px
    fontWeight: '400'
    lineHeight: 18px
rounded:
  sm: 0.25rem
  DEFAULT: 0.5rem
  md: 0.75rem
  lg: 1rem
  xl: 1.5rem
  full: 9999px
spacing:
  gutter: 1rem
  margin: 1.5rem
  space-xs: 0.25rem
  space-sm: 0.5rem
  space-md: 1rem
  space-lg: 1.5rem
  space-xl: 2rem
---

## Brand & Style

This design system is built for the Roam Driver mobile app, tailored for professional drivers operating in fast-paced, high-focus environments—often at night or in varying cabin lighting. The interface prioritizes immediate scannability, clear operational status, and effortless one-handed interaction.

The aesthetic blends **Corporate / Modern** utility with a **Minimalist** dark-mode surface hierarchy. Deep emerald-black canvases reduce eye strain, while high-contrast mint and emerald accents direct attention to primary actions, live earnings, and dispatch states. Low-contrast hairline borders and tonal surface steps replace heavy drop shadows, keeping the interface crisp, grounded, and calm under pressure.

## Colors

The palette is anchored in a deep emerald-black dark mode (`#04130e`) that minimizes glare during night driving. A soft radial glow (`#0a2e21`) at the top of the viewport adds subtle atmospheric depth without compromising text legibility.

### Surface & Border Roles
- **Page Background:** `#04130e` with a top-aligned `#0a2e21` radial glow.
- **Cards & Sheets:** `#0b2019` with a `1px` `#1f3b31` hairline border.
- **Raised Surfaces & Inputs:** `#102a21` with a `1.5px` `#4f7a68` border.

### Text Roles
- **Primary Text:** `#f1fbf6` for headings, metrics, and primary content.
- **Muted Text:** `#a9c5ba` for secondary labels and metadata.
- **Helper Text:** `#8aad9f` for hints, captions, and supporting copy.
- **On-Primary Ink:** `#002017` for high-contrast text on `#00a86b` primary buttons.
- **Secondary Button Text:** `#eaf8f1` on `#102a21` surfaces.

### Semantic & Status Colors
- **Primary Action:** `#00a86b` solid fill.
- **Accent Mint:** `#85f8c4` for highlights, active indicators, and positive metrics.
- **Deep Emerald:** `#006948` for subtle brand accents and secondary emphasis.
- **Online / Sent:** `#052e22` surface with `#85f8c4` text and icon.
- **Offline / Waiting:** `#2a1d0c` amber surface with `#ffd28f` text and icon.

## Typography

The type system pairs **Manrope** for authoritative, geometric headlines and financial figures with **DM Sans** for clean, highly legible UI copy and controls.

- **Page Titles & Key Metrics:** `Manrope` ExtraBold (`800`) at `28px` ensures immediate hierarchy for screen titles and earnings totals.
- **Section Headings:** `Manrope` Bold (`700`) at `22px` cleanly separates dashboard modules.
- **Body & Controls:** `DM Sans` at `16px` Regular (`400`) for body copy, `15px` SemiBold (`600`) for form and list labels, `17px` Bold (`700`) for primary and secondary button labels, and `13px` for helper text.
- **Numeric Formatting:** Always apply `font-variant-numeric: tabular-nums` to all currency values (`J$`), trip counts, distances, and timers so numbers align vertically and do not jitter during live updates.

## Layout & Spacing

This design system uses a **fluid mobile grid** anchored on an **8px (`0.5rem`) spacing rhythm** with **24px (`1.5rem`) side margins** and **16px (`1rem`) gutters**. Content stretches naturally to fill the viewport width while respecting safe areas for notches and home indicators.

- **Top Bar:** Fixed `64px` height, housing the screen title, status chip, or `48x48px` icon actions.
- **Card Padding:** `20px` internal padding on cards and bottom sheets to give dense operational data breathing room.
- **Floating Bottom Navigation:** Positioned above the bottom safe area with `24px` horizontal margins, keeping primary navigation within easy thumb reach.
- **Touch Targets:** All interactive icon buttons maintain a minimum `48x48px` hit area.

## Elevation & Depth

Hierarchy is communicated through **tonal surface layering** and **low-contrast hairline borders** rather than heavy drop shadows, which can muddy dark-mode interfaces.

- **Base Canvas (`#04130e`):** Anchored with a subtle `#0a2e21` radial glow at the top edge.
- **Cards & Sheets (`#0b2019`):** Separated from the canvas by a crisp `1px` `#1f3b31` hairline border with no heavy shadow.
- **Raised Surfaces & Inputs (`#102a21`):** Elevated above cards using a brighter surface tone and a `1.5px` `#4f7a68` border to clearly define interactive boundaries.
- **Floating Navigation:** Uses a raised surface treatment with a subtle hairline border to detach cleanly from scrolling content beneath it.

## Shapes

The shape language is **Rounded**, balancing approachable friendliness with crisp, modern precision.

- **Cards & Sheets:** `16px` (`1rem`) border radius.
- **Buttons, Inputs & Raised Surfaces:** `12px–14px` border radius (`14px` standard for primary buttons and key inputs).
- **Status Chips:** Fully pill-shaped (`9999px` radius) to distinguish live operational states from rectangular containers.

## Components

### Buttons
- **Primary Button:** Solid `#00a86b` fill, `#002017` ink text (`17px` DM Sans Bold), `52px` height, `14px` border radius.
- **Secondary Button:** `#102a21` fill, `1.5px` `#4f7a68` border, `#eaf8f1` text (`17px` DM Sans Bold), `52px` height, `14px` border radius.
- **Icon Buttons:** `48x48px` touch target, `12px–14px` radius or circular, using `#102a21` raised surface when bordered.

### Status Chips
- **Structure:** Fully rounded pill (`9999px` radius) containing a leading status icon and concise label.
- **Online / Sent:** `#052e22` surface with `#85f8c4` text and icon.
- **Offline / Waiting:** `#2a1d0c` amber surface with `#ffd28f` text and icon.

### Cards & Sheets
- **Surface:** `#0b2019` background, `1px` `#1f3b31` hairline border, `16px` border radius, `20px` internal padding, no heavy shadow.

### Input Fields
- **Surface:** `#102a21` background, `1.5px` `#4f7a68` border, `12px–14px` border radius.
- **Typography:** `15px` DM Sans SemiBold labels above, `16px` DM Sans body text inside, `13px` `#8aad9f` helper text below.

### Lists
- **Rows:** Minimum `48px` height with `16px` vertical rhythm, `#f1fbf6` primary text, `#a9c5ba` muted metadata, and `tabular-nums` for `J$` amounts and counts.

### Checkboxes & Radio Buttons
- **Unchecked:** `#102a21` fill with `1.5px` `#4f7a68` border.
- **Checked:** `#00a86b` fill with `#002017` checkmark or indicator.

### Floating Bottom Navigation Bar
- **Layout:** Detached from the bottom edge with `24px` side margins, `#0b2019` or `#102a21` surface, `1px` `#1f3b31` border, `16px` radius, and `#85f8c4` active tab indicators.