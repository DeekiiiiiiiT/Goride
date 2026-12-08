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
  secondary: '#a7391e'
  on-secondary: '#ffffff'
  secondary-container: '#fd7958'
  on-secondary-container: '#6e1500'
  tertiary: '#005e6c'
  on-tertiary: '#ffffff'
  tertiary-container: '#00798a'
  on-tertiary-container: '#d6f7ff'
  error: '#ba1a1a'
  on-error: '#ffffff'
  error-container: '#ffdad6'
  on-error-container: '#93000a'
  primary-fixed: '#e5deff'
  primary-fixed-dim: '#c9bfff'
  on-primary-fixed: '#1b0063'
  on-primary-fixed-variant: '#4500d8'
  secondary-fixed: '#ffdad2'
  secondary-fixed-dim: '#ffb4a2'
  on-secondary-fixed: '#3c0700'
  on-secondary-fixed-variant: '#862208'
  tertiary-fixed: '#a2eeff'
  tertiary-fixed-dim: '#2fd9f4'
  on-tertiary-fixed: '#001f25'
  on-tertiary-fixed-variant: '#004e5a'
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
    lineHeight: 36px
    letterSpacing: -0.02em
  headline-md:
    fontFamily: Plus Jakarta Sans
    fontSize: 22px
    fontWeight: '700'
    lineHeight: 30px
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
    lineHeight: 24px
  body-sm:
    fontFamily: Inter
    fontSize: 13px
    fontWeight: '400'
    lineHeight: 20px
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

Roam Dominion is a joyful, colourful, premium self-serve console for car data, crafted in the spirit of Apple Books, Notion, and Linear. It transforms vehicle maintenance, parts tracking, and service records from utilitarian spreadsheets into an inviting, tactile, and luminous workspace.

- **Target Audience:** Car owners, enthusiasts, and everyday drivers managing their vehicle's health, parts, and service history on desktop web (1440px).
- **Emotional Response:** Clarity, delight, and effortless control. The interface feels airy, warm, and optimistic—never clinical or intimidating.
- **Design Style:** **Luminous Glassmorphism** blended with **Modern Minimalism**. Translucent white glass panels float over a soft, bright lavender-to-peach gradient canvas with diffused ambient colour glows. Crisp typography, generous whitespace, and vibrant category gradients create a structured yet expressive hierarchy.

## Colors

The palette pairs a vibrant electric violet primary with warm coral and fresh aqua accents, anchored by deep ink neutrals on a luminous light canvas.

### Canvas & Glass Surfaces
- **Canvas Background:** Soft linear gradient from lavender `#f4f1ff` (top-left) to warm peach `#fff4ec` (bottom-right).
- **Ambient Glows:** Large, blurred radial glows floating behind content—violet `#7c5cff` at 12% opacity, coral `#ff7a59` at 10% opacity, and aqua `#22d3ee` at 10% opacity.
- **Glass Panels:** `rgba(255, 255, 255, 0.8)` with `20px` backdrop blur and a `1px` white border at 60% opacity (`rgba(255, 255, 255, 0.6)`).

### Core Inks & Actions
- **Primary Action / Selected State:** `#6d4aff` (Violet)
- **Headings (Deep Ink):** `#1a1837`
- **Body Text (Soft Ink):** `#484556`

### Group Colour Worlds
Each vehicle system is represented by a distinct two-stop gradient:
- **Engine:** `#6d4aff` (Violet) to `#a855f7` (Purple)
- **Brakes:** `#f43f5e` (Coral) to `#f97316` (Orange)
- **Filters:** `#14b8a6` (Teal) to `#22c55e` (Green)
- **Tires & Wheels:** `#3b82f6` (Slate Blue) to `#8b5cf6` (Violet)
- **Fluids:** `#0ea5e9` (Sky) to `#6366f1` (Indigo)
- **Battery & Electrical:** `#eab308` (Sunshine) to `#f97316` (Orange)
- **Hybrid & Electric:** `#10b981` (Mint) to `#0ea5e9` (Sky)

### Status Colours
- **Active:** `#10b981` text/icon on `#dcfce7` background
- **Not in a section:** `#b45309` text/icon on `#fff3d6` background with a soft amber glow
- **Retired:** `#475569` text/icon on `#f1f5f9` background
- **High-voltage:** `#c2410c` text/icon on `#ffedd5` background

## Typography

The typographic pairing balances friendly, rounded warmth in display headings with crisp, utilitarian legibility in body copy and data labels. **No monospace fonts are used anywhere in the system.**

