---
name: Roadside Signal
colors:
  surface: '#faf8ff'
  surface-dim: '#d0d9fc'
  surface-bright: '#faf8ff'
  surface-container-lowest: '#ffffff'
  surface-container-low: '#f2f3ff'
  surface-container: '#eaedff'
  surface-container-high: '#e2e7ff'
  surface-container-highest: '#dbe1ff'
  on-surface: '#111a35'
  on-surface-variant: '#434655'
  inverse-surface: '#262f4b'
  inverse-on-surface: '#eef0ff'
  outline: '#737687'
  outline-variant: '#c3c5d8'
  surface-tint: '#004ee7'
  primary: '#0040c1'
  on-primary: '#ffffff'
  primary-container: '#1456f0'
  on-primary-container: '#dee2ff'
  inverse-primary: '#b6c4ff'
  secondary: '#006d3a'
  on-secondary: '#ffffff'
  secondary-container: '#97f7b3'
  on-secondary-container: '#00743e'
  tertiary: '#843603'
  on-tertiary: '#ffffff'
  tertiary-container: '#a34d1b'
  on-tertiary-container: '#ffddcf'
  error: '#ba1a1a'
  on-error: '#ffffff'
  error-container: '#ffdad6'
  on-error-container: '#93000a'
  primary-fixed: '#dce1ff'
  primary-fixed-dim: '#b6c4ff'
  on-primary-fixed: '#001550'
  on-primary-fixed-variant: '#003ab1'
  secondary-fixed: '#97f7b3'
  secondary-fixed-dim: '#7cda99'
  on-secondary-fixed: '#00210d'
  on-secondary-fixed-variant: '#00522a'
  tertiary-fixed: '#ffdbcb'
  tertiary-fixed-dim: '#ffb693'
  on-tertiary-fixed: '#341000'
  on-tertiary-fixed-variant: '#7a3000'
  background: '#faf8ff'
  on-background: '#111a35'
  surface-variant: '#dbe1ff'
typography:
  display-fare:
    fontFamily: Outfit
    fontSize: 34px
    fontWeight: '800'
    lineHeight: 40px
    letterSpacing: -0.02em
  headline-lg:
    fontFamily: Outfit
    fontSize: 22px
    fontWeight: '800'
    lineHeight: 28px
    letterSpacing: -0.01em
  headline-md:
    fontFamily: Outfit
    fontSize: 18px
    fontWeight: '700'
    lineHeight: 24px
    letterSpacing: -0.01em
  headline-sm:
    fontFamily: Outfit
    fontSize: 16px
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
    fontSize: 14px
    fontWeight: '400'
    lineHeight: 20px
  label-lg:
    fontFamily: Inter
    fontSize: 16px
    fontWeight: '600'
    lineHeight: 20px
  label-md:
    fontFamily: Inter
    fontSize: 14px
    fontWeight: '600'
    lineHeight: 18px
  label-sm:
    fontFamily: Inter
    fontSize: 12px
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
  gutter: 1rem
  margin: 1rem
  space-xs: 0.25rem
  space-sm: 0.5rem
  space-md: 1rem
  space-lg: 1.5rem
  space-xl: 2rem
---

## Brand & Style

This design system is built for **Roam Plug - Mechanics**, a mobile-first roadside assistance and mechanic dispatch experience operating in a 390px viewport. It adopts a **fresh, modern, airy city transit sign aesthetic** engineered for immediate legibility in bright, direct sunlight at the roadside.

### Brand Personality & Audience
- **Target Audience:** Mobile mechanics, roadside technicians, and drivers who need to scan fares, job statuses, vehicle diagnostics, and action triggers in seconds under harsh outdoor lighting.
- **Emotional Response:** Calm authority, operational clarity, and zero-ambiguity confidence. Every screen should feel like a well-lit, crisp municipal transit board—structured, scannable, and dependable.

