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
  page-heading:
    fontFamily: Plus Jakarta Sans
    fontSize: 28px
    fontWeight: '800'
    lineHeight: 34px
    letterSpacing: -0.02em
  topbar-title:
    fontFamily: Plus Jakarta Sans
    fontSize: 20px
    fontWeight: '800'
    lineHeight: 26px
    letterSpacing: -0.015em
  section-title:
    fontFamily: Plus Jakarta Sans
    fontSize: 20px
    fontWeight: '700'
    lineHeight: 26px
    letterSpacing: -0.01em
  card-title:
    fontFamily: Plus Jakarta Sans
    fontSize: 17px
    fontWeight: '700'
    lineHeight: 22px
    letterSpacing: -0.01em
  metric-lg:
    fontFamily: Plus Jakarta Sans
    fontSize: 28px
    fontWeight: '800'
    lineHeight: 34px
    letterSpacing: -0.02em
  metric-md:
    fontFamily: Plus Jakarta Sans
    fontSize: 20px
    fontWeight: '700'
    lineHeight: 26px
    letterSpacing: -0.01em
  body-md:
    fontFamily: Inter
    fontSize: 15px
    fontWeight: '400'
    lineHeight: 22px
    letterSpacing: 0em
  body-md-semibold:
    fontFamily: Inter
    fontSize: 15px
    fontWeight: '600'
    lineHeight: 22px
    letterSpacing: 0em
  small-print:
    fontFamily: Inter
    fontSize: 13px
    fontWeight: '400'
    lineHeight: 18px
    letterSpacing: 0em
  chip-label:
    fontFamily: Inter
    fontSize: 13px
    fontWeight: '600'
    lineHeight: 16px
    letterSpacing: 0em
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

This design system powers a modern, mobile-first fleet management web application built for dispatchers, fleet managers, and operations leads who need clarity on the move. It balances operational precision with an approachable, optimistic aesthetic—turning dense logistics data into calm, scannable cards.

The visual language blends **Corporate / Modern** structure with **soft ambient minimalism**:
- **Atmospheric Canvas:** A cool, airy `#f7f8fc` backdrop accented by a subtle multi-stop top wash and diffused ambient glows, preventing the clinical flatness of traditional enterprise tools.
- **Crisp Card Hierarchy:** Pure white elevated cards with generous 24px corners, hairline borders, and indigo-tinted shadows create clear separation between data groups.
- **Vibrant Gradient Accents:** An electric indigo-to-sky gradient anchors primary actions, active navigation states, and key metrics, guiding attention without overwhelming the interface.
- **Mobile-First Ergonomics:** Designed around a 390px viewport with 52px touch targets, generous spacing, and a floating bottom navigation bar for effortless one-handed use.

## Colors

The design system operates exclusively in **light mode**, pairing a cool-neutral surface hierarchy with an electric indigo-to-sky primary gradient and semantic status tones.

### Canvas & Surfaces
- **Base Canvas:** `#f7f8fc`
- **Top Atmospheric Wash (top 300px):** Linear gradient from periwinkle `#e0e7ff` (left) through sky `#e0f2fe` (center) to blush `#fce7f3` (right), fading smoothly into `#f7f8fc`.
- **Ambient Glows:** Soft blurred radial glows using violet `#8b5cf6` at 10% opacity (top right) and cyan `#22d3ee` at 8% opacity (lower left).
- **Card Surface:** Pure white `#ffffff` with `#eef0f6` 1px borders.
- **Inner Panel Surface:** `#f5f6fe` for nested summaries, metric callouts, and grouped list rows inside cards.

### Primary & Accent
- **Roam Dusk Gradient:** Linear gradient from electric indigo `#4f46e5` to bright sky `#0ea5e9`. Applied to primary 52px action buttons, selected tabs/pills, and key numerical highlights.

### Text & Hairlines
- **Headings:** `#0b1026`
- **Body Copy:** `#475569`
- **Small Print / Captions:** `#64748b`
- **Hairline Borders:** `#e9ecf5`
- **Input / Control Borders:** `#d7dbe8`

### Semantic Status Colors
- **Success / Active (Emerald):** `#059669` (Chip: `#047857` text on `#d1fae5` background)
- **Warning / Attention (Amber):** `#d97706` (Chip: `#b45309` text on `#fef3c7` background)
- **Critical / Alert (Rose):** `#e11d48` (Chip: `#be123c` text on `#ffe4e6` background)
- **Neutral / Idle (Slate):** `#334155` text on `#f1f5f9` background

## Typography

The design system pairs **Plus Jakarta Sans** for headings and all numerical data with **Inter** for body copy and UI labels. Monospace fonts are strictly excluded.

### Font Pairing & Numerical Discipline
- **Plus Jakarta Sans:** Used for all headings (`page-heading`, `topbar-title`, `section-title`, `card-title`) and every numerical value, metric, currency amount, or counter (`metric-lg`, `metric-md`). Always apply `font-variant-numeric: tabular-nums` to numbers and amounts so columns and live-updating counters align cleanly.
- **Inter:** Used for `body-md` (15px), `small-print` (13px), form inputs, and `chip-label` (13px semibold).

