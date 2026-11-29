---
name: Roam Dominion
colors:
  surface: '#fdf8ff'
  surface-dim: '#ded6f3'
  surface-bright: '#fdf8ff'
  surface-container-lowest: '#ffffff'
  surface-container-low: '#f7f1ff'
  surface-container: '#f2ebff'
  surface-container-high: '#ece4ff'
  surface-container-highest: '#e6defc'
  on-surface: '#1d192e'
  on-surface-variant: '#474554'
  inverse-surface: '#322d44'
  inverse-on-surface: '#f4eeff'
  outline: '#787586'
  outline-variant: '#c8c4d7'
  surface-tint: '#5847d2'
  primary: '#5341cd'
  on-primary: '#ffffff'
  primary-container: '#6c5ce7'
  on-primary-container: '#faf6ff'
  inverse-primary: '#c6bfff'
  secondary: '#a83639'
  on-secondary: '#ffffff'
  secondary-container: '#ff7675'
  on-secondary-container: '#720b16'
  tertiary: '#006461'
  on-tertiary: '#ffffff'
  tertiary-container: '#007f7c'
  on-tertiary-container: '#d9fffc'
  error: '#ba1a1a'
  on-error: '#ffffff'
  error-container: '#ffdad6'
  on-error-container: '#93000a'
  primary-fixed: '#e4dfff'
  primary-fixed-dim: '#c6bfff'
  on-primary-fixed: '#160066'
  on-primary-fixed-variant: '#4029ba'
  secondary-fixed: '#ffdad8'
  secondary-fixed-dim: '#ffb3b0'
  on-secondary-fixed: '#410006'
  on-secondary-fixed-variant: '#881d24'
  tertiary-fixed: '#5af9f3'
  tertiary-fixed-dim: '#2edcd7'
  on-tertiary-fixed: '#00201f'
  on-tertiary-fixed-variant: '#00504e'
  background: '#fdf8ff'
  on-background: '#1d192e'
  surface-variant: '#e6defc'
typography:
  display-lg:
    fontFamily: Plus Jakarta Sans
    fontSize: 40px
    fontWeight: '700'
    lineHeight: 48px
    letterSpacing: -0.03em
  display-lg-mobile:
    fontFamily: Plus Jakarta Sans
    fontSize: 30px
    fontWeight: '700'
    lineHeight: 38px
    letterSpacing: -0.02em
  headline-lg:
    fontFamily: Plus Jakarta Sans
    fontSize: 32px
    fontWeight: '700'
    lineHeight: 40px
    letterSpacing: -0.025em
  headline-lg-mobile:
    fontFamily: Plus Jakarta Sans
    fontSize: 24px
    fontWeight: '700'
    lineHeight: 32px
    letterSpacing: -0.02em
  headline-md:
    fontFamily: Plus Jakarta Sans
    fontSize: 22px
    fontWeight: '600'
    lineHeight: 30px
    letterSpacing: -0.015em
  headline-sm:
    fontFamily: Plus Jakarta Sans
    fontSize: 18px
    fontWeight: '600'
    lineHeight: 26px
    letterSpacing: -0.01em
  body-lg:
    fontFamily: Inter
    fontSize: 16px
    fontWeight: '400'
    lineHeight: 26px
    letterSpacing: -0.005em
  body-md:
    fontFamily: Inter
    fontSize: 14px
    fontWeight: '400'
    lineHeight: 22px
    letterSpacing: 0em
  body-sm:
    fontFamily: Inter
    fontSize: 12px
    fontWeight: '400'
    lineHeight: 18px
    letterSpacing: 0.01em
  label-lg:
    fontFamily: Plus Jakarta Sans
    fontSize: 14px
    fontWeight: '600'
    lineHeight: 20px
    letterSpacing: 0.02em
  label-md:
    fontFamily: Plus Jakarta Sans
    fontSize: 12px
    fontWeight: '600'
    lineHeight: 16px
    letterSpacing: 0.03em
  label-sm:
    fontFamily: Plus Jakarta Sans
    fontSize: 10px
    fontWeight: '700'
    lineHeight: 14px
    letterSpacing: 0.05em
