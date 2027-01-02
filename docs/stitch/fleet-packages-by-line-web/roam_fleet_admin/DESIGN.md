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
  tertiary: '#00685d'
  on-tertiary: '#ffffff'
  tertiary-container: '#008376'
  on-tertiary-container: '#f4fffb'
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
  tertiary-fixed: '#71f8e4'
  tertiary-fixed-dim: '#4fdbc8'
  on-tertiary-fixed: '#00201c'
  on-tertiary-fixed-variant: '#005048'
  background: '#faf8ff'
  on-background: '#131b2e'
  surface-variant: '#dae2fd'
typography:
  headline-lg:
    fontFamily: Manrope
    fontSize: 36px
    fontWeight: '700'
    lineHeight: 44px
    letterSpacing: -0.02em
  headline-lg-mobile:
    fontFamily: Manrope
    fontSize: 28px
    fontWeight: '700'
    lineHeight: 36px
    letterSpacing: -0.02em
  headline-md:
    fontFamily: Manrope
    fontSize: 28px
    fontWeight: '700'
    lineHeight: 36px
    letterSpacing: -0.015em
  headline-sm:
    fontFamily: Manrope
    fontSize: 22px
    fontWeight: '600'
    lineHeight: 30px
    letterSpacing: -0.01em
  title-lg:
    fontFamily: Manrope
    fontSize: 18px
    fontWeight: '600'
    lineHeight: 26px
  title-md:
    fontFamily: Manrope
    fontSize: 16px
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
rounded:
  sm: 0.25rem
  DEFAULT: 0.5rem
  md: 0.75rem
  lg: 1rem
  xl: 1.5rem
  full: 9999px
spacing:
  gutter: 1.5rem
  margin: 1.5rem
  space-xs: 0.25rem
  space-sm: 0.5rem
  space-md: 1rem
  space-lg: 1.5rem
  space-xl: 2rem
---

## Brand & Style

This design system powers a bright, modern, warm, and colourful desktop fleet management console crafted in the spirit of Linear, Stripe, and Apple. Designed for fleet administrators managing live vehicle operations, billing, and team workflows, it evokes clarity, optimism, and effortless control.

The visual language blends **Corporate / Modern** precision with **Ambient Depth**:
- **Atmospheric Canvas:** A cool white base enriched with soft sky-to-mint washes and subtle blurred radial glows, creating warmth without visual noise.
- **Crisp Surfaces:** Pure white cards and a floating navigation sidebar sit cleanly above the canvas, anchored by hairline borders and soft, teal-tinted shadows.
- **Vibrant Accents:** A signature harbour gradient (teal to sky) highlights primary actions, active navigation states, and key interactive controls.

## Colors

The palette is built for high legibility in **light mode**, pairing cool neutral surfaces with a vibrant teal-to-sky harbour gradient.

- **Canvas & Atmosphere:**
  - Base background: `#f6f8fb` (cool white).
  - Top wash: Soft linear gradient from sky `#e0f2fe` to mint `#dcfce7` across the top of the viewport.
  - Ambient glows: Subtle blurred radial glows using teal `#14b8a6` at 10% opacity (top right) and sky `#38bdf8` at 8% opacity (bottom left).
- **Primary Harbour Gradient:** Linear gradient from teal `#0d9488` to sky `#0ea5e9`. Reserved for primary buttons, selected tabs, active sidebar menu pills, and active switches.
- **Text Hierarchy:**
  - Headings: `#0f172a`
  - Body copy: `#475569`
  - Small print & captions: `#64748b`
- **Borders & Dividers:**
  - Card and container borders: `#e2e8f0`
  - Secondary button borders: `#cbd5e1`
- **Semantic Status Chips:**
  - **Live:** `#047857` text on `#d1fae5` background
  - **Best value:** `#b45309` text on `#fef3c7` background
  - **Smallest bill:** `#334155` text on `#f1f5f9` background

## Typography

The type system pairs **Manrope** for headings and numeric data with **Inter** for body copy, labels, and small print. Monospace fonts are excluded entirely.

