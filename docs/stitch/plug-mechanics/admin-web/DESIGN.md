---
name: Control Tower
colors:
  surface: '#faf9ff'
  surface-dim: '#d7d9e6'
  surface-bright: '#faf9ff'
  surface-container-lowest: '#ffffff'
  surface-container-low: '#f1f3ff'
  surface-container: '#ebedfa'
  surface-container-high: '#e5e7f4'
  surface-container-highest: '#e0e2ef'
  on-surface: '#181b24'
  on-surface-variant: '#464555'
  inverse-surface: '#2d303a'
  inverse-on-surface: '#eef0fd'
  outline: '#777586'
  outline-variant: '#c7c4d7'
  surface-tint: '#4b48dc'
  primary: '#1b00b5'
  on-primary: '#ffffff'
  primary-container: '#3730c9'
  on-primary-container: '#b6b5ff'
  inverse-primary: '#c2c1ff'
  secondary: '#725c00'
  on-secondary: '#ffffff'
  secondary-container: '#fdd01c'
  on-secondary-container: '#6f5900'
  tertiary: '#2e2b72'
  on-tertiary: '#ffffff'
  tertiary-container: '#45438a'
  on-tertiary-container: '#b7b5ff'
  error: '#ba1a1a'
  on-error: '#ffffff'
  error-container: '#ffdad6'
  on-error-container: '#93000a'
  primary-fixed: '#e2dfff'
  primary-fixed-dim: '#c2c1ff'
  on-primary-fixed: '#0b006b'
  on-primary-fixed-variant: '#3129c4'
  secondary-fixed: '#ffe080'
  secondary-fixed-dim: '#edc200'
  on-secondary-fixed: '#231b00'
  on-secondary-fixed-variant: '#564500'
  tertiary-fixed: '#e2dfff'
  tertiary-fixed-dim: '#c3c0ff'
  on-tertiary-fixed: '#130d58'
  on-tertiary-fixed-variant: '#403e85'
  background: '#faf9ff'
  on-background: '#181b24'
  surface-variant: '#e0e2ef'
typography:
  metric-lg:
    fontFamily: Barlow
    fontSize: 40px
    fontWeight: '800'
    lineHeight: 44px
    letterSpacing: -0.02em
  metric-lg-mobile:
    fontFamily: Barlow
    fontSize: 32px
    fontWeight: '800'
    lineHeight: 36px
    letterSpacing: -0.02em
  headline-lg:
    fontFamily: Barlow
    fontSize: 28px
    fontWeight: '800'
    lineHeight: 34px
    letterSpacing: -0.01em
  headline-md:
    fontFamily: Barlow
    fontSize: 20px
    fontWeight: '700'
    lineHeight: 26px
  headline-sm:
    fontFamily: Barlow
    fontSize: 18px
    fontWeight: '700'
    lineHeight: 24px
  body-lg:
    fontFamily: Public Sans
    fontSize: 16px
    fontWeight: '400'
    lineHeight: 24px
  body-md:
    fontFamily: Public Sans
    fontSize: 14px
    fontWeight: '400'
    lineHeight: 20px
  body-sm:
    fontFamily: Public Sans
    fontSize: 12px
    fontWeight: '400'
    lineHeight: 16px
  label-lg:
    fontFamily: Public Sans
    fontSize: 14px
    fontWeight: '600'
    lineHeight: 20px
  label-md:
    fontFamily: Public Sans
    fontSize: 12px
    fontWeight: '600'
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

This design system powers a bright, modern city transit control room web application built for 1440px desktop operations in light mode. It is designed for transit dispatchers, network operators, and station administrators who need to monitor live routes, departures, and service exceptions at a glance without visual fatigue.

The aesthetic blends **Corporate / Modern** clarity with **High-Contrast / Bold** transit signage. A crisp, daylight-first canvas (`#eceefb`) and pure white operational cards (`#ffffff`) keep dense tabular data effortless to scan, while deep indigo surfaces (`#1f1b63` to `#322bb0`) and signal yellow (`#ffd21f`) anchor the primary navigation and live route wall board with unmistakable transit authority.

To maintain a friendly, approachable, and distraction-free control room atmosphere, the interface uses flat, friendly, full-color icons seated on soft-tinted 14px rounded tiles. Photographic imagery—especially photos of people—is strictly excluded.

## Colors

The palette pairs a cool, daylight-bright lavender-gray canvas with high-contrast indigo and transit-signal accents.

- **Primary Action (`#3730c9`)**: Used for primary buttons, active controls, and key interactive states, paired with `#ffffff` text. Hover state shifts to `#2f29b0`.
- **Secondary Signal (`#ffd21f`)**: Reserved for high-visibility transit line indicators on the wall board and urgent attention markers, always paired with dark indigo text (`#1a1852`).
- **Deep Indigo Gradient (`#1f1b63` to `#322bb0`)**: Applied exclusively to the left navigation sidebar and the live Wall Board panel, creating a grounded, authoritative frame with `#ffffff` text.
- **Neutrals**:
  - Canvas background: `#eceefb`
  - Card surface: `#ffffff`
  - Quiet boxes & input fills: `#f5f6fe`
  - Quiet divider lines: `#d9dcf3`
  - Button & input borders: `#6d70a0`
  - Primary text: `#17154a`
  - Soft / secondary text: `#4c4d7c`
