---
name: Roam Fleet
colors:
  surface: '#faf8ff'
  surface-dim: '#d2d9f4'
  surface-bright: '#faf8ff'
  surface-container-lowest: '#ffffff'
  surface-container-low: '#f2f3ff'
  surface-container: '#eaedff'
  surface-container-high: '#e2e7ff'
  surface-container-highest: '#dae2fd'
  on-surface: '#131b2e'
  on-surface-variant: '#464555'
  inverse-surface: '#283044'
  inverse-on-surface: '#eef0ff'
  outline: '#777587'
  outline-variant: '#c7c4d8'
  surface-tint: '#4d44e3'
  primary: '#3525cd'
  on-primary: '#ffffff'
  primary-container: '#4f46e5'
  on-primary-container: '#dad7ff'
  inverse-primary: '#c3c0ff'
  secondary: '#006c4a'
  on-secondary: '#ffffff'
  secondary-container: '#82f5c1'
  on-secondary-container: '#00714e'
  tertiary: '#703a00'
  on-tertiary: '#ffffff'
  tertiary-container: '#934e00'
  on-tertiary-container: '#ffd2b1'
  error: '#ba1a1a'
  on-error: '#ffffff'
  error-container: '#ffdad6'
  on-error-container: '#93000a'
  primary-fixed: '#e2dfff'
  primary-fixed-dim: '#c3c0ff'
  on-primary-fixed: '#0f0069'
  on-primary-fixed-variant: '#3323cc'
  secondary-fixed: '#85f8c4'
  secondary-fixed-dim: '#68dba9'
  on-secondary-fixed: '#002114'
  on-secondary-fixed-variant: '#005137'
  tertiary-fixed: '#ffdcc3'
  tertiary-fixed-dim: '#ffb77d'
  on-tertiary-fixed: '#2f1500'
  on-tertiary-fixed-variant: '#6e3900'
  background: '#faf8ff'
  on-background: '#131b2e'
  surface-variant: '#dae2fd'
typography:
  headline-lg:
    fontFamily: Inter
    fontSize: 30px
    fontWeight: '600'
    lineHeight: 38px
    letterSpacing: -0.02em
  headline-lg-mobile:
    fontFamily: Inter
    fontSize: 24px
    fontWeight: '600'
    lineHeight: 32px
    letterSpacing: -0.02em
  headline-md:
    fontFamily: Inter
    fontSize: 28px
    fontWeight: '600'
    lineHeight: 34px
    letterSpacing: -0.02em
  headline-sm:
    fontFamily: Inter
    fontSize: 22px
    fontWeight: '600'
    lineHeight: 28px
    letterSpacing: -0.015em
  title-lg:
    fontFamily: Inter
    fontSize: 18px
    fontWeight: '600'
    lineHeight: 24px
    letterSpacing: -0.01em
  title-md:
    fontFamily: Inter
    fontSize: 16px
    fontWeight: '600'
    lineHeight: 22px
  body-lg:
    fontFamily: Inter
    fontSize: 15px
    fontWeight: '400'
    lineHeight: 22px
  body-md:
    fontFamily: Inter
    fontSize: 14px
    fontWeight: '400'
    lineHeight: 20px
  body-sm:
    fontFamily: Inter
    fontSize: 13px
    fontWeight: '400'
    lineHeight: 18px
  label-lg:
    fontFamily: Inter
    fontSize: 15px
    fontWeight: '500'
    lineHeight: 20px
  label-md:
    fontFamily: Inter
    fontSize: 14px
    fontWeight: '500'
    lineHeight: 20px
  label-sm:
    fontFamily: Inter
    fontSize: 12px
    fontWeight: '600'
    lineHeight: 16px
    letterSpacing: 0.02em
rounded:
  sm: 0.25rem
  DEFAULT: 0.5rem
  md: 0.75rem
  lg: 1rem
  xl: 1.5rem
  full: 9999px
spacing:
  gutter: 1.5rem
  margin: 1.5rem
  space-xs: 0.25rem
  space-sm: 0.5rem
  space-md: 1rem
  space-lg: 1.5rem
  space-xl: 2rem
---

## Brand & Style

This design system powers a desktop-first financial and operations web application tailored for a Jamaican rideshare fleet owner. The interface balances executive clarity with high-density operational utility—evoking the calm, trustworthy precision of modern fintech platforms.

The visual language blends **Corporate / Modern** structure with **Minimalist** restraint. Generous breathing room, crisp hairline borders, and soft ambient elevation keep complex fleet data—driver payouts, fuel logs, cash reconciliation, and vehicle statuses—immediately scannable without visual noise. Every numeric value is treated as a first-class citizen, using tabular figures and right-aligned columns so financial figures align effortlessly down the page.

## Colors

The palette is anchored in a crisp **light mode** surface hierarchy:
- **Page Wash:** `#f8fafc` provides a cool, low-glare canvas.
- **Card Surface:** `#ffffff` elevates primary content, paired with `#e2e8f0` hairline borders.
- **Primary Indigo:** `#4f46e5` drives primary actions and active states, shifting to `#4338ca` on hover. Soft indigo (`#eef2ff`) highlights selected table rows and primary icon tiles.
- **Text & Dividers:** `#0f172a` is used for primary headings and data; `#64748b` for muted labels and table headers (on `#f8fafc`); `#eef2f6` for subtle table row dividers.
- **Navigation Strip:** `#0f172a` (dark navy) grounds the secondary utility bar beneath the white top navigation row.

