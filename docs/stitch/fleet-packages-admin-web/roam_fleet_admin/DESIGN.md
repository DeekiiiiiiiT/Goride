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
  metric-lg:
    fontFamily: Manrope
    fontSize: 32px
    fontWeight: '700'
    lineHeight: 40px
    letterSpacing: -0.02em
  metric-md:
    fontFamily: Manrope
    fontSize: 20px
    fontWeight: '600'
    lineHeight: 28px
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
  margin: 2rem
  space-xs: 0.25rem
  space-sm: 0.5rem
  space-md: 1rem
  space-lg: 1.5rem
  space-xl: 2rem
---

## Brand & Style

This design system powers a bright, modern, premium desktop SaaS console for fleet package administration. Built for operations managers, fleet administrators, and commercial leads, it balances high-density configuration clarity with an inviting, colourful aesthetic. The emotional response is calm confidence, precision, and warmth—removing the sterile coldness of traditional enterprise software while maintaining the crispness of modern developer and financial tools.

The design style blends **Corporate / Modern** structure with **Ambient / Tactile** warmth:
- **Atmospheric Canvas:** A cool white (`#f6f8fb`) base layered with a soft sky-to-mint top wash and subtle, large-radius blurred colour glows.
- **Crisp Surfaces:** Pure white cards with generous rounded corners, hairline borders, and soft teal-tinted ambient shadows.
- **Vibrant Accents:** A signature "harbour" teal-to-sky gradient for primary actions, paired with distinct package-tier gradients and semantic status pills.
- **Iconic Clarity:** Strictly no photography of people; visual communication relies on two-tone Material Symbols Rounded icons and rounded-square tool tiles.

## Colors

The palette is anchored in a cool-white light mode (`#f6f8fb`) that keeps data tables, package matrices, and configuration forms effortless to scan.

- **Primary & Secondary ("Harbour" Gradient):** Teal (`#0d9488`) transitioning to Sky (`#0ea5e9`) forms the signature harbour gradient. Use this for primary CTA buttons, selected navigation tabs, active toggle switches, and the Standard package tier.
- **Atmospheric Canvas:** The `#f6f8fb` canvas features a soft top wash from Sky (`#e0f2fe`) to Mint (`#dcfce7`), accented by two large blurred ambient glows: Teal (`#14b8a6` at 10% opacity) in the top-right and Sky (`#38bdf8` at 8% opacity) in the bottom-left.
- **Ink & Neutrals:** Deep slate (`#0f172a`) for headings and primary numbers; medium slate (`#475569`) for body copy; muted slate (`#64748b`) for small print and metadata; and crisp hairline slate (`#e2e8f0`) for card borders and dividers.
- **Semantic Status Pills:**
  - *Live / On:* Emerald (`#047857`) text/icon on `#d1fae5` background.
  - *Waiting:* Amber (`#b45309`) text/icon on `#fef3c7` background.
  - *Draft / Staff only:* Slate (`#334155`) text/icon on `#f1f5f9` background.
- **Package Tier Gradients:**
  - *Starter:* Sky (`#0ea5e9`) to Cyan (`#22d3ee`)
  - *Standard:* Teal (`#0d9488`) to Sky (`#0ea5e9`)
  - *Complete:* Indigo (`#4f46e5`) to Violet (`#8b5cf6`)
  - *Everything:* Slate (`#334155`) to `#64748b`
  - *Rental Starter:* Fuchsia (`#c026d3`) to Rose (`#fb7185`)

## Typography

The typographic pairing contrasts geometric warmth with utilitarian legibility:
- **Manrope** is used for all headings (`#0f172a`) and numerical metrics. Always apply `font-variant-numeric: tabular-nums lining-nums` to Manrope numbers so pricing, fleet counts, and package limits align cleanly across columns.
- **Inter** is used for all interface copy, form labels, and metadata. Standard body copy is set at `15px` (`#475569`), while small print, helper text, and secondary metadata are set at `13px` (`#64748b`).
- **Labels & Controls:** Input labels use `14px` semibold Inter; status chips and compact badges use `13px` semibold Inter.

