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
    fontSize: 36px
    fontWeight: '700'
    lineHeight: 44px
    letterSpacing: -0.02em
  display-lg-mobile:
    fontFamily: Manrope
    fontSize: 28px
    fontWeight: '700'
    lineHeight: 36px
    letterSpacing: -0.02em
  headline-lg:
    fontFamily: Manrope
    fontSize: 28px
    fontWeight: '700'
    lineHeight: 36px
    letterSpacing: -0.015em
  headline-md:
    fontFamily: Manrope
    fontSize: 22px
    fontWeight: '600'
    lineHeight: 30px
    letterSpacing: -0.01em
  headline-sm:
    fontFamily: Manrope
    fontSize: 18px
    fontWeight: '600'
    lineHeight: 26px
  title-lg:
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
  figure-lg:
    fontFamily: Manrope
    fontSize: 28px
    fontWeight: '700'
    lineHeight: 34px
    letterSpacing: -0.01em
  figure-md:
    fontFamily: Manrope
    fontSize: 18px
    fontWeight: '600'
    lineHeight: 24px
rounded:
  sm: 0.25rem
  DEFAULT: 0.5rem
  md: 0.75rem
  lg: 1rem
  xl: 1.5rem
  full: 9999px
spacing:
  gutter: 1.5rem
  margin: 1rem
  space-xs: 0.25rem
  space-sm: 0.5rem
  space-md: 1rem
  space-lg: 1.5rem
  space-xl: 2rem
---

## Brand & Style

This design system powers a bright, modern, and premium desktop fleet operations console built for clarity, speed, and warmth. Targeting fleet managers, dispatchers, and operations leads working at 1440px desktop viewports, the interface balances high-density operational control with an approachable, optimistic visual tone.

Drawing from **Corporate / Modern** precision in the spirit of Linear, Stripe, and Apple, the aesthetic softens clinical SaaS minimalism with warm atmospheric washes, vibrant semantic status pills, and tactile card depth. Rather than sterile monochrome surfaces, the UI uses a cool white canvas infused with subtle sky-to-mint gradients and soft ambient glows, evoking a calm, trustworthy, and energetic workspace.

## Colors

The palette is anchored in **light mode** on a cool white canvas (`#f6f8fb`), topped with a soft horizontal wash transitioning from sky (`#e0f2fe`) to mint (`#dcfce7`). Two large, blurred ambient glows—teal (`#14b8a6` at 10% opacity, top right) and sky (`#38bdf8` at 8% opacity, bottom left)—add depth without competing with foreground data.

- **Primary ("Harbour" Gradient):** A signature linear gradient from teal (`#0d9488`) to sky (`#0ea5e9`). Reserved for primary action buttons, selected tabs, active navigation pills, and active toggle switches.
- **Secondary & Tertiary Accents:** Sky (`#0ea5e9`) pairs with indigo (`#4f46e5`) and violet (`#8b5cf6`) for specialized package headers and categorical highlights.
- **Neutrals & Typography:** Pure white (`#ffffff`) elevates cards and the floating sidebar against `#f6f8fb`. Headings use deep slate (`#0f172a`), body copy uses `#475569`, small print uses `#64748b`, and structural hairlines use `#e2e8f0`.
- **Semantic Statuses:**
  - *Emerald* (`#047857` text on `#d1fae5` fill) for Added / On states.
  - *Amber* (`#b45309` text on `#fef3c7` fill) for Waiting states.
  - *Slate* (`#334155` text on `#f1f5f9` fill) for Draft / Not this time / Smallest bill states.
  - *Indigo* (`#4338ca` text on `#e0e7ff` fill) for informational or package-tier highlights.

## Typography

The type system pairs **Manrope** for geometric, friendly authority in headings and numerical figures with **Inter** for crisp, legible UI copy. **No monospace font is used anywhere in this design system.**