- **Semantic Status**:
  - Good / On-time: `#0f7040` text/icon on `#dcf5e7` surface
  - Waiting / Caution: `#8a4b00` text/icon on `#fff0d6` surface
  - Problem / Delayed: `#b91c3b` text/icon on `#ffe3e9` surface
  - Information: `#0369a1` text/icon on `#dff1fd` surface

## Typography

The type system pairs **Barlow** for headings and numeric readouts with **Public Sans** for interface copy and labels. Monospace fonts are not used anywhere in the system.

- **Headings & Numbers (`Barlow`)**: Page titles (`28px` Extra Bold), card titles (`20px` Bold), and large KPI readouts (`40px` Extra Bold) use Barlow. All numeric readouts, departure times, route numbers, and metrics must apply `font-variant-numeric: tabular-nums` so columns align cleanly during live updates.
- **Body & Labels (`Public Sans`)**: Standard UI copy (`16px`), table cells and secondary text (`14px`), and pill/chip labels (`14px` Semibold) use Public Sans for high legibility at dense control-room scales.

## Layout & Spacing

The application uses a **Fluid Grid** optimized for a `1440px` desktop viewport. A fixed left sidebar (`240px`–`260px` wide) in the deep indigo gradient anchors primary navigation, while the main control room canvas (`#eceefb`) flows across a 12-column fluid grid with `1.5rem` (`24px`) gutters and `1.5rem` (`24px`) outer margins.

- **Desktop (`>= 1200px`)**: Full 12-column grid with persistent left sidebar. The Wall Board spans 12 columns at the top of the workspace, followed by asymmetric 8/4 or 6/6 splits for Departure Boards, Ticket details, and KPI cards.
- **Tablet (`768px`–`1199px`)**: 8-column fluid grid; the left sidebar collapses into a compact rail or drawer, and multi-column card rows stack to 2-column or full-width layouts.
- **Mobile (`< 768px`)**: 4-column fluid grid with `1rem` (`16px`) margins and gutters; all cards stack vertically.

## Elevation & Depth

Visual hierarchy relies on **Tonal Layers** and **Low-Contrast Outlines** rather than heavy drop shadows, keeping the control room crisp and glare-free.

- **Surface Hierarchy**: The `#eceefb` canvas acts as the base layer. Operational cards (`#ffffff`) sit cleanly above it, separated by `1px solid #d9dcf3` borders where needed, while quiet inset boxes and input fields recede slightly using `#f5f6fe`.
- **High-Priority Anchors**: The left sidebar and Wall Board use the deep indigo gradient (`#1f1b63` to `#322bb0`) to command immediate visual focus without relying on heavy elevation shadows.

## Shapes

The design system uses a **Rounded** shape language (`0.5rem` base, `1rem` `rounded-lg`, `1.5rem` `rounded-xl`) with specific component-level radii tuned for transit hardware and signage:

- **Large Panels & Tickets**: `28px` corner radius (`Wall Board`, `Ticket` cards).
- **Standard Operational Cards**: `20px` corner radius (`Departure Board`).
- **Icon Tiles**: `14px` corner radius for soft-tinted icon containers.
- **Interactive Controls**: `12px` corner radius for buttons and inputs.
- **Status Chips**: Full pill (`9999px`) radius.

## Components

- **Wall Board**: A wide `28px`-rounded panel styled in the deep indigo gradient (`#1f1b63` to `#322bb0`) with white text. Features a thick `8px` horizontal transit line in signal yellow (`#ffd21f`) with circular station nodes (colored status light surrounded by a `4px` white ring).
- **Departure Board**: A white (`#ffffff`) `20px`-rounded card. Column headers use `14px` soft text (`#4c4d7c`). Each departure row is `72px` tall, separated by `1px solid #d9dcf3` divider lines, with `tabular-nums` Barlow timestamps and route numbers.
- **Ticket**: A white (`#ffffff`) `28px`-rounded card featuring a deep indigo top header strip and semicircular side notches along the horizontal divider to evoke a physical transit pass.
- **Chips**: Full pill (`9999px`) containers with `14px` Semibold Public Sans text and a leading small icon, colored using the semantic status pairs (e.g., `#0f7040` on `#dcf5e7`).
- **Buttons**: `44px` tall with `12px` corner radius. Primary buttons are solid `#3730c9` with `#ffffff` text (`#2f29b0` on hover). Secondary buttons are `#ffffff` with a `1.5px solid #6d70a0` border and `#17154a` text.
- **Inputs, Checkboxes & Radio Buttons**: Input fields use `#f5f6fe` fills with `1.5px solid #6d70a0` borders and `12px` radius. Checkboxes and radio buttons use `#3730c9` active fills with crisp white checkmarks/dots.
- **Iconography**: Flat, friendly, full-color icons seated inside soft-tinted `14px`-rounded tiles.