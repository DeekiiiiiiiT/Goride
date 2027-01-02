---
name: Roam Fleet
colors:
  surface: '#fbf8ff'
  surface-dim: '#d4d8f7'
  surface-bright: '#fbf8ff'
  surface-container-lowest: '#ffffff'
  surface-container-low: '#f3f2ff'
  surface-container: '#ececff'
  surface-container-high: '#e5e7ff'
  surface-container-highest: '#dde1ff'
  on-surface: '#151a31'
  on-surface-variant: '#464555'
  inverse-surface: '#2a2f47'
  inverse-on-surface: '#f0efff'
  outline: '#777587'
  outline-variant: '#c7c4d8'
  surface-tint: '#4d44e3'
  primary: '#3525cd'
  on-primary: '#ffffff'
  primary-container: '#4f46e5'
  on-primary-container: '#dad7ff'
  inverse-primary: '#c3c0ff'
  secondary: '#006591'
  on-secondary: '#ffffff'
  secondary-container: '#39b8fd'
  on-secondary-container: '#004666'
  tertiary: '#53454e'
  on-tertiary: '#ffffff'
  tertiary-container: '#6b5c66'
  on-tertiary-container: '#ead6e2'
  error: '#ba1a1a'
  on-error: '#ffffff'
  error-container: '#ffdad6'
  on-error-container: '#93000a'
  primary-fixed: '#e2dfff'
  primary-fixed-dim: '#c3c0ff'
  on-primary-fixed: '#0f0069'
  on-primary-fixed-variant: '#3323cc'
  secondary-fixed: '#c9e6ff'
  secondary-fixed-dim: '#89ceff'
  on-secondary-fixed: '#001e2f'
  on-secondary-fixed-variant: '#004c6e'
  tertiary-fixed: '#f1dde9'
  tertiary-fixed-dim: '#d5c1cd'
  on-tertiary-fixed: '#231820'
  on-tertiary-fixed-variant: '#51434c'
  background: '#fbf8ff'
  on-background: '#151a31'
  surface-variant: '#dde1ff'
typography:
  headline-lg:
    fontFamily: Plus Jakarta Sans
    fontSize: 36px
    fontWeight: '800'
    lineHeight: 44px
    letterSpacing: -0.02em
  headline-lg-mobile:
    fontFamily: Plus Jakarta Sans
    fontSize: 28px
    fontWeight: '800'
    lineHeight: 36px
    letterSpacing: -0.02em
  headline-md:
    fontFamily: Plus Jakarta Sans
    fontSize: 24px
    fontWeight: '700'
    lineHeight: 32px
    letterSpacing: -0.015em
  headline-sm:
    fontFamily: Plus Jakarta Sans
    fontSize: 18px
    fontWeight: '700'
    lineHeight: 26px
    letterSpacing: -0.01em
  title-md:
    fontFamily: Plus Jakarta Sans
    fontSize: 16px
    fontWeight: '600'
    lineHeight: 24px
  metric-lg:
    fontFamily: Plus Jakarta Sans
    fontSize: 32px
    fontWeight: '800'
    lineHeight: 40px
    letterSpacing: -0.02em
  metric-md:
    fontFamily: Plus Jakarta Sans
    fontSize: 20px
    fontWeight: '700'
    lineHeight: 28px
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
  margin: 1.5rem
  space-xs: 0.25rem
  space-sm: 0.5rem
  space-md: 1rem
  space-lg: 1.5rem
  space-xl: 2rem
---

## Brand & Style

This design system powers a bright, colourful, and premium light-mode web application tailored for a Jamaican vehicle-fleet owner. Drawing inspiration from the clarity of Stripe, the warmth of Airbnb, and the crisp financial precision of Revolut, the interface balances approachable friendliness with executive-grade operational control.

The aesthetic blends **Corporate / Modern** structure with soft, expressive colour washes and tactile card elevation. Rather than relying on heavy darkchrome or sterile greys, the experience feels sunlit, optimistic, and effortless—evoking confidence and clarity when managing vehicles, drivers, and daily revenue.

