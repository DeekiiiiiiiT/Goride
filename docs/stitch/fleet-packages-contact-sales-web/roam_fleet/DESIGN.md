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
  display-lg:
    fontFamily: Plus Jakarta Sans
    fontSize: 40px
    fontWeight: '700'
    lineHeight: 48px
    letterSpacing: -0.02em
  headline-lg:
    fontFamily: Plus Jakarta Sans
    fontSize: 32px
    fontWeight: '700'
    lineHeight: 40px
    letterSpacing: -0.02em
  headline-lg-mobile:
    fontFamily: Plus Jakarta Sans
    fontSize: 26px
    fontWeight: '700'
    lineHeight: 34px
    letterSpacing: -0.015em
  headline-md:
    fontFamily: Plus Jakarta Sans
    fontSize: 24px
    fontWeight: '700'
    lineHeight: 32px
    letterSpacing: -0.015em
  headline-sm:
    fontFamily: Plus Jakarta Sans
    fontSize: 20px
    fontWeight: '600'
    lineHeight: 28px
    letterSpacing: -0.01em
  title-lg:
    fontFamily: Plus Jakarta Sans
    fontSize: 18px
    fontWeight: '600'
    lineHeight: 26px
  title-md:
    fontFamily: Inter
    fontSize: 16px
    fontWeight: '600'
    lineHeight: 24px
  body-md:
    fontFamily: Inter
    fontSize: 15px
    fontWeight: '400'
    lineHeight: 24px
  body-sm:
    fontFamily: Inter
    fontSize: 13px
    fontWeight: '400'
    lineHeight: 20px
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
    fontWeight: '500'
    lineHeight: 16px
  metric-lg:
    fontFamily: Plus Jakarta Sans
    fontSize: 28px
    fontWeight: '700'
    lineHeight: 34px
    letterSpacing: -0.02em
  metric-md:
    fontFamily: Plus Jakarta Sans
    fontSize: 20px
    fontWeight: '600'
    lineHeight: 26px
    letterSpacing: -0.01em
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

This design system powers **Roam Fleet**, a bright, colourful, and premium consumer-style desktop web application (1440px wide, light mode) crafted in the spirit of Airbnb, Stripe, and Revolut. It balances approachable warmth with crisp financial-grade clarity, making complex fleet and travel operations feel effortless, trustworthy, and energizing.

The visual language blends **Corporate / Modern** precision with **Minimalism** and soft atmospheric colour:
- **Airy & Approachable:** Generous whitespace, soft rounded geometry, and a subtle pastel-to-canvas colour wash at the top of the viewport.
- **High-Craft & Tactile:** Crisp hairline borders, pure white elevated cards with diffused indigo-tinted shadows, and rich multi-stop gradients for primary actions and featured containers.
- **Consumer-Grade Polish:** Friendly geometric headings paired with highly legible neutral body copy and aligned tabular numerals.

## Colors

The palette is anchored in a cool, luminous light-mode canvas (`#f7f8fc`) with vibrant indigo-to-sky accents and high-contrast slate typography.

### Surfaces & Canvas
- **Canvas (`#f7f8fc`):** The primary application background.
- **Top Atmospheric Wash:** A soft horizontal-to-vertical gradient across the top of the canvas transitioning from periwinkle (`#e0e7ff`) through sky (`#e0f2fe`) to blush (`#fce7f3`), smoothly fading into `#f7f8fc`.
- **Card Surface (`#ffffff`):** Pure white for primary content containers.
- **Inner Panel (`#f5f6fe`):** Light lavender for nested sections, callouts, and grouped controls inside cards.

### Accents & Gradients
- **Roam Dusk (Primary Accent):** Linear gradient from electric indigo (`#4f46e5`) to bright sky (`#0ea5e9`). Used for primary buttons and key interactive highlights.
- **Custom Toolbox Lid:** Linear gradient from navy (`#1e3a8a`) to blue (`#0369a1`).
- **Complete Toolbox Lid:** Linear gradient from electric indigo (`#4f46e5`) to violet (`#8b5cf6`).

### Typography & Borders
- **Headings (`#0b1026`):** Deep midnight ink for maximum contrast and clarity.
- **Body (`#475569`):** Balanced slate for comfortable long-form reading.
- **Small Print (`#64748b`):** Muted slate for captions, helper text, and metadata.
- **Hairline Borders:** `#eef0f6` for card perimeters, `#e9ecf5` for subtle internal dividers, and `#d7dbe8` for secondary button outlines and input borders.

## Typography

