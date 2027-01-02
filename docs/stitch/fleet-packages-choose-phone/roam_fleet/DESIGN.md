---
name: Roam Fleet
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
    fontFamily: Plus Jakarta Sans
    fontSize: 15px
    fontWeight: '600'
    lineHeight: 20px
  label-md:
    fontFamily: Plus Jakarta Sans
    fontSize: 13px
    fontWeight: '600'
    lineHeight: 18px
  label-sm:
    fontFamily: Plus Jakarta Sans
    fontSize: 11px
    fontWeight: '600'
    lineHeight: 14px
    letterSpacing: 0.02em
  metric-lg:
    fontFamily: Plus Jakarta Sans
    fontSize: 28px
    fontWeight: '700'
    lineHeight: 34px
    letterSpacing: -0.02em
  metric-md:
    fontFamily: Plus Jakarta Sans
    fontSize: 20px
    fontWeight: '700'
    lineHeight: 24px
    letterSpacing: -0.01em
rounded:
  sm: 0.25rem
  DEFAULT: 0.5rem
  md: 0.75rem
  lg: 1rem
  xl: 1.5rem
  full: 9999px
spacing:
  gutter: 0.75rem
  margin: 1.25rem
  space-xs: 0.25rem
  space-sm: 0.5rem
  space-md: 1rem
  space-lg: 1.5rem
  space-xl: 2rem
---

## Brand & Style

**Roam Fleet** is a bright, colourful, and approachable consumer mobile application designed for effortless fleet and travel management. Drawing inspiration from the clarity of Stripe, the warmth of Airbnb, and the crisp financial polish of Revolut, the interface balances high-craft utility with an inviting, optimistic atmosphere.

The target audience consists of modern, mobile-first consumers who expect consumer-grade polish, immediate visual feedback, and zero friction when comparing packages or managing bookings on a 390px viewport. The UI should evoke confidence, clarity, and delight—using airy whitespace, soft atmospheric gradients, and tactile, rounded surfaces.

This design system blends **Corporate / Modern** structure with **Minimalism** and subtle **Ambient Depth**:
- **Clean, airy surfaces:** Pure white cards float over a cool off-white canvas with a soft, multi-stop atmospheric top wash.
- **Colourful precision:** A signature electric-indigo-to-sky gradient anchors primary actions, while distinct package gradients differentiate tiers at a glance.
- **Tactile clarity:** Generous corner radii, crisp hairline borders, and soft indigo-tinted shadows create a friendly, premium hierarchy.

## Colors

The design system operates in **light mode** by default, pairing a cool off-white canvas with pure white elevated surfaces and vibrant, purposeful colour accents.

### Surface & Atmospheric Tokens
- **Canvas:** `#f7f8fc` serves as the base application background.
- **Top Atmospheric Wash:** A soft, full-bleed top gradient transitioning from periwinkle (`#e0e7ff`) through sky (`#e0f2fe`) to blush (`#fce7f3`), fading seamlessly into the `#f7f8fc` canvas.
- **Card Surface:** Pure white (`#ffffff`) for primary containers.
- **Inner Panel Surface:** Light lavender (`#f5f6fe`) for nested callouts, summary blocks, and secondary grouped content.

### Text & Border Tokens
- **Headings:** Deep midnight (`#0b1026`) for maximum legibility and crisp contrast.
- **Body Text:** Slate (`#475569`) for comfortable reading in 15px paragraphs.
- **Small Print / Captions:** Muted slate (`#64748b`) for 13px metadata and helper text.
- **Hairline Dividers:** `#e9ecf5` for horizontal rules and list separators.
- **Card Border:** `#eef0f6` (1px solid) to define white cards against the canvas.
- **Secondary Button Border:** `#d7dbe8` (1.5px solid) for crisp secondary actions.

### Brand & Package Gradients
- **Primary ("Roam dusk"):** Linear gradient from electric indigo (`#4f46e5`) to bright sky (`#0ea5e9`). Used for primary CTAs and key active highlights.
- **Starter Package Lid:** `#0ea5e9` to `#22d3ee`
- **Standard Package Lid:** `#0d9488` to `#0ea5e9`
- **Complete Package Lid:** `#4f46e5` to `#8b5cf6`
- **Custom Package Lid:** `#1e3a8a` to `#0369a1`

## Typography

The typography system pairs **Plus Jakarta Sans** for geometric, welcoming headings, labels, and numeric readouts with **Inter** for clean, highly legible body copy and small print.

- **Numeric Alignment:** All numeric values—including prices, package metrics, and counters (`metric-lg`, `metric-md`, and inline figures)—must use `font-variant-numeric: tabular-nums` so columns and dynamic counters align without horizontal jitter.
- **Mobile Scale:** Designed primarily for a 390px mobile viewport, `headline-lg` caps at 28px to prevent awkward wrapping on narrow screens. `headline-sm` (20px Bold) is the standard for opened page frame titles.
- **Body & Small Print:** `body-lg` (15px Inter) is the default for descriptive copy in `#475569`, while `body-sm` (13px Inter) is reserved for small print, captions, and secondary metadata in `#64748b`.

