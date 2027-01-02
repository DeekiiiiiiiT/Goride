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
    lineHeight: 38px
    letterSpacing: -0.02em
  headline-lg:
    fontFamily: Manrope
    fontSize: 24px
    fontWeight: '700'
    lineHeight: 30px
    letterSpacing: -0.015em
  headline-md:
    fontFamily: Manrope
    fontSize: 20px
    fontWeight: '700'
    lineHeight: 26px
    letterSpacing: -0.01em
  headline-sm:
    fontFamily: Manrope
    fontSize: 18px
    fontWeight: '600'
    lineHeight: 24px
    letterSpacing: -0.01em
  title-lg:
    fontFamily: Manrope
    fontSize: 16px
    fontWeight: '600'
    lineHeight: 22px
  title-md:
    fontFamily: Inter
    fontSize: 15px
    fontWeight: '600'
    lineHeight: 20px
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
  space-lg: 1.5rem
  space-xl: 2rem
---

## Brand & Style

This design system powers a bright, modern, high-clarity mobile fleet administration experience tailored for a 390px-wide light-mode viewport. Inspired by the precision of Apple, the financial polish of Revolut, and the operational speed of Linear, the interface balances crisp utility with tactile warmth.

- **Brand Personality:** Confident, transparent, and effortlessly organized. Every screen should feel like a well-tuned instrument for fleet operators managing vehicles, drivers, and service packages on the move.
- **Target Audience:** Fleet managers, operations leads, and dispatch administrators who need immediate status clarity and one-handed control.
- **Emotional Response:** Calm authority and momentum—achieved through airy cool-white surfaces, subtle atmospheric colour washes, and purposeful harbour-teal accents.
- **Design Style:** **Corporate / Modern** foundation paired with **Ambient Depth** and **Tactile Metaphors**. Crisp 1px borders and structured typography anchor the layout, while soft teal-tinted shadows, subtle background glows, and the signature open-toolbox card bring physical familiarity to digital package management.

## Colors

The palette is built for high legibility in bright environments, anchored by a cool-white canvas and energized by a harbour teal-to-sky gradient.

- **Canvas & Atmospheric Wash:** The base canvas is cool white (`#f6f8fb`), topped with a soft horizontal-to-diagonal wash transitioning from sky (`#e0f2fe`) to mint (`#dcfce7`). Two subtle blurred ambient glows sit behind the content: teal (`#14b8a6` at 10% opacity) in the top-right corner and sky (`#38bdf8` at 8% opacity) in the bottom-left corner.
- **Primary (Harbour Gradient):** A linear gradient from teal (`#0d9488`) to sky (`#0ea5e9`). Reserved for primary action buttons, selected navigation tabs, and active toggle switches.
- **Package Gradients (Toolbox Lids):**
  - *Custom Packages:* Deep navy (`#0f172a`) to royal blue (`#1d4ed8`).
  - *Rideshare Complete:* Indigo (`#4f46e5`) to violet (`#8b5cf6`).
- **Text & Neutrals:**
  - *Headings & Ink:* `#0f172a`
  - *Body Copy:* `#475569`
  - *Small Print & Captions:* `#64748b`
  - *Borders & Dividers:* `#e2e8f0` (with `#cbd5e1` for secondary button outlines)
  - *Draft Chip Surface:* `#f1f5f9` background with `#334155` slate text.

## Typography

Typography pairs the geometric clarity of **Manrope** for headings with the neutral precision of **Inter** for body copy and UI labels. Monospace fonts are strictly excluded from this design system.

- **Tabular Figures:** All Manrope headings, metric counters, and financial or fleet figures must enable `font-variant-numeric: tabular-nums` so numbers align cleanly across rows and cards.
- **Hierarchy:** Primary screen titles use `headline-lg` (24px) or `display-lg` (32px) in `#0f172a`. Standard reading copy is set in `body-md` (`Inter`, 15px, `#475569`), while secondary metadata and small print use `body-sm` (`Inter`, 13px, `#64748b`).
- **UI Labels:** Interactive controls, chips, and badges use `label-md` (13px semibold) with `white-space: nowrap` to prevent awkward wrapping on 390px screens.

## Layout & Spacing

The layout is engineered for a **390px-wide mobile-first fluid grid** using 4 columns, `12px` (`0.75rem`) gutters, and `16px` (`1rem`) outer canvas margins.

