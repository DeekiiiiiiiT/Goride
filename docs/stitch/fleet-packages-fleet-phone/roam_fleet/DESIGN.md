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
    fontSize: 28px
    fontWeight: '700'
    lineHeight: 34px
    letterSpacing: -0.02em
  headline-md:
    fontFamily: Plus Jakarta Sans
    fontSize: 24px
    fontWeight: '700'
    lineHeight: 30px
    letterSpacing: -0.015em
  headline-sm:
    fontFamily: Plus Jakarta Sans
    fontSize: 20px
    fontWeight: '700'
    lineHeight: 26px
    letterSpacing: -0.01em
  title-lg:
    fontFamily: Plus Jakarta Sans
    fontSize: 18px
    fontWeight: '600'
    lineHeight: 24px
  title-md:
    fontFamily: Plus Jakarta Sans
    fontSize: 16px
    fontWeight: '600'
    lineHeight: 22px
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
    fontWeight: '600'
    lineHeight: 20px
  label-md:
    fontFamily: Inter
    fontSize: 13px
    fontWeight: '600'
    lineHeight: 16px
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

This design system powers a bright, colourful, and premium consumer-grade mobile experience for fleet operations. Designed for a 390px mobile viewport in light mode, it brings the warmth, clarity, and tactile polish of modern consumer finance and travel apps to everyday fleet management.

The aesthetic blends **Corporate / Modern** precision with **Soft Minimalism** and expressive colour. Clean white surfaces sit atop a cool, airy canvas washed with soft periwinkle, sky, and blush gradients. Every interaction feels effortless, trustworthy, and approachable—eliminating the sterile, dense feel of traditional enterprise software in favour of clear hierarchy, generous breathing room, and vibrant, purposeful colour coding.

## Colors

The palette pairs high-clarity neutrals with a vibrant, signature gradient and a spectrum of semantic tints.

- **Primary & Secondary ("Roam Dusk" Gradient):** Electric indigo (`#4f46e5`) transitions into bright sky (`#0ea5e9`). This gradient is reserved for primary call-to-action buttons and active/selected states to draw immediate focus.
- **Canvas & Atmospheric Wash:** The base canvas is `#f7f8fc`. Across the top of primary views, a soft atmospheric wash transitions from periwinkle (`#e0e7ff`) through sky (`#e0f2fe`) to blush (`#fce7f3`), fading seamlessly into `#f7f8fc`.
- **Surfaces & Borders:** Cards use pure white (`#ffffff`) with a crisp `1px` border in `#eef0f6`. Inner panels use light lavender (`#f5f6fe`). Hairline dividers and structural lines use `#e9ecf5`.
- **Typography Ink:** Headings use deep ink (`#0b1026`), body copy uses slate (`#475569`), and small print or captions use muted slate (`#64748b`).
- **Semantic Chip & Tool Tints:** Statuses and tool categories use high-contrast foregrounds paired with soft, pastel backgrounds (e.g., Emerald `#047857` on `#d1fae5`, Amber `#b45309` on `#fef3c7`, Sky `#0369a1` on `#e0f2fe`, Indigo `#4338ca` on `#e0e7ff`, and Slate `#334155` on `#f1f5f9`).

## Typography

Typography pairs **Plus Jakarta Sans** for headings and all numerical data with **Inter** for body copy, labels, and small print. Monospace fonts are never used.

- **Headings & Numbers:** Every heading, metric, currency value, and counter uses `Plus Jakarta Sans` with `font-variant-numeric: tabular-nums` enabled so figures align cleanly in lists, cards, and financial summaries.
- **Body & Small Print:** Body copy is set in `Inter` at `15px` (`body-md`), while secondary metadata, captions, and small print are set at `13px` (`body-sm`).
- **Page Header:** Opened page frames feature the page title in `20px` bold `Plus Jakarta Sans` (`headline-sm`).

## Layout & Spacing

The layout is built for a **390px mobile viewport** using a **fluid grid** with `16px` (`1rem`) outer canvas margins and `12px` (`0.75rem`) gutters between multi-column elements such as tool tiles or summary cards.

