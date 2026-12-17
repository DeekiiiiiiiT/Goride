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
  tertiary: '#7e3000'
  on-tertiary: '#ffffff'
  tertiary-container: '#a44100'
  on-tertiary-container: '#ffd2be'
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
  tertiary-fixed: '#ffdbcc'
  tertiary-fixed-dim: '#ffb695'
  on-tertiary-fixed: '#351000'
  on-tertiary-fixed-variant: '#7b2f00'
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
    fontSize: 22px
    fontWeight: '700'
    lineHeight: 30px
    letterSpacing: -0.01em
  headline-sm:
    fontFamily: Plus Jakarta Sans
    fontSize: 17px
    fontWeight: '700'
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
    fontFamily: Inter
    fontSize: 14px
    fontWeight: '600'
    lineHeight: 20px
  label-md:
    fontFamily: Inter
    fontSize: 13px
    fontWeight: '600'
    lineHeight: 18px
  label-sm:
    fontFamily: Inter
    fontSize: 12px
    fontWeight: '600'
    lineHeight: 16px
    letterSpacing: 0.02em
rounded:
  sm: 0.5rem
  DEFAULT: 1rem
  md: 1.5rem
  lg: 2rem
  xl: 3rem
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

This design system powers Roam Fleet, a desktop web application built for fleet operations, logistics, and vehicle management. The interface is designed for dispatchers, fleet managers, and operations coordinators who need to scan high-density telemetry, status updates, and schedules without visual fatigue. The emotional response is calm, capable, and crisp—combining the precision of enterprise software with an airy, atmospheric lightness.

The visual style blends **Corporate / Modern** structure with **soft atmospheric minimalism**. A cool off-white canvas is anchored by a subtle, multi-stop pastel wash across the upper viewport and diffused ambient glows, giving the workspace depth without clutter. Elevated pure-white cards with generous corner radii, hairline borders, and indigo-tinted shadows create a clear, breathable hierarchy.

## Colors

The design system operates exclusively in **light mode**, pairing a cool, low-glare canvas with high-contrast ink and vibrant, purposeful accents.

- **Canvas & Atmospheric Wash:** The base page background is `#f7f8fc`. Across the top `360px` of the viewport, apply a soft horizontal gradient wash from periwinkle (`#e0e7ff`) on the left, through sky (`#e0f2fe`) in the center, to blush (`#fce7f3`) on the right, fading smoothly into `#f7f8fc`. Layer two soft, blurred ambient glows behind content: violet (`#8b5cf6` at 10% opacity) in the top-right and cyan (`#22d3ee` at 8% opacity) in the lower-left.
- **Surfaces:** Primary cards and top navigation use pure white (`#ffffff`). Nested inner panels and recessed containers use `#f5f6fe`.
- **Primary & Gradient:** The primary brand accent is electric indigo (`#4f46e5`) paired with bright sky (`#0ea5e9`). Primary actions use the "Roam dusk" linear gradient from `#4f46e5` to `#0ea5e9`.
- **Typography & Dividers:** Headings use deep ink (`#0b1026`), body copy uses slate (`#475569`), and small print or metadata uses muted slate (`#64748b`). Hairline dividers use `#e9ecf5`, and card borders use `#eef0f6`.
- **Semantic Status Colors:**
  - **Success / Active:** Emerald `#059669` (chips use `#047857` text on `#d1fae5` background).
  - **Warning / Attention:** Amber `#d97706` (chips use `#b45309` text on `#fef3c7` background).
  - **Error / Critical:** Rose `#e11d48` (chips use `#be123c` text on `#ffe4e6` background).
  - **Neutral / Inactive:** Slate `#334155` text on `#f1f5f9` background.

## Typography

The type system pairs **Plus Jakarta Sans** for headings and numeric readouts with **Inter** for body copy, labels, and dense UI text.

- **Headings & Numbers:** Plus Jakarta Sans brings geometric clarity to page titles (`36px` Extra Bold), section titles (`22px` Bold), and card titles (`17px` Bold). Always enable `font-variant-numeric: tabular-nums` when using Plus Jakarta Sans for fleet metrics, timestamps, mileage, and financial figures so columns align cleanly.
- **Body & Small Print:** Inter is used at `15px` for primary body copy and `13px` for small print, table metadata, and helper text.
- **Responsive Scaling:** On smaller viewports, `headline-lg` steps down from `36px` to `28px` (`headline-lg-mobile`) while maintaining its `800` weight and tight `-0.02em` tracking.

## Layout & Spacing