### Design Style
This design system blends **Corporate / Modern** structure with **Minimalism**:
- **High-Contrast Daylight Legibility:** Deep slate ink (`#0c1630`) on cool alabaster (`#eff3fa`) and pure white (`#ffffff`) surfaces ensures crisp contrast without glare.
- **Signage-Inspired Hierarchy:** Oversized numeric fares, colour-coded status pills, and flat full-colour icon tiles mirror modern city wayfinding.
- **Airy, Uncluttered Surfaces:** Generous padding, quiet 1px dividers, and restrained elevation keep focus on the active task.

## Colors

The palette pairs a cool, airy transit-board canvas with high-saturation signal colours for instant status recognition in bright sunlight.

### Surface & Neutral Tokens
- **Page Background:** `#eff3fa` — Cool, airy slate-tinted canvas that reduces harsh white glare outdoors.
- **Cards / Surfaces:** `#ffffff` — Crisp white primary containers.
- **Raised Boxes (Inputs, Quiet Chips):** `#f4f7fc` — Subtle recessed/raised surface for form fields and secondary tags.
- **Photo Spots:** `#e6ecf7` — Plain placeholder container for vehicle or part photo spots.
- **Quiet Lines / Dividers:** `#dae2ef` — Low-contrast structural borders and hairlines.
- **Button & Input Borders:** `#6b7a93` — High-definition outline for interactive controls.
- **Primary Text:** `#0c1630` — Deep midnight navy for maximum daylight contrast.
- **Soft Text:** `#46536e` — Muted slate for secondary labels, metadata, and captions.

### Signal & Semantic Tokens
- **Main Signal Blue:** `#1456f0` with `#ffffff` text — Primary actions, active selection borders, and key wayfinding highlights.
- **Soft Blue:** `#e4ecff` — Tinted background for informational sign tiles and subtle active states.
- **Good Green:** `#0f7a43` on `#dcf6e7` — Completed jobs, verified checks, and healthy system states.
- **Waiting Amber:** `#92400e` on `#fef3c7` — Pending arrivals, caution states, and in-progress holds.
- **Problem Red:** `#c01f2e` on `#ffe4e7` — Critical alerts, failed checks, and cancellation actions.
- **Orange Tint:** `#ffedd5` — Warm accent tint for sign tiles and secondary highlights.

## Typography

Typography is split into two clear roles: geometric authority for headings and fares, and neutral clarity for operational reading. **Monospace fonts are strictly excluded** to maintain a clean, modern transit-sign aesthetic.

- **Headings & Numbers (`Outfit`):** Used for all page titles (`22px` Extra Bold), card titles (`18px` Bold), and prominent fare or metric readouts (`34px` Extra Bold). Tight letter-spacing keeps large numbers compact and scannable.
- **Body & Labels (`Inter`):** Used for all standard copy (`16px`), small supporting text (`14px`), and interactive labels. High x-height and open apertures ensure effortless reading on mobile screens in bright sunlight.

## Layout & Spacing

This design system uses a **fluid mobile-first grid** tailored to a **390px** viewport, ensuring generous touch targets and breathing room between transit-style cards.

### Grid & Rhythm
- **Mobile (390px):** Single-column or 2-column fluid layout with `1rem` (`16px`) outer margins and `1rem` (`16px`) gutters between cards and tiles.
- **Card Padding:** Standard `1rem` (`16px`) internal padding on all `#ffffff` cards.
- **Tablet & Desktop Adaptation:** On wider viewports (`>= 768px`), content centres within a max-width container (`480px`–`640px`) or expands into a 2-column card grid while preserving `1rem` (`16px`) gutters and `1.5rem` (`24px`) outer margins.
- **Fixed Chrome Clearance:** Scrollable content must include top padding to clear the `60px` fixed top bar and bottom padding to clear the pinned bottom button strip.

## Elevation & Depth

Visual hierarchy relies on **tonal layering**, **low-contrast outlines**, and **soft ambient shadows** rather than heavy drop shadows:

