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
  headline-xl:
    fontFamily: Plus Jakarta Sans
    fontSize: 40px
    fontWeight: '700'
    lineHeight: 48px
    letterSpacing: -0.02em
  headline-xl-mobile:
    fontFamily: Plus Jakarta Sans
    fontSize: 30px
    fontWeight: '700'
    lineHeight: 38px
    letterSpacing: -0.02em
  headline-lg:
    fontFamily: Plus Jakarta Sans
    fontSize: 32px
    fontWeight: '700'
    lineHeight: 40px
    letterSpacing: -0.015em
  headline-md:
    fontFamily: Plus Jakarta Sans
    fontSize: 24px
    fontWeight: '600'
    lineHeight: 32px
    letterSpacing: -0.01em
  headline-sm:
    fontFamily: Plus Jakarta Sans
    fontSize: 20px
    fontWeight: '600'
    lineHeight: 28px
  title-md:
    fontFamily: Plus Jakarta Sans
    fontSize: 17px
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
    fontWeight: '600'
    lineHeight: 20px
  label-md:
    fontFamily: Inter
    fontSize: 13px
    fontWeight: '600'
    lineHeight: 18px
  metric-lg:
    fontFamily: Plus Jakarta Sans
    fontSize: 28px
    fontWeight: '700'
    lineHeight: 34px
    letterSpacing: -0.015em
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

This design system powers a bright, colourful, consumer-grade fleet management web application. It brings the warmth, clarity, and polish of modern consumer fintech and travel platforms to operational logistics, turning complex vehicle, driver, and route data into an approachable, high-trust experience.

The aesthetic blends **Corporate / Modern** structure with **soft, colourful elevation**. Crisp white surfaces float over a cool, airy canvas washed with subtle pastel gradients, while electric indigo-to-sky accents guide attention to primary actions. The interface should feel effortless, optimistic, and precise—never industrial or utilitarian.

## Colors

The palette is anchored in a bright **light mode** canvas (`#f7f8fc`) topped with a soft atmospheric colour wash transitioning from periwinkle (`#e0e7ff`) through sky (`#e0f2fe`) to blush (`#fce7f3`) before fading seamlessly into the background.

- **Primary & Secondary Accents:** Electric indigo (`#4f46e5`) and bright sky (`#0ea5e9`) pair to form the signature "Roam dusk" linear gradient (`linear-gradient(135deg, #4f46e5, #0ea5e9)`), reserved for primary CTAs, active states, and key focal points.
- **Surfaces:** Primary cards use pure white (`#ffffff`), while nested inner panels and grouped data wells use light lavender (`#f5f6fe`).
- **Ink & Borders:** Deep navy ink (`#0b1026`) is used for headings and primary text, slate (`#475569`) for body copy, and muted slate (`#64748b`) for small print. Structural dividers use hairline borders (`#e9ecf5`), card edges use `#eef0f6`, and secondary button outlines use `#d7dbe8`.

## Typography

The type system pairs **Plus Jakarta Sans** for geometric, approachable headings and metrics with **Inter** for crisp, highly legible body copy and UI labels. Monospace fonts are intentionally excluded.

- **Numeric Alignment:** All numerical values—including vehicle counts, mileage, timestamps, and financial figures—must use `Plus Jakarta Sans` with `font-variant-numeric: tabular-nums` to ensure vertical alignment in tables, dashboards, and metric cards.
- **Scale & Hierarchy:** Body text defaults to `15px` (`body-md`) in `#475569`, while captions, metadata, and small print use `13px` (`body-sm`) in `#64748b`. Headings use `#0b1026` with tight negative tracking on larger display sizes.

## Layout & Spacing

The layout uses a **12-column fluid grid** that expands gracefully across wide desktop viewports while maintaining generous breathing room around cards and data panels.

- **Desktop (`>= 1024px`):** 12-column grid with `24px` (`1.5rem`) gutters and `32px` (`2rem`) outer canvas margins. Dashboard cards typically span 4, 6, or 12 columns.
- **Tablet (`768px – 1023px`):** 8-column grid with `20px` gutters and `24px` outer margins. Multi-column metric rows reflow into 2-up grids.
- **Mobile (`< 768px`):** 4-column grid with `16px` gutters and `16px` outer margins. Cards stack full-width with `16px` vertical gaps.
- **Internal Rhythm:** Cards use `24px` (`space-lg`) internal padding, while nested `#f5f6fe` inner panels use `16px` (`space-md`) padding.

## Elevation & Depth

Depth is achieved through a combination of **ambient colourful shadows** and **low-contrast hairline borders**, keeping the interface light and dimensional without heavy drop shadows.

- **Primary Cards:** Elevated above the `#f7f8fc` canvas with a diffused, indigo-tinted shadow (`0 20px 40px -20px rgba(79, 70, 229, 0.25)`) paired with a crisp `1px solid #eef0f6` border.
- **Inner Panels:** Nested containers (`#f5f6fe`) sit flush inside white cards with no shadow, relying on tonal contrast to group secondary details or summary metrics.
- **Dividers:** Structural separations within cards use `1px solid #e9ecf5` hairline borders.

## Shapes

The shape language is **generously rounded**, softening operational data into friendly, tactile containers:

- **Cards:** `24px` border-radius (`1.5rem`) for all top-level white cards.
- **Inner Panels:** `16px` border-radius (`1rem`) for nested `#f5f6fe` containers.
- **Interactive Controls:** `14px` border-radius for both buttons and form inputs, balancing softness with crisp alignment.
- **Status Chips & Badges:** Full-pill (`9999px`) border-radius.

## Components

- **Buttons:** Standardized at `48px` height with `14px` border-radius and `15px` semibold `Inter` labels. Primary buttons use the "Roam dusk" linear gradient (`#4f46e5` to `#0ea5e9`) with `#ffffff` text. Secondary buttons use a `#ffffff` fill, `1.5px solid #d7dbe8` border, and `#0b1026` ink text.
- **Status Chips:** Full-pill containers (`9999px` radius) with `13px` semibold `Inter` text and leading rounded **Material Symbols** icons (`16px`). Use soft tinted backgrounds with high-contrast semantic text.
- **Inputs:** `48px` height, `14px` border-radius, `#ffffff` background, and `1px solid #d7dbe8` border, transitioning to `#4f46e5` focus rings.
- **Cards:** Pure `#ffffff` background, `24px` border-radius, `1px solid #eef0f6` border, and `0 20px 40px -20px rgba(79, 70, 229, 0.25)` shadow.
- **Lists & Tables:** Rows separated by `1px solid #e9ecf5` hairlines with generous vertical padding (`14px`–`16px`) and `tabular-nums` `Plus Jakarta Sans` values for all numeric columns.
- **Checkboxes & Radio Buttons:** `20px` controls with `6px` radius for checkboxes and full-circle for radios, using `#4f46e5` for selected states.