---
name: Holo Parts Vault
colors:
  surface: '#0c1322'
  surface-dim: '#0c1322'
  surface-bright: '#32394a'
  surface-container-lowest: '#070e1d'
  surface-container-low: '#151b2b'
  surface-container: '#191f2f'
  surface-container-high: '#232a3a'
  surface-container-highest: '#2e3445'
  on-surface: '#dce2f8'
  on-surface-variant: '#bbc9cd'
  inverse-surface: '#dce2f8'
  inverse-on-surface: '#2a3041'
  outline: '#859397'
  outline-variant: '#3c494c'
  surface-tint: '#2fd9f4'
  primary: '#8aebff'
  on-primary: '#00363e'
  primary-container: '#22d3ee'
  on-primary-container: '#005763'
  inverse-primary: '#006877'
  secondary: '#cebdff'
  on-secondary: '#381385'
  secondary-container: '#4f319c'
  on-secondary-container: '#bea8ff'
  tertiary: '#ffd6a3'
  on-tertiary: '#462b00'
  tertiary-container: '#ffb13b'
  on-tertiary-container: '#6e4600'
  error: '#ffb4ab'
  on-error: '#690005'
  error-container: '#93000a'
  on-error-container: '#ffdad6'
  primary-fixed: '#a2eeff'
  primary-fixed-dim: '#2fd9f4'
  on-primary-fixed: '#001f25'
  on-primary-fixed-variant: '#004e5a'
  secondary-fixed: '#e8ddff'
  secondary-fixed-dim: '#cebdff'
  on-secondary-fixed: '#21005e'
  on-secondary-fixed-variant: '#4f319c'
  tertiary-fixed: '#ffddb5'
  tertiary-fixed-dim: '#ffb957'
  on-tertiary-fixed: '#2a1800'
  on-tertiary-fixed-variant: '#643f00'
  background: '#0c1322'
  on-background: '#dce2f8'
  surface-variant: '#2e3445'
typography:
  headline-lg:
    fontFamily: Space Grotesk
    fontSize: 24px
    fontWeight: '700'
    lineHeight: 32px
    letterSpacing: -0.02em
  headline-md:
    fontFamily: Space Grotesk
    fontSize: 18px
    fontWeight: '700'
    lineHeight: 24px
    letterSpacing: -0.01em
  headline-sm:
    fontFamily: Space Grotesk
    fontSize: 16px
    fontWeight: '600'
    lineHeight: 22px
  data-lg:
    fontFamily: Space Grotesk
    fontSize: 20px
    fontWeight: '700'
    lineHeight: 26px
  data-md:
    fontFamily: Space Grotesk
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
  label-md:
    fontFamily: Inter
    fontSize: 12px
    fontWeight: '500'
    lineHeight: 16px
    letterSpacing: 0.02em
  label-sm:
    fontFamily: Inter
    fontSize: 11px
    fontWeight: '500'
    lineHeight: 14px
    letterSpacing: 0.03em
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

This design system establishes a futuristic workshop heads-up display (HUD) aesthetic tailored for mechanics, tyre technicians, and service bay operators working on 390px mobile devices. The interface evokes precision, speed, and technical clarity—turning complex parts lookup, job tracking, and service bay management into an effortless, high-contrast experience suited for dimly lit garages and bright service bays alike.

The visual language blends **Glassmorphism** with **High-Contrast / Bold** HUD elements: deep space-navy canvases, smoked-glass translucent cards with crisp inner top highlights, and electric cyan and violet accents that guide the eye to active states, urgent jobs, and critical part numbers.

## Colors

The palette is anchored in a dark mode canvas (`#050b1a`) accented by a soft radial cyan glow at the top of the viewport (`rgba(34, 211, 238, 0.16)` fading to transparent).

- **Surfaces & Depth**: Smoked glass cards use `rgba(14, 27, 51, 0.9)` with a `1px` `#1d3358` border and a thin inner top highlight (`rgba(103, 232, 249, 0.14)`). Raised interactive surfaces—such as inputs, chips, and icon tiles—use `#0f1f3d` paired with a `#4a6a9a` control border.
- **Text Hierarchy**: Primary text is crisp `#eaf2ff` for maximum legibility, while secondary and supporting metadata use soft `#9fb3d6`.
- **Accents**: Electric cyan (`#22d3ee`) serves as the primary action and active-state color, paired with deep ink text (`#04131f`) on solid fills. Violet (`#a78bfa`) acts as the secondary accent for highlights and complementary status indicators.
- **Semantic Roles**:
  - Success: `#4ade80`
  - Warning / Urgent: `#fbbf24`
  - Danger: `#ff8a8a` (with `#e5484d` border)
  - Info: `#7dd3fc`

## Typography

The typographic pairing contrasts geometric technical headings with clean, highly legible UI copy:

