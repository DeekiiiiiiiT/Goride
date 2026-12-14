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
    lineHeight: 44px
    letterSpacing: -0.025em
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
    letterSpacing: -0.015em
  headline-sm:
    fontFamily: Plus Jakarta Sans
    fontSize: 17px
    fontWeight: '700'
    lineHeight: 24px
    letterSpacing: -0.01em
  title-md:
    fontFamily: Plus Jakarta Sans
    fontSize: 15px
    fontWeight: '700'
    lineHeight: 22px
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
    fontWeight: '600'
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
  margin: 1.75rem
  space-xs: 0.25rem
  space-sm: 0.5rem
  space-md: 1rem
  space-lg: 1.5rem
  space-xl: 1.75rem
---

## Brand & Style

This design system powers a bright, colorful, consumer-grade fleet and mobility web application. It blends the crisp precision of modern SaaS tools with the warmth, clarity, and approachability of consumer fintech and travel platforms.

The target audience consists of operations managers, dispatchers, and everyday fleet coordinators who expect consumer-grade polish rather than utilitarian enterprise software. The interface should evoke optimism, effortless control, and visual clarity—turning complex logistics into an inviting, scannable experience.

Stylistically, the design system combines **Corporate / Modern** structure with subtle **Glassmorphism**-inspired atmospheric depth:
- Clean, generous whitespace and crisp typographic hierarchy anchor the layout.
- A soft, multi-stop atmospheric color wash and diffused ambient glows sit behind pure white floating surfaces, creating depth without heavy dark shadows.
- Generous 24px card radii, pill-shaped status indicators, and vibrant gradient accents keep the interface friendly, tactile, and contemporary.

## Colors

This design system operates strictly in **light mode**, pairing a soft neutral canvas with luminous, high-chroma accents.

### Canvas & Surfaces
- **Page Canvas:** Soft white (`#f7f8fc`) serves as the base background.
- **Atmospheric Top Wash:** The top `360px` of the viewport features a gentle linear gradient wash transitioning from periwinkle (`#e0e7ff`) through sky (`#e0f2fe`) to blush (`#fce7f3`), accented by soft, heavily blurred violet (`#8b5cf6`) and cyan (`#22d3ee`) ambient glows.
- **Primary Surfaces:** Cards and the floating sidebar use pure white (`#ffffff`) with crisp `1px` borders (`#eef0f6`).
- **Inner Panels:** Nested containers and secondary surface wells use `#f5f6fe`.

### Brand & Accent Palette
- **Primary Gradient:** The signature dusk gradient transitions from indigo (`#4f46e5`) to sky (`#0ea5e9`), paired with a soft indigo-tinted glow for primary actions and active states.

### Typography & Structural Neutrals
- **Ink (Primary Text):** `#0b1026`
- **Slate (Secondary Text):** `#475569`
- **Muted (Captions & Metadata):** `#64748b`
- **Lines & Dividers:** `#e9ecf5`

### Semantic & Status Colors
- **Success / Active:** Emerald (`#059669`)
- **Warning / Pending:** Amber (`#d97706`)
- **Danger / Alert:** Rose (`#e11d48`)
- **Info / In-Transit:** Indigo (`#4338ca`)
- **Neutral-Info / Scheduled:** Sky (`#0369a1`)

## Typography

The typographic pairing balances expressive, geometric warmth in headings with crisp, utilitarian legibility in body copy and data.

- **Headings (`Plus Jakarta Sans`):** Used for page titles (`36px` ExtraBold, scaling down to `28px` on mobile), section headers (`22px` Bold), and card titles (`17px` Bold).
- **Body & UI (`Inter`):** Used for standard reading copy (`15px` Regular), small print and metadata (`13px` Regular), and interactive labels (`13px`–`15px` SemiBold).
- **Tabular Figures:** All numeric values, fleet metrics, timestamps, and currency amounts must use `font-variant-numeric: tabular-nums` to ensure clean vertical alignment in tables, cards, and dashboards.

## Layout & Spacing

The layout uses a **fluid 12-column grid** paired with a persistent, floating left navigation sidebar on desktop.

### Structural Grid & Sidebar
- **Floating Left Sidebar:** Fixed at `264px` wide on desktop (`>= 1024px`), inset from the viewport edges with `24px` rounded corners and a pure white surface.
- **Main Content Area:** Occupies the remaining fluid width with `24px` (`1.5rem`) grid gutters and `28px` (`1.75rem`) outer canvas margins.
- **Card Padding:** Standard cards use `28px` (`1.75rem`) internal padding (`space-xl`), while nested inner panels use `16px` (`1rem`) padding (`space-md`).