rounded:
  sm: 0.25rem
  DEFAULT: 0.5rem
  md: 0.75rem
  lg: 1rem
  xl: 1.5rem
  full: 9999px
spacing:
  gutter: 1.5rem
  margin: 2.5rem
  space-xs: 0.25rem
  space-sm: 0.5rem
  space-md: 1rem
  space-lg: 1.5rem
  space-xl: 2.5rem
---

## Brand & Style

This design system establishes an ultra-refined digital automotive library console. It merges the serene, editorial typography and tactile immersion of premium reading applications with the dynamic curation and atmospheric depth of contemporary audio streaming platforms. 

The aesthetic is built around soft glassmorphism, ethereal ambient illumination, and vibrant automotive brand identities. The experience evokes tranquility, curated prestige, and technical precision. The interface acts as an ambient canvas: translucent frosted layers, warm layered lighting, and glowing indicators turn utilitarian glovebox manuals, service logs, and registration ledgers into an elevated collector’s catalog.

## Colors

The palette balances a warm, iridescent light canvas with distinctive maker ecosystems and radiant status signals.

### Canvas & Base Architecture
- **Primary Ambient Base:** Starts with an ethereal gradient flowing from soft lavender (`#F4F1FF`) to radiant peach (`#FFF4EC`).
- **Glass Panel Surface:** Translucent pure white (`rgba(255, 255, 255, 0.68)`) paired with a high-reflection highlight border (`rgba(255, 255, 255, 0.85)`).
- **Text & Structure Neutral:** Deep night violet (`#1A162B`) for crisp legibility, avoiding harsh achromatic black. Secondary text uses a balanced violet-slate (`#5C5577`).

### Automotive Maker Worlds
Individual document suites adapt subtle ambient glows and tinting according to automotive origin:
- **Toyota:** Coral Amber (`#FF6B4A` to `#FFA048`)
- **Honda:** Blue Violet (`#4D5BF7` to `#7B42F6`)
- **Nissan:** Teal Mint (`#00B894` to `#00CEC9`)
- **Specialty / Other:** Pink Orange (`#FF477E` to `#FF8E53`)

### Luminous Status Spectrum
Status badges feature high-chroma illumination, pairing soft background tints with high-contrast text and a signature outer bloom:
- **Ready:** Mint (`#00C896`, background `rgba(0, 200, 150, 0.12)`, bloom `rgba(0, 200, 150, 0.28)`)
- **Needs You:** Sunshine Amber (`#FFAB00`, background `rgba(255, 171, 0, 0.14)`, bloom `rgba(255, 171, 0, 0.35)`)
- **Already in Library:** Slate (`#7E8B9B`, background `rgba(126, 139, 155, 0.12)`, bloom `rgba(126, 139, 155, 0.2)`)
- **Not in Catalogue / Wrong Car:** Coral (`#FF5252`, background `rgba(255, 82, 82, 0.14)`, bloom `rgba(255, 82, 82, 0.35)`)
- **Could Not Read:** Rose (`#E84393`, background `rgba(232, 67, 147, 0.14)`, bloom `rgba(232, 67, 147, 0.35)`)
- **Reading:** Electric Blue (`#0984E3`, background `rgba(9, 132, 227, 0.14)`, bloom `rgba(9, 132, 227, 0.4)`)

## Typography

The typographic hierarchy juxtaposes the rhythmic, contemporary character of Plus Jakarta Sans for displays, headers, and navigation chips with the clinical legibility of Inter for body text, metadata readouts, and document inspection viewports.

- **Headlines & Display:** Set tightly tracked with expressive geometric curves, establishing an editorial feel reminiscent of high-end automotive publications and contemporary digital reading apps.
- **Body & Continuous Reading:** Inter provides high micro-legibility for vehicle specifications, technical schematics, and dense indexing.
- **Labels & Microcopy:** Formatted in uppercase or elevated weight with loose tracking (`0.02em` to `0.05em`) to retain legibility across translucent and glowing backdrops.

## Layout & Spacing

The layout is built upon a 12-column responsive fluid grid designed to display multi-format vehicle documentation, shelf layouts, and inspection drawers.