### Semantic & Category Tokens
- **Success / Positive (`#059669` on `#ecfdf5`):** Used for *All clear*, *Approved*, and *Ties* statuses.
- **Danger / Error (`#dc2626` on `#fef2f2`):** Used for *Rejected*, *Problem* states, and notification badges (e.g., the unread bell count).
- **Warning / Fuel (`#d97706` on `#fffbeb`):** Used for *Needs a look* alerts and Fuel icon tiles.
- **Info / Driver's Cash (`#2563eb` on `#eff6ff`):** Used for *Driver's cash* indicators.
- **Accent / Gas Card (`#7c3aed` on `#f5f3ff`):** Used for *Gas card* transactions and badges.
- **Neutral / Operational (`#334155` on `#f1f5f9`):** Used for *Company paid*, *Being watched*, and *Top-up* states.

## Typography

**Inter** is used exclusively across all headlines, body copy, and UI labels to maintain a unified, neutral, and highly legible financial interface.

- **Tabular Numerals:** Enable `font-variant-numeric: tabular-nums` on all numeric displays, including `headline-md` (28px semibold stat numbers) and `label-lg` (15px medium table money values).
- **Alignment:** All currency and numeric table columns must be right-aligned to allow rapid vertical comparison.
- **Hierarchy:** Page titles (`headline-lg`, 30px semibold) anchor the top of each view, card titles (`headline-sm`, 22px semibold) define primary modules, and section titles (`title-lg`, 18px semibold) organize grouped data.

## Layout & Spacing

The layout uses a **12-column fluid grid** optimized for desktop viewports, constrained within a centered `1440px` maximum container width. Outer canvas margins and column gutters are both set to `24px` (`1.5rem`).

- **Desktop (`>= 1024px`):** Full 12-column grid. Summary KPI cards typically span 3 or 4 columns; primary financial tables span 8 or 12 columns.
- **Tablet (`768px – 1023px`):** Collapses to an 8-column grid with `1.5rem` gutters; multi-column stat rows reflow into 2x2 grids.
- **Mobile (`< 768px`):** Collapses to a 4-column grid with `1rem` margins and `1rem` gutters; data tables scroll horizontally within their card containers.

## Elevation & Depth

Visual hierarchy is achieved through **ambient shadows** paired with **low-contrast hairline borders** rather than heavy drop shadows or saturated surface shifts.

- **Cards & Elevated Containers:** Pure white (`#ffffff`) surfaces sit above the `#f8fafc` page wash, framed by a `1px solid #e2e8f0` border and a soft, two-layer shadow: `0 1px 2px rgba(15, 23, 42, 0.04), 0 12px 32px rgba(15, 23, 42, 0.06)`.
- **Interactive Overlays (Dropdowns, Popovers):** Use the same `#e2e8f0` border with slightly tighter shadow spread to remain crisp above card content.
- **Flat Regions:** Table headers (`#f8fafc`) and selected row highlights (`#eef2ff`) rely on tonal contrast and `1px solid #eef2f6` dividers with zero shadow.

## Shapes

The system uses a **Rounded** shape language with deliberate radius tiers tailored to component scale:

- **Cards & Major Containers:** `20px` border radius for a soft, modern fintech feel.
- **Controls (Buttons & Inputs):** `12px` border radius for tactile, approachable click targets.
- **Tabs & Status Chips:** Fully rounded (`9999px` pill shape) to clearly distinguish filters and status indicators from rectangular form controls.
- **App Tile & Icon Tiles:** `10px`–`12px` border radius for compact square icon containers.

## Components

- **Top Navigation Bar:** A two-tier header. The upper white (`#ffffff`) row features the black **Roam Fleet** app tile on the left, primary navigation links (*Business Finance* active in `#4f46e5`), and right-aligned utility actions: clipboard icon, notification bell with a red (`#dc2626`) badge showing `"6"`, and a round user avatar. Directly beneath sits a dark navy (`#0f172a`) utility strip housing a global search input, the Jamaica timezone/currency indicator (`JM (JMD)`), and the organization chip (`DE · Deeki T`).
- **Buttons:** `48px` height for primary actions (`40px` for compact/table-toolbar actions) with `12px` border radius. Primary buttons use `#4f46e5` fill with `#ffffff` text, transitioning to `#4338ca` on hover. Secondary buttons use `#ffffff` fill with `#e2e8f0` border and `#0f172a` text.
- **Input Fields:** `48px` height (`40px` small) with `12px` border radius, `#ffffff` background, `1px solid #e2e8f0` border, and `#4f46e5` focus ring.
- **Chips & Pill Tabs:** Fully rounded (`9999px`) containers. Status chips use semantic background/text pairs (e.g., `#ecfdf5` / `#059669` for *Approved*). Pill tabs highlight the active selection with `#eef2ff` or `#4f46e5` fill.
- **Cards:** `#ffffff` surface, `20px` border radius, `1px solid #e2e8f0` hairline border, and the layered ambient shadow. Internal padding is `24px` (`space-lg`).
- **Data Tables & Lists:** Table headers use `#64748b` text on `#f8fafc` background. Rows are separated by `1px solid #eef2f6` dividers, highlight with `#eef2ff` on selection, and display right-aligned `15px` medium tabular money values.
- **Checkboxes & Radio Buttons:** `16px`–`18px` controls with `#e2e8f0` borders in rest state and `#4f46e5` fill when checked.