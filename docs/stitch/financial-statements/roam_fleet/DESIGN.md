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
  big-number:
    fontFamily: Inter
    fontSize: 36px
    fontWeight: '600'
    lineHeight: 44px
    letterSpacing: -0.02em
  big-number-mobile:
    fontFamily: Inter
    fontSize: 28px
    fontWeight: '600'
    lineHeight: 36px
    letterSpacing: -0.02em
  headline-lg:
    fontFamily: Inter
    fontSize: 28px
    fontWeight: '600'
    lineHeight: 36px
    letterSpacing: -0.015em
  headline-md:
    fontFamily: Inter
    fontSize: 18px
    fontWeight: '600'
    lineHeight: 26px
    letterSpacing: -0.01em
  title-md:
    fontFamily: Inter
    fontSize: 16px
    fontWeight: '600'
    lineHeight: 24px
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
    fontSize: 13px
    fontWeight: '600'
    lineHeight: 18px
  label-sm:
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
  margin: 2rem
  space-xs: 0.25rem
  space-sm: 0.5rem
  space-md: 1rem
  space-lg: 1.5rem
  space-xl: 2rem
---

## Brand & Style

This design system is built for a desktop financial statements web application tailored to fleet operators, finance managers, and business owners. It evokes a sense of calm control, precision, and effortless clarity—transforming dense vehicle revenue, operating costs, and profit-and-loss statements into scannable, trustworthy financial narratives.

The aesthetic follows a **Corporate / Modern** approach with **Minimalist** restraint, drawing inspiration from modern business banking platforms like Revolut Business, Mercury, and Stripe. It pairs crisp hairline borders, generous whitespace, and a cool slate page wash with soft ambient shadows and tabular-numeral typography.

## Colors

The palette is anchored in a light-mode canvas (`#f8fafc` page wash) with crisp white cards (`#ffffff`) separated by hairline borders (`#e2e8f0`). Primary text uses deep slate (`#0f172a`), while secondary and helper text uses muted slate (`#64748b`).

- **Primary (`#4f46e5`)**: Used for primary actions, active states, and key interactive controls, with `#4338ca` on hover. A soft indigo tint (`#eef2ff`) highlights selected cards, info boxes, icon tiles, and statement subtotal bands.
- **Semantic Status Colors**:
  - **Profit / Good / Balanced**: Green `#059669` on `#ecfdf5`
  - **Problem / Gap**: Red `#dc2626` on `#fef2f2`
  - **Draft / Warning**: Amber `#d97706` on `#fffbeb`
  - **Information**: Blue `#2563eb` on `#eff6ff`

## Typography

The design system uses **Inter** across all roles for clean legibility and numerical precision.

- **Tabular Figures**: All monetary values, big numbers (`36px` semibold), statement lines (`15px`), and total lines (`16px` semibold) must use `font-variant-numeric: tabular-nums` so columns of figures align vertically.
- **Currency & Cost Formatting**: Monetary values always display `J$` with no decimals (e.g., `J$142,500`). Costs and deductions display a minus sign (`−J$98,000`) in primary dark text (`#0f172a`) rather than red, reserving red strictly for problem or gap indicators.
- **Helper Text**: Rendered at `13px` regular in muted slate (`#64748b`).

## Layout & Spacing

The layout uses a **12-column fluid grid** optimized for desktop viewports (`1280px`–`1440px` max-width container) on the `#f8fafc` page wash, with `24px` (`1.5rem`) column gutters and `32px` (`2rem`) outer margins.

- **Desktop (`>= 1024px`)**: Multi-column statement summaries and side-by-side KPI cards span 4, 6, or 12 columns with `24px` internal card padding (`space-lg`).
- **Tablet (`768px`–`1023px`)**: Cards reflow to 6-column or full-width 12-column stacks while maintaining `24px` margins.
- **Mobile (`< 768px`)**: Single-column stack with `16px` (`space-md`) outer margins and `16px` card padding.

## Elevation & Depth

Visual hierarchy is achieved through a combination of **low-contrast hairline borders** and **soft ambient shadows**:

- **Cards & Containers**: Rest on `#ffffff` surfaces with a `1px solid #e2e8f0` hairline border and a subtle dual-layer shadow: `0 1px 2px rgba(0, 0, 0, 0.04), 0 8px 24px rgba(15, 23, 42, 0.06)`.
- **Tonal Highlights**: Selected cards, info boxes, icon tiles, and statement subtotal bands use a flat `#eef2ff` indigo wash without additional shadow elevation.

## Shapes

The design system uses a **Rounded** shape language that balances approachability with financial rigor:

- **Cards**: `20px` corner radius.
- **Buttons & Inputs**: `12px` corner radius with a consistent `48px` height.
- **Chips & Status Badges**: Fully rounded (`9999px` pill shape).
- **Car Plate Badges**: Small rounded rectangular box (`6px`–`8px` radius) with a crisp `1px solid #cbd5e1` border.

## Components

- **Buttons**: `48px` tall with `12px` corner radius and `14px`–`15px` semibold text. Primary buttons use `#4f46e5` with `#4338ca` hover; secondary buttons use `#ffffff` with `1px solid #e2e8f0` border and `#0f172a` text.
- **Chips**: Fully rounded (`9999px`), `13px` semibold text, paired with semantic background/foreground pairs (e.g., `#ecfdf5` / `#059669` for balanced, `#fef2f2` / `#dc2626` for gap, `#fffbeb` / `#d97706` for draft, `#eff6ff` / `#2563eb` for info).
- **Cards**: `#ffffff` background, `20px` corner radius, `1px solid #e2e8f0` border, and soft ambient shadow. Selected cards switch to `#eef2ff` background with a `#4f46e5` border.
- **Input Fields**: `48px` tall, `12px` corner radius, `#ffffff` background, `1px solid #e2e8f0` border, `#0f172a` text, and `#64748b` placeholder/helper text.
- **Checkboxes & Radio Buttons**: `18px`–`20px` controls with `#4f46e5` active fill and `1px solid #cbd5e1` inactive border.
- **Statement Lists**: `15px` regular statement lines with right-aligned tabular `J$` amounts; `16px` semibold total lines; `#eef2ff` background for subtotal bands.
- **Car Plate Badges**: Compact rounded box with `#ffffff` background, `1px solid #cbd5e1` border, and `13px` bold `#0f172a` text.