---
name: Harbour Fleet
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
  on-surface-variant: '#3d4947'
  inverse-surface: '#283044'
  inverse-on-surface: '#eef0ff'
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
  tertiary: '#00685d'
  on-tertiary: '#ffffff'
  tertiary-container: '#008376'
  on-tertiary-container: '#f4fffb'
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
  tertiary-fixed: '#71f8e4'
  tertiary-fixed-dim: '#4fdbc8'
  on-tertiary-fixed: '#00201c'
  on-tertiary-fixed-variant: '#005048'
  background: '#faf8ff'
  on-background: '#131b2e'
  surface-variant: '#dae2fd'
typography:
  headline-lg:
    fontFamily: Manrope
    fontSize: 28px
    fontWeight: '700'
    lineHeight: 34px
    letterSpacing: -0.02em
  headline-md:
    fontFamily: Manrope
    fontSize: 22px
    fontWeight: '700'
    lineHeight: 28px
    letterSpacing: -0.015em
  headline-sm:
    fontFamily: Manrope
    fontSize: 18px
    fontWeight: '600'
    lineHeight: 24px
    letterSpacing: -0.01em
  metric-lg:
    fontFamily: Manrope
    fontSize: 28px
    fontWeight: '700'
    lineHeight: 32px
    letterSpacing: -0.02em
  metric-md:
    fontFamily: Manrope
    fontSize: 20px
    fontWeight: '700'
    lineHeight: 24px
    letterSpacing: -0.01em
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
  label-lg:
    fontFamily: Inter
    fontSize: 15px
    fontWeight: '600'
    lineHeight: 20px
  label-md:
    fontFamily: Inter
    fontSize: 13px
    fontWeight: '600'
    lineHeight: 18px
  label-sm:
    fontFamily: Inter
    fontSize: 11px
    fontWeight: '600'
    lineHeight: 14px
    letterSpacing: 0.02em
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

This design system powers the Roam Fleet Admin mobile application, built for fleet operators, dispatchers, and operations managers who monitor vehicle status, billing, and driver activity on the move. The interface must feel fast, calm, and effortless, evoking the clarity of Apple, the crisp financial precision of Revolut, and the focused utility of Linear.

The aesthetic blends **Minimalism** with **Corporate / Modern** polish and subtle atmospheric depth. A bright, airy cool-white canvas (`#f6f8fb`) is anchored by pure white elevated cards, generous breathing room, and a soft sky-to-mint ambient wash across the top of the viewport. High-precision typography, tabular numerals, and clear semantic status indicators ensure critical operational data—such as payment states, fleet availability, and overdue alerts—can be scanned in seconds without visual clutter.

## Colors

The palette is built on a cool, luminous light mode foundation:

- **Canvas & Surfaces:** The primary app background is cool white (`#f6f8fb`), paired with pure white (`#ffffff`) for elevated cards and interactive containers.
- **Atmospheric Top Wash:** The top of the screen features a soft linear wash transitioning from sky (`#e0f2fe`) to mint (`#dcfce7`), accented by subtle, heavily blurred ambient glows in teal (`#14b8a6`) and sky (`#38bdf8`).
- **Primary Harbour Gradient:** Main call-to-action buttons and active navigation tabs use a directional gradient from teal (`#0d9488`) to sky (`#0ea5e9`).
- **Text & Borders:**
  - Headings and primary metrics: `#0f172a`
  - Body copy: `#475569`
  - Small print, captions, and secondary metadata: `#64748b`
  - Hairline borders and dividers: `#e2e8f0`
- **Semantic Status Tokens:**
  - **Paid / Healthy:** Emerald text (`#047857`) on a soft emerald tint (`#d1fae5`)
  - **Due / Waiting:** Amber text (`#b45309`) on a soft amber tint (`#fef3c7`)
  - **Late / Action Required:** Rose text (`#be123c`) on a soft rose tint (`#ffe4e6`)

## Typography

This design system pairs **Manrope** for headings and numerical readouts with **Inter** for body copy, labels, and interface controls.

- **Tabular Numerals:** All numeric values—including currency amounts, vehicle counts, timestamps, and percentages—must apply `font-variant-numeric: tabular-nums` so columns and live-updating counters align cleanly without horizontal jitter.
- **Scale & Hierarchy:** Optimized for a 390px mobile viewport, headlines stay compact (`28px` max) to preserve above-the-fold density. Body copy is standardized at `15px` (`#475569`) for comfortable mobile reading, while small print, timestamps, and status chip labels use `13px` (`#64748b` for muted text, semantic colors for chips).

