---
name: Roam Fleet Reports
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
  secondary: '#006a61'
  on-secondary: '#ffffff'
  secondary-container: '#86f2e4'
  on-secondary-container: '#006f66'
  tertiary: '#005338'
  on-tertiary: '#ffffff'
  tertiary-container: '#006e4c'
  on-tertiary-container: '#7df1bd'
  error: '#ba1a1a'
  on-error: '#ffffff'
  error-container: '#ffdad6'
  on-error-container: '#93000a'
  primary-fixed: '#e2dfff'
  primary-fixed-dim: '#c3c0ff'
  on-primary-fixed: '#0f0069'
  on-primary-fixed-variant: '#3323cc'
  secondary-fixed: '#89f5e7'
  secondary-fixed-dim: '#6bd8cb'
  on-secondary-fixed: '#00201d'
  on-secondary-fixed-variant: '#005049'
  tertiary-fixed: '#85f8c4'
  tertiary-fixed-dim: '#68dba9'
  on-tertiary-fixed: '#002114'
  on-tertiary-fixed-variant: '#005137'
  background: '#faf8ff'
  on-background: '#131b2e'
  surface-variant: '#dae2fd'
typography:
  hero-number:
    fontFamily: Inter
    fontSize: 40px
    fontWeight: '600'
    lineHeight: 48px
    letterSpacing: -0.02em
  hero-number-mobile:
    fontFamily: Inter
    fontSize: 32px
    fontWeight: '600'
    lineHeight: 40px
    letterSpacing: -0.02em
  card-number:
    fontFamily: Inter
    fontSize: 32px
    fontWeight: '600'
    lineHeight: 38px
    letterSpacing: -0.02em
  headline-lg:
    fontFamily: Inter
    fontSize: 30px
    fontWeight: '600'
    lineHeight: 36px
    letterSpacing: -0.02em
  headline-md:
    fontFamily: Inter
    fontSize: 18px
    fontWeight: '600'
    lineHeight: 26px
    letterSpacing: -0.01em
  headline-sm:
    fontFamily: Inter
    fontSize: 16px
    fontWeight: '600'
    lineHeight: 24px
  body-lg:
    fontFamily: Inter
    fontSize: 16px
    fontWeight: '400'
    lineHeight: 24px
  body-md:
    fontFamily: Inter
    fontSize: 15px
    fontWeight: '400'
    lineHeight: 22px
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
    fontSize: 13px
    fontWeight: '500'
    lineHeight: 18px
  label-xs:
    fontFamily: Inter
    fontSize: 12px
    fontWeight: '500'
    lineHeight: 16px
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

This design system powers **Roam Fleet Reports**, an analytics and financial reporting dashboard built for fleet owners in Jamaica. The interface is designed to make complex operational data—vehicle performance, driver remittances, fuel expenses, and net profit—feel effortless, transparent, and immediately actionable.

- **Brand Personality:** Sharp, calm, trustworthy, and modern. It speaks with the precision of a financial ledger and the clarity of contemporary SaaS tools.
- **Target Audience:** Fleet owners and operations managers who need quick, confident answers on mobile or desktop without wading through cluttered spreadsheets.
- **Emotional Response:** Financial confidence, operational control, and zero cognitive overload.

### Design Style
The system blends **Minimalism** with **Corporate / Modern** sensibilities:
- **Generous Whitespace & Tonal Separation:** A cool, quiet page wash (`#f8fafc`) frames crisp white (`#ffffff`) surface cards, letting data and typography take center stage.
- **Precision Detailing:** Hairline borders (`#e2e8f0`), soft layered shadows, and tabular numerals create an editorial, high-craft financial aesthetic.
- **Purposeful Color:** Color is reserved for primary actions, semantic financial states (profit, loss, pending, driver money), and structured chart series.

## Colors

The design system defaults to **light mode**, pairing a cool slate canvas with high-contrast ink and restrained, semantic accents.

