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
  tertiary: '#00524b'
  on-tertiary: '#ffffff'
  tertiary-container: '#006c63'
  on-tertiary-container: '#81eddf'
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
  tertiary-fixed: '#89f5e7'
  tertiary-fixed-dim: '#6bd8cb'
  on-tertiary-fixed: '#00201d'
  on-tertiary-fixed-variant: '#005049'
  background: '#fbf8ff'
  on-background: '#151a31'
  surface-variant: '#dde1ff'
typography:
  headline-xl:
    fontFamily: Plus Jakarta Sans
    fontSize: 36px
    fontWeight: '700'
    lineHeight: 44px
    letterSpacing: -0.02em
  headline-xl-mobile:
    fontFamily: Plus Jakarta Sans
    fontSize: 28px
    fontWeight: '700'
    lineHeight: 34px
    letterSpacing: -0.02em
  headline-lg:
    fontFamily: Plus Jakarta Sans
    fontSize: 28px
    fontWeight: '700'
    lineHeight: 36px
    letterSpacing: -0.015em
  headline-md:
    fontFamily: Plus Jakarta Sans
    fontSize: 22px
    fontWeight: '600'
    lineHeight: 28px
    letterSpacing: -0.01em
  headline-sm:
    fontFamily: Plus Jakarta Sans
    fontSize: 18px
    fontWeight: '600'
    lineHeight: 24px
  metric-lg:
    fontFamily: Plus Jakarta Sans
    fontSize: 32px
    fontWeight: '700'
    lineHeight: 38px
    letterSpacing: -0.02em
  metric-md:
    fontFamily: Plus Jakarta Sans
    fontSize: 20px
    fontWeight: '600'
    lineHeight: 26px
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
    fontSize: 15px
    fontWeight: '600'
    lineHeight: 20px
  label-md:
    fontFamily: Inter
    fontSize: 13px
    fontWeight: '500'
    lineHeight: 18px
  label-sm:
    fontFamily: Inter
    fontSize: 11px
    fontWeight: '600'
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
  gutter: 1.5rem
  margin: 1.5rem
  space-xs: 0.25rem
  space-sm: 0.5rem
  space-md: 1rem
  space-lg: 1.5rem
  space-xl: 2rem
---

## Brand & Style

Roam Fleet is a bright, colourful, and premium Jamaican vehicle-fleet management web application. It is designed for fleet operators, dispatchers, and business owners who need immediate clarity over vehicles, drivers, expenses, and financial performance without sacrificing warmth or visual polish.

This design system blends **Corporate / Modern** precision with **Tactile** warmth and **Minimalist** breathing room, taking cues from Airbnb, Stripe, and Revolut. The interface should feel optimistic, effortless, and trustworthy—turning complex operational data into crisp, scannable cards and vibrant, approachable controls.

## Colors

The palette pairs a cool, airy canvas with saturated, high-energy accents and crisp dark ink for legibility.

- **Canvas & Atmospheric Wash**: The base canvas is `#f7f8fc`. Across the top of the viewport, a soft atmospheric wash transitions from periwinkle (`#e0e7ff`) through sky (`#e0f2fe`) to blush (`#fce7f3`), fading smoothly into `#f7f8fc`.
- **Surfaces**: Primary cards use pure white (`#ffffff`) with a subtle `#eef0f6` border. Nested inner panels use light lavender (`#f5f6fe`).
- **Primary Gradient ("Roam dusk")**: A linear gradient from electric indigo (`#4f46e5`) to bright sky (`#0ea5e9`), reserved for primary call-to-action buttons, selected tabs, and key brand highlights.
- **Typography & Borders**:
  - Headings & primary ink: `#0b1026`
  - Body text: `#475569`
  - Small print & muted labels: `#64748b`
  - Hairlines & dividers: `#e9ecf5`
  - Secondary button border: `#d7dbe8`
- **Package Lid Gradients**:
  - **Starter**: `#0ea5e9` to `#22d3ee` (sky to cyan)
  - **Standard**: `#0d9488` to `#0ea5e9` (teal to sky)
  - **Complete**: `#4f46e5` to `#8b5cf6` (indigo to violet)
  - **Custom**: `#1e3a8a` to `#0369a1` (navy to blue)
- **Tool Tile Tints & Icon Accents**:
  - Base: slate icon on `#f1f5f9`
  - Fuel: `#ea580c` on `#ffedd5`
  - Tolls: `#0284c7` on `#e0f2fe`
  - Driver pay: `#059669` on `#d1fae5`
  - Expenses: `#e11d48` on `#ffe4e6`
  - Maintenance: `#d97706` on `#fef3c7`
  - Inventory: `#92400e` on `#fdf0e0`
  - Bank & Cards: `#4f46e5` on `#e0e7ff`
  - Statements: `#7c3aed` on `#ede9fe`
  - Emailed reports: `#0891b2` on `#cffafe`

