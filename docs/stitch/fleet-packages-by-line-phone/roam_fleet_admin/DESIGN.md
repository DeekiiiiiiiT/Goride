---
name: Roam Fleet Admin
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
  tertiary: '#4b41e1'
  on-tertiary: '#ffffff'
  tertiary-container: '#645efb'
  on-tertiary-container: '#fffbff'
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
  tertiary-fixed: '#e2dfff'
  tertiary-fixed-dim: '#c3c0ff'
  on-tertiary-fixed: '#0f0069'
  on-tertiary-fixed-variant: '#3323cc'
  background: '#faf8ff'
  on-background: '#131b2e'
  surface-variant: '#dae2fd'
typography:
  display-lg:
    fontFamily: Manrope
    fontSize: 32px
    fontWeight: '700'
    lineHeight: 40px
    letterSpacing: -0.02em
  headline-lg:
    fontFamily: Manrope
    fontSize: 24px
    fontWeight: '700'
    lineHeight: 32px
    letterSpacing: -0.015em
  headline-md:
    fontFamily: Manrope
    fontSize: 20px
    fontWeight: '700'
    lineHeight: 28px
    letterSpacing: -0.01em
  headline-sm:
    fontFamily: Manrope
    fontSize: 17px
    fontWeight: '600'
    lineHeight: 24px
  metric-lg:
    fontFamily: Manrope
    fontSize: 28px
    fontWeight: '700'
    lineHeight: 34px
    letterSpacing: -0.02em
  metric-md:
    fontFamily: Manrope
    fontSize: 20px
    fontWeight: '700'
    lineHeight: 26px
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
  body-sm:
    fontFamily: Inter
    fontSize: 13px
    fontWeight: '400'
    lineHeight: 18px
  label-chip:
    fontFamily: Inter
    fontSize: 13px
    fontWeight: '600'
    lineHeight: 16px
  label-button:
    fontFamily: Inter
    fontSize: 15px
    fontWeight: '600'
    lineHeight: 20px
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

This design system powers a bright, modern, and premium light-mode mobile application (390px viewport) tailored for fleet operations and rideshare administration. The target audience consists of fleet managers, operations leads, and vehicle coordinators who need to monitor live vehicle status, manage service packages, and execute administrative actions quickly on the go.

The emotional response is one of effortless clarity, operational confidence, and calm precision—drawing inspiration from Apple's spatial polish, Revolut's crisp financial-grade data presentation, and Linear's purposeful restraint.

The visual style blends **Corporate / Modern** structure with **Minimalism** and subtle **ambient depth**:
- **Atmospheric Lightness:** A cool white canvas (`#f6f8fb`) is softened by an upper sky-to-mint wash (`#e0f2fe` to `#dcfce7`) and two large, low-opacity blurred ambient glows (teal `#14b8a6` at 10% top-right, sky `#38bdf8` at 8% bottom-left) that give the interface a fresh, airy presence without distracting from data.
- **Crisp Surfaces & Tinted Depth:** Pure white cards (`#ffffff`) sit cleanly above the canvas, anchored by hairline `#e2e8f0` borders and soft teal-tinted shadows.
- **Zero-Photo Policy:** The interface strictly avoids people, faces, hands, or generated photography, relying instead on two-tone Material Symbols Rounded, clean typographic hierarchy, and purposeful colour-coded gradients.

## Colors

The palette is built around a bright, cool-toned light mode that pairs high-contrast slate typography with vibrant harbour and package gradients.

- **Canvas & Ambient Wash:**
  - Base canvas: `#f6f8fb`
  - Top wash: Linear gradient from sky `#e0f2fe` to mint `#dcfce7`
  - Ambient glows: Large blurred radial accents using teal `#14b8a6` at 10% opacity (top-right) and sky `#38bdf8` at 8% opacity (bottom-left).
- **Primary (Harbour Gradient):**
  - Anchored by teal `#0d9488` transitioning to sky `#0ea5e9`. Used for primary action buttons, selected tabs, and active switches.
- **Surfaces & Borders:**
  - Card surface: Pure white `#ffffff`
  - Hairline dividers & card borders: `#e2e8f0`
- **Typography:**
  - Headings & key metrics: `#0f172a`
  - Body copy: `#475569`
  - Small print & captions: `#64748b`
- **Semantic & Status:**
  - Live status chip: Emerald `#047857` text/icon on `#d1fae5` background.
- **Package Lid Gradients:**
  - *Rideshare Starter:* Sky `#0ea5e9` to cyan `#22d3ee`
  - *Rideshare Standard:* Teal `#0d9488` to sky `#0ea5e9`
  - *Rideshare Complete:* Indigo `#4f46e5` to violet `#8b5cf6`

## Typography

The typographic system pairs **Manrope** for headings and numerical metrics with **Inter** for body copy, labels, and small print. Monospace fonts are strictly excluded.

