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
  background: '#fbf8ff'
  on-background: '#151a31'
  surface-variant: '#dde1ff'
typography:
  display-lg:
    fontFamily: Plus Jakarta Sans
    fontSize: 32px
    fontWeight: '700'
    lineHeight: 40px
    letterSpacing: -0.02em
  headline-lg:
    fontFamily: Plus Jakarta Sans
    fontSize: 24px
    fontWeight: '700'
    lineHeight: 32px
    letterSpacing: -0.015em
  headline-md:
    fontFamily: Plus Jakarta Sans
    fontSize: 20px
    fontWeight: '700'
    lineHeight: 28px
    letterSpacing: -0.01em
  headline-sm:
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
    lineHeight: 16px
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
  space-lg: 1.25rem
  space-xl: 1.5rem
---

## Brand & Style

This design system powers a bright, colourful, premium consumer mobility app tailored for modern travellers and fleet users. The interface evokes clarity, effortless motion, and quiet confidence—balancing playful atmospheric warmth with crisp financial-grade precision.

The visual language blends **Corporate / Modern** structure with **Minimalism** and subtle **Glassmorphism**-inspired atmospheric washes:
- **Atmospheric Canvas:** A cool, airy `#f7f8fc` canvas anchored by a soft, multi-stop pastel wash at the top of the viewport (periwinkle `#e0e7ff` through sky `#e0f2fe` to blush `#fce7f3`) that dissolves seamlessly into the background.
- **Crisp Elevation:** Pure white cards with generous 24px corners, hairline `#eef0f6` borders, and diffused indigo-tinted shadows create tactile separation without visual heaviness.
- **Vibrant Accents:** Saturated, directional gradients—led by the signature electric indigo-to-sky primary gradient—highlight key actions, active states, and custom lid headers.
- **Iconography:** Rounded Material Symbols throughout, reinforcing a friendly, approachable, and cohesive consumer aesthetic.

## Colors

The palette pairs high-clarity neutrals with luminous, energetic gradients in a light-mode-first architecture.

- **Canvas & Surfaces:**
  - Primary Canvas: `#f7f8fc`
  - Top Atmospheric Wash: Linear gradient from periwinkle `#e0e7ff` through sky `#e0f2fe` to blush `#fce7f3`, fading smoothly into `#f7f8fc`.
  - Card Surface: `#ffffff`
  - Inner Panel Surface: `#f5f6fe` (light lavender)
- **Primary & Gradient Accents:**
  - **Roam Dusk (Primary):** Linear gradient from electric indigo `#4f46e5` to bright sky `#0ea5e9`, used for primary buttons and selected states.
  - **Custom Lid:** Linear gradient from navy `#1e3a8a` to blue `#0369a1`.
  - **Complete Lid:** Linear gradient from indigo `#4f46e5` to violet `#8b5cf6`.
- **Typography & Borders:**
  - Headings & Primary Ink: `#0b1026`
  - Body Copy: `#475569`
  - Small Print & Muted Labels: `#64748b`
  - Hairline Dividers & Card Borders: `#eef0f6` and `#e9ecf5`
  - Secondary Button Border: `#d7dbe8`

## Typography

The typographic system pairs **Plus Jakarta Sans** for headings, labels, and all numerical data with **Inter** for body copy and small print. Monospace fonts are strictly excluded.

- **Tabular Figures:** Every number—including prices, distances, timers, and metrics—must use `Plus Jakarta Sans` with `font-variant-numeric: tabular-nums` so figures align cleanly across lists, cards, and summaries.
- **Hierarchy:**
  - Page titles in opened page top bars use `headline-md` (20px, Bold, `#0b1026`).
  - Standard body copy is set at `15px` (`body-md`, `#475569`).
  - Small print, captions, and helper text are set at `13px` (`body-sm`, `#64748b`).

## Layout & Spacing

