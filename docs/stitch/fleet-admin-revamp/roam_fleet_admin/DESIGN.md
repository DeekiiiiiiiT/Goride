---
name: Roam Fleet Admin
colors:
  surface: '#f8f9ff'
  surface-dim: '#cbdbf5'
  surface-bright: '#f8f9ff'
  surface-container-lowest: '#ffffff'
  surface-container-low: '#eff4ff'
  surface-container: '#e5eeff'
  surface-container-high: '#dce9ff'
  surface-container-highest: '#d3e4fe'
  on-surface: '#0b1c30'
  on-surface-variant: '#3d4947'
  inverse-surface: '#213145'
  inverse-on-surface: '#eaf1ff'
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
  tertiary: '#466252'
  on-tertiary: '#ffffff'
  tertiary-container: '#5e7b6a'
  on-tertiary-container: '#f6fff6'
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
  tertiary-fixed: '#caead6'
  tertiary-fixed-dim: '#afceba'
  on-tertiary-fixed: '#042014'
  on-tertiary-fixed-variant: '#314d3e'
  background: '#f8f9ff'
  on-background: '#0b1c30'
  surface-variant: '#d3e4fe'
typography:
  headline-lg:
    fontFamily: Manrope
    fontSize: 36px
    fontWeight: '800'
    lineHeight: 44px
    letterSpacing: -0.02em
  headline-lg-mobile:
    fontFamily: Manrope
    fontSize: 28px
    fontWeight: '800'
    lineHeight: 36px
    letterSpacing: -0.02em
  headline-md:
    fontFamily: Manrope
    fontSize: 22px
    fontWeight: '700'
    lineHeight: 30px
    letterSpacing: -0.01em
  headline-sm:
    fontFamily: Manrope
    fontSize: 18px
    fontWeight: '700'
    lineHeight: 26px
    letterSpacing: -0.01em
  stat-lg:
    fontFamily: Manrope
    fontSize: 32px
    fontWeight: '800'
    lineHeight: 40px
    letterSpacing: -0.02em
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
  label-md:
    fontFamily: Inter
    fontSize: 15px
    fontWeight: '600'
    lineHeight: 20px
  label-sm:
    fontFamily: Inter
    fontSize: 13px
    fontWeight: '600'
    lineHeight: 18px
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

This design system powers a bright, modern, and warm SaaS staff console built for fleet operations teams. It combines the crisp, high-density clarity of contemporary developer and financial dashboards with an approachable, colourful, and sunlit atmosphere. The interface should feel effortless, trustworthy, and energizing—reducing operational friction during long shifts while maintaining executive-grade precision.

The visual language blends **Corporate / Modern** structure with **Ambient / Tonal** warmth:
- **Clarity & Hierarchy:** Pure white cards sit on a cool white canvas (`#f6f8fb`), anchored by a soft sky-to-mint atmospheric wash across the top 320px and subtle blurred teal/sky ambient glows.
- **Colourful Precision:** Rather than sterile monochrome greys, interactive focus and depth are communicated through a signature "harbour" gradient (teal `#0d9488` to sky `#0ea5e9`), tinted shadows, and semantic status pills.
- **Tactile & Readable:** Generous 20px card radii, 48px tall pill-friendly buttons, and tabular numerals ensure data-heavy fleet tables and telemetry cards remain scannable and calm.

## Colors

The design system operates exclusively in **light mode**, pairing a cool white canvas with deep ink typography and a vibrant teal-to-sky harbour accent.

- **Canvas & Atmospheric Wash:** The base background is cool white (`#f6f8fb`). The top 320px of the viewport features a soft linear wash transitioning from sky (`#e0f2fe`) to mint (`#dcfce7`), accented by subtle, heavily blurred teal and sky ambient glows behind primary header elements.
- **Surfaces & Borders:** Elevated cards and containers use pure white (`#ffffff`) with crisp `1px` borders in `#e2e8f0`. Secondary button borders use `#cbd5e1`.
- **Harbour Gradient (Primary Accent):** A linear gradient from teal (`#0d9488`) to sky (`#0ea5e9`) is reserved for primary action buttons, active navigation menu pills, and selected filter states.
- **Typography Ink:** Headings use deep ink (`#0f172a`), standard body copy uses slate (`#475569`), and captions or small print use muted slate (`#64748b`).
- **Semantic Status Palette:**
  - **Emerald (Success / Active):** `#047857` text/dot on `#d1fae5` background.
  - **Amber (Warning / Pending):** `#b45309` text/dot on `#fef3c7` background.
  - **Rose (Danger / Offline):** `#be123c` text/dot on `#ffe4e6` background. Danger buttons use `#e11d48` text with a `#f43f5e` border.
  - **Indigo (Info / Scheduled):** `#4338ca` text/dot on `#e0e7ff` background.
  - **Neutral Slate (Idle / Archived):** `#334155` text/dot on `#f1f5f9` background.

## Typography

The type system pairs **Manrope** for geometric, expressive headings and KPIs with **Inter** for crisp, highly legible UI copy and dense tabular data.