The typographic hierarchy pairs **Plus Jakarta Sans** for expressive headings and numerical data with **Inter** for crisp, unobtrusive UI copy.

- **Headings & Numbers:** Always use `Plus Jakarta Sans`. All numerical readouts, metrics, prices, and table figures must apply `font-variant-numeric: tabular-nums` so columns and dynamic counters align cleanly without horizontal jitter.
- **Body & Small Print:** Use `Inter` at `15px` for standard body copy (`#475569`) and `13px` for small print, captions, and chip labels (`#64748b` or `#0b1026`).
- **No Monospace:** Monospace fonts are strictly excluded from this design system.

## Layout & Spacing

The layout uses a **Fixed Grid** tailored for a `1440px` desktop web application, ensuring balanced proportions and generous breathing room.

- **Desktop (`>= 1280px`):** A 12-column grid centered within a `1440px` max-width container, using `24px` (`1.5rem`) gutters and `32px` (`2rem`) outer canvas margins. Primary cards span 4, 6, 8, or 12 columns depending on density.
- **Tablet (`768px – 1279px`):** Reflows to an 8-column grid with `20px` gutters and `24px` outer margins. Multi-column card rows stack into 2-column pairs.
- **Mobile (`< 768px`):** Collapses to a 4-column grid with `16px` gutters and `16px` outer margins. All cards and inner panels stack vertically at full width.

## Elevation & Depth

Visual hierarchy is achieved through a combination of **Tonal Layers**, **Low-Contrast Outlines**, and **Ambient Shadows**:

- **Tonal Layering:** The `#f7f8fc` canvas sits at the base, elevated by pure white `#ffffff` cards, and further organized internally with light lavender `#f5f6fe` panels.
- **Low-Contrast Outlines:** Primary cards are framed with a crisp `1px solid #eef0f6` border. Internal dividers use `#e9ecf5`, while interactive secondary controls use `#d7dbe8`.
- **Ambient Colourful Shadows:** Elevated cards cast a soft, diffused indigo-tinted shadow (`0 20px 40px -20px rgba(79, 70, 229, 0.25)`), giving the interface a buoyant, tactile lift without harsh grey drop shadows.

## Shapes

The shape language is **Rounded** (`roundedness: 2`), creating a friendly, modern consumer aesthetic:

- **Cards:** `24px` (`1.5rem`) border radius for all primary white card containers.
- **Inner Panels:** `16px` (`1rem`) border radius for nested `#f5f6fe` panels inside cards.
- **Buttons & Inputs:** `14px` (`0.875rem`) border radius for all `48px`-tall interactive controls.
- **Chips & Pills:** Full pill (`9999px`) border radius.

## Components

All icons across components use **Material Symbols (Rounded)**, optically aligned with text.

### Buttons
- **Dimensions:** `48px` height, `14px` border radius, horizontal padding of `20px` (`space-md` to `space-lg`).
- **Primary:** Filled with the **Roam Dusk** gradient (`#4f46e5` to `#0ea5e9`), `#ffffff` text, `14px` semibold.
- **Secondary:** Pure `#ffffff` background, `1.5px solid #d7dbe8` border, `#0b1026` ink text, `14px` semibold.

### Chips
- **Shape & Typography:** Full pill (`9999px`), `13px` semibold (`Inter`).
- **Content:** Always composed of a rounded Material Symbol icon followed by a single word or short label. Must never wrap (`white-space: nowrap`).

### Input Fields
- **Dimensions:** `48px` height, `14px` border radius, `1px solid #d7dbe8` border, `#ffffff` background.
- **Labeling:** Labels are always positioned above the input field in `13px`–`14px` semibold `#0b1026`.

### Cards & Toolbox Lids
- **Standard Card:** Pure `#ffffff` background, `24px` rounded corners, `1px solid #eef0f6` border, and `0 20px 40px -20px rgba(79,70,229,0.25)` shadow. Nested content groups use `#f5f6fe` inner panels with `16px` rounded corners.
- **Custom Toolbox Lid:** Header/lid container styled with a `#1e3a8a` to `#0369a1` gradient and `#ffffff` text.
- **Complete Toolbox Lid:** Header/lid container styled with a `#4f46e5` to `#8b5cf6` gradient and `#ffffff` text.

### Lists, Checkboxes & Radio Buttons
- **Lists:** Separated by `1px solid #e9ecf5` hairlines with `16px` (`space-md`) vertical row padding.
- **Checkboxes & Radio Buttons:** `20px`–`22px` hit targets with `1.5px solid #d7dbe8` resting borders, transitioning to `#4f46e5` fill with `#ffffff` check/dot indicators when active.