- **Target Audience:** Fleet owners and operations managers who need instant, scannable visibility into vehicle status, driver payments, and business finance without visual clutter.
- **Emotional Response:** Calm authority, financial clarity, and modern efficiency.
- **Visual Restraint:** No photography, people, or faces are used anywhere in the interface; all visual storytelling is carried by typography, colour-coded status pills, clean geometry, and rounded Material Symbols icons.

## Colors

The palette is anchored in a luminous light mode (`#f7f8fc` canvas) accented by a signature **"Roam dusk"** gradient—a vibrant sweep from electric indigo (`#4f46e5`) to bright sky (`#0ea5e9`) reserved for primary actions and active/selected states.

### Surface & Canvas
- **Canvas:** `#f7f8fc` with a soft, atmospheric top colour wash transitioning from periwinkle (`#e0e7ff`) through sky (`#e0f2fe`) to blush (`#fce7f3`), fading seamlessly into the `#f7f8fc` canvas.
- **Card Surface:** Pure white (`#ffffff`) with a crisp `1px` border in `#eef0f6`.
- **Inner Panels:** Light lavender (`#f5f6fe`) used for nested summaries, grouped metrics, or secondary containers inside cards.
- **Hairline Dividers:** `#e9ecf5` for subtle structural separation in tables, lists, and the top navigation bar.

### Typography & Ink
- **Headings & Primary Ink:** Deep midnight (`#0b1026`) for maximum legibility and authority.
- **Body Text:** Slate (`#475569`) for comfortable reading across operational details.
- **Small Print & Captions:** Muted slate (`#64748b`) for metadata, timestamps, and helper text.

### Semantic Status Palette
- **Paid:** Emerald (`#047857`) text and icon on a soft mint (`#d1fae5`) pill.
- **Due:** Amber (`#b45309`) text and icon on a warm cream (`#fef3c7`) pill.
- **Late:** Rose (`#be123c`) text and icon on a soft blush (`#ffe4e6`) pill.
- **Cancelled:** Slate (`#334155`) text and icon on a cool mist (`#f1f5f9`) pill.

## Typography

The typographic hierarchy pairs the geometric warmth of **Plus Jakarta Sans** for headings and numerical data with the neutral precision of **Inter** for body copy, navigation, and small print. Monospace fonts are strictly avoided.

- **Headings & Page Titles:** Use Plus Jakarta Sans in Bold (`700`) or Extra Bold (`800`). Page titles sit at `36px` on desktop and scale down to `28px` on mobile viewports.
- **Tabular Figures:** Every number—currency amounts, vehicle counts, percentages, and dates—must use Plus Jakarta Sans with `font-variant-numeric: tabular-nums` enabled so columns and metrics align cleanly.
- **Body & Small Print:** Inter at `15px` (`body-md`) handles general descriptions and table cells, while `13px` (`body-sm` / `label-sm`) is used for small print, metadata, and status chip labels.

## Layout & Spacing

The application uses a **Fixed grid** container centered on the viewport, paired with a clean horizontal top navigation bar and no left sidebar.

- **Desktop Canvas (1440px+):** Page content is constrained to a `1200px` maximum width, centered horizontally with `24px` (`1.5rem`) outer margins on smaller viewports.
- **Grid & Gutters:** A 12-column grid with `24px` (`1.5rem`) gutters organizes dashboard cards, financial summaries, and operational tables.
- **Responsive Adaptation:**
  - **Desktop (`≥ 1024px`):** Full `1200px` centered container; multi-column card grids (e.g., 3-column or 4-column KPI rows) and full horizontal top navigation.
  - **Tablet (`768px – 1023px`):** Fluidly adapts to `100%` width with `24px` margins; 3-column grids reflow to 2 columns.
  - **Mobile (`< 768px`):** Single-column stacked layout with `16px` (`1rem`) outer margins and `16px` gutters; top navigation collapses into a compact menu trigger while preserving the notification bell and user avatar.

## Elevation & Depth