### Responsive Adaptation
- **Desktop (`>= 1024px`):** Full 12-column fluid grid alongside the `264px` floating sidebar.
- **Tablet (`768px - 1023px`):** The floating sidebar collapses into a slide-over drawer; content reflows into an 8-column grid with `20px` margins.
- **Mobile (`< 768px`):** Single-column or 4-column compact grid with `16px` margins and `16px` gutters. Card padding tightens to `20px` to preserve horizontal breathing room.

## Elevation & Depth

Visual hierarchy is achieved through **ambient, color-tinted shadows** and **low-contrast structural borders** rather than heavy dark drop shadows.

- **Atmospheric Layering:** The top `360px` color wash and blurred violet/cyan glows sit at the lowest z-index, creating an airy, luminous backdrop.
- **Primary Cards & Floating Sidebar:** Elevated above the canvas using a crisp `1px` border (`#eef0f6`) combined with a soft, diffused, indigo-tinted shadow (`0 20px 40px -20px rgba(79, 70, 229, 0.25)`).
- **Inner Panels:** Recessed or flat against the card surface using a subtle tonal shift (`#f5f6fe`) with no drop shadow.
- **Interactive Glows:** Primary gradient buttons and active navigation items cast a subtle, tight indigo-sky glow on hover to reinforce interactivity.

## Shapes

This design system uses a **Rounded** shape language (`roundedness: 2`) that feels friendly, modern, and approachable without becoming overly bubbly.

- **Cards & Floating Sidebar:** `24px` (`1.5rem`) border radius.
- **Inner Panels:** `16px` (`1rem`) border radius.
- **Buttons & Inputs:** `14px` (`0.875rem`) border radius.
- **Status Chips & Badges:** Fully rounded pills (`9999px`).
- **Checkboxes:** `6px` border radius; **Radio Buttons:** Fully circular (`9999px`).

## Components

### Buttons
All standard buttons are `48px` tall with `14px` rounded corners, `15px` SemiBold (`Inter`) text, and `20px` horizontal padding.
- **Primary:** Uses the Roam dusk gradient (`#4f46e5` to `#0ea5e9`), pure white text, and a soft indigo-tinted glow.
- **Secondary:** Pure white background (`#ffffff`), `#0b1026` text, and a `1.5px` `#d7dbe8` border.
- **Danger:** Pure white background (`#ffffff`), `#e11d48` text, and a `1.5px` `#f43f5e` border.

### Chips & Status Badges
- **Chips:** Fully rounded pills (`9999px`) using `13px` SemiBold (`Inter`) text, `6px 12px` padding, and a `6px` circular status dot on the left.
- Status chips pair a soft tinted background (e.g., 10% opacity of the status color) with the corresponding status text and dot (`#059669` Emerald, `#d97706` Amber, `#e11d48` Rose, `#4338ca` Indigo, `#0369a1` Sky).

### Cards & Inner Panels
- **Cards:** Pure white (`#ffffff`), `24px` rounded corners, `1px` `#eef0f6` border, `28px` internal padding, and the signature soft colorful shadow (`0 20px 40px -20px rgba(79, 70, 229, 0.25)`).
- **Inner Panels:** Used inside cards for grouped metrics, vehicle summaries, or nested actions. Styled with `#f5f6fe` background, `16px` rounded corners, and `16px` padding.

### Input Fields
- `48px` height, `14px` rounded corners, pure white background, and a `1.5px` `#d7dbe8` border.
- Focus state transitions the border to `#4f46e5` with a soft `3px` `#e0e7ff` focus ring.
- Placeholder text uses `#64748b` (Muted); input text uses `#0b1026` (Ink).

### Checkboxes & Radio Buttons
- `20px × 20px` hit targets with `1.5px` `#d7dbe8` borders.
- Checked states fill with `#4f46e5` and display a crisp white checkmark or inner dot.

### Lists & Data Tables
- Rows are separated by `1px` `#e9ecf5` dividers with `16px` vertical padding.
- All numeric columns (mileage, costs, counts, timestamps) must use `tabular-nums` for clean vertical alignment.

### Floating Left Sidebar
- `264px` wide, `24px` rounded corners, pure white background, `1px` `#eef0f6` border, and the same ambient shadow as primary cards.
- Active navigation items use a soft `#f5f6fe` pill background with `#4f46e5` text and icon.