- **Viewport Framing:** Content scrolls vertically between a fixed `64px` solid white top bar and a fixed solid white bottom action bar. Ensure sufficient bottom padding on the scroll container so the final card clears the fixed bottom bar.
- **Spacing Rhythm:**
  - `space-xs` (4px): Tight icon-to-label gaps inside chips and compact metadata rows.
  - `space-sm` (8px): Spacing between adjacent pills, list item internals, and tool tiles inside the toolbox tray.
  - `space-md` (16px): Standard card internal padding and vertical gaps between stacked cards.
  - `space-lg` (24px): Section breaks and breathing room around hero headers.
  - `space-xl` (32px): Major visual separations.
- **Responsive Adaptation:** On tablet (`>= 768px`) and desktop (`>= 1024px`), the layout expands to 8- and 12-column fluid grids respectively, centering the primary mobile workflow or displaying multi-column card grids with `24px` margins.

## Elevation & Depth

Depth is communicated through **Ambient Shadows** and **Crisp 1px Borders** rather than heavy drop shadows or dark overlays.

- **Canvas Layer:** The `#f6f8fb` cool-white base with its top sky-to-mint wash and subtle teal/sky blurred glows establishes a luminous, atmospheric backdrop.
- **Card Layer:** Pure white (`#ffffff`) surfaces sit above the canvas, defined by a `1px solid #e2e8f0` border and a soft, colourful ambient shadow: `0 16px 36px -16px rgba(13, 148, 136, 0.22)`.
- **Chrome Layer:** The `64px` top bar and fixed bottom action bar use solid `#ffffff` backgrounds with a subtle `1px solid #e2e8f0` hairline divider to separate fixed navigation from scrolling content.

## Shapes

This design system uses a **Rounded** shape language (`roundedness: 2`) that feels approachable, modern, and tactile.

- **Standard Cards:** `20px` corner radius (`1.25rem`).
- **Toolbox Card:** `24px` corner radius (`1.5rem`) on the outer shell, with a `72px` tall top lid and neatly nested tool tiles inside the open tray.
- **Buttons:** `14px` corner radius (`0.875rem`) for both primary and secondary `52px`-tall action buttons.
- **Pills & Circular Controls:** Full pill (`9999px`) for status chips and `48px` circular buttons in the top bar.

## Components

All icons across components use **Material Symbols Rounded** in a **two-tone** style.

- **Top Bar:** Solid white `#ffffff`, `64px` height, featuring `48px` round icon buttons for navigation and quick actions.
- **Fixed Bottom Bar:** Solid white `#ffffff` container anchored to the bottom of the 390px viewport, housing a full-width `52px`-tall primary button.
- **Buttons:**
  - *Primary:* `52px` tall, `14px` rounded, harbour gradient (`#0d9488` to `#0ea5e9`), `#ffffff` semibold text.
  - *Secondary:* `52px` tall, `14px` rounded, `#ffffff` background, `1.5px solid #cbd5e1` border, `#0f172a` ink text.
- **Standard Cards:** Pure white `#ffffff`, `20px` corners, `1px solid #e2e8f0` border, and `0 16px 36px -16px rgba(13, 148, 136, 0.22)` shadow.
- **Toolbox Card:** A `24px` rounded white card shaped like an open toolbox. The `72px` top lid renders in the package gradient (navy `#0f172a` to blue `#1d4ed8` for custom packages; indigo `#4f46e5` to violet `#8b5cf6` for Rideshare Complete), displaying the white package name and a small white handle centered on top. Underneath, an open tray holds individual tool tiles in neat, evenly spaced slots.
- **Chips:** Full-pill (`9999px`), `13px` semibold (`Inter`), pairing a small two-tone icon with a single word, strictly `white-space: nowrap`. *Draft* state uses `#334155` slate text on a `#f1f5f9` background.
- **Lists, Checkboxes & Radio Buttons:** Clean `#ffffff` rows separated by `1px solid #e2e8f0` hairlines. Active checkboxes, radio buttons, and switches use the harbour gradient (`#0d9488` to `#0ea5e9`).
- **Input Fields:** `#ffffff` background, `14px` corners, `1px solid #e2e8f0` border (focusing to `#0d9488`), `15px` Inter text in `#0f172a` with `#64748b` placeholders.