---
name: Roam Fleet Admin
colors:
  surface: '#f7f9fc'
  surface-dim: '#d8dadd'
  surface-bright: '#f7f9fc'
  surface-container-lowest: '#ffffff'
  surface-container-low: '#f2f4f7'
  surface-container: '#eceef1'
  surface-container-high: '#e6e8eb'
  surface-container-highest: '#e0e3e6'
  on-surface: '#191c1e'
  on-surface-variant: '#3d4947'
  inverse-surface: '#2d3133'
  inverse-on-surface: '#eff1f4'
  outline: '#6d7a77'
  outline-variant: '#bcc9c6'
  surface-tint: '#006a61'
  primary: '#00685f'
  on-primary: '#ffffff'
  primary-container: '#008378'
  on-primary-container: '#f4fffc'
  inverse-primary: '#6bd8cb'
  secondary: '#006591'
  on-secondary: '#ffffff'
  secondary-container: '#39b8fd'
  on-secondary-container: '#004666'
  tertiary: '#466252'
  on-tertiary: '#ffffff'
  tertiary-container: '#5e7b6a'
  on-tertiary-container: '#f6fff6'
  error: '#ba1a1a'
  on-error: '#ffffff'
  error-container: '#ffdad6'
  on-error-container: '#93000a'
  primary-fixed: '#89f5e7'
  primary-fixed-dim: '#6bd8cb'
  on-primary-fixed: '#00201d'
  on-primary-fixed-variant: '#005049'
  secondary-fixed: '#c9e6ff'
  secondary-fixed-dim: '#89ceff'
  on-secondary-fixed: '#001e2f'
  on-secondary-fixed-variant: '#004c6e'
  tertiary-fixed: '#caead6'
  tertiary-fixed-dim: '#afceba'
  on-tertiary-fixed: '#042014'
  on-tertiary-fixed-variant: '#314d3e'
  background: '#f7f9fc'
  on-background: '#191c1e'
  surface-variant: '#e0e3e6'
typography:
  headline-lg:
    fontFamily: Manrope
    fontSize: 32px
    fontWeight: '700'
    lineHeight: 40px
    letterSpacing: -0.02em
  headline-lg-mobile:
    fontFamily: Manrope
    fontSize: 26px
    fontWeight: '700'
    lineHeight: 32px
    letterSpacing: -0.02em
  headline-md:
    fontFamily: Manrope
    fontSize: 24px
    fontWeight: '700'
    lineHeight: 32px
    letterSpacing: -0.015em
  headline-sm:
    fontFamily: Manrope
    fontSize: 18px
    fontWeight: '600'
    lineHeight: 26px
    letterSpacing: -0.01em
  metric-lg:
    fontFamily: Manrope
    fontSize: 28px
    fontWeight: '700'
    lineHeight: 34px
    letterSpacing: -0.02em
  body-md:
    fontFamily: Inter
    fontSize: 15px
    fontWeight: '400'
    lineHeight: 22px
  body-md-semibold:
    fontFamily: Inter
    fontSize: 15px
    fontWeight: '600'
    lineHeight: 22px
  body-sm:
    fontFamily: Inter
    fontSize: 13px
    fontWeight: '400'
    lineHeight: 18px
  label-md:
    fontFamily: Inter
    fontSize: 14px
    fontWeight: '600'
    lineHeight: 20px
  label-sm:
    fontFamily: Inter
    fontSize: 13px
    fontWeight: '600'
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

This design system powers a bright, modern, and premium desktop fleet administration console. Designed for operations managers, dispatchers, and finance leads, it balances the precision and speed of Linear and Stripe with the warmth and approachable polish of Apple. The interface should evoke clarity, calm control, and effortless efficiency—making complex multi-company fleet operations feel crisp, organized, and inviting rather than dense or utilitarian.

The visual style blends **Corporate / Modern** structure with **Tactile** warmth and subtle **Glassmorphism**-inspired atmospheric depth. Clean white surfaces sit atop a cool, softly tinted canvas with gentle sky-to-mint washes and diffused ambient glows. Strict visual restraint applies to imagery: no people photos, faces, or hands appear anywhere in the interface. Instead, identity and warmth are conveyed through vibrant gradient company tiles, two-tone rounded iconography, and a colourful, purposeful status palette.

## Colors

The palette is anchored in a **light mode** canvas (`#f6f8fb`) enriched with a soft top wash transitioning from sky (`#e0f2fe`) to mint (`#dcfce7`), accompanied by subtle blurred ambient glows—teal (`#14b8a6` at 10% opacity) in the top right and sky (`#38bdf8` at 8% opacity) in the bottom left.

- **Primary & Secondary ("Harbour" Gradient):** Teal (`#0d9488`) and sky (`#0ea5e9`) combine into the signature harbour gradient, reserved for primary buttons, selected tabs, and active navigation pills.
- **Surfaces & Borders:** Cards and elevated containers use pure white (`#ffffff`) framed by crisp `1px` borders in `#e2e8f0`.
- **Typography & Ink:** Headings use deep slate (`#0f172a`), body copy uses `#475569`, and small print or secondary metadata uses `#64748b`.
- **Semantic Status Palette:**
  - **Paid / On / Live:** Emerald `#047857` text and icon on `#d1fae5` surface.
  - **Waiting / Due:** Amber `#b45309` text and icon on `#fef3c7` surface.
  - **Late / Off:** Rose `#be123c` text and icon on `#ffe4e6` surface.
  - **Cancelled / Draft:** Slate `#334155` text and icon on `#f1f5f9` surface.