## Layout & Spacing

The layout is built on a **fluid mobile grid** optimized for a **390px wide** viewport, using a 4-column structure with `12px` (`0.75rem`) gutters and `20px` (`1.25rem`) outer canvas margins.

- **Vertical Rhythm:** Cards and major sections are separated by `16px` (`space-md`) to `24px` (`space-lg`) of vertical breathing room, allowing the `#f7f8fc` canvas and top atmospheric wash to frame each white card cleanly.
- **Internal Padding:** Primary white cards use `20px` to `24px` (`space-lg`) internal padding, while nested `#f5f6fe` inner panels use `16px` (`space-md`) padding.
- **Responsive Adaptation:**
  - **Mobile (390px):** 4-column fluid grid, `20px` margins, `12px` gutters. Full-width stacked cards.
  - **Tablet (768px+):** Expands to an 8-column grid with `24px` margins and `16px` gutters; package cards can arrange in a 2-column grid.
  - **Desktop (1024px+):** Expands to a 12-column centered container (max-width 1120px) with `24px` gutters.

## Elevation & Depth

Visual hierarchy is achieved through a combination of **tonal layers**, **low-contrast hairline borders**, and **soft colourful ambient shadows**:

- **Tonal Layering:** The `#f7f8fc` canvas sits at the base, topped by pure white (`#ffffff`) cards, with light lavender (`#f5f6fe`) inner panels recessed inside cards to group secondary details.
- **Low-Contrast Outlines:** Primary white cards are defined by a crisp `1px solid #eef0f6` border, ensuring clean edge separation even where the top atmospheric wash is lightest.
- **Colourful Ambient Shadows:** Elevated white cards cast a diffused, indigo-tinted shadow (`0 20px 40px -20px rgba(79, 70, 229, 0.25)`), lending a luminous, lifted quality without heavy dark drop shadows.

## Shapes

The design system uses a **Rounded (`2`)** shape language that feels friendly, modern, and tactile across all touchpoints:

- **Primary Cards:** `24px` (`1.5rem`) corner radius (`rounded-xl`).
- **Inner Panels:** `16px` (`1rem`) corner radius (`rounded-lg`) for `#f5f6fe` nested containers.
- **Buttons & Inputs:** `14px` (`0.875rem`) corner radius for a balanced, approachable tap target.
- **Chips, Badges & Icon Buttons:** Full pill (`9999px`) radius, including the circular back arrow button in the opened page frame.

## Components

All iconography uses **Rounded Material Symbols** (`Material Symbols Rounded`) with consistent stroke weight and optical sizing.

### Buttons
- **Dimensions:** `52px` height, `14px` (`0.875rem`) border radius, `15px` Plus Jakarta Sans Semibold (`label-lg`).
- **Primary Button:** Uses the **Roam dusk** linear gradient (`#4f46e5` to `#0ea5e9`) with pure white (`#ffffff`) text and a subtle indigo-tinted shadow.
- **Secondary Button:** Pure white (`#ffffff`) background with a `1.5px solid #d7dbe8` border and `#0b1026` text.

### Cards & Package Lids
- **Standard Card:** Pure white (`#ffffff`), `24px` rounded corners, `1px solid #eef0f6` border, and `0 20px 40px -20px rgba(79, 70, 229, 0.25)` shadow.
- **Inner Panel:** Light lavender (`#f5f6fe`) fill with `16px` rounded corners, used inside cards for breakdowns, specs, or highlights.
- **Package Lid Cards:** Feature a top gradient header ("lid") paired with a white card body:
  - *Starter:* `#0ea5e9` to `#22d3ee`
  - *Standard:* `#0d9488` to `#0ea5e9`
  - *Complete:* `#4f46e5` to `#8b5cf6`
  - *Custom:* `#1e3a8a` to `#0369a1`

### Opened Page Frame
- **Top Bar:** Solid white (`#ffffff`), `64px` height, pinned to the top of the 390px viewport with a subtle bottom hairline (`1px solid #e9ecf5`).
- **Navigation & Title:** Features a circular (`rounded-full`) back arrow button on the left and a `20px` Bold (`headline-sm`) title in `#0b1026`.

### Chips
- Pill-shaped (`9999px` radius), `32px` height, using `#f5f6fe` background with `#4f46e5` text for active/selected states, or `#ffffff` with `1px solid #e9ecf5` and `#475569` text for unselected states.

### Lists
- Rows are separated by `1px solid #e9ecf5` hairline dividers with `16px` vertical padding. Leading icons use Rounded Material Symbols inside soft `#f5f6fe` circular containers.

### Input Fields
- `52px` height, `14px` rounded corners, `#ffffff` background with `1px solid #d7dbe8` border. Focus state transitions to `#4f46e5` border with a soft `#e0e7ff` outer ring.

### Checkboxes & Radio Buttons
- `22px` touch-friendly controls with `6px` radius (checkboxes) or full circle (radios). Selected states fill with `#4f46e5` and white checkmarks; unselected states use `1.5px solid #d7dbe8`.