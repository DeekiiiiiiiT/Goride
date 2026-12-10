---
name: Roam Fleet Ledgers & Trips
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
  tertiary: '#003fac'
  on-tertiary: '#ffffff'
  tertiary-container: '#0555dd'
  on-tertiary-container: '#d1daff'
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
  tertiary-fixed: '#dbe1ff'
  tertiary-fixed-dim: '#b4c5ff'
  on-tertiary-fixed: '#00174b'
  on-tertiary-fixed-variant: '#003ea8'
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
    fontSize: 22px
    fontWeight: '600'
    lineHeight: 30px
    letterSpacing: -0.01em
  headline-sm:
    fontFamily: Inter
    fontSize: 18px
    fontWeight: '600'
    lineHeight: 26px
  stat-lg:
    fontFamily: Inter
    fontSize: 28px
    fontWeight: '600'
    lineHeight: 34px
    letterSpacing: -0.02em
  body-lg:
    fontFamily: Inter
    fontSize: 15px
    fontWeight: '400'
    lineHeight: 22px
  body-md:
    fontFamily: Inter
    fontSize: 15px
    fontWeight: '500'
    lineHeight: 22px
  body-sm:
    fontFamily: Inter
    fontSize: 13px
    fontWeight: '400'
    lineHeight: 18px
  label-md:
    fontFamily: Inter
    fontSize: 15px
    fontWeight: '500'
    lineHeight: 20px
  label-sm:
    fontFamily: Inter
    fontSize: 13px
    fontWeight: '500'
    lineHeight: 18px
rounded:
  sm: 0.25rem
  DEFAULT: 0.5rem
  md: 0.75rem
  lg: 1rem
  xl: 1.5rem
  full: 9999px
spacing:
  gutter: 1.5rem
  margin: 2rem
  space-xs: 0.25rem
  space-sm: 0.5rem
  space-md: 1rem
  space-lg: 1.5rem
  space-xl: 2rem
---

## Brand & Style

This design system powers a desktop-first financial and operational workspace for fleet operators, dispatchers, and finance managers reconciling trips, driver cash-in-hand, and ledgers. The interface should evoke calm authority, precision, and effortless control over complex financial data.

The aesthetic blends **Corporate / Modern** clarity with **Minimalism**—drawing inspiration from modern finance tools like Stripe Dashboard, Linear, and Mercury. Generous white space, crisp hairline borders, soft layered shadows, and a disciplined typographic hierarchy keep dense ledger tables and trip statuses immediately scannable without visual clutter.

## Colors

The palette is anchored in **light mode** with a cool slate page wash (`#f8fafc`) and pure white card surfaces (`#ffffff`) separated by `#e2e8f0` hairline borders.

- **Primary (`#4f46e5`):** Indigo for primary actions, active navigation, and focus states. Hover state uses `#4338ca`; subtle active backgrounds use soft indigo (`#eef2ff`).
- **Neutrals:** Deep slate (`#0f172a`) for primary text and figures, muted slate (`#64748b`) for secondary labels and helper text, and `#eef2f6` for subtle table row dividers.
- **Semantic Status & Ledger Tints:**
  - **Green (`#059669` on `#ecfdf5`):** Money in, completed trips, and reconciled matches.
  - **Red (`#dc2626` on `#fef2f2`):** Cancelled trips, discrepancies, and critical problems.
  - **Amber (`#d97706` on `#fffbeb`):** Warnings and courier-related statuses.
  - **Blue (`#2563eb` on `#eff6ff`):** Cash held by driver.
  - **Teal (`#0f766e` on `#ccfbf1`):** InDrive trip source or integration badges.

## Typography

**Inter** is used exclusively across all roles for maximum legibility in data-dense financial tables.