### Hierarchy & Readability
- **Page Heading (28px Extra Bold):** Anchors the top of primary views.
- **Top Bar Title (20px Extra Bold):** Compact, high-contrast header title.
- **Section Title (20px Bold) & Card Title (17px Bold):** Establish clear scanning landmarks within the 390px mobile viewport.

## Layout & Spacing

The design system uses a **390px mobile-first fluid grid** that adapts gracefully to larger viewports while preserving comfortable touch targets and card proportions.

### Grid & Rhythm
- **Mobile (390px default):** Single-column fluid layout with `1rem` (16px) outer margins and `1rem` (16px) vertical/horizontal gutters between cards.
- **Tablet (768px+):** Expands to a 2-column fluid grid with `1.5rem` (24px) margins and `1rem` (16px) gutters, allowing summary cards to sit side-by-side.
- **Desktop (1024px+):** Centers content within a max-width container (`1200px`) using a 12-column fluid grid with `1rem` (16px) gutters.

### Component Spacing Rules
- **Card Padding:** `space-lg` (`1.25rem` / 20px) internal padding on all primary white cards.
- **Card Internal Gap:** `space-md` (`1rem` / 16px) between stacked elements inside a card.
- **Bottom Navigation Clearance:** Main scrollable content includes sufficient bottom padding (`5.5rem` / 88px) so content never sits obscured behind the floating bottom bar (`12px` above the viewport bottom).

## Elevation & Depth

Depth is achieved through a combination of **ambient tinted shadows**, **hairline borders**, and **tonal surface layering**.

- **Primary Cards:** Pure white (`#ffffff`) surfaces float above the `#f7f8fc` canvas using a soft, indigo-tinted ambient shadow (`0 20px 40px -20px rgba(79, 70, 229, 0.25)`) paired with a crisp `1px solid #eef0f6` border.
- **Inner Panels:** Nested containers inside cards use a tonal shift (`#f5f6fe`) with zero shadow, keeping visual weight light and preventing shadow stacking.
- **Floating Bottom Bar:** Elevated above scrolling content with a soft ambient shadow and crisp white surface, anchored `12px` above the bottom edge.

## Shapes

The design system uses a **generous, friendly roundedness** language that softens dense fleet data and reinforces touch-friendly mobile ergonomics.

- **Primary Cards:** `24px` (`1.5rem`) border radius.
- **Floating Bottom Bar:** `20px` (`1.25rem`) border radius.
- **Inner Panels:** `16px` (`1rem`) border radius.
- **Buttons & Inputs (52px height):** `14px` (`0.875rem`) border radius.
- **Status Chips & Pills:** Fully rounded (`9999px`) pill geometry.

## Components

All interactive components use **Material Symbols Rounded** (outline style, `20px–24px`) for iconography and maintain a minimum `52px` height for primary touch targets.

### Buttons
- **Primary Button:** `52px` height, `14px` border radius, Roam dusk gradient background (`#4f46e5` to `#0ea5e9`), `#ffffff` semibold label, and subtle indigo shadow.
- **Secondary / Outline Button:** `52px` height, `14px` border radius, `#ffffff` background, `1.5px solid #d7dbe8` border, and `#0b1026` semibold label.

### Input Fields
- **Text & Select Inputs:** `52px` height, `14px` border radius, `#ffffff` background, `1.5px solid #d7dbe8` border, `15px` Inter text (`#0b1026`), and `#64748b` placeholder text. Focus state transitions the border to `#4f46e5`.

### Status Chips
- Fully rounded (`9999px`) pills with `13px` Inter semibold text, pairing a leading status dot or `16px` Material Symbols Rounded icon with a concise single-word label:
  - **Active / On Track:** `#047857` on `#d1fae5`
  - **Warning / Delayed:** `#b45309` on `#fef3c7`
  - **Critical / Offline:** `#be123c` on `#ffe4e6`
  - **Idle / Neutral:** `#334155` on `#f1f5f9`

### Cards & Lists
- **Fleet Cards:** `#ffffff` background, `24px` radius, `1px solid #eef0f6` border, `20px` padding, `16px` internal gap, and `0 20px 40px -20px rgba(79, 70, 229, 0.25)` shadow.
- **Inner Panels & List Rows:** `#f5f6fe` background with `16px` corners for grouped metrics or driver/vehicle rows, separated by `#e9ecf5` hairlines when stacked.

### Checkboxes & Radio Buttons
- `20px` touch-friendly controls with `1.5px solid #d7dbe8` borders; selected states fill with `#4f46e5` and crisp white checkmarks.

### Floating Bottom Navigation Bar
- White (`#ffffff`) floating dock positioned `12px` above the bottom edge with `20px` rounded corners and ambient shadow.
- Houses 4 items: **Dashboard**, **Drivers**, **Vehicles**, and **More**, using `24px` Material Symbols Rounded outline icons. The active item is highlighted with the `#4f46e5`–`#0ea5e9` Roam dusk gradient.