- **Headings (Manrope):** Page titles are set at `36px` Extra Bold (`800`), scaling down to `28px` on mobile viewports. Section titles use `22px` Bold (`700`), and card titles use `18px` Bold (`700`).
- **Tabular Figures:** All statistical readouts, fleet counts, timestamps, and financial figures must use `font-variant-numeric: tabular-nums` in Manrope or Inter to prevent layout jitter during live updates.
- **Body & Small Print (Inter):** Default body copy is `15px` Regular (`400`) with a `22px` line height for comfortable reading. Small print, table metadata, and helper text use `13px` Regular (`400`).
- **Labels & Chips:** Button labels (`15px`) and status chips (`13px`) use Inter Semibold (`600`).

## Layout & Spacing

The design system uses a **12-column fluid grid** with a `1.5rem` (`24px`) gutter and `2rem` (`32px`) outer canvas margins on desktop. Content stretches fluidly within a `1440px` maximum container width to accommodate wide fleet tables and multi-column telemetry dashboards.

- **Desktop (`>= 1024px`):** 12-column grid with `24px` gutters and `32px` outer margins. Cards typically span 3, 4, 6, or 12 columns.
- **Tablet (`768px – 1023px`):** 8-column grid with `20px` gutters and `24px` outer margins. Multi-column card rows reflow into 2-column pairs.
- **Mobile (`< 768px`):** 4-column grid with `16px` gutters and `16px` outer margins. All cards stack to full width (`4` columns), and horizontal button groups wrap or stack with `12px` vertical gaps.
- **Component Rhythm:** Internal card padding is `24px` (`space-lg`), with `16px` (`space-md`) between stacked form fields or list items and `8px` (`space-sm`) between inline icons and labels.

## Elevation & Depth

Depth is communicated through **tonal contrast and soft, colour-tinted ambient shadows** rather than heavy drop shadows or harsh outlines.

- **Base Canvas:** `#f6f8fb` with the top 320px sky-to-mint atmospheric wash establishes the lowest visual plane.
- **Elevated Cards:** Pure white (`#ffffff`) surfaces sit above the canvas, defined by a crisp `1px` `#e2e8f0` border and a signature soft teal-tinted shadow: `0 16px 36px -16px rgba(13, 148, 136, 0.22)`.
- **Interactive & Floating Elements:** Active harbour-gradient pills and primary buttons lift slightly on hover with an intensified teal/sky glow. Popovers and dropdown menus use a tighter `1px` `#e2e8f0` border paired with a diffused `0 12px 28px -8px rgba(15, 23, 42, 0.12)` shadow.

## Shapes

The shape language is **generously rounded**, softening the technical density of fleet management into an approachable, modern console.

- **Cards & Containers:** `20px` (`1.25rem`) border radius on all primary dashboard cards and modal dialogs.
- **Buttons & Inputs:** `14px` (`0.875rem`) border radius on all `48px`-tall buttons and form inputs, creating a cohesive, tactile silhouette.
- **Pills & Badges:** Full pill rounding (`9999px`) for status chips, active navigation menu pills, and filter tags.
- **Icon Containers:** `40px` (`2.5rem`) circular containers (`50%` radius) with soft-tinted backgrounds housing two-tone Material Symbols Rounded icons.

## Components

### Buttons
All buttons are `48px` tall with `14px` rounded corners, `15px` Inter Semibold text, and `16px`–`20px` horizontal padding. **Buttons are never underlined and never icon-only**—every button must include a clear text label (with an optional leading icon).
- **Primary:** Harbour gradient (`linear-gradient(135deg, #0d9488 0%, #0ea5e9 100%)`) with pure white text and a subtle teal shadow on hover.
- **Secondary:** Pure white (`#ffffff`) background, `1.5px` solid `#cbd5e1` border, and `#0f172a` text.
- **Danger:** Pure white (`#ffffff`) background, `1.5px` solid `#f43f5e` border, and `#e11d48` text.

### Status Chips
Rounded pill badges (`9999px` radius) set in `13px` Inter Semibold with a `6px` leading status dot:
- **Emerald:** `#047857` text/dot on `#d1fae5`
- **Amber:** `#b45309` text/dot on `#fef3c7`
- **Rose:** `#be123c` text/dot on `#ffe4e6`
- **Indigo:** `#4338ca` text/dot on `#e0e7ff`
- **Neutral Slate:** `#334155` text/dot on `#f1f5f9`

### Cards
Pure white (`#ffffff`) containers with `20px` rounded corners, a `1px` `#e2e8f0` border, `24px` internal padding, and the soft colourful shadow `0 16px 36px -16px rgba(13, 148, 136, 0.22)`. Card titles use `18px` Manrope Bold (`#0f172a`).

### Iconography
Use **Material Symbols Rounded** in a two-tone style, centred inside `40px` soft-tinted circular containers (e.g., `#e0f2fe` sky tint or `#d1fae5` mint tint) for card headers, list avatars, and empty states.

### Lists & Tables
Rows are separated by `1px` `#e2e8f0` hairlines with `16px` vertical padding. Hovering a row applies a subtle `#f8fafc` background tint. Numeric columns must align right and use tabular figures.

### Input Fields, Checkboxes & Radio Buttons
- **Inputs:** `48px` height, `14px` rounded corners, `#ffffff` background, `1px` `#cbd5e1` border, and `15px` Inter text. Focus states use a `2px` `#0ea5e9` ring.
- **Checkboxes & Radios:** `20px` size (`6px` radius for checkboxes, `50%` for radios) with `#cbd5e1` borders, filling with `#0d9488` when selected.