- **Headings & Figures:** Set in Manrope. All lined-up metrics, billing amounts, and tabular data (`figure-lg`, `figure-md`) must apply `font-variant-numeric: tabular-nums` so columns align cleanly.
- **Body & Small Print:** Body copy defaults to 15px Inter (`body-md`) in `#475569`, while supporting metadata and small print use 13px Inter (`body-sm`) in `#64748b`.
- **Labels:** Form field labels use 14px semibold Inter (`label-lg`), and status chips use 13px semibold Inter (`label-md`).

## Layout & Spacing

The console is designed around a **1440px desktop-first fluid grid**. A floating left sidebar (`264px` wide, positioned `16px` from the top, bottom, and left window edges) anchors navigation, while the main workspace occupies the remaining fluid width with a 12-column grid and `24px` (`1.5rem`) gutters.

- **Desktop (≥1280px):** Full floating sidebar + 12-column fluid content area with `32px` (`space-xl`) internal section spacing.
- **Tablet (768px–1279px):** The floating sidebar collapses into a slide-over drawer; the main grid reflows to 8 columns with `16px` (`space-md`) outer margins.
- **Mobile (<768px):** Single-column stack with `16px` (`margin`) outer padding and `16px` (`space-md`) vertical card gaps.

## Elevation & Depth

Hierarchy is achieved through **ambient shadows** paired with crisp **1px `#e2e8f0` hairline borders** on pure white (`#ffffff`) surfaces. Rather than neutral grey drop shadows, elevated cards and the floating sidebar cast a soft, colourful teal-tinted shadow (`0 16px 36px -16px rgba(13, 148, 136, 0.22)`), grounding them gently against the `#f6f8fb` canvas.

Background depth is reinforced by the top sky-to-mint atmospheric wash and the two blurred ambient glows (teal top-right, sky bottom-left), keeping the interface airy and layered without heavy dark overlays.

## Shapes

The design system uses a **Rounded (`2`)** shape language that balances approachable warmth with structured precision:

- **Cards & Floating Sidebar:** `20px` to `24px` (`1.25rem`–`1.5rem`) border radius.
- **Buttons & Inputs:** `14px` border radius for tactile, friendly click targets.
- **Chips & Badges:** Full pill (`9999px`) border radius.

## Components

All icons use **Material Symbols Rounded** in a **two-tone** style.

- **Buttons:** `48px` tall, `14px` rounded, `14px` semibold label.
  - *Primary:* Harbour gradient (`#0d9488` to `#0ea5e9`), `#ffffff` text, subtle harbour-tinted hover lift.
  - *Secondary:* `#ffffff` background, `1.5px solid #cbd5e1` border, `#0f172a` text.
- **Inputs:** `48px` tall, `14px` rounded, `#ffffff` fill, `1px solid #e2e8f0` border (focus ring in `#0ea5e9`). Labels sit directly above the field in `14px` semibold Inter (`#0f172a`).
- **Chips:** Full pills (`9999px`), `13px` semibold, containing a small leading icon + single-line label (`white-space: nowrap`, never wrapping). Styled using the semantic Emerald, Amber, Slate, and Indigo palettes.
- **Cards:** Pure `#ffffff` background, `20px–24px` rounded corners, `1px solid #e2e8f0` border, and `0 16px 36px -16px rgba(13, 148, 136, 0.22)` shadow.
- **Toolbox Cards:** Specialized `24px` rounded white cards featuring a `72px` tall gradient lid across the top with a small centred white handle pill. Custom packages use a navy (`#0f172a`) to blue (`#1d4ed8`) lid; *Rideshare Complete* uses an indigo (`#4f46e5`) to violet (`#8b5cf6`) lid.
- **Floating Left Sidebar:** `264px` wide, `24px` rounded white card inset `16px` from window edges. Active navigation items use the Harbour gradient pill with white text and icons.
- **Lists, Checkboxes & Radios:** List rows use `1px solid #e2e8f0` dividers and `16px` vertical padding. Checkboxes and radio buttons use `#cbd5e1` borders when unchecked and fill with the Harbour gradient when selected.