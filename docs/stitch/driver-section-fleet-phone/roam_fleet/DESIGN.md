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
  headline-lg:
    fontFamily: Plus Jakarta Sans
    fontSize: 36px
    fontWeight: '800'
    lineHeight: 42px
    letterSpacing: -0.02em
  headline-lg-mobile:
    fontFamily: Plus Jakarta Sans
    fontSize: 28px
    fontWeight: '800'
    lineHeight: 34px
    letterSpacing: -0.02em
  headline-md:
    fontFamily: Plus Jakarta Sans
    fontSize: 22px
    fontWeight: '700'
    lineHeight: 28px
    letterSpacing: -0.01em
  headline-sm:
    fontFamily: Plus Jakarta Sans
    fontSize: 17px
    fontWeight: '700'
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
  label-md:
    fontFamily: Inter
    fontSize: 13px
    fontWeight: '600'
    lineHeight: 16px
  label-sm:
    fontFamily: Inter
    fontSize: 12px
    fontWeight: '600'
    lineHeight: 16px
  plate-code:
    fontFamily: Plus Jakarta Sans
    fontSize: 13px
    fontWeight: '700'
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
  gutter: 1rem
  margin: 1rem
  space-xs: 0.25rem
  space-sm: 0.5rem
  space-md: 1rem
  space-lg: 1.25rem
  space-xl: 1.5rem
---

## Brand & Style

This design system powers the Roam Fleet mobile web application for Roam Jamaica Ltd, built for fleet operators, dispatchers, and drivers managing vehicles, earnings, and tier performance on the go. It pairs the clarity and precision of modern fintech and SaaS products with the warmth and approachability of consumer travel apps.

The visual style blends **Minimalism** with **Ambient Depth**: crisp white surfaces, generous breathing room, and high-contrast ink typography sit atop a soft, sunlit canvas with subtle atmospheric color washes. Light mode only, the interface evokes confidence, momentum, and effortless control—turning dense operational data into a calm, colorful, consumer-grade experience.

## Colors

The palette is strictly **light mode**, anchored by a cool, soft-white canvas (`#f7f8fc`) and pure white (`#ffffff`) elevated surfaces.

- **Primary & Brand Gradient ("Roam Dusk"):** A signature linear gradient transitioning from electric indigo (`#4f46e5`) to bright sky (`#0ea5e9`). Used for primary actions, active navigation pills, and the brand logo tile.
- **Atmospheric Canvas Wash:** The top `360px` of the viewport features a gentle horizontal wash from periwinkle (`#e0e7ff`) on the left, through sky (`#e0f2fe`), to blush (`#fce7f3`) on the right, fading seamlessly into `#f7f8fc`. Two large, soft blurred radial glows sit behind content: violet (`#8b5cf6` at 10% opacity) at the top right, and cyan (`#22d3ee` at 8% opacity) at the lower left.
- **Typography & Hairlines:** Deep ink (`#0b1026`) for headings and primary values, slate (`#475569`) for body copy, muted slate (`#64748b`) for small print, and `#e9ecf5` for hairline dividers.
- **Surface & Borders:** Pure white (`#ffffff`) cards with `#eef0f6` borders; inner panels use `#f5f6fe`; secondary button borders and car plates use `#d7dbe8`.
- **Status & Financial Semantics:** Emerald (`#059669`) for positive metrics and active states, amber (`#d97706`) for warnings or pending items, rose (`#e11d48`) for alerts or negative deltas, and primary blue (`#4f46e5`) for informational highlights.

## Typography

The type system pairs **Plus Jakarta Sans** for expressive, geometric headings and numerical figures with **Inter** for crisp, legible body copy and micro-labels.

- **Tabular Numerals:** All financial amounts, driver counts, percentages, and metrics must apply `font-variant-numeric: tabular-nums` so columns of numbers align cleanly without jitter.
- **Responsive Scaling:** On standard `390px` mobile viewports, `headline-lg-mobile` (`28px`) should be used for hero metrics where `36px` would wrap awkwardly, reserving `36px` extrabold for primary dashboard totals or wider tablet/desktop breakpoints.

## Layout & Spacing

The layout uses a **fluid single-column grid** optimized for a `390px` mobile web frame, expanding gracefully to multi-column grids on tablet (`768px+`) and desktop (`1024px+`) viewports.