### Surface & Neutral Palette
- **Page Wash:** `#f8fafc` — cool, low-glare background canvas.
- **Card Surface:** `#ffffff` — pure white elevated containers.
- **Hairline Border:** `#e2e8f0` — subtle structural dividers and card outlines.
- **Faint Grid Lines:** `#eef2f6` — ultra-light chart and table gridlines.
- **Primary Text:** `#0f172a` — deep slate for headings, KPIs, and primary content.
- **Muted Text:** `#64748b` — secondary labels, helper text, and axis ticks.

### Brand & Interactive Accents
- **Primary Indigo:** `#4f46e5` — primary buttons, active tabs, and key focus states.
- **Primary Hover:** `#4338ca` — darkened indigo for hover and pressed states.
- **Soft Indigo:** `#eef2ff` — tinted backgrounds for active navigation items, selected states, and subtle highlights.

### Semantic Financial Colors
Use semantic pairs consistently so fleet owners can scan financial health at a glance:
- **Money In / Profit / Better:** `#059669` text/icon on `#ecfdf5` tint.
- **Money Out / Loss / Worse / Overdue:** `#dc2626` text/icon on `#fef2f2` tint.
- **Draft / Waiting / Pending:** `#d97706` text/icon on `#fffbeb` tint.
- **Driver Money / Remittances:** `#2563eb` text/icon on `#eff6ff` tint.

### Chart Series Order
When rendering multi-series charts, apply colors in this exact sequence to maintain visual harmony and clear differentiation:
1. **Indigo:** `#4f46e5`
2. **Teal:** `#0d9488`
3. **Sky:** `#0ea5e9`
4. **Violet:** `#8b5cf6`
5. **Amber:** `#f59e0b`
6. **Slate:** `#94a3b8`

## Typography

**Inter** is used exclusively across the entire interface for its crisp geometry, exceptional legibility at small sizes, and clean numeric rendering.

- **Tabular Figures:** Apply `font-variant-numeric: tabular-nums` to all `hero-number`, `card-number`, table cells, and financial figures so columns of currency values align vertically.
- **Hierarchy:**
  - **Page Titles (`headline-lg`):** `30px` semibold (`600`) with tight tracking (`-0.02em`).
  - **Section Titles (`headline-md`):** `18px` semibold (`600`) to clearly separate dashboard modules.
  - **Hero & Card Numbers:** `40px` semibold (`600`) for primary summary KPIs (scaling to `32px` on mobile via `hero-number-mobile`) and `32px` semibold (`600`) for secondary card metrics.
  - **Labels (`label-lg`):** `15px` medium (`500`) for form labels, button text, and card headers.
  - **Helper Text (`body-sm`):** `13px` regular (`400`) in muted slate (`#64748b`) for timestamps, subtitles, and input hints.

## Layout & Spacing

The design system uses a **12-column fluid grid** with generous breathing room so financial cards and charts never feel cramped.

### Grid & Rhythm
- **Gutters:** `1.5rem` (`24px`) between grid columns and cards.
- **Outer Margins:** `1.5rem` (`24px`) on mobile and tablet, expanding to `2rem` (`32px`) on desktop viewports.
- **Component Spacing:** Use `space-md` (`1rem` / `16px`) for internal form and list gaps, `space-lg` (`1.5rem` / `24px`) for card padding, and `space-xl` (`2rem` / `32px`) between major dashboard sections.

### Responsive Adaptation
- **Mobile (`< 640px`):** Single-column stack. Summary KPI cards stack vertically, and `hero-number` scales down to `32px` (`hero-number-mobile`).
- **Tablet (`640px – 1024px`):** 2-column grid for KPI cards; charts and tables span full width (`12` columns).
- **Desktop (`> 1024px`):** Full 12-column fluid grid with a max content width of `1440px` centered on the `#f8fafc` page wash. KPI rows typically use 3 or 4 equal columns (`4` or `3` columns each), while primary charts pair in an `8 / 4` or `6 / 6` split.

