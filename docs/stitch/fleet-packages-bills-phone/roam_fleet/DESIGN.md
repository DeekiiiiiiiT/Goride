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
  margin: 1.25rem
  space-xs: 0.25rem
  space-sm: 0.5rem
  space-md: 1rem
  space-lg: 1.5rem
  space-xl: 2rem
---

## Brand & Style

This design system powers a bright, colourful, and trustworthy consumer fintech and fleet management mobile experience (390px wide, light mode). Inspired by the clarity and warmth of Airbnb, Stripe, and Revolut, the interface feels calm, honest, and effortless—turning complex fleet operations, payments, and scheduling into approachable, scannable moments.

The visual language blends **Corporate / Modern** precision with **soft, tactile warmth**. Instead of stark, sterile enterprise tables, the design system uses a luminous canvas, a gentle pastel atmospheric wash at the top of the viewport, and diffused indigo-tinted shadows to create a sense of depth and optimism. Every surface, typographic choice, and status indicator is engineered to reduce cognitive load and communicate financial and operational state at a glance.

## Colors

The palette is anchored in a crisp light mode (`#f7f8fc` canvas) energized by the **Roam dusk** primary gradient and clear semantic status tones.

### Surface & Atmospheric Tokens
- **Canvas Background:** `#f7f8fc`
- **Top Colour Wash:** A soft linear gradient across the top of the screen transitioning from periwinkle (`#e0e7ff`) through sky (`#e0f2fe`) to blush (`#fce7f3`), fading smoothly into `#f7f8fc`.
- **Card Surface:** Pure white (`#ffffff`) with a `1px` `#eef0f6` border.
- **Inner Panel Surface:** Light lavender (`#f5f6fe`) for nested summaries, metrics, or grouped details.
- **Hairline Dividers:** `#e9ecf5`

### Brand & Accent
- **Roam Dusk Gradient:** `linear-gradient(135deg, #4f46e5 0%, #0ea5e9 100%)` — used for primary actions and key brand moments.
- **Primary Indigo:** `#4f46e5`
- **Secondary Sky:** `#0ea5e9`

### Typography Colors
- **Headings & Key Figures:** `#0b1026`
- **Body Copy:** `#475569`
- **Small Print & Captions:** `#64748b`

### Semantic Status Colors
- **Paid:** `#047857` text/icon on `#d1fae5` background
- **Late:** `#be123c` text/icon on `#ffe4e6` background
- **Cancelled:** `#334155` text/icon on `#f1f5f9` background
- **Due:** `#b45309` text/icon on `#fef3c7` background

## Typography

The typographic pairing balances friendly geometric character with utilitarian legibility:

- **Plus Jakarta Sans** is used for all headings, titles, and **every numeric value** (currency, dates, counts, percentages, and fleet metrics). Apply `font-variant-numeric: tabular-nums` to all numbers so financial figures and columns align cleanly.
- **Inter** is used for `15px` body copy (`body-md`), `13px` small print (`body-sm`), and UI labels.
- **No monospace fonts** are used anywhere in the design system.

Because the primary viewport is a `390px` mobile screen, the scale tops out at `28px` (`headline-lg`), ensuring headlines remain scannable without awkward wrapping. The `20px` bold `headline-sm` style is reserved for the opened page frame top bar title.

## Layout & Spacing

The layout is built on a **fluid 4-column mobile grid** tailored for a `390px` viewport, with `20px` (`1.25rem`) outer margins and `12px` (`0.75rem`) column gutters.

- **Mobile (390px default):** 4-column fluid grid. Cards span all 4 columns; compact metric tiles inside inner panels may split into 2 columns (`50%` each) separated by `12px` gutters.
- **Tablet & Desktop Adaptation:** On wider viewports (`>= 768px`), the mobile canvas centers within a `430px`–`480px` max-width container or expands into a 12-column fluid grid with `24px` margins and `16px` gutters, preserving card proportions.
- **Spacing Rhythm:** Use `space-md` (`16px`) for standard card padding and vertical gaps between stacked cards, `space-sm` (`8px`) for tight element groupings, and `space-lg` (`24px`) for major section breaks.

## Elevation & Depth

Depth is achieved through a combination of **tonal layering**, **subtle crisp borders**, and **soft colourful ambient shadows**:

1. **Canvas & Atmospheric Wash:** The `#f7f8fc` canvas sits at the base, topped by the soft periwinkle-to-sky-to-blush wash.
2. **Primary Cards:** Pure white (`#ffffff`) cards float above the canvas using a `1px solid #eef0f6` border paired with a diffused, indigo-tinted ambient shadow: `0 20px 40px -20px rgba(79, 70, 229, 0.25)`.
3. **Inner Panels:** Nested containers inside cards use `#f5f6fe` (light lavender) with no shadow and no border, creating sunken/tonal hierarchy.
4. **Top Navigation Bar:** On opened page frames, the `64px` solid white (`#ffffff`) top bar sits cleanly above scrolling content, separated by a `1px` `#e9ecf5` hairline divider.

## Shapes

The shape language is **Rounded** (`roundedness: 2`), giving the interface a friendly, approachable consumer feel while maintaining structural clarity:

- **Primary Cards:** `24px` (`1.5rem` / `rounded-xl`)
- **Inner Panels:** `16px` (`1rem` / `rounded-lg`)
- **Buttons:** `14px` (`0.875rem`)
- **Input Fields:** `14px` (`0.875rem`)
- **Status Chips & Icon Buttons:** Full pills (`9999px`)

## Components

All icons use **Rounded Material Symbols** (`20px`–`24px` standard, `16px` inside status chips).

### Buttons
- **Dimensions:** `52px` height, `14px` border radius, `15px` semibold `Inter` label.
- **Primary Button:** **Roam dusk** gradient (`#4f46e5` to `#0ea5e9`) with `#ffffff` text.
- **Secondary Button:** `#ffffff` background, `1.5px solid #d7dbe8` border, `#0b1026` text.

### Status Chips
- **Structure:** Full pill (`9999px`), `13px` semibold `Inter`, `Rounded Material Symbols` icon (`16px`) + single-word label, `white-space: nowrap` (never wrapping).
- **Variants:**
  - **Paid:** `#047857` text/icon on `#d1fae5`
  - **Late:** `#be123c` text/icon on `#ffe4e6`
  - **Cancelled:** `#334155` text/icon on `#f1f5f9`
  - **Due:** `#b45309` text/icon on `#fef3c7`

### Cards & Inner Panels
- **Cards:** `#ffffff` background, `24px` radius, `1px solid #eef0f6` border, `0 20px 40px -20px rgba(79,70,229,0.25)` shadow, `16px`–`20px` internal padding.
- **Inner Panels:** `#f5f6fe` background, `16px` radius, `12px`–`16px` padding.

### Lists
- Rows use `16px` vertical padding separated by `1px` `#e9ecf5` hairline dividers. Numeric values on the trailing edge use `Plus Jakarta Sans` with `tabular-nums`.

### Input Fields
- `52px` height, `14px` radius, `#ffffff` background, `1.5px solid #d7dbe8` border, `#0b1026` input text, `#64748b` placeholder. Focus state transitions border to `#4f46e5`.

### Checkboxes & Radio Buttons
- `22px` touch-friendly controls with `1.5px solid #d7dbe8` unselected border. Selected state fills with `#4f46e5` and a crisp white indicator.

### Opened Page Frame
- Fixed `64px` solid `#ffffff` top bar with a `1px` `#e9ecf5` bottom hairline, a circular (`40px`) back-arrow icon button on the left, and a `20px` bold `Plus Jakarta Sans` title (`#0b1026`).