- **Mobile (`< 768px`):** `16px` (`1rem`) outer canvas margins, `16px` to `24px` vertical gaps between stacked cards, and `20px` (`1.25rem`) internal card padding. Bottom content must include sufficient clearance (`88px`+) for the floating bottom navigation bar.
- **Tablet & Desktop (`>= 768px`):** Content centers within a max-width container (`1200px`) using a 12-column fluid grid with `16px` gutters and `24px` outer margins, allowing cards to sit side-by-side in 2- or 3-column arrangements.

## Elevation & Depth

Visual hierarchy relies on **ambient, color-tinted shadows** paired with **low-contrast hairline borders** rather than heavy drop shadows or opaque dark overlays.

- **Primary Cards:** Pure white (`#ffffff`) surfaces are defined by a `1px solid #eef0f6` border and a soft, indigo-tinted ambient shadow (`0 20px 40px -20px rgba(79, 70, 229, 0.25)`), lifting content gently off the `#f7f8fc` canvas.
- **Inner Panels:** Nested data groups use tonal layering (`#f5f6fe`) without shadows to sit flush inside white cards.
- **Interactive Glow:** Primary gradient actions and the active bottom-bar pill cast a focused indigo glow (`0 10px 24px -8px rgba(79, 70, 229, 0.45)`) to signal interactivity.
- **Floating Navigation:** The bottom bar floats `12px` above the viewport bottom edge with a soft ambient shadow to separate it from scrolling content underneath.

## Shapes

The design system uses a **Rounded** shape language that feels friendly, tactile, and modern.

- **Cards & Containers:** `24px` (`1.5rem`) border radius on primary white cards; `16px` (`1rem`) on nested `#f5f6fe` inner panels.
- **Navigation Bar:** `20px` (`1.25rem`) border radius on the floating bottom bar, with full pill (`9999px`) rounding on the active item indicator.
- **Interactive Controls:** `14px` (`0.875rem`) border radius on primary and secondary buttons; `8px` (`0.5rem`) on car plate badges; full pill (`9999px`) rounding on status chips, tier badges, and user avatars.

## Components

- **Top App Bar (Mobile `390px`):** Displays a `40px × 40px` Roam Dusk gradient logo tile housing a white car icon on the left, the centered or left-aligned page title (e.g., `"Drivers"` in `headline-md`), and a circular user avatar (`"MB"`) on the right.
- **Floating Bottom Navigation Bar:** Positioned `12px` above the bottom edge with `20px` rounded corners, pure white `#ffffff` background, and soft ambient shadow. Contains 4 items (`Dashboard`, `Drivers`, `Vehicles`, `More`). The selected item is wrapped in a Roam Dusk gradient pill with white icon and label.
- **Buttons:** `44px` to `52px` tall with `14px` rounded corners and `15px` semibold text.
  - *Primary:* Roam Dusk gradient (`#4f46e5` to `#0ea5e9`), white text, and soft indigo glow.
  - *Secondary:* Pure white `#ffffff` background, `1.5px solid #d7dbe8` border, and deep ink `#0b1026` text.
- **Cards & Inner Panels:** White `#ffffff` cards with `24px` radius, `1px solid #eef0f6` border, `20px` padding, and indigo-tinted ambient shadow. Nested `#f5f6fe` panels use `16px` radius.
- **Status Chips:** Full-pill (`9999px`) badges with `13px` semibold text, `white-space: nowrap`, and a small colored status dot preceding the label (using emerald `#059669`, amber `#d97706`, rose `#e11d48`, or primary blue `#4f46e5`).
- **Tier Chips:** Full-pill badges featuring a tiny medal icon before the tier name:
  - *Platinum:* `#334155` to `#64748b` gradient, white text.
  - *Diamond:* `#22d3ee` to `#3b82f6` gradient, white text.
  - *Gold:* `#fbbf24` to `#f59e0b` gradient, deep ink `#0b1026` text.
  - *Silver:* `#e2e8f0` to `#cbd5e1` gradient, deep ink `#0b1026` text.
  - *Bronze:* `#fdba74` to `#c2410c` gradient, white text.
  - *Tier not set:* `#f1f5f9` background, slate `#475569` text.
- **Car Plates:** A compact, rounded (`8px`) white box with a `1px solid #d7dbe8` border and `13px` bold ink (`#0b1026`) plate number, followed inline by the vehicle make/model in plain slate (`#475569`) text.
- **Inputs, Checkboxes & Radio Buttons:** `44px`–`48px` tall input fields with `14px` radius, `#ffffff` fill, and `1px solid #d7dbe8` border, transitioning to `#4f46e5` on focus. Checkboxes and radios use `#4f46e5` fill when selected.
- **Lists:** Clean vertical rows separated by `1px solid #e9ecf5` hairlines, with `12px`–`16px` vertical padding.