- **Vertical Rhythm:** Sections are separated by `20px`–`24px` (`space-lg` to `space-xl`), while internal card padding is `16px`–`20px` (`space-md` to `space-lg`).
- **Opened Page Frame:** Sub-pages use a solid white `64px` top bar containing a circular back arrow button on the left and the page title in `20px` bold.
- **Responsive Adaptation:** While optimized for 390px mobile screens, the fluid grid scales gracefully up to tablet and desktop viewports by capping content width or expanding tool grids from 3–4 columns on mobile to 6+ columns on wider screens.

## Elevation & Depth

Visual hierarchy relies on **ambient colourful shadows** paired with **low-contrast borders** and **tonal layering**.

- **Primary Cards:** Pure white (`#ffffff`) cards float above the `#f7f8fc` canvas using a `1px` border in `#eef0f6` and a soft, indigo-tinted ambient shadow: `0 20px 40px -20px rgba(79, 70, 229, 0.25)`.
- **Inner Panels:** Nested containers inside cards use a tonal shift to light lavender (`#f5f6fe`) with no shadow, creating clear containment without visual clutter.
- **Top Bars & Sheets:** Opened page top bars sit flush in solid white with a subtle `#e9ecf5` bottom hairline. Bottom sheets elevate over a dimmed backdrop with crisp white surfaces.

## Shapes

The shape language is **generously rounded** and approachable, using a `0.5rem` (`8px`) base scale with distinct, purposeful radii for major containers:

- **Cards:** `24px` (`1.5rem`) corner radius for primary white cards.
- **Inner Panels:** `16px` (`1rem`) corner radius for nested `#f5f6fe` panels.
- **Buttons & Inputs:** `14px` (`0.875rem`) corner radius for all `52px`-tall buttons and text inputs.
- **Bottom Sheets:** `28px` (`1.75rem`) top-left and top-right corner radius.
- **Chips & Avatars:** Full pill (`9999px`) radius.

## Components

All icons across components use **rounded Material Symbols**.

- **Buttons:** `52px` tall with `14px` rounded corners.
  - *Primary:* Filled with the "Roam dusk" gradient (`#4f46e5` to `#0ea5e9`) and white `15px` semibold text.
  - *Secondary:* Pure white (`#ffffff`) background, `1.5px` `#d7dbe8` border, and `#0b1026` ink text.
- **Chips:** Full pill shape, `13px` semibold text, containing a leading icon and a single word—never wrapping. Styled in semantic pairs: Emerald (`#047857` on `#d1fae5`), Amber (`#b45309` on `#fef3c7`), Sky (`#0369a1` on `#e0f2fe`), Indigo (`#4338ca` on `#e0e7ff`), and Slate (`#334155` on `#f1f5f9`).
- **Inputs:** `52px` tall, `14px` rounded corners, crisp border (`#d7dbe8` or `#e9ecf5`), with the field label always positioned above the input.
- **Cards:** Pure white `#ffffff`, `24px` rounded, `1px` `#eef0f6` border, and `0 20px 40px -20px rgba(79, 70, 229, 0.25)` shadow.
- **Lists:** Clean vertical rows separated by `1px` `#e9ecf5` dividers, using `Plus Jakarta Sans` (`tabular-nums`) for trailing amounts or counts.
- **Checkboxes & Radio Buttons:** Rounded squares (`6px`) for checkboxes and circles for radio buttons, filled with the "Roam dusk" gradient when selected.
- **Bottom Sheets:** White surface with `28px` top corners, a centered grey grab handle at the top, and full-width stacked action buttons at the bottom (primary button on top, secondary below).
- **Tool Tiles:** Rounded square containers in soft pastel tints holding a rounded two-tone Material Symbol icon:
  - Base: Slate / `#f1f5f9`
  - Fuel: `#ea580c` / `#ffedd5`
  - Tolls: `#0284c7` / `#e0f2fe`
  - Driver pay: `#059669` / `#d1fae5`
  - Expenses: `#e11d48` / `#ffe4e6`
  - Maintenance: `#d97706` / `#fef3c7`
  - Inventory: `#92400e` / `#fdf0e0`
  - Bank & Cards: `#4f46e5` / `#e0e7ff`
  - Statements: `#7c3aed` / `#ede9fe`
  - Emailed reports: `#0891b2` / `#cffafe`
  - Gas card updates: `#4d7c0f` / `#ecfccb`
  - Tracking: `#0d9488` / `#ccfbf1`
  - Rental: `#c026d3` / `#fae8ff`