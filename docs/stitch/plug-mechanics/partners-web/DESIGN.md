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
  tertiary: '#ffd785'
  on-tertiary: '#402d00'
  tertiary-container: '#f2b719'
  on-tertiary-container: '#654a00'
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
  tertiary-fixed: '#ffdf9f'
  tertiary-fixed-dim: '#f9bd22'
  on-tertiary-fixed: '#261a00'
  on-tertiary-fixed-variant: '#5c4300'
  background: '#0c1322'
  on-background: '#dce2f8'
  surface-variant: '#2e3445'
typography:
  headline-lg:
    fontFamily: Space Grotesk
    fontSize: 24px
    fontWeight: '700'
    lineHeight: 32px
  headline-md:
    fontFamily: Space Grotesk
    fontSize: 18px
    fontWeight: '700'
    lineHeight: 26px
  headline-sm:
    fontFamily: Space Grotesk
    fontSize: 16px
    fontWeight: '600'
    lineHeight: 24px
  metric-lg:
    fontFamily: Space Grotesk
    fontSize: 24px
    fontWeight: '700'
    lineHeight: 32px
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
    fontWeight: '500'
    lineHeight: 20px
  label-md:
    fontFamily: Inter
    fontSize: 12px
    fontWeight: '500'
    lineHeight: 16px
  label-sm:
    fontFamily: Inter
    fontSize: 11px
    fontWeight: '500'
    lineHeight: 14px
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

This design system establishes a futuristic workshop HUD aesthetic tailored for mechanics, service advisors, and tyre technicians operating in fast-paced garage environments. It balances high-tech diagnostic precision with calm, legible clarity, ensuring critical vehicle data, parts availability, and bay timers are scannable at a glance.

The visual language blends **Glassmorphism** and **Minimalism**:
- **Deep Navy Smoked Glass:** Translucent, dark-tinted surfaces layered over a deep void canvas create spatial depth without visual clutter.
- **Electric Light Lines:** Razor-thin cyan borders and subtle inner top highlights evoke precision instrumentation and holographic readouts.
- **Ambient Telemetry:** Glowing amber time rings and clean outline iconography (Material Symbols Rounded) provide immediate status feedback without overwhelming the workspace.

## Colors

The palette is anchored in a dark-mode-first architecture designed to reduce eye strain in dimly lit service bays while maintaining crisp contrast for technical data.

- **Canvas & Surfaces:** The primary canvas uses `#050b1a` accented by a soft cyan top ambient glow (`rgba(34, 211, 238, 0.16)`). Smoked glass surface cards use `rgba(14, 27, 51, 0.9)` with a `1px solid #1d3358` border and a thin inner top highlight (`rgba(103, 232, 249, 0.14)`). Raised interactive surfaces and icon tiles use `#0f1f3d`.
- **Borders & Controls:** Interactive form controls and dividers use `#4a6a9a` for clear, accessible boundaries.
- **Typography:** Primary text is `#eaf2ff` for maximum legibility, paired with `#9fb3d6` for secondary labels and metadata.
- **Brand & Accent:** Electric cyan (`#22d3ee`) drives primary actions and active states, paired with deep ink text (`#04131f`) on filled buttons. Accent violet (`#a78bfa`) highlights secondary telemetry and diagnostic tags.
- **Semantic States:**
  - **Success:** `#4ade80` (completed jobs, in-stock parts)
  - **Warning:** `#fbbf24` (glowing amber time rings, pending approvals)
  - **Danger:** `#ff8a8a` text/icons with `#e5484d` borders (overdue bays, critical alerts)
  - **Info:** `#7dd3fc` (system notices, vehicle specs)

## Typography

Typography pairs the geometric, technical precision of **Space Grotesk** for headings and metrics with the clean, utilitarian legibility of **Inter** for body copy and interface labels.

