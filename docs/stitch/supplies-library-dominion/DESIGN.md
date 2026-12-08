---
name: Roam Dominion
colors:
  surface: '#fcf8ff'
  surface-dim: '#dad6ff'
  surface-bright: '#fcf8ff'
  surface-container-lowest: '#ffffff'
  surface-container-low: '#f6f2ff'
  surface-container: '#f0ebff'
  surface-container-high: '#e9e5ff'
  surface-container-highest: '#e3dfff'
  on-surface: '#1a1837'
  on-surface-variant: '#484556'
  inverse-surface: '#2f2d4d'
  inverse-on-surface: '#f3eeff'
  outline: '#797588'
  outline-variant: '#c9c4d9'
  surface-tint: '#5d36ef'
  primary: '#5427e6'
  on-primary: '#ffffff'
  primary-container: '#6d4aff'
  on-primary-container: '#f4eeff'
  inverse-primary: '#c9bfff'
  secondary: '#8127cf'
  on-secondary: '#ffffff'
  secondary-container: '#9c48ea'
  on-secondary-container: '#fffbff'
  tertiary: '#9a3016'
  on-tertiary: '#ffffff'
  tertiary-container: '#bb482b'
  on-tertiary-container: '#ffede9'
  error: '#ba1a1a'
  on-error: '#ffffff'
  error-container: '#ffdad6'
  on-error-container: '#93000a'
  primary-fixed: '#e5deff'
  primary-fixed-dim: '#c9bfff'
  on-primary-fixed: '#1b0063'
  on-primary-fixed-variant: '#4500d8'
  secondary-fixed: '#f0dbff'
  secondary-fixed-dim: '#ddb7ff'
  on-secondary-fixed: '#2c0050'
  on-secondary-fixed-variant: '#6900b3'
  tertiary-fixed: '#ffdad2'
  tertiary-fixed-dim: '#ffb4a2'
  on-tertiary-fixed: '#3c0700'
  on-tertiary-fixed-variant: '#862208'
  background: '#fcf8ff'
  on-background: '#1a1837'
  surface-variant: '#e3dfff'
typography:
  headline-lg:
    fontFamily: Plus Jakarta Sans
    fontSize: 40px
    fontWeight: '800'
    lineHeight: 48px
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
  margin: 2rem
  space-xs: 0.25rem
  space-sm: 0.5rem
  space-md: 1rem
  space-lg: 1.5rem
  space-xl: 2rem
---

## Brand & Style

This design system is built for a joyful, colourful, and premium self-serve console for automotive data, combining the editorial warmth of Apple Books, the approachable clarity of Notion, and the crisp precision of Linear. Designed primarily for desktop web (1440px) in light mode, the interface transforms complex vehicle, workshop, and chemical inventory workflows into an inviting, tactile experience.

The aesthetic blends **Glassmorphism** with **Minimalism**: translucent white glass panels float over a soft, luminous lavender-to-peach canvas, punctuated by diffused ambient colour glows. Generous whitespace, expressive roundedness, and vibrant category-specific gradients create clear visual hierarchy without visual clutter, evoking confidence, speed, and delight.

## Colors

The palette pairs a luminous, warm-cool canvas with a saturated violet primary accent and deep ink neutrals.

- **Canvas & Ambient Glows:** The background transitions from soft lavender (`#f4f1ff`) at the top left to warm peach (`#fff4ec`) at the bottom right. Large, heavily blurred colour glows—violet (`#7c5cff` at 12% opacity), coral (`#ff7a59` at 10% opacity), and aqua (`#22d3ee` at 10% opacity)—float behind content layers to give the glass surfaces depth.
- **Glass Surfaces:** Primary content panels use `rgba(255, 255, 255, 0.8)` with a `20px` backdrop blur and a `1px` white border at 60% opacity (`rgba(255, 255, 255, 0.6)`).
- **Primary & Action:** Violet (`#6d4aff`) anchors main actions and selected states, pairing with `#8127cf` for primary button gradients.
- **Typography & Ink:** Deep ink (`#1a1837`) is used for headings and high-emphasis labels; soft ink (`#484556`) is used for body copy and secondary metadata.
- **Semantic & Status Tints:**
  - Active / Success: `#10b981` text on `#dcfce7` background
  - Warning / Idle ("On no job yet"): `#b45309` text on `#fff3d6` background with a soft amber glow
  - Destructive: `#e11d48` text on `#fff1f2` background
  - Neutral / Retired / Unit: `#475569` on `#f1f5f9`
  - Jobs / Violet tint: `#6d4aff` on `#ede9fe`
- **Family Colour Worlds:** Product and data families are distinguished by dedicated two-stop gradients:
  - *Cleaners & solvents:* Aqua `#06b6d4` to Sky `#3b82f6`
  - *Greases & lubricants:* Sunshine `#f59e0b` to Orange `#f97316`
  - *Fluids & oils:* Violet `#6d4aff` to Purple `#a855f7`
  - *Sealants & thread lockers:* Coral `#f43f5e` to Pink `#ec4899`
  - *A/C:* Mint `#10b981` to Teal `#14b8a6`
  - *Tires & wheels:* Slate Blue `#3b82f6` to Violet `#8b5cf6`
  - *Workshop helpers:* Indigo `#6366f1` to Sky `#0ea5e9`

## Typography