- **Headings & Numbers (`Manrope`):** Used for all screen titles, card headers, and numerical figures. Every numerical display—including fleet counts, pricing, and telemetry—must apply `font-variant-numeric: tabular-nums` so figures align cleanly in lists and cards.
- **Body & Small Print (`Inter`):** Standard body copy is set at `15px` (`#475569`) for comfortable mobile reading, while small print, metadata, and secondary captions are set at `13px` (`#64748b`).
- **Chips & Controls (`Inter`):** Status chips use `13px` semibold with `white-space: nowrap` to guarantee single-line pills.

## Layout & Spacing

Designed primarily for a **390px-wide mobile viewport**, the layout uses a **fluid 4-column grid** with `12px` (`0.75rem`) gutters and `16px` (`1rem`) outer canvas margins.

- **Mobile (390px default):** Content stacks vertically in a single-column flow or 2-column compact grids (such as quick-action toolbox cards) with `12px` gaps.
- **Tablet & Desktop Adaptation:** If viewed on larger viewports (`>= 768px`), the 390px–430px mobile container remains centered with generous surrounding canvas breathing room, preserving the focused, app-like ergonomics.
- **Spacing Rhythm:**
  - `space-xs` (`4px`): Tight icon-to-label gaps inside chips and compact inline rows.
  - `space-sm` (`8px`): Vertical spacing between related text lines (e.g., card title to subtitle).
  - `space-md` (`16px`): Standard card internal padding and vertical gap between stacked cards.
  - `space-lg` (`20px`): Padding for larger toolbox or featured package cards.
  - `space-xl` (`24px`): Section breaks and major vertical rhythm separators.

## Elevation & Depth

Hierarchy is achieved through a combination of **ambient canvas depth**, **low-contrast hairline borders**, and **soft, colour-tinted shadows**:

- **Ambient Background:** The `#f6f8fb` canvas sits at the base layer, enriched by the subtle sky-to-mint top wash and two large, blurred radial glows (`#14b8a6` at 10% top-right, `#38bdf8` at 8% bottom-left) that create depth without clutter.
- **Card Elevation:** Pure white `#ffffff` cards are separated from the canvas using a crisp `1px solid #e2e8f0` border paired with a soft, teal-tinted ambient shadow: `0 16px 36px -16px rgba(13, 148, 136, 0.22)`. This gives interactive surfaces a light, lifted feel without heavy dark drop shadows.
- **Interactive & Floating Elements:** Primary buttons and active tabs rely on the harbour gradient (`#0d9488` to `#0ea5e9`) for visual prominence rather than heavy elevation.

## Shapes

The shape language is **rounded and approachable**, balancing precision with modern softness:

- **Standard Cards:** `20px` border radius (`1.25rem`).
- **Toolbox Cards:** `24px` border radius (`1.5rem`) for a slightly softer, tactile container feel.
- **Primary & Secondary Buttons:** `14px` border radius (`0.875rem`), paired with a fixed `52px` height.
- **Chips & Status Badges:** Full pill shape (`9999px` border radius).
- **Inputs & Switches:** Inputs use `14px` corners to match buttons; toggle switches use full pill tracks.

## Components

All components use **Material Symbols Rounded** (two-tone style) for iconography and strictly avoid photographic imagery.

- **Buttons:**
  - Height: `52px`, Corner Radius: `14px`, Typography: `15px` Inter Semibold.
  - *Primary Button:* Harbour gradient fill (`#0d9488` to `#0ea5e9`), pure white `#ffffff` text.
  - *Secondary Button:* Pure white `#ffffff` fill, `1px solid #e2e8f0` border, `#0f172a` text.
- **Chips:**
  - Full pill (`9999px` radius), `13px` Inter Semibold, containing a small two-tone icon + single-word label. Must never wrap (`white-space: nowrap`).
  - *Live Chip:* Emerald `#047857` text and icon on a `#d1fae5` background.
- **Cards:**
  - *Standard Card:* `#ffffff` background, `20px` radius, `1px solid #e2e8f0` border, `0 16px 36px -16px rgba(13, 148, 136, 0.22)` shadow.
  - *Toolbox Card:* Same surface, border, and shadow, with `24px` corner radius.
  - *Package Cards:* Feature a top "lid" accent using the designated package gradients:
    - Rideshare Starter: `#0ea5e9` to `#22d3ee`
    - Rideshare Standard: `#0d9488` to `#0ea5e9`
    - Rideshare Complete: `#4f46e5` to `#8b5cf6`
- **Lists:**
  - Clean vertical rows separated by `1px solid #e2e8f0` hairline dividers, pairing a two-tone Material Symbols Rounded icon on the left with `Manrope` tabular-nums metrics on the right.
- **Tabs & Switches:**
  - Selected tabs and active toggle switches use the harbour gradient (`#0d9488` to `#0ea5e9`). Inactive tracks use `#e2e8f0`.
- **Input Fields:**
  - `52px` height, `14px` corner radius, `#ffffff` fill, `1px solid #e2e8f0` border, `15px` Inter text (`#0f172a`), and `#64748b` placeholder text.
- **Checkboxes & Radio Buttons:**
  - Rounded squares (`6px` radius) for checkboxes and circles for radios, using `#e2e8f0` borders when unselected and `#0d9488` fill when selected.