- **Headings & Numbers (`Manrope`):** Apply `font-variant-numeric: tabular-nums` on all headings, KPIs, tables, and financial figures so numbers align cleanly across rows and columns.
- **Body & Small Print (`Inter`):** Standard body copy is set at `15px` (`body-md`), while secondary metadata and small print use `13px` (`body-sm`).
- **Labels (`Inter`):** Input labels use `14px` semibold (`label-lg`), and status chips use `13px` semibold (`label-md`).

## Layout & Spacing

The console is optimized for a **1440px wide desktop** viewport using a **fluid grid** paired with a fixed-width floating navigation rail:

- **Desktop (1440px):** A `264px` wide floating left sidebar sits `16px` (`1rem`) from the top, left, and bottom window edges. The main workspace occupies the remaining fluid width with `24px` (`1.5rem`) outer margins and `24px` (`1.5rem`) grid gutters across a 12-column layout.
- **Tablet & Mobile:** Below `1024px`, the floating sidebar collapses into a dismissible drawer, and the main grid reflows from 12 columns to 6 columns (tablet) and 4 columns (mobile) with `16px` (`1rem`) gutters and margins.

## Elevation & Depth

Hierarchy is achieved through **tonal layering** and **soft ambient shadows**:

- **Surface Contrast:** Pure white (`#ffffff`) cards and the floating sidebar sit above the `#f6f8fb` cool-white canvas, separated by crisp `1px` `#e2e8f0` borders.
- **Colourful Ambient Shadow:** Cards use a diffused, teal-tinted shadow (`0 16px 36px -16px rgba(13, 148, 136, 0.22)`) that lifts content gently off the atmospheric background without harsh grey drop shadows.

## Shapes

The shape language is **generously rounded** to feel approachable, modern, and tactile:

- **Floating Sidebar & Cards:** `20px` to `24px` corner radius (`24px` for the floating sidebar and primary feature cards).
- **Buttons & Inputs:** `14px` corner radius for a friendly, structured feel.
- **Chips, Switches & Active Menu Pills:** Full pill radius (`9999px`).

## Components

All iconography uses **Material Symbols Rounded** in a **two-tone** style.

### Buttons
- **Dimensions:** `48px` height, `14px` border radius, `14px`–`15px` semibold label.
- **Primary:** Harbour gradient (`#0d9488` to `#0ea5e9`) background with pure white `#ffffff` text.
- **Secondary:** Pure white `#ffffff` background, `1.5px` `#cbd5e1` border, `#0f172a` text.

### Chips
- **Structure:** Full pill shape (`9999px`), `13px` semibold text, paired with a small leading icon and a single word or short phrase. Chips must never wrap (`white-space: nowrap`).
- **Variants:**
  - **Live:** `#047857` text on `#d1fae5`
  - **Best value:** `#b45309` text on `#fef3c7`
  - **Smallest bill:** `#334155` text on `#f1f5f9`

### Input Fields
- **Dimensions:** `48px` height, `14px` border radius, `1px` `#e2e8f0` border on `#ffffff` background.
- **Labels:** Placed directly above the input in `14px` semibold (`#0f172a`).

### Cards
- **Surface:** Pure white `#ffffff`, `20px`–`24px` corner radius, `1px` `#e2e8f0` border, and soft colourful shadow (`0 16px 36px -16px rgba(13, 148, 136, 0.22)`).

### Lists, Checkboxes & Radio Buttons
- **Lists:** Clean rows separated by `1px` `#e2e8f0` dividers with generous vertical padding (`12px`–`16px`) and tabular-nums for aligned metrics.
- **Checkboxes & Radio Buttons:** `1.5px` `#cbd5e1` borders in rest state; filled with the harbour gradient (`#0d9488` to `#0ea5e9`) and white indicator when selected.

### Floating Left Sidebar
- **Container:** `264px` wide, `24px` corner radius, pure white `#ffffff`, positioned `16px` from the window edges.
- **Header:** `40px` harbour-gradient rounded tile displaying a white `'R'`, paired with `'Roam Fleet'` (`#0f172a`) and `'Admin'` (`#64748b`).
- **Navigation:** Grouped `44px` tall pill items. The active item uses the harbour-gradient pill with white text; inactive items use `#475569` text.
- **Footer:** Round `'SB'` avatar, `'Shanice Brown'` (`#0f172a`), `'Fleet admin'` chip, and a full-width secondary `'Sign out'` button.