The layout uses a **fluid 12-column grid** tailored for desktop widescreen productivity, with a `24px` (`1.5rem`) gutter between columns and `32px` (`2rem`) outer canvas margins.

- **Navigation Shell:** The application uses a `56px` tall top navigation bar in pure white (`#ffffff`) with a `1px` bottom border (`#e9ecf5`). There is no left sidebar, maximizing horizontal canvas width for fleet tables, maps, and multi-column card grids.
- **Card & Container Rhythm:** Cards use `28px` (`1.75rem`) internal padding and maintain a `24px` (`1.5rem`) gap between adjacent cards. Inner panels and nested sections use `16px` (`1rem`) padding.
- **Breakpoints & Reflow:**
  - **Desktop (`>= 1200px`):** Full 12-column grid with `24px` gutters and `32px` margins. Multi-card rows span 4, 6, or 8 columns.
  - **Tablet (`768px – 1199px`):** Collapses to an 8-column grid with `20px` gutters and `24px` margins. Side-by-side cards stack into 2-column pairs.
  - **Mobile (`< 768px`):** Single-column fluid stack with `16px` gutters and `16px` margins.

## Elevation & Depth

Visual hierarchy is achieved through **ambient, color-tinted shadows** paired with **low-contrast hairline borders** rather than heavy drop shadows.

- **Primary Cards:** Float above the `#f7f8fc` canvas using a `1px` `#eef0f6` border and a soft, indigo-tinted shadow (`0 20px 40px -20px rgba(79, 70, 229, 0.25)`).
- **Inner Panels:** Recessed containers inside cards sit flat on `#f5f6fe` with no shadow, creating a clear step down in depth.
- **Primary Actions:** Primary buttons and key interactive triggers use a focused, glowing shadow (`0 10px 24px -8px rgba(79, 70, 229, 0.45)`) to lift them off the card surface.
- **Top Navigation:** Remains anchored with a crisp `1px` `#e9ecf5` bottom border and no drop shadow.

## Shapes

The design system uses a generous, **pill-influenced roundedness** that softens the density of fleet operations data.

- **Cards:** `24px` (`1.5rem`) border-radius.
- **Inner Panels:** `16px` (`1rem`) border-radius.
- **Buttons & Inputs:** `14px` (`0.875rem`) border-radius.
- **Status Chips & Badges:** Full pill (`9999px`) border-radius.
- **Checkboxes:** `6px` border-radius to stay proportional at small sizes.

## Components

All iconography across components uses **Material Symbols Rounded** (`20px` default size, `18px` inside compact chips).

- **Buttons:**
  - **Height & Shape:** `48px` tall with `14px` border-radius and `14px` SemiBold (`600`) Inter label.
  - **Primary:** Uses the Roam dusk gradient (`#4f46e5` to `#0ea5e9`), pure white `#ffffff` text, and the primary glow shadow (`0 10px 24px -8px rgba(79, 70, 229, 0.45)`).
  - **Secondary:** Pure white (`#ffffff`) background, `1.5px` solid `#d7dbe8` border, and `#0b1026` text.
- **Cards:** Pure white (`#ffffff`) surface, `24px` border-radius, `1px` `#eef0f6` border, `28px` internal padding, and `0 20px 40px -20px rgba(79, 70, 229, 0.25)` shadow.
- **Inner Panels:** `#f5f6fe` background, `16px` border-radius, `16px` padding, used for grouped metrics or secondary details inside a card.
- **Chips & Status Badges:** Pill-shaped (`9999px` radius), `13px` SemiBold text, `6px 12px` padding. Map directly to semantic status pairs: Emerald (`#047857` on `#d1fae5`), Amber (`#b45309` on `#fef3c7`), Rose (`#be123c` on `#ffe4e6`), and Neutral Slate (`#334155` on `#f1f5f9`).
- **Input Fields:** `48px` tall, `14px` border-radius, `#ffffff` background, `1.5px` `#d7dbe8` border, `#0b1026` input text, and `#64748b` placeholder text. Focus state shifts border to `#4f46e5` with a subtle `3px` `#e0e7ff` focus ring.
- **Lists & Tables:** Rows separated by `1px` `#e9ecf5` hairline dividers. Numeric columns use Plus Jakarta Sans with `tabular-nums`.
- **Checkboxes & Radio Buttons:** `20px` hit target with `1.5px` `#d7dbe8` border; checked state fills with `#4f46e5` and a white Material Symbols Rounded checkmark.
- **Top Navigation Bar:** `56px` tall, `#ffffff` background, `1px` `#e9ecf5` bottom border, housing brand mark, primary horizontal links, global search, and user profile menu.