- **Tabular Figures:** All `stat-lg` (28px semibold) and `body-md` table money values (15px medium) must use `font-variant-numeric: tabular-nums` so columns of figures align vertically.
- **Currency & Alignment:** Monetary values are always prefixed with `J$` and right-aligned within ledger and trip tables.
- **Hierarchy:** Page titles use `headline-lg` (30px semibold), card titles use `headline-md` (22px semibold), form and control labels use `label-md` (15px medium), and helper text uses `body-sm` (13px regular) in muted slate (`#64748b`).

## Layout & Spacing

The desktop web app uses a **12-column fluid grid** with `24px` (`1.5rem`) gutters and `32px` (`2rem`) outer canvas margins, constrained to a comfortable maximum container width (e.g., `1440px`) so wide monitors maintain readable line lengths.

- **Desktop (`>= 1024px`):** 12-column grid with `32px` margins and `24px` gutters. Summary stat cards typically span 3 or 4 columns; primary ledger tables span 12 columns.
- **Tablet (`768px - 1023px`):** Reflows to an 8-column grid with `24px` margins and `16px` gutters.
- **Mobile (`< 768px`):** Collapses to a 4-column grid with `16px` margins and horizontal scroll wrappers for wide financial tables.

Generous internal card padding (`space-lg` / `24px`) and vertical section gaps (`space-xl` / `32px`) preserve the calm, breathable finance aesthetic.

## Elevation & Depth

Visual hierarchy is achieved through a combination of **low-contrast outlines** and **soft ambient shadows**:

- **Surface Separation:** White cards (`#ffffff`) sit on the `#f8fafc` page wash, framed by a crisp `1px solid #e2e8f0` hairline border.
- **Layered Shadow:** Cards carry a subtle, two-part ambient shadow (`0 1px 2px rgba(15, 23, 42, 0.04), 0 12px 32px rgba(15, 23, 42, 0.06)`) that lifts them gently off the canvas without harsh contrast.
- **Flat Internal Dividers:** Inside cards and tables, avoid heavy borders; use `1px solid #eef2f6` horizontal dividers between rows.

## Shapes

The design system uses a **rounded** shape language with deliberate radius tiers:

- **Cards & Containers:** `20px` border radius for all primary cards and modal surfaces.
- **Buttons & Inputs:** `12px` border radius for interactive controls, paired with `48px` standard height (`40px` for compact/small variants).
- **Pills, Chips & Tabs:** Fully rounded (`9999px`) for status badges, filter chips, and segmented tab controls.

## Components

- **Buttons:** `12px` radius, `48px` height (`40px` small), `15px` medium label. Primary buttons use `#4f46e5` fill with `#ffffff` text and `#4338ca` hover. Secondary buttons use `#ffffff` fill with `#e2e8f0` border and `#0f172a` text.
- **Chips & Status Badges:** Fully rounded (`9999px`), `13px` medium text. Pair semantic text colors with their matching tinted backgrounds (e.g., `#059669` on `#ecfdf5` for Completed/Money In, `#2563eb` on `#eff6ff` for Cash Held by Driver, `#0f766e` on `#ccfbf1` for InDrive).
- **Cards:** `20px` radius, `#ffffff` background, `1px solid #e2e8f0` border, soft layered shadow, and `24px` (`space-lg`) internal padding.
- **Ledger & Trip Tables:** Full-width inside cards, `13px` muted headers, `15px` rows separated by `1px solid #eef2f6` dividers. All `J$` monetary columns are right-aligned with `tabular-nums`.
- **Input Fields:** `12px` radius, `48px` height (`40px` small), `1px solid #e2e8f0` border, `#ffffff` background, and `#4f46e5` focus ring with soft indigo (`#eef2ff`) outer glow.
- **Checkboxes & Radio Buttons:** `1px solid #e2e8f0` resting border, `#4f46e5` fill when selected, with `15px` medium labels.
- **Segmented Tabs:** Enclosed in a `#f8fafc` or `#eef2f6` track with `9999px` pill-shaped active indicators in `#ffffff` with subtle shadow.