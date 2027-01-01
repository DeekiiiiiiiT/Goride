---
name: Harbour Air
colors:
  surface: '#f7f9fc'
  surface-dim: '#d8dadd'
  surface-bright: '#f7f9fc'
  surface-container-lowest: '#ffffff'
  surface-container-low: '#f2f4f7'
  surface-container: '#eceef1'
  surface-container-high: '#e6e8eb'
  surface-container-highest: '#e0e3e6'
  on-surface: '#191c1e'
  on-surface-variant: '#3d4947'
  inverse-surface: '#2d3133'
  inverse-on-surface: '#eff1f4'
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
  background: '#f7f9fc'
  on-background: '#191c1e'
  surface-variant: '#e0e3e6'
typography:
  metric-lg:
    fontFamily: Manrope
    fontSize: 32px
    fontWeight: '700'
    lineHeight: 38px
    letterSpacing: -0.02em
  headline-lg:
    fontFamily: Manrope
    fontSize: 28px
    fontWeight: '700'
    lineHeight: 34px
    letterSpacing: -0.02em
  headline-md:
    fontFamily: Manrope
    fontSize: 22px
    fontWeight: '700'
    lineHeight: 28px
    letterSpacing: -0.015em
  metric-md:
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
  title-md:
    fontFamily: Manrope
    fontSize: 16px
    fontWeight: '600'
    lineHeight: 22px
  body-md:
    fontFamily: Inter
    fontSize: 15px
    fontWeight: '400'
    lineHeight: 22px
  body-md-medium:
    fontFamily: Inter
    fontSize: 15px
    fontWeight: '500'
    lineHeight: 22px
  label-md:
    fontFamily: Inter
    fontSize: 13px
    fontWeight: '600'
    lineHeight: 18px
  body-sm:
    fontFamily: Inter
    fontSize: 13px
    fontWeight: '400'
    lineHeight: 18px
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
  space-lg: 1.25rem
  space-xl: 1.5rem
---

## Brand & Style

This design system powers the **Roam Fleet Admin — Packages** mobile application (390px wide, light mode). Built for fleet operations managers, dispatchers, and package coordinators, the interface is engineered to make high-density logistics feel calm, immediate, and effortless.

The emotional response is **crisp, trustworthy, and quietly energetic**—combining the precision of modern developer tools with the warmth and tactile clarity of consumer fintech.

The visual language blends **Minimalism** and **Corporate / Modern** principles with subtle atmospheric depth:
- **Airy Atmospheric Canvas:** A cool off-white base layered with a soft sky-to-mint top wash and diffused ambient glows, keeping the viewport feeling open and weightless.
- **Crisp Surface Hierarchy:** Pure white cards with hairline borders and soft, colour-tinted shadows separate actionable package data from the background without heavy visual noise.
- **Vibrant Harbour Accents:** A saturated teal-to-sky gradient anchors primary actions, active states, and key navigation cues.

## Colors

The palette is strictly light-mode, pairing a cool, airy canvas with high-contrast slate typography and a signature teal-to-sky harbour gradient.

### Surface & Atmospheric Canvas
- **Canvas Base (`#f6f8fb`):** The primary viewport background.
- **Top Atmospheric Wash:** A soft linear gradient from sky (`#e0f2fe`) to mint (`#dcfce7`) across the upper edge of the screen.
- **Ambient Glows:** Two large, heavily blurred radial glows—teal (`#14b8a6` at 10% opacity) anchored top-right, and sky (`#38bdf8` at 8% opacity) anchored bottom-left.
- **Card Surface (`#ffffff`):** Pure white for all elevated containers, toolbox cards, and input fields.
- **Hairline Borders & Dividers (`#e2e8f0`):** 1px structural lines separating cards, list rows, and trays.

### Brand & Interactive Accents
- **Primary Harbour Gradient (`#0d9488` → `#0ea5e9`):** Applied to primary 52px action buttons, selected tabs, active switches, and featured toolbox lids.

### Typography & Iconography
- **Headings & Primary Metrics (`#0f172a`):** Deep slate for maximum legibility.
- **Body Copy (`#475569`):** Balanced slate for package details, routes, and descriptions.
- **Small Print & Captions (`#64748b`):** Muted slate for timestamps, secondary metadata, and helper text.

## Typography

Typography pairs **Manrope** for geometric authority in headings and numeric data with **Inter** for effortless scanning in body copy and UI controls.

- **Headings & Numbers (`Manrope`):** Used for all screen titles, card headers, and numeric readouts (package counts, weights, ETAs, and IDs). Always apply `font-variant-numeric: tabular-nums` to numeric values so columns and live counters align cleanly without jitter.
- **Body Copy (`Inter`, 15px):** Used for primary descriptions, route addresses, and status messages.
- **Small Print & Chips (`Inter`, 13px):** Regular weight (`400`) for timestamps and metadata; semibold (`600`) for pill chips, badges, and compact action labels.
- **Iconography (`Material Symbols Rounded`):** Used consistently across navigation, chips, and list rows. Pair 16px–18px icons with 13px chip labels and 20px–24px icons with 52px buttons and headers.