## Layout & Spacing

The layout is designed for a **390px wide mobile-first fluid grid** with `16px` (`1rem`) outer horizontal margins and `12px` (`0.75rem`) gutters between multi-column metric tiles.

- **Vertical Rhythm:** Sections are separated by `20px` to `24px` (`space-lg` to `space-xl`), while internal card padding is `16px` (`space-md`) to `20px` (`space-lg`). Tightly coupled elements, such as a metric label and its value or an icon and its text, use `4px` (`space-xs`) or `8px` (`space-sm`).
- **Safe Areas:** Top headers respect device status bar insets, allowing the sky-to-mint atmospheric wash to bleed seamlessly behind the status bar. Bottom navigation and sticky action bars respect the home indicator safe area.

## Elevation & Depth

Depth is achieved through a combination of **low-contrast hairline borders** and **soft, teal-tinted ambient shadows**, creating a crisp yet buoyant feel.

- **Card Elevation:** Primary content cards sit on pure white (`#ffffff`) with a `1px` solid `#e2e8f0` border and a diffused, directional teal shadow (`0 16px 36px -16px rgba(13, 148, 136, 0.22)`). This lifts cards off the `#f6f8fb` canvas without heavy dark drop shadows.
- **Atmospheric Layering:** The background canvas uses subtle, large-radius blurred glows (`#14b8a6` and `#38bdf8` at low opacity) behind the top header area to create depth without competing with foreground content.
- **Flat Controls:** Secondary buttons, list dividers, and input fields rely on `1px` `#e2e8f0` borders rather than shadows to maintain a clean, Linear-inspired hierarchy.

## Shapes

The shape language is **Rounded** (`roundedness: 2`), balancing friendly approachability with precision:

- **Cards & Containers:** `20px` corner radius for primary cards and bottom sheets.
- **Buttons & Inputs:** `14px` corner radius for 52px-tall primary/secondary buttons and text inputs, giving controls a modern, tactile feel.
- **Status Chips & Pills:** Full-pill (`9999px`) corner radius for status badges, filter chips, and active tab indicators.

## Components

All iconography uses **Material Symbols Rounded** (`20px` to `24px` optical size, weight `500`) to harmonize with the rounded corners of cards and buttons.

- **Buttons:**
  - **Primary:** `52px` height, `14px` border radius, filled with the Harbour gradient (`#0d9488` to `#0ea5e9`), `15px` semibold white label (`#ffffff`).
  - **Secondary:** `52px` height, `14px` border radius, pure white (`#ffffff`) background with a `1px` `#e2e8f0` border and `#0f172a` `15px` semibold text.
- **Status Chips:** Full-pill (`9999px` radius), `13px` semibold Inter text, `4px` vertical and `10px` horizontal padding:
  - **Paid:** `#047857` text on `#d1fae5` background.
  - **Due / Waiting:** `#b45309` text on `#fef3c7` background.
  - **Late:** `#be123c` text on `#ffe4e6` background.
- **Cards:** Pure white (`#ffffff`), `20px` border radius, `1px` `#e2e8f0` border, and `0 16px 36px -16px rgba(13, 148, 136, 0.22)` shadow.
- **Lists:** Clean vertical stacks inside cards separated by `1px` `#e2e8f0` hairline dividers. Each row pairs a leading Material Symbols Rounded icon or vehicle avatar, `15px` `#0f172a` primary text, `13px` `#64748b` metadata, and a trailing tabular metric or status chip.
- **Input Fields:** `52px` height, `14px` border radius, `#ffffff` background, `1px` `#e2e8f0` border, `15px` Inter text (`#0f172a` value, `#64748b` placeholder). Focused state transitions the border to `#0d9488` with a subtle `3px` `#14b8a6` ring at 15% opacity.
- **Checkboxes & Radio Buttons:** `20px` hit-aligned controls with `1.5px` `#cbd5e1` borders in unselected states; selected states fill with `#0d9488` and crisp white checkmarks or inner dots.
- **Navigation Tabs:** Segmented or bottom tab bar where the active tab indicator uses the Harbour gradient (`#0d9488` to `#0ea5e9`) with `#ffffff` icon/label, and inactive tabs use `#64748b`.