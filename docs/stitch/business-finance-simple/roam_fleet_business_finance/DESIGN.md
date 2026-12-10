---
name: Roam Fleet Business Finance
colors:
  surface: '#f7f9fb'
  surface-dim: '#d8dadc'
  surface-bright: '#f7f9fb'
  surface-container-lowest: '#ffffff'
  surface-container-low: '#f2f4f6'
  surface-container: '#eceef0'
  surface-container-high: '#e6e8ea'
  surface-container-highest: '#e0e3e5'
  on-surface: '#191c1e'
  on-surface-variant: '#464555'
  inverse-surface: '#2d3133'
  inverse-on-surface: '#eff1f3'
  outline: '#777587'
  outline-variant: '#c7c4d8'
  surface-tint: '#4d44e3'
  primary: '#3525cd'
  on-primary: '#ffffff'
  primary-container: '#4f46e5'
  on-primary-container: '#dad7ff'
  inverse-primary: '#c3c0ff'
  secondary: '#565e74'
  on-secondary: '#ffffff'
  secondary-container: '#dae2fd'
  on-secondary-container: '#5c647a'
  tertiary: '#005338'
  on-tertiary: '#ffffff'
  tertiary-container: '#006e4c'
  on-tertiary-container: '#7df1bd'
  error: '#ba1a1a'
  on-error: '#ffffff'
  error-container: '#ffdad6'
  on-error-container: '#93000a'
  primary-fixed: '#e2dfff'
  primary-fixed-dim: '#c3c0ff'
  on-primary-fixed: '#0f0069'
  on-primary-fixed-variant: '#3323cc'
  secondary-fixed: '#dae2fd'
  secondary-fixed-dim: '#bec6e0'
  on-secondary-fixed: '#131b2e'
  on-secondary-fixed-variant: '#3f465c'
  tertiary-fixed: '#85f8c4'
  tertiary-fixed-dim: '#68dba9'
  on-tertiary-fixed: '#002114'
  on-tertiary-fixed-variant: '#005137'
  background: '#f7f9fb'
  on-background: '#191c1e'
  surface-variant: '#e0e3e5'
typography:
  kpi-lg:
    fontFamily: Inter
    fontSize: 36px
    fontWeight: '600'
    lineHeight: 44px
    letterSpacing: -0.02em
  kpi-lg-mobile:
    fontFamily: Inter
    fontSize: 28px
    fontWeight: '600'
    lineHeight: 36px
    letterSpacing: -0.02em
  headline-lg:
    fontFamily: Inter
    fontSize: 28px
    fontWeight: '600'
    lineHeight: 36px
    letterSpacing: -0.02em
  headline-md:
    fontFamily: Inter
    fontSize: 18px
    fontWeight: '600'
    lineHeight: 26px
    letterSpacing: -0.01em
  headline-sm:
    fontFamily: Inter
    fontSize: 16px
    fontWeight: '600'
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
    fontWeight: '500'
    lineHeight: 20px
  label-md:
    fontFamily: Inter
    fontSize: 13px
    fontWeight: '500'
    lineHeight: 18px
  label-plate:
    fontFamily: Inter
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
  gutter: 1.5rem
  margin: 2rem
  space-xs: 0.25rem
  space-sm: 0.5rem
  space-md: 1rem
  space-lg: 1.5rem
  space-xl: 2rem
---

## Brand & Style

This design system is built for a desktop-first fleet business finance web application. It targets fleet operators, finance managers, and operations leads who need to track cash flow, driver disbursements, vehicle-level profitability, and approvals without cognitive friction.

The aesthetic is **Corporate / Modern** with a **Minimalist** sensibility—calm, effortless, and trustworthy, drawing from contemporary business banking interfaces. The UI avoids visual noise, relying on generous whitespace, crisp hairline borders, restrained indigo accents, and clear semantic status indicators so financial data and operational exceptions stand out immediately.

## Colors

The design system defaults to **light mode** with a cool slate canvas (`#f8fafc`) and pure white (`#ffffff`) elevated card surfaces.

- **Primary Accent:** Indigo (`#4f46e5`) for primary actions, active navigation states, and key interactive highlights, with `#4338ca` for hover states. Soft indigo (`#eef2ff`) is used for selected row/card states and icon tile backgrounds.
- **Text Hierarchy:** Deep slate (`#0f172a`) for primary headings, body copy, and financial figures; muted slate (`#64748b`) for secondary labels, helper text, and metadata.
- **Borders & Dividers:** Hairline slate (`#e2e8f0`) for card borders and table dividers; `#cbd5e1` for input borders and license plate badges.
- **Semantic Status Colors:**
  - **Success / Money In / Profit / Paid / Approved:** `#059669` text and dot on `#ecfdf5` tint.
  - **Danger / Money Out / Overdue:** `#dc2626` text and dot on `#fef2f2` tint.
  - **Warning / Waiting Approval / Needs Attention:** `#d97706` text and dot on `#fffbeb` tint.
  - **Info / Driver Cash:** `#2563eb` text and dot on `#eff6ff` tint.