The typographic hierarchy pairs **Plus Jakarta Sans** for expressive, rounded-geometric headings with **Inter** for crisp, highly legible body copy and UI labels. Monospace fonts are strictly excluded across the entire interface, including for part numbers, SKUs, and data tables—relying instead on `Inter` with tabular numerals (`font-variant-numeric: tabular-nums`) where alignment is needed.

- **Page Titles (`headline-lg`):** `40px` Extra Bold (`800`) in Plus Jakarta Sans with tight tracking (`-0.02em`) for immediate editorial presence on 1440px desktop viewports, scaling down to `28px` on mobile.
- **Section Titles (`headline-md`):** `22px` Bold (`700`) in Plus Jakarta Sans.
- **Card Titles (`headline-sm`):** `17px` Bold (`700`) in Plus Jakarta Sans.
- **Body Copy (`body-md`):** `15px` Regular (`400`) in Inter, set in soft ink (`#484556`).
- **Small Print & Metadata (`body-sm`):** `13px` Regular (`400`) in Inter.
- **Chips & Controls (`label-md`, `label-sm`):** `12px–13px` Semibold (`600`) in Inter.

## Layout & Spacing

This design system uses a **12-column fluid grid** optimized for a `1440px` desktop web canvas, with generous breathing room so glass panels and ambient background glows remain visible around content.

- **Desktop (≥1200px):** 12-column grid with `24px` (`1.5rem`) gutters and `32px` (`2rem`) outer margins. Primary console views pair a fixed or collapsible left navigation rail with a fluid main workspace.
- **Tablet (768px–1199px):** 8-column grid with `20px` gutters and `24px` outer margins; multi-column card grids reflow from 3–4 columns to 2 columns.
- **Mobile (<768px):** 4-column grid with `16px` gutters and `16px` outer margins; navigation collapses into a drawer or bottom bar, and cards stack into a single column.
- **Component Rhythm:** Cards use `24px` (`space-lg`) to `32px` (`space-xl`) internal padding. Related controls and chips use `8px` (`space-sm`) to `16px` (`space-md`) gaps.

## Elevation & Depth

Visual hierarchy is achieved through **Glassmorphism** combined with **colour-tinted ambient shadows** rather than heavy opaque drop shadows or high-contrast borders.

- **Glass Layers:** Content cards and panels sit on `rgba(255, 255, 255, 0.8)` surfaces with `backdrop-filter: blur(20px)`, allowing the underlying lavender-peach gradient and blurred colour glows to softly bleed through.
- **Low-Contrast Glass Borders:** Each glass panel is framed by a `1px` solid white border at 60% opacity (`rgba(255, 255, 255, 0.6)`) to catch light along the top and left edges.
- **Colourful Soft Shadows:** Elevated cards and primary interactive elements cast diffused, violet-tinted shadows (`0 20px 40px -12px rgba(109, 74, 255, 0.18)`), grounding them gently above the canvas without harshness.

## Shapes

The shape language is **Rounded** (`roundedness: 2`), favouring soft, approachable geometry that reinforces the joyful, consumer-grade feel of the console.

- **Cards & Glass Panels:** `24px` (`1.5rem`, `rounded-xl`) border radius.
- **Buttons & Inputs:** `16px` (`1rem`, `rounded-lg`) border radius.
- **Chips, Badges & Icon Containers:** Fully rounded pills (`9999px`) for chips and perfect circles (`50%`) for gradient icon badges.

## Components

All components share the glassmorphic surface language, `Plus Jakarta Sans` / `Inter` typography, and violet-anchored colour system.

- **Buttons:**
  - *Primary:* `48px` height, `16px` border radius, violet gradient (`#6d4aff` to `#8127cf`), crisp white `14px` semibold text, and a soft violet glow shadow.
  - *Secondary:* `48px` height, `16px` border radius, white glass fill (`rgba(255, 255, 255, 0.8)`), `#6d4aff` text, and a thin `1px` violet border.
  - *Destructive:* `48px` height, `16px` border radius, `#fff1f2` fill, `#e11d48` text, and a thin `1px` coral border.
- **Chips & Status Pills:** Fully rounded pills (`12px–13px` semibold):
  - *Unit chip:* `#475569` text on slate tint `#f1f5f9`.
  - *Jobs chip:* `#6d4aff` text on violet tint `#ede9fe`.
  - *Idle / Warning ("On no job yet"):* `#b45309` text on `#fff3d6` with a soft amber glow.
  - *Active:* `#10b981` text on `#dcfce7`.
  - *Retired:* `#475569` text on `#f1f5f9`.
- **Cards:** `24px` rounded glass panels (`rgba(255, 255, 255, 0.8)`, `20px` backdrop blur, `1px` white border at 60% opacity), `24px–32px` padding, and `0 20px 40px -12px rgba(109, 74, 255, 0.18)` shadow.
- **Input Fields:** `48px` height, `16px` border radius, translucent white fill, subtle `1px` border, transitioning to a `#6d4aff` focus ring with a soft violet halo.
- **Checkboxes & Radio Buttons:** `20px` controls with `6px` radius (checkboxes) or `50%` (radios), filling with `#6d4aff` and white check/dot indicators when selected.
- **Lists:** Generous `12px–16px` row padding, subtle hover state using a soft violet-tinted glass highlight, and clear `17px` bold titles paired with `13px` metadata.
- **Icons:** **Material Symbols Rounded** in filled, two-tone style, housed inside circular badges filled with the corresponding Family Colour World gradient.