- **Desktop (1200px+):** 12 columns with 24px (`1.5rem`) gutters and generous 40px (`2.5rem`) outer canvas margins. Features a fixed sidebar navigation console alongside a floating fluid shelf.
- **Tablet (768px - 1199px):** 8 columns with 20px gutters and 32px canvas margins. Shelves collapse into a two-column interactive card flow.
- **Mobile (< 768px):** 4 columns with 16px gutters and 16px margins. Document shelves become smooth, horizontally scrollable carousels with sticky floating actions.

## Elevation & Depth

Visual depth is achieved through translucent glassmorphic layering, subtle rim highlights, and chromatic backdrops rather than muddy drop shadows.

- **Ambient Background Layer:** Large radial gradients in violet, coral, and aqua create diffuse light pools behind the content surface.
- **Surface Elevation 1 (Cards, Shelves):** Background `rgba(255, 255, 255, 0.62)`, backdrop blur of `20px`, enclosed by a 1px border of `rgba(255, 255, 255, 0.8)`. Shadow: `0 8px 32px -4px rgba(108, 92, 231, 0.08)`.
- **Surface Elevation 2 (Floating Action Bars, Modal Drawers):** Background `rgba(255, 255, 255, 0.82)`, backdrop blur of `28px`, bordered with `rgba(255, 255, 255, 0.9)`. Shadow: `0 16px 40px -8px rgba(108, 92, 231, 0.14)`.
- **Status Bloom:** Glow indicators feature layered shadows tinted directly to their identity color (e.g., Mint: `0 0 16px rgba(0, 200, 150, 0.45)`).

## Shapes

The design system uses a rounded shape language (`roundedness: 2`) to balance software precision with the organic forms of high-end car interiors.

- **Base Radius:** Standard components (input boxes, menu cells, items) adopt an `8px` (`0.5rem`) corner radius.
- **Container Radius:** Primary cards, reading preview viewports, and floating toolbars use `16px` (`1rem`).
- **Surface & Modal Sheets:** Major glass canvases and bottom drawers use `24px` (`1.5rem`).
- **Luminous Badges & Chips:** Completely pill-shaped (`9999px`) to accentuate status glows and tactile affordance.

## Components

### Buttons
- **Primary:** Gradient fill adopting the brand's primary violet (`#6C5CE7` to `#8B7AFE`), white label typography, soft colored shadow (`0 4px 14px rgba(108, 92, 231, 0.35)`), with a transition toward elevated luminance on hover.
- **Secondary (Glass):** `rgba(255, 255, 255, 0.65)` fill with a 1px border of `rgba(255, 255, 255, 0.9)`, dark violet text, and a subtle lavender hover glow.
- **Ghost:** Minimal padding, transparent base, shifting to `rgba(108, 92, 231, 0.08)` on pointer focus.

### Luminous Status Chips
Pill-shaped tokens with an active inner glow and subtle colored edge:
- Constructed using `label-sm` tracking with a center-aligned flex layout.
- Prefixed with an illuminated 6px dot that radiates an ambient box-shadow matching the token color (e.g., Ready Mint dot creates an 8px diffuse aura).
- Backgrounds maintain a translucent tint (`12% - 14%` opacity) to sit cleanly on glass surfaces.

### Document & Manual Cards
- Built as tactile, vertical physical-digital hybrids reminiscent of streaming audio albums and book covers.
- The top-level thumbnail features a 3D book spine simulation with ambient maker-color tinting along the spine edge.
- The footer glass bar displays real-time reading progress with an electric blue track, manual publication date, and dynamic status chip.

### Input Fields & Search Bars
- Translucent white glass fields (`rgba(255, 255, 255, 0.7)`) with inset light reflections.
- Active focus smoothly expands an outer glow tinted to Honda blue-violet (`#6C5CE7`) at `25%` opacity, transitioning the border to solid white.

### Reading Document Reader Drawer
- Split-screen drawer floating over the ambient canvas. Left side houses the document canvas on a warm paper ground (`#FAF8F5`); right side displays an interactive inspector glass panel containing OCR text, search occurrences, and car maker metadata chips.