Designed for a **390px mobile viewport**, the layout uses a fluid single-column and 4-column adaptive grid with `20px` (`1.25rem`) outer horizontal margins and `12px` (`0.75rem`) gutters between side-by-side elements.

- **Navigation Frame:** There is no bottom navigation bar. Opened pages feature a solid white `64px` top bar containing a circular back arrow button on the left and the `20px` bold page title.
- **Vertical Rhythm:** Cards and major sections are separated by `16px` (`space-md`) to `20px` (`space-lg`) of vertical breathing room.
- **Internal Padding:** Primary cards use `20px` (`space-lg`) internal padding, while nested `#f5f6fe` inner panels use `16px` (`space-md`) padding.

## Elevation & Depth

Depth is achieved through a combination of **low-contrast outlines**, **ambient tinted shadows**, and **tonal surface layering**:

- **Primary Cards:** Float above the `#f7f8fc` canvas using a `1px solid #eef0f6` border paired with a diffused, indigo-tinted ambient shadow (`0 20px 40px -20px rgba(79, 70, 229, 0.25)`).
- **Inner Panels:** Nested content blocks sit flush within cards using a `#f5f6fe` light lavender tonal fill with no shadow, creating clear hierarchy without visual clutter.
- **Top Bars & Bottom Sheets:** Opened page top bars use a solid `#ffffff` surface with a subtle `1px solid #e9ecf5` bottom divider. Bottom sheets rise over a dimmed backdrop with crisp `#ffffff` surfaces.

## Shapes

The shape language is generously rounded and friendly, with distinct corner radii mapped to component scale:

- **Primary Cards:** `24px` (`1.5rem`) border radius.
- **Inner Panels:** `16px` (`1rem`) border radius.
- **Buttons & Inputs:** `14px` (`0.875rem`) border radius.
- **Bottom Sheets:** `28px` (`1.75rem`) top-left and top-right border radius; `0px` bottom corners.
- **Circular Controls:** `9999px` (full pill) for round back-arrow buttons and icon badges.

## Components

- **Buttons:**
  - Height: `52px`, Corner Radius: `14px`, Label: `Plus Jakarta Sans` 15px SemiBold.
  - **Primary:** Filled with the **Roam dusk** gradient (`#4f46e5` to `#0ea5e9`) and `#ffffff` text.
  - **Secondary:** Solid `#ffffff` background, `1.5px solid #d7dbe8` border, `#0b1026` ink text.
- **Cards & Inner Panels:**
  - **Cards:** `#ffffff` background, `24px` radius, `1px solid #eef0f6` border, `0 20px 40px -20px rgba(79,70,229,0.25)` shadow.
  - **Inner Panels:** `#f5f6fe` background, `16px` radius, no border or shadow.
- **Input Fields:**
  - Height: `52px`, Corner Radius: `14px`, `#ffffff` background with `1px solid #d7dbe8` border.
  - Labels are always positioned above the input field in `13px` SemiBold `#0b1026`.
- **Bottom Sheets:**
  - `#ffffff` background, `28px` top-left and top-right corner radius, centred grey grab handle (`36px x 4px`, `#d7dbe8`) at the top.
  - Action buttons are stacked full-width at the bottom with the Primary button on top and Secondary button below.
- **Chips & Selection States:**
  - Selected chips and toggle states use the **Roam dusk** gradient with `#ffffff` text; unselected states use `#f5f6fe` or `#ffffff` with a `1px solid #eef0f6` border.
- **Lists & Dividers:**
  - List items use `16px` vertical padding separated by `1px solid #e9ecf5` hairline dividers.
- **Checkboxes & Radio Buttons:**
  - Rounded `6px` checkboxes and circular radio controls using `#4f46e5` when active and `1.5px solid #d7dbe8` when inactive.
- **Opened Page Top Bar:**
  - Solid `#ffffff` `64px` height, `1px solid #e9ecf5` bottom border, round back-arrow button (`40px` circle) on the left, and `20px` bold `#0b1026` page title.