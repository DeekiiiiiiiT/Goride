---
name: Roam Fleet - Rentals
colors:
  surface: '#f8f9fd'
  surface-dim: '#d9dade'
  surface-bright: '#f8f9fd'
  surface-container-lowest: '#ffffff'
  surface-container-low: '#f2f3f7'
  surface-container: '#edeef2'
  surface-container-high: '#e7e8ec'
  surface-container-highest: '#e1e2e6'
  on-surface: '#191c1f'
  on-surface-variant: '#464555'
  inverse-surface: '#2e3134'
  inverse-on-surface: '#eff1f5'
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
  tertiary: '#571ac0'
  on-tertiary: '#ffffff'
  tertiary-container: '#6f3dd9'
  on-tertiary-container: '#e3d5ff'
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
  tertiary-fixed: '#e9ddff'
  tertiary-fixed-dim: '#d0bcff'
  on-tertiary-fixed: '#23005c'
  on-tertiary-fixed-variant: '#5516be'
  background: '#f8f9fd'
  on-background: '#191c1f'
  surface-variant: '#e1e2e6'
typography:
  page-title:
    fontFamily: Plus Jakarta Sans
    fontSize: 36px
    fontWeight: '800'
    lineHeight: 44px
    letterSpacing: -0.02em
  page-title-mobile:
    fontFamily: Plus Jakarta Sans
    fontSize: 28px
    fontWeight: '800'
    lineHeight: 36px
    letterSpacing: -0.02em
  section-title:
    fontFamily: Plus Jakarta Sans
    fontSize: 22px
    fontWeight: '700'
    lineHeight: 30px
    letterSpacing: -0.01em
  card-title:
    fontFamily: Plus Jakarta Sans
    fontSize: 17px
    fontWeight: '700'
    lineHeight: 24px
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
  small-print:
    fontFamily: Inter
    fontSize: 13px
    fontWeight: '400'
    lineHeight: 18px
  label-pill:
    fontFamily: Plus Jakarta Sans
    fontSize: 13px
    fontWeight: '600'
    lineHeight: 16px
  numeric-lg:
    fontFamily: Plus Jakarta Sans
    fontSize: 22px
    fontWeight: '700'
    lineHeight: 28px
  numeric-md:
    fontFamily: Plus Jakarta Sans
    fontSize: 15px
    fontWeight: '600'
    lineHeight: 22px
  numeric-sm:
    fontFamily: Plus Jakarta Sans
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
  space-xl: 1.75rem
---

## Brand & Style

This design system powers a bright, colourful, and premium consumer-grade desktop web application for fleet and vehicle rentals. Drawing inspiration from modern hospitality, fintech, and airline booking platforms, it balances operational clarity with an optimistic, approachable aesthetic. The interface is designed to feel effortless, transparent, and trustworthy, turning complex fleet logistics—bookings, vehicle statuses, and financial balances—into a calm, scannable experience.

The visual language blends **Modern Minimalism** with **Soft Ambient Depth**:
- **Atmospheric Canvas:** A crisp off-white canvas (`#f7f8fc`) is anchored by a gentle, multi-stop pastel wash across the top 360px, evoking open skies and smooth travel.
- **Tactile Clarity:** Pure white cards float above the canvas with generous 24px corners, subtle 1px borders, and diffused indigo-tinted shadows.
- **Vibrant Precision:** Electric indigo and bright sky gradients ("Roam dusk") drive primary actions, while high-contrast semantic pills and tabular numerals ensure instant readability for fleet operators and rental managers.

## Colors

The palette is built on a bright, airy light-mode foundation (`#f7f8fc`) paired with high-energy indigo and sky accents.

### Canvas & Surfaces
- **Base Canvas:** `#f7f8fc`
- **Top Atmospheric Wash (top 360px):** Linear gradient transitioning from periwinkle (`#e0e7ff`) through sky (`#e0f2fe`) to blush (`#fce7f3`), fading seamlessly into `#f7f8fc`.
- **Ambient Glow:** Soft violet (`#8b5cf6`) radial glow at 10% opacity positioned at the top right.
- **Card Surface:** Pure white (`#ffffff`) with `#eef0f6` 1px borders.
- **Inner Panels:** Light lavender (`#f5f6fe`) for nested content areas and secondary groupings.

### Brand & Action Accents
- **Primary ("Roam dusk" Gradient):** Linear gradient from electric indigo (`#4f46e5`) to bright sky (`#0ea5e9`).
- **Text Hierarchy:** Headings in deep navy (`#0b1026`), body copy in slate (`#475569`), small print in muted slate (`#64748b`), and structural dividers in `#e9ecf5`.

### Semantic & Status Palette
- **Booked:** `#4338ca` text on `#e0e7ff` background
- **Out:** `#047857` text on `#d1fae5` background
- **Overdue:** `#be123c` text on `#ffe4e6` background
- **Returned:** `#0369a1` text on `#e0f2fe` background
- **Closed / Cancelled:** `#334155` text on `#f1f5f9` background
- **In the shop:** `#b45309` text on `#fef3c7` background
- **Off the road:** `#6d28d9` text on `#ede9fe` background