## Elevation & Depth

Visual hierarchy is achieved through a restrained combination of **low-contrast outlines** and **soft ambient shadows**:

- **Canvas-to-Card Contrast:** Pure white (`#ffffff`) cards sit directly on the cool `#f8fafc` page wash.
- **Hairline Borders:** Every card and elevated container uses a crisp `1px solid #e2e8f0` border to define edges cleanly without heavy visual weight.
- **Soft Layered Shadow:** Cards carry a subtle, two-layer shadow (`0 1px 2px rgba(15, 23, 42, 0.04), 0 12px 32px rgba(15, 23, 42, 0.06)`) that lifts them gently off the canvas.
- **Flat Internal Elements:** Nested elements inside cards (such as table rows, chart gridlines `#eef2f6`, and inline badges) remain flat—using background tints or hairline dividers rather than additional shadows.

## Shapes

The shape language is **Rounded**, balancing approachable softness with crisp financial structure:

- **Cards & Major Containers:** `20px` corner radius (`1.25rem`) for all dashboard cards, modals, and chart containers.
- **Buttons & Inputs:** `12px` corner radius (`0.75rem`) for all interactive controls, text fields, and dropdowns.
- **Chips, Badges & Tabs:** Fully rounded (`9999px` pill shape) for status badges, filter chips, and segmented tab controls.

## Components

All components follow the `Inter` type scale, `12px` / `20px` / pill shape rules, and `#4f46e5` primary accent.

### Buttons
- **Dimensions:** `48px` height for default buttons; `40px` height for compact/secondary actions. `12px` corner radius.
- **Primary:** Solid `#4f46e5` background, `#ffffff` text (`15px` medium), transitioning to `#4338ca` on hover.
- **Secondary / Ghost:** `#ffffff` background with `1px solid #e2e8f0` border and `#0f172a` text; subtle `#f8fafc` fill on hover.

### Chips & Tabs
- **Style:** Fully rounded (`9999px` pill).
- **Status Chips:** Semantic tint backgrounds with matching high-contrast text (e.g., `#ecfdf5` / `#059669` for Paid/Profit, `#fef2f2` / `#dc2626` for Overdue/Loss, `#fffbeb` / `#d97706` for Pending, `#eff6ff` / `#2563eb` for Driver Money).
- **Segmented Tabs:** Enclosed in a `#f8fafc` pill track with `1px solid #e2e8f0`; the active tab uses `#ffffff` fill with `#0f172a` text and a subtle `0 1px 2px rgba(15,23,42,0.06)` shadow.

### Input Fields
- **Dimensions:** `48px` height, `12px` corner radius, `1px solid #e2e8f0` border, `#ffffff` background.
- **States:** Focus ring in `#4f46e5` (with `3px` `#eef2ff` outer glow). Helper text sits below in `13px` `#64748b`.

### Checkboxes & Radio Buttons
- **Style:** `18px × 18px` hit target with `6px` radius for checkboxes and full circle for radios. Unchecked state uses `1px solid #e2e8f0`; checked state fills with `#4f46e5` and a crisp white indicator.

### Cards & KPI Metric Cards
- **Container:** `#ffffff` fill, `20px` corner radius, `1px solid #e2e8f0` hairline border, `24px` (`1.5rem`) internal padding, and the standard soft layered shadow.
- **KPI Layout:** `15px` medium muted label at top, `32px` (or `40px` hero) semibold tabular figure in `#0f172a`, paired with a semantic delta chip (`#ecfdf5` / `#059669` or `#fef2f2` / `#dc2626`).

### Lists & Data Tables
- **Rows:** `56px` minimum row height separated by `1px solid #eef2f6` horizontal dividers. Numeric columns are right-aligned with `tabular-nums`. Hovering a row applies a `#f8fafc` wash.