- **Tonal Layering:** Pure white `#ffffff` cards sit cleanly atop the `#eff3fa` page background, while `#f4f7fc` raised boxes nest inside cards for inputs and quiet chips.
- **Low-Contrast Outlines:** All cards and structural dividers use a crisp `1px solid #dae2ef` border to define edges clearly in bright outdoor light.
- **Ambient Shadows:** Cards carry a diffused, navy-tinted shadow (`0 10px 28px -16px rgba(12, 22, 48, 0.22)`) that lifts surfaces gently without visual clutter.
- **Pinned Chrome:** The fixed `60px` top bar and pinned bottom button strip sit on solid `#ffffff` surfaces separated from scrolling content by a `1px solid #dae2ef` hairline.

## Shapes

This design system uses a **Rounded** shape language (`roundedness: 2`) that softens technical roadside tools while keeping edges crisp and structured:

- **Cards:** `20px` border-radius for primary `#ffffff` containers.
- **Primary Buttons & Sign Tiles:** `14px` border-radius for the `52px` pinned primary CTA and square sign tiles.
- **Inputs & Quiet Chips:** `12px`–`14px` border-radius for `#f4f7fc` form fields and tags.
- **Icon Buttons & Badges:** Full pill/circle (`9999px`) for `48px` top-bar icon buttons and the small solid blue selection check badge.

## Components

### Top Bar
- **Structure:** Fixed `60px` tall solid `#ffffff` bar with a `1px solid #dae2ef` bottom border.
- **Layout:** Left-aligned back arrow and bold `Outfit` (`22px` Extra Bold) title; right-aligned `48px` round icon buttons (`#f4f7fc` or `#ffffff` with `#dae2ef` border).

### Pinned Bottom Button Strip
- **Structure:** Solid `#ffffff` container pinned to the bottom of the viewport with `16px` padding and a `1px solid #dae2ef` top border.
- **Primary Button:** `52px` tall, `14px` border-radius, `#1456f0` fill with `#ffffff` `Inter` `16px` SemiBold text.

### Buttons
- **Primary:** `#1456f0` background, `#ffffff` text, `14px` radius, `52px` height.
- **Secondary / Outline:** `#ffffff` background, `1px solid #6b7a93` border, `#0c1630` text, `14px` radius.

### Sign Tiles & Selection State
- **Sign Tiles:** Rounded square (`14px` corners) filled with a soft tint (`#e4ecff`, `#dcf6e7`, `#fef3c7`, `#ffe4e7`, or `#ffedd5`), holding a flat full-colour icon.
- **Selection State:** Selected cards or tiles display a `2px solid #1456f0` border and a small solid `#1456f0` round check badge anchored to the top-right corner.

### Cards
- **Surface:** `#ffffff` background, `20px` border-radius, `16px` padding, `1px solid #dae2ef` border, and `0 10px 28px -16px rgba(12,22,48,0.22)` shadow.

### Chips & Status Badges
- **Quiet Chips:** `#f4f7fc` background with `#46536e` or `#0c1630` text.
- **Semantic Badges:** Pill-shaped tags using Good Green (`#0f7a43` on `#dcf6e7`), Waiting Amber (`#92400e` on `#fef3c7`), or Problem Red (`#c01f2e` on `#ffe4e7`).

### Input Fields
- **Surface:** `#f4f7fc` background, `1px solid #6b7a93` border (shifting to `2px solid #1456f0` on focus), `14px` radius, `#0c1630` `Inter` `16px` text.

### Lists, Checkboxes & Radio Buttons
- **Lists:** Clean vertical rows separated by `1px solid #dae2ef` dividers with `16px` vertical spacing and `48px` minimum touch targets.
- **Checkboxes & Radios:** `22px`–`24px` controls with `1.5px solid #6b7a93` unselected borders and `#1456f0` solid fill with `#ffffff` checkmark/dot when active.

### Photo Spots
- **Placeholder:** Plain `#e6ecf7` rounded box (`14px`–`20px` radius) with a small centred picture line icon (`#46536e`). **No stock photos, no people.**