Depth is achieved through a combination of **tonal layers**, **low-contrast borders**, and **soft colourful ambient shadows** rather than harsh dark drop shadows.

- **Primary Cards:** Pure white (`#ffffff`) surfaces sit above the `#f7f8fc` canvas, defined by a `1px` border in `#eef0f6` and an extra-diffused, indigo-tinted ambient shadow (`0 20px 40px -20px rgba(79, 70, 229, 0.25)`).
- **Nested Panels:** Inner panels use a flat tonal shift to light lavender (`#f5f6fe`) with no shadow, creating clear containment inside white cards.
- **Top Navigation Bar:** Sits flush at the top of the viewport on a pure white (`#ffffff`) surface, separated from the scrolling canvas by a crisp `1px` hairline bottom border (`#e9ecf5`).

## Shapes

The shape language is **Rounded** (`roundedness: 2`), giving the interface a friendly, modern, and approachable character while maintaining crisp alignment.

- **Cards:** `24px` (`1.5rem` / `rounded-xl`) corner radius for all primary white content cards.
- **Inner Panels:** `16px` (`1rem` / `rounded-lg`) corner radius for nested `#f5f6fe` panels.
- **Buttons & Inputs:** `14px` (`0.875rem`) corner radius for primary and secondary buttons and form fields.
- **Status Chips & Avatars:** Full pill (`9999px`) radius for status chips, the `44px` notification bell button, and the `40px` user avatar.

## Components

All icons across the system use **rounded Material Symbols**. No photographic imagery, faces, or people are permitted.

### Top Navigation Bar
- **Structure:** Plain white (`#ffffff`), `56px` tall, spanning full viewport width with a `1px` hairline bottom border (`#e9ecf5`). No left sidebar.
- **Left:** Compact Roam Fleet mark and wordmark, followed by quiet menu links: *Dashboard*, *Fleet Operations*, *Driver Operations*, *Money*, *Vehicle Operations*, *Analytics*, *Reports*, and *Business Finance*.
- **Right:** A `44px` round notification bell button and a `40px` round gradient avatar displaying the initials **"MB"**.

### Buttons
- **Dimensions:** `48px` height, `14px` corner radius, `14px`–`15px` semibold label.
- **Primary:** "Roam dusk" gradient (`#4f46e5` to `#0ea5e9`) with crisp white (`#ffffff`) text.
- **Secondary:** Pure white (`#ffffff`) background, `1.5px` border in `#d7dbe8`, and `#0b1026` ink text.

### Status Chips
- **Geometry:** Full pill (`9999px` radius), `13px` semibold text, `white-space: nowrap` (never wrapping), pairing a rounded Material Symbols icon with a single status word:
  - **Paid:** `#047857` text/icon on `#d1fae5` with a tick icon (`check_circle`).
  - **Due:** `#b45309` text/icon on `#fef3c7` with a clock icon (`schedule`).
  - **Late:** `#be123c` text/icon on `#ffe4e6` with an exclamation-in-circle icon (`error`).
  - **Cancelled:** `#334155` text/icon on `#f1f5f9` with a crossed-circle icon (`cancel`).

### Cards & Inner Panels
- **Cards:** `#ffffff` background, `24px` radius, `1px` `#eef0f6` border, `0 20px 40px -20px rgba(79,70,229,0.25)` shadow, and `24px` (`space-lg`) internal padding.
- **Inner Panels:** `#f5f6fe` background, `16px` radius, `16px` (`space-md`) internal padding.

### Lists, Inputs, Checkboxes & Radio Buttons
- **Lists:** Clean rows separated by `1px` `#e9ecf5` hairline dividers, with tabular-aligned Plus Jakarta Sans figures on the right.
- **Input Fields:** `48px` height, `14px` radius, `#ffffff` background, `1.5px` `#d7dbe8` border, `#0b1026` text, and `#64748b` placeholder text. Focus state shifts border to `#4f46e5`.
- **Checkboxes & Radio Buttons:** `20px` hit-target indicators with `#d7dbe8` borders in their resting state; selected states fill with the `#4f46e5` indigo accent and white checkmark or dot.