- **Headings (`Plus Jakarta Sans`):** Used for page titles (`40px`, Extra Bold 800), section titles (`22px`, Bold 700), and card titles (`17px`, Bold 700). Tight negative letter-spacing keeps large titles cohesive.
- **Body & Labels (`Inter`):** Used for all body copy (`15px`, Regular 400), small print (`13px`, Regular 400), and UI labels/chips (`12px–13px`, Semibold 600).
- **Responsive Scaling:** On mobile viewports, `headline-lg` scales down to `headline-lg-mobile` (`28px`) to preserve hierarchy without overwhelming narrow screens.

## Layout & Spacing

The primary target is a **1440px desktop web** experience built on a **12-column fluid grid** with `24px` (`1.5rem`) gutters and `32px` (`2rem`) outer canvas margins.

- **Grid & Reflow:**
  - **Desktop (≥ 1200px):** 12-column grid. Cards typically span 3, 4, or 6 columns depending on data density.
  - **Tablet (768px – 1199px):** Reflows to an 8-column grid with `1.5rem` gutters and `1.5rem` margins.
  - **Mobile (< 768px):** Collapses to a 4-column or single-column stack with `1rem` gutters and `1rem` margins.
- **Spacing Rhythm:** Built on an `8px` (`0.5rem`) base unit. Card interiors use `24px` (`space-lg`) to `32px` (`space-xl`) padding to give glassmorphic surfaces room to breathe.

## Elevation & Depth

Depth is achieved through **luminous glassmorphism** and **tinted ambient shadows**, avoiding heavy dark drop shadows or harsh structural borders.

- **Glassmorphic Layers:** Elevated panels use `rgba(255, 255, 255, 0.8)` with `backdrop-filter: blur(20px)` and a crisp `1px solid rgba(255, 255, 255, 0.6)` highlight border.
- **Colourful Soft Shadows:** Cards and floating surfaces cast a diffused, violet-tinted ambient shadow (`0 20px 40px -12px rgba(109, 74, 255, 0.18)`), grounding them gently against the gradient canvas.
- **Interactive Glows:** Primary buttons and "Not in a section" status badges emit soft, localized colour glows to draw attention without visual noise.

## Shapes

The shape language is **generously rounded and friendly**, reinforcing the approachable, Apple Books–inspired aesthetic.

- **Cards & Glass Panels:** `24px` (`1.5rem`, `rounded-xl`) border radius.
- **Primary & Secondary Buttons:** `16px` (`1rem`, `rounded-lg`) border radius.
- **Chips & Status Badges:** Fully rounded pills (`9999px` / `rounded-full`).
- **Icon Containers:** Circular (`9999px`) gradient badges housing Material Symbols Rounded icons.

## Components

### Buttons
- **Primary Button:** `48px` tall, `16px` rounded, filled with a violet gradient (`#6d4aff` to `#8127cf`), white semibold text (`15px`), and a soft violet ambient glow.
- **Secondary Button:** `48px` tall, `16px` rounded, white glass surface (`rgba(255, 255, 255, 0.8)` with `20px` backdrop blur), `#6d4aff` text, and a thin `1px` violet border.

### Cards
- `24px` rounded white glass panels (`rgba(255, 255, 255, 0.8)`, `20px` blur, `1px` white border at 60% opacity).
- `24px` to `32px` internal padding.
- Soft violet-tinted shadow (`0 20px 40px -12px rgba(109, 74, 255, 0.18)`).

### Chips & Status Badges
- Fully rounded pills (`9999px`), `12px–13px` `Inter` Semibold.
- **Part:** Violet tint (`#ede9fe`) with `#6d4aff` text.
- **Service:** Aqua tint (`#cffafe`) with `#0e7490` text.
- **Action Chips:** Slate tint (`#f1f5f9`) with `#475569` text.
- **From Filters:** Blue tint (`#dbeafe`) with `#1d4ed8` text.
- **May need:** Violet tint (`#ede9fe`) with `#6d4aff` text.

### Icons
- **Material Symbols Rounded** (filled, two-tone) seated inside circular badges filled with the corresponding **Group Colour World** gradient.

### Inputs, Checkboxes & Lists
- **Input Fields:** `16px` rounded white glass surfaces with subtle `1px` `#1a1837` (10% opacity) borders, transitioning to `#6d4aff` with a soft focus ring on active state.
- **Checkboxes & Radio Buttons:** `6px` rounded (checkbox) or circular (radio), filling with `#6d4aff` when selected.
- **Lists:** Clean vertical stacks with `12px–16px` row gaps; avoid heavy horizontal dividers in favour of subtle glassmorphic row hover states.