- **Company Tile Gradients:** Distinct, vibrant gradients paired with white initials: Indigo to Sky (`KR`), Orange to Yellow (`PW`), Lime to Emerald (`MB`), and Cyan to Violet (`OR`).

## Typography

The typographic pairing combines **Manrope** for headings and numerical data with **Inter** for all body copy, controls, and small print. Monospace fonts are strictly excluded.

- **Headings & Numbers (`Manrope`):** All headings, KPIs, and tabular figures use Manrope with `font-variant-numeric: tabular-nums` enabled so columns of currency, vehicle counts, and timestamps align cleanly.
- **Body & Small Print (`Inter`):** Standard body copy is set at `15px` (`#475569`) for comfortable desktop reading, while small print, table metadata, and status labels use `13px` (`#64748b` or semantic chip colors).
- **Responsive Scaling:** Desktop `headline-lg` (`32px`) scales down to `headline-lg-mobile` (`26px`) on narrow viewports to preserve hierarchy without crowding.

## Layout & Spacing

The console uses a **12-column fluid grid** optimized for desktop-first administration, with generous breathing room around cards and data tables.

- **Grid & Rhythm:** Columns are separated by `24px` (`1.5rem`) gutters, with `32px` (`2rem`) outer canvas margins on desktop. Internal card padding defaults to `24px` (`space-lg`), while compact list items and form groups use `8px` (`space-sm`) to `16px` (`space-md`) gaps.
- **Responsive Adaptation:**
  - **Desktop (`>= 1024px`):** Full 12-column fluid grid with persistent left navigation rail and multi-column KPI/card rows.
  - **Tablet (`768px - 1023px`):** Collapses to an 8-column fluid grid with `1.5rem` margins; side-by-side detail panels stack vertically.
  - **Mobile (`< 768px`):** Single-column flow with `1rem` outer margins; navigation collapses into a top bar drawer.

## Elevation & Depth

Depth is achieved through a combination of **ambient tinted shadows** and **crisp low-contrast borders**, avoiding heavy drop shadows or flat, lifeless surfaces.

- **Primary Cards & Containers:** Pure white (`#ffffff`) surfaces sit above the `#f6f8fb` canvas with a `1px` `#e2e8f0` border and a soft, colourful ambient shadow (`0 16px 36px -16px rgba(13, 148, 136, 0.22)`).
- **Atmospheric Canvas:** The background layer uses subtle, diffused radial glows (teal `#14b8a6` at 10% top-right, sky `#38bdf8` at 8% bottom-left) to create gentle spatial depth behind the crisp white foreground cards.
- **Interactive Controls:** Buttons and inputs rely on clean `1px`–`1.5px` borders or the harbour gradient rather than heavy elevation, keeping the interface light and responsive.

## Shapes

The shape language is **Rounded**, balancing friendly, modern curves with structured precision:

- **Cards & Containers:** Generous `20px` to `24px` (`rounded-xl`) corner radii give primary cards and panels a soft, approachable silhouette.
- **Buttons & Inputs:** `14px` corner radius for `48px`-tall buttons and form fields, creating a cohesive, tactile feel.
- **Status Chips & Navigation Pills:** Full pill (`9999px`) rounding for status badges and active navigation indicators.
- **Company Tiles:** Rounded squares (`12px`–`14px` radius) housing bold white initials over vibrant gradients.

## Components

All components use **Material Symbols Rounded** in a **two-tone** style for iconography, paired with Manrope/Inter typography.

- **Buttons:** Fixed `48px` height with `14px` rounded corners and `15px` semibold text.
  - **Primary:** Harbour gradient (`#0d9488` to `#0ea5e9`) background with pure white (`#ffffff`) text.
  - **Secondary:** Pure white (`#ffffff`) background, `1.5px` `#cbd5e1` border, and `#0f172a` text.
  - **Danger:** Pure white (`#ffffff`) background, `1.5px` `#f43f5e` border, and `#e11d48` text.
- **Status Chips:** Full-pill badges with `13px` semibold text, pairing a leading two-tone icon with a single word. Chips must never wrap (`white-space: nowrap`).
  - **Paid / On / Live:** `#047857` text/icon on `#d1fae5`.
  - **Waiting / Due:** `#b45309` text/icon on `#fef3c7`.
  - **Late / Off:** `#be123c` text/icon on `#ffe4e6`.
  - **Cancelled / Draft:** `#334155` text/icon on `#f1f5f9`.
- **Cards:** Pure white (`#ffffff`), `20px`–`24px` rounded corners, `1px` `#e2e8f0` border, and `0 16px 36px -16px rgba(13, 148, 136, 0.22)` shadow.
- **Company Tiles:** Rounded squares with white initials (`Manrope` bold) over distinct gradients: Kingston Rides Ltd (`KR`, indigo to sky), Portmore Wheels (`PW`, orange to yellow), Montego Bay Cabs (`MB`, lime to emerald), and Ocho Rios Wheels (`OR`, cyan to violet).
- **Input Fields & Lists:** Inputs match the `48px` height and `14px` radius of buttons with `1px` `#e2e8f0` borders, focusing to `#0d9488`. Lists and tables use `1px` `#e2e8f0` horizontal dividers, tabular Manrope figures for numbers, and generous `16px` vertical row padding.
- **Checkboxes & Radio Buttons:** `20px` controls with `#cbd5e1` borders in rest state, filling with `#0d9488` when selected.