## Layout & Spacing

This design system uses a **12-column fluid grid** optimized for a `1440px` wide desktop console, with `24px` (`1.5rem`) gutters and `32px` (`2rem`) outer canvas margins.

- **Desktop (1440px+):** Full 12-column layout with persistent left navigation or top console bar, allowing 3-column or 4-column package card grids (`4` or `3` columns per card) and spacious split-pane configuration drawers.
- **Tablet (768px – 1439px):** Reflows to an 8-column grid with `24px` margins; 4-column package grids stack into 2x2 grids.
- **Mobile (<768px):** Collapses to a 4-column grid with `16px` margins and `16px` gutters; multi-column package cards and form rows stack vertically.
- **Component Rhythm:** Use `space-lg` (`24px`) for internal card padding, `space-md` (`16px`) for gaps between form fields or list items, and `space-sm` (`8px`) for icon-to-label spacing.

## Elevation & Depth

Depth is achieved through **pure white surface contrast, hairline borders, and soft colourful ambient shadows** rather than heavy drop shadows:

- **Base Canvas:** Cool white (`#f6f8fb`) with the top sky-to-mint wash and blurred ambient glows.
- **Cards & Containers:** Pure white (`#ffffff`) with a crisp `1px solid #e2e8f0` border and a soft, teal-tinted ambient shadow (`0 16px 36px -16px rgba(13, 148, 136, 0.22)`).
- **Interactive Hover:** Cards and interactive tiles lift subtly by increasing shadow spread slightly while maintaining the `1px` border.
- **Modals & Popovers:** Pure white with a slightly tighter, deeper neutral-teal shadow and a subtle backdrop dim to keep focus on package editing flows.

## Shapes

The shape language is **generously rounded and approachable**, balancing precision with friendliness:

- **Cards & Containers:** `20px` to `24px` border radius (`rounded-xl` / `1.5rem`).
- **Buttons & Inputs:** `14px` border radius (`0.875rem`), paired with a `48px` height for comfortable click targets.
- **Tool Tiles:** Rounded-square icon containers (`12px`–`14px` radius) housing two-tone Material Symbols Rounded icons.
- **Chips & Switches:** Full pill (`9999px` radius) for status chips and toggle switches.

## Components

All components strictly avoid photography of people, relying instead on **Material Symbols Rounded (two-tone)** icons and rounded-square tool tiles.

- **Buttons:** `48px` tall with `14px` rounded corners.
  - *Primary:* Harbour gradient (`#0d9488` to `#0ea5e9`), white text (`#ffffff`), `15px` semibold.
  - *Secondary:* Pure white (`#ffffff`), `1.5px solid #cbd5e1` border, ink text (`#0f172a`).
- **Inputs & Switches:**
  - *Text Inputs & Selects:* `48px` tall, `14px` rounded, `1px solid #e2e8f0` border, with the label positioned above in `14px` semibold Inter (`#0f172a`).
  - *Switches:* `52px` wide pill track; active state uses the harbour gradient (`#0d9488` to `#0ea5e9`).
- **Chips (Status Pills):** Full pill (`9999px` radius), `13px` semibold Inter, combining a leading two-tone icon and a concise word:
  - *Live / On:* `#047857` on `#d1fae5`
  - *Waiting:* `#b45309` on `#fef3c7`
  - *Draft / Staff only:* `#334155` on `#f1f5f9`
- **Cards & Package Tiles:** Pure white, `20px`–`24px` rounded, `1px solid #e2e8f0` border, and `0 16px 36px -16px rgba(13,148,136,0.22)` shadow. Package headers or accent bars use their respective tier gradients (Starter, Standard, Complete, Everything, Rental Starter).
- **Lists & Tables:** Clean horizontal rows separated by `1px solid #e2e8f0` hairlines, with `Manrope` `tabular-nums` for all pricing and fleet quantities.