- **Tabular Figures:** All numeric readouts—including part counts, pricing, bay timers, and license plates—must use `font-variant-numeric: tabular-nums` in **Space Grotesk** to prevent layout jitter and ensure vertical alignment in tables and HUD cards.
- **Hierarchy:** Page titles sit at `24px` bold, while section titles use `18px` bold. Body copy defaults to `15px` for comfortable desktop reading, with `13px` reserved for small print and `12px` medium for chips and form labels.

## Layout & Spacing

The layout is built on an **8px grid** optimized for a **1440px-wide desktop web application**. It employs a **12-column fluid grid** with generous, airy spacing (`24px` gutters and `32px` outer canvas margins) to prevent cognitive overload.

- **No Inner Scrolling:** Cards, tables, and panels must expand naturally to fit their content. Scrolling is restricted to the main viewport, ensuring mechanics never lose track of data inside nested scroll containers.
- **Responsive Adaptation:**
  - **Desktop (1440px+):** Full 12-column grid with `24px` gutters and `32px` margins.
  - **Tablet (768px–1439px):** Collapses to an 8-column fluid grid with `16px` gutters and `24px` margins.
  - **Mobile (<768px):** Stacks into a 4-column single-flow layout with `16px` gutters and `16px` margins.

## Elevation & Depth

Depth is conveyed through **Glassmorphism** and **Low-Contrast Outlines** rather than heavy drop shadows:

- **Smoked Glass Layers:** Primary cards sit on `rgba(14, 27, 51, 0.9)` with a subtle backdrop blur, allowing the deep navy canvas and its top cyan ambient glow (`rgba(34, 211, 238, 0.16)`) to softly bleed through.
- **Light Lines & Highlights:** Every elevated surface is defined by a crisp `1px solid #1d3358` border paired with a thin inner top highlight (`rgba(103, 232, 249, 0.14)`) to simulate overhead workshop lighting catching the edge of a glass HUD panel.
- **Raised Elements:** Interactive tiles, active inputs, and nested containers step up to `#0f1f3d` to establish clear foreground separation.

## Shapes

The shape language is **Rounded** (`0.5rem` / `8px` base), softening the technical HUD aesthetic so it feels approachable and modern:

- **Cards & Containers:** `16px` (`1rem`) border radius.
- **Buttons & Inputs:** `14px` border radius for tactile, clickable targets.
- **Icon Tiles:** `12px` (`0.75rem`) rounded-square containers.
- **Chips & Badges:** Fully rounded pills (`9999px`).

## Components

- **Buttons:** `44px` tall with `14px` rounded corners and `14px` medium label text. Primary buttons use `#22d3ee` fill with `#04131f` ink text. Secondary buttons use `#0f1f3d` fill with a `1px solid #4a6a9a` border and `#eaf2ff` text.
- **Icon Tiles:** `44px × 44px` rounded-square (`12px` radius) containers in `#0f1f3d` with a `1px solid #1d3358` border, housing `24px` **Material Symbols Rounded** outline icons in `#22d3ee`.
- **Cards:** Smoked glass (`rgba(14, 27, 51, 0.9)`), `16px` rounded corners, `24px` internal padding, `1px solid #1d3358` border, and `rgba(103, 232, 249, 0.14)` inner top highlight.
- **Chips:** Fully rounded pills (`9999px`) with `12px` medium text. Used for part statuses, tyre sizes, and bay tags, tinted with semantic colors at low opacity.
- **Input Fields:** `44px` tall, `14px` rounded, `#0f1f3d` background, and `1px solid #4a6a9a` border. Focus states illuminate the border in `#22d3ee`.
- **Lists:** Generous `16px` vertical row padding, separated by `1px solid #1d3358` dividers, with tabular figures for all right-aligned counts and prices.
- **Checkboxes & Radio Buttons:** `20px` targets with `#4a6a9a` borders on `#0f1f3d` fills, snapping to `#22d3ee` when selected.
- **Glowing Amber Time Rings:** Circular progress indicators using `#fbbf24` with a soft ambient glow to track active bay durations and estimated completion times.