## Typography

The type system pairs **Plus Jakarta Sans** for headings and numerical data with **Inter** for UI copy and small print.

- **Headings & Numbers**: Plus Jakarta Sans is used for all page titles, card headers, package names, and every numerical figure (currency, counts, percentages, and metrics). All numbers must use `font-variant-numeric: tabular-nums` so columns and figures align cleanly.
- **Body & Small Print**: Inter is used at `15px` for standard body copy and `13px` for small print, captions, and secondary metadata.
- **Hierarchy**: Headings use `#0b1026`, body text uses `#475569`, and small print uses `#64748b`.

## Layout & Spacing

The application is built for a `1440px` desktop viewport with a **fixed-width 1200px centered content container** and no left-hand sidebar.

- **Grid System**: A 12-column grid within the `1200px` container, using `24px` (`1.5rem`) gutters and `24px` outer margins on smaller viewports.
- **Responsive Adaptation**:
  - **Desktop (`>= 1248px`)**: `1200px` centered container, multi-column card grids (2, 3, or 4 columns), and full horizontal top navigation.
  - **Tablet (`768px - 1247px`)**: Fluid container with `24px` side margins; 4-column grids reflow to 2 columns.
  - **Mobile (`< 768px`)**: Single-column stack with `16px` (`1rem`) gutters and margins; top navigation condenses into a compact menu trigger.
- **Spacing Rhythm**: Use `space-sm` (`8px`) for tight inline icon-to-text gaps, `space-md` (`16px`) for inner panel padding and form field gaps, `space-lg` (`24px`) for card padding and grid gutters, and `space-xl` (`32px`) for vertical separation between major page sections.

## Elevation & Depth

Depth is achieved through a combination of **ambient tinted shadows**, **low-contrast borders**, and **tonal layering**:

- **Primary Cards**: Elevated off the `#f7f8fc` canvas using pure white (`#ffffff`), a crisp `1px solid #eef0f6` border, and a soft, colourful ambient shadow: `0 20px 40px -20px rgba(79, 70, 229, 0.25)`.
- **Nested Panels**: Inner containers sit flat inside cards using a light lavender tonal shift (`#f5f6fe`) without shadows.
- **Top Navigation Bar**: Anchored to the top of the viewport with a solid `#ffffff` surface and a `1px solid #e9ecf5` hairline bottom border.

## Shapes

The shape language is generously rounded and friendly, reinforcing the approachable, modern character of the product:

- **Cards**: `24px` border radius.
- **Inner Panels**: `16px` border radius.
- **Buttons & Inputs**: `14px` border radius.
- **Tool Tiles**: `12px`–`14px` rounded squares.
- **Avatars, Notification Bell & Pills**: Full circular (`9999px`) radius.

## Components

- **Top Navigation Bar**: Plain white (`#ffffff`), `56px` tall, with a `1px solid #e9ecf5` bottom hairline. Left side holds the Roam Fleet mark and wordmark. Center/left-aligned quiet menu items: *Dashboard*, *Fleet Operations*, *Driver Operations*, *Money*, *Vehicle Operations*, *Analytics*, *Reports*, *Business Finance*. Right side holds a `44px` circular notification bell button and a `40px` gradient avatar displaying `"MB"`. No left side menu.
- **Buttons**: `48px` tall with `14px` rounded corners and `15px` semibold text.
  - **Primary**: Roam dusk gradient (`#4f46e5` to `#0ea5e9`) with `#ffffff` text.
  - **Secondary**: `#ffffff` background, `1.5px solid #d7dbe8` border, `#0b1026` ink text.
- **Cards & Inner Panels**: Outer cards are `#ffffff` with `24px` corners, `1px solid #eef0f6` border, and `0 20px 40px -20px rgba(79, 70, 229, 0.25)` shadow. Nested inner panels use `#f5f6fe` with `16px` corners.
- **Package Lids**: `72px` tall header caps on package cards, featuring the package name centered in `#ffffff` and a small white handle bar above the title. Uses the designated package gradient (Starter, Standard, Complete, or Custom).
- **Tool Tiles**: Rounded square containers filled with their soft category tint, housing a rounded two-tone Material Symbols icon in the matching accent colour.
- **Tabs & Chips**: Selected tabs use the Roam dusk gradient with `#ffffff` text; unselected tabs and filter chips use `#f5f6fe` or `#ffffff` with `#475569` text and `#e9ecf5` borders.
- **Input Fields, Checkboxes & Radio Buttons**: Inputs are `48px` tall, `14px` rounded, `#ffffff` background with `1px solid #d7dbe8` border and `#0b1026` text. Checkboxes and radio buttons use `#4f46e5` for active states.
- **Lists**: Clean rows separated by `1px solid #e9ecf5` hairlines, with tabular-aligned Plus Jakarta Sans figures on the right.