## Layout & Spacing

This design system uses a **fluid 4-column mobile grid** tailored for a 390px-wide phone viewport, with `16px` (`1rem`) outer canvas margins and `12px` (`0.75rem`) column gutters.

- **Vertical Rhythm:** Sections and stacked cards are separated by `16px` (`space-md`) to `20px` (`space-lg`) of vertical breathing room, allowing the atmospheric `#f6f8fb` canvas to remain visible between white surfaces.
- **Internal Card Padding:** Standard cards use `16px` (`space-md`) or `20px` (`space-lg`) internal padding. Compact list rows use `12px`–`16px` horizontal padding and `8px` (`space-sm`) vertical gaps between related text lines.
- **Responsive Adaptation:** On wider viewports (tablet or desktop previews), the 390px mobile frame centers cleanly or expands its fluid grid to 8 or 12 columns while preserving the `16px`–`24px` margin rhythm.

## Elevation & Depth

Depth is achieved through **tonal surface contrast**, **hairline borders**, and **soft, colour-tinted ambient shadows** rather than heavy dark drop shadows.

- **Canvas vs. Surface:** The `#f6f8fb` atmospheric canvas sits at the base layer, while pure white (`#ffffff`) cards float cleanly above it.
- **Hairline Definition:** Every elevated white card is framed by a crisp `1px solid #e2e8f0` border to maintain sharp edges against the bright background.
- **Tinted Ambient Shadow:** Primary cards and floating containers use `0 16px 36px -16px rgba(13, 148, 136, 0.22)`—a wide, diffused teal-tinted shadow that reinforces the harbour palette without muddying the light-mode canvas.

## Shapes

The shape language is **generously rounded** (`roundedness: 2`), balancing friendly consumer-app softness with structured geometric precision:

- **Standard Cards:** `20px` (`1.25rem`) corner radius.
- **Toolbox Cards:** `24px` (`1.5rem`) outer corner radius for a distinct, tactile container feel.
- **Primary & Secondary Buttons:** `14px` (`0.875rem`) corner radius on `52px`-tall targets.
- **Chips, Switches & Badges:** Full pill (`9999px`) radius.
- **Inputs & List Wells:** `12px`–`14px` corner radius to nest harmoniously inside `20px` cards.

## Components

### Buttons
- **Dimensions:** `52px` tall with `14px` rounded corners and `16px` horizontal padding.
- **Primary:** Filled with the harbour gradient (`#0d9488` → `#0ea5e9`), white `Manrope` 15px/16px semibold label, and subtle teal-tinted shadow.
- **Secondary / Ghost:** Pure white `#ffffff` fill with `1px solid #e2e8f0` border and `#0f172a` text.

### Chips
- **Shape & Typography:** Full pill (`9999px`), `13px` `Inter` semibold (`label-md`), `6px`–`8px` vertical padding, `12px` horizontal padding.
- **Structure:** Small `Material Symbols Rounded` icon (16px) paired with a concise single-word label (e.g., *Transit*, *Delivered*, *Priority*).

### Cards
- **Standard Card:** Pure white (`#ffffff`), `20px` corners, `1px solid #e2e8f0` border, and `0 16px 36px -16px rgba(13, 148, 136, 0.22)` shadow.

### Toolbox Cards
- **Structure:** A signature `24px` rounded pure white (`#ffffff`) card topped by a `72px`-tall coloured gradient lid (such as the harbour gradient `#0d9488` → `#0ea5e9`).
- **Handle & Tray:** A small centered white pill handle sits at the top of the gradient lid, while an open white tray below houses package actions, quick stats, or grouped fleet tools.

### Lists
- **Rows:** Separated by `1px solid #e2e8f0` hairline dividers. Left-aligned `Material Symbols Rounded` icon or status badge, `Manrope` 15px–16px title (`#0f172a`), `Inter` 13px metadata (`#64748b`), and right-aligned `tabular-nums` counts or chevrons.

### Input Fields
- **Styling:** `48px`–`52px` tall, `14px` rounded, pure white (`#ffffff`) fill with `1px solid #e2e8f0` border. Focus state transitions border to `#0d9488` with a soft teal ring. Placeholder text in `#64748b`, input text in `#0f172a` (`Inter` 15px).

### Checkboxes, Radio Buttons & Switches
- **Switches:** Full pill track; active state filled with the harbour gradient (`#0d9488` → `#0ea5e9`) and pure white thumb.
- **Checkboxes & Radios:** `20px` targets with `1.5px` `#e2e8f0` borders when unchecked; filled with `#0d9488` and crisp white `Material Symbols Rounded` checkmarks when selected.

### Navigation Tabs
- **Segmented / Bottom Tabs:** Selected tab uses the harbour gradient (`#0d9488` → `#0ea5e9`) with white text/icon; unselected tabs sit in `#64748b` on a translucent or pure white bar.