- **Headings & Data (`Space Grotesk`)**: Page titles (`24px` bold) and section titles (`18px` bold) establish a sharp, futuristic HUD voice. Enable `font-variant-numeric: tabular-nums` on all counts, prices, bay numbers, and part numbers (`data-lg`, `data-md`) so columns align cleanly during rapid scanning.
- **Body & Labels (`Inter`)**: Standard body copy sits at `15px`, small print and metadata at `13px`, and compact UI labels, chip text, and navigation captions at `12px` medium.
- **Iconography**: Use **Material Symbols Rounded** (outline style, `24px` optical size) for service categories, stage indicators, and navigation icons.

## Layout & Spacing

Designed primarily for a **390px mobile viewport**, the layout uses a **fluid grid** with `16px` (`1rem`) outer margins and `12px` (`0.75rem`) gutters between multi-column cards or quick-action tiles.

- **Vertical Rhythm**: Sections are separated by `20px` (`space-lg`) to `24px` (`space-xl`), while internal card padding is standardized at `16px` (`space-md`). Compact element gaps within lists, chips, and icon-label pairs use `8px` (`space-sm`) or `4px` (`space-xs`).
- **Safe Areas**: Account for persistent top and bottom glass navigation bars by applying appropriate top/bottom scroll padding so the first and last cards clear the HUD chrome cleanly.

## Elevation & Depth

Depth is achieved through **Glassmorphism** combined with **low-contrast outlines** and subtle **luminance cues** rather than heavy drop shadows:

- **Smoked Glass Surfaces**: Cards sit above the `#050b1a` canvas using `rgba(14, 27, 51, 0.9)` with backdrop blur, a `1px` `#1d3358` perimeter border, and a `1px` inner top highlight (`rgba(103, 232, 249, 0.14)`) to simulate an illuminated glass edge.
- **Raised Controls**: Inputs, chips, and icon tiles step up in lightness to `#0f1f3d` with `#4a6a9a` borders, clearly separating interactive controls from passive card backgrounds.
- **Active & Urgent Glows**: Selected or urgent cards replace the standard border with a glowing amber (`#fbbf24`) or electric cyan (`#22d3ee`) edge and a soft outer/inner ambient glow.

## Shapes

The shape language balances technical precision with thumb-friendly ergonomics using a **Rounded** profile:

- **Cards & Containers**: `16px` (`1rem`) border radius on smoked glass cards.
- **Buttons & Inputs**: `14px` (`0.875rem`) border radius on primary/secondary buttons and form fields.
- **Chips & Badges**: `8px` (`0.5rem`) to pill-shaped (`9999px`) for compact status tags and business chips.
- **Icon Buttons & Avatars**: Fully circular (`9999px`) for `48px` icon buttons and user avatars.

## Components

- **Smoked Glass Cards**: `16px` rounded corners, `16px` internal padding, `rgba(14, 27, 51, 0.9)` fill, `1px` `#1d3358` border, and `rgba(103, 232, 249, 0.14)` inner top highlight. Urgent or selected states apply a glowing `#fbbf24` (amber) or `#22d3ee` (cyan) border.
- **Buttons**:
  - *Primary*: `52px` height, `14px` radius, solid `#22d3ee` fill with `#04131f` bold text.
  - *Secondary*: `52px` height, `14px` radius, `#0f1f3d` fill, `#eaf2ff` text, and `1.5px` `#4a6a9a` border.
  - *Icon Buttons*: `48px` × `48px` circular buttons using the `#0f1f3d` raised fill and `#4a6a9a` border.
- **Chips & Icon Tiles**: `#0f1f3d` fill with `#4a6a9a` border, `12px` medium `Inter` labels, and `24px` Material Symbols Rounded outline icons.
- **Inputs**: `#0f1f3d` fill, `14px` radius, `1.5px` `#4a6a9a` border (shifting to `#22d3ee` on focus), `#eaf2ff` input text, and `#9fb3d6` placeholder text.
- **Checkboxes & Radio Buttons**: `20px` controls with `#4a6a9a` borders in idle state, filling with `#22d3ee` and `#04131f` checkmarks/dots when selected.
- **Lists**: Stacked rows inside smoked glass cards separated by `1px` `rgba(29, 51, 88, 0.6)` dividers, with `Space Grotesk` tabular figures aligned to the trailing edge for part counts and pricing.
- **Top Bar**: Edge-to-edge solid dark glass header containing the business chip or `24px` page title, a `48px` search/filter icon button, and a circular `"NR"` avatar.
- **Bottom Navigation Bar**: Edge-to-edge solid dark glass bar with 4 items (**Home**, **Jobs**, **Services**, **More**). Each item pairs a `24px` Material Symbols Rounded line icon with a `12px` label; the active item is tinted `#22d3ee` with a short horizontal cyan indicator line positioned above the icon.