## Typography

**Inter** is used across all typographic roles to maintain a clean, systematic, and utilitarian financial aesthetic.

- **Tabular Figures:** All monetary amounts, KPIs, percentages, dates, and table columns containing numbers must apply `font-variant-numeric: tabular-nums` so columns align vertically and values do not jitter during live updates.
- **Hierarchy:** Page titles use `headline-lg` (28px semibold), section headers use `headline-md` (18px semibold), and hero financial metrics use `kpi-lg` (36px semibold, scaling down to `kpi-lg-mobile` at 28px on smaller viewports).
- **Labels & Helper Text:** Form labels and navigation items use `label-lg` (15px medium), while helper text, timestamps, and secondary table metadata use `body-sm` (13px regular) in muted slate (`#64748b`).

## Layout & Spacing

The layout uses a **12-column fluid grid** optimized for desktop web viewports, with a maximum content container width of `1280px` centered within the `#f8fafc` canvas.

- **Desktop (>= 1024px):** 12-column grid with `1.5rem` (24px) gutters and `2rem` (32px) outer canvas margins. A persistent left navigation sidebar (`240px`–`260px`) sits beside the main scrollable workspace.
- **Tablet (768px–1023px):** Collapses to an 8-column grid with `1.5rem` gutters; the sidebar collapses into a slide-over drawer.
- **Mobile (< 768px):** 4-column grid with `1rem` (16px) gutters and `1rem` outer margins. Multi-column KPI rows stack vertically.
- **Component Rhythm:** Cards use `1.5rem` (`space-lg`) internal padding. Related form elements and inline controls are separated by `0.5rem` (`space-sm`) to `1rem` (`space-md`), while major page sections are separated by `2rem` (`space-xl`).

## Elevation & Depth

Visual hierarchy is achieved through a combination of **low-contrast hairline outlines** and **soft ambient shadows** rather than heavy drop shadows or stark tonal shifts.

- **Canvas & Cards:** The `#f8fafc` page background provides subtle contrast against `#ffffff` card surfaces. Every card is bounded by a `1px solid #e2e8f0` hairline border and a two-layer ambient shadow: `0 1px 2px rgba(0, 0, 0, 0.04), 0 8px 24px rgba(15, 23, 42, 0.06)`.
- **Interactive & Popover Layers:** Dropdown menus, modals, and floating action bars use a slightly stronger ambient shadow while retaining the `1px solid #e2e8f0` border to keep edges crisp.
- **Flat Inset Elements:** Table rows, nested summary boxes, and license plate badges sit flat within their parent card using `1px` borders (`#e2e8f0` or `#cbd5e1`) without additional shadows.

## Shapes

The design system uses a **Rounded** (`2`) shape language that feels approachable yet structured:

- **Cards & Containers:** `20px` (`1.25rem`) corner radius for all primary dashboard cards, modal dialogs, and summary panels.
- **Buttons & Inputs:** `12px` (`0.75rem`) corner radius paired with a `48px` height for primary/secondary buttons, text inputs, and select controls.
- **Status Chips:** Fully rounded pill shape (`9999px` radius) for all semantic status badges.
- **Car Plates:** Small rounded rectangle (`6px` radius) with a `1px solid #cbd5e1` border on a `#ffffff` background.

## Components

- **Buttons:** `48px` height, `12px` border radius, `15px` medium label. Primary buttons use `#4f46e5` background with `#ffffff` text (`#4338ca` on hover). Secondary buttons use `#ffffff` background, `1px solid #e2e8f0` border, and `#0f172a` text (`#f8fafc` on hover).
- **Status Chips:** Fully rounded pills (`9999px` radius) with `6px 12px` padding, `13px` medium text, and a `6px` leading status dot. Colors map strictly to the semantic status tokens (e.g., `#059669` text/dot on `#ecfdf5` for Paid/Approved).
- **Car Plate Badges:** Compact inline white box (`#ffffff`) with `1px solid #cbd5e1` border, `6px` radius, `4px 8px` padding, and `13px` bold `#0f172a` text (`label-plate`).
- **Input Fields:** `48px` height, `12px` radius, `#ffffff` background, `1px solid #cbd5e1` border, and `15px` text. Focus states apply a `#4f46e5` border with a subtle `#eef2ff` outer ring.
- **Cards:** `#ffffff` surface, `20px` radius, `1px solid #e2e8f0` border, `24px` (`space-lg`) padding, and the standard two-layer ambient shadow.
- **Lists & Financial Tables:** Clean horizontal rows separated by `1px solid #e2e8f0` dividers, generous vertical padding (`16px`), left-aligned text/descriptions, and right-aligned tabular figures. Selected or hovered rows use `#eef2ff` or `#f8fafc` respectively.
- **Checkboxes & Radio Buttons:** `20px` hit-target visuals with `6px` radius for checkboxes and full circle for radios, `1px solid #cbd5e1` border when unchecked, and `#4f46e5` fill with `#ffffff` indicator when checked.