### Financial Indicators
- **Owed:** Rose (`#be123c`)
- **Paid:** Emerald (`#047857`)
- **Deposit:** Violet (`#6d28d9`)

## Typography

The type system pairs **Plus Jakarta Sans** for all headings, labels, and numeric data with **Inter** for readable body copy. Monospace fonts are strictly excluded.

- **Tabular Numerals:** Every number—including prices, dates, odometer readings, and license plate identifiers—must use `Plus Jakarta Sans` with `font-variant-numeric: tabular-nums` enabled so columns and financial figures align cleanly.
- **Minimum Size:** Text must never drop below `12px`; standard small print and metadata use `13px`.
- **Hierarchy:** Page titles use `36px` Extra Bold (`800`), section titles use `22px` Bold (`700`), card titles use `17px` Bold (`700`), and standard body text sits at `15px` Regular (`400`).

## Layout & Spacing

The application is designed for a **1440px desktop-first fixed-max-width grid** that centers comfortably on ultra-wide displays and adapts gracefully down to tablet and mobile viewports.

- **Desktop (1440px):** A 12-column grid with `24px` (`1.5rem`) gutters and `32px` (`2rem`) outer canvas margins. Cards maintain `28px` (`1.75rem`) internal padding and `24px` (`1.5rem`) gaps between adjacent cards.
- **Tablet (768px–1279px):** Collapses to an 8-column grid with `20px` gutters and `24px` outer margins. Multi-column card grids reflow from 3–4 columns down to 2 columns.
- **Mobile (<768px):** Collapses to a 4-column fluid grid with `16px` gutters and `16px` outer margins, stacking cards vertically with `16px` gaps.

## Elevation & Depth

Depth is achieved through a combination of **ambient tinted shadows** and **low-contrast structural borders**, avoiding harsh black drop shadows.

- **Primary Cards:** Float on `#ffffff` with a `1px solid #eef0f6` border and a soft, colourful indigo-tinted shadow (`0 20px 40px -20px rgba(79, 70, 229, 0.25)`).
- **Primary Actions:** Buttons using the "Roam dusk" gradient cast a focused, vibrant glow (`0 10px 24px -8px rgba(79, 70, 229, 0.45)`) to lift them off the surface.
- **Nested Surfaces:** Inner panels use a tonal shift to light lavender (`#f5f6fe`) without shadows, relying on flat contrast against the pure white card background.
- **Dividers:** Structural lines and table separators use `1px solid #e9ecf5`.

## Shapes

The shape language is **generously rounded**, creating a friendly, modern consumer feel across all containers and interactive controls.

- **Cards:** `24px` border radius (`rounded-xl` / `1.5rem`).
- **Inner Panels:** `16px` border radius (`rounded-lg` / `1rem`).
- **Buttons:** `14px` border radius for primary and secondary actions.
- **Status Chips & Avatars:** Fully rounded pills (`9999px`) for status badges and circular containers for initials avatars.
- **License Plates:** Compact, subtly rounded rectangular badges (`6px`–`8px` radius) to echo physical plates.

## Components

### Buttons
- **Dimensions:** `48px` fixed height, `14px` border radius, horizontal padding of `20px`–`24px`.
- **Primary:** "Roam dusk" linear gradient (`#4f46e5` to `#0ea5e9`), `#ffffff` semibold text, and soft glow (`0 10px 24px -8px rgba(79, 70, 229, 0.45)`).
- **Secondary:** `#ffffff` background, `1.5px solid #d7dbe8` border, `#0b1026` semibold text.

### Chips & License Plates
- **Status Chips:** Fully rounded pills (`9999px`), `13px` Plus Jakarta Sans semibold, pairing a `16px` rounded Material Symbols outline icon with a single-word status label using the semantic color pairs.
- **License Plates:** Small `#ffffff` rounded box with a `1px solid #d7dbe8` border and bold `#0b1026` tabular text in Plus Jakarta Sans.

### Cards & Inner Panels
- **Cards:** `#ffffff` background, `24px` radius, `1px solid #eef0f6` border, `28px` padding, and `0 20px 40px -20px rgba(79, 70, 229, 0.25)` shadow.
- **Inner Panels:** `#f5f6fe` background, `16px` radius, used for grouping vehicle specs, rental timelines, or financial breakdowns inside a card.

### Input Fields, Checkboxes & Radio Buttons
- **Inputs:** `48px` height, `14px` radius, `#ffffff` background, `1.5px solid #d7dbe8` border, `#0b1026` text, and `#64748b` placeholder text. Focus state shifts border to `#4f46e5`.
- **Checkboxes & Radios:** `20px` controls with `#d7dbe8` borders; checked states use `#4f46e5` fill with `#ffffff` indicators.

### Lists, Icons & Avatars
- **Lists:** Clean vertical stacks separated by `1px solid #e9ecf5` dividers with generous row padding.
- **Icons:** Exclusively **Material Symbols Rounded** (outline style) for consistent, friendly geometry.
- **Avatars:** Circular containers displaying 1–2 letter initials on a soft pastel gradient; photographic portraits or human figures are never used.