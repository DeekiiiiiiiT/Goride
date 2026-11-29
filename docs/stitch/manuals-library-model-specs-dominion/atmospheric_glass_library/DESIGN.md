---
name: Atmospheric Glass Library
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
  on-secondary-fixed: '#2c0051'
  on-secondary-fixed-variant: '#6900b3'
  tertiary-fixed: '#ffdad2'
  tertiary-fixed-dim: '#ffb4a2'
  on-tertiary-fixed: '#3c0700'
  on-tertiary-fixed-variant: '#862208'
  background: '#fcf8ff'
  on-background: '#1a1837'
  surface-variant: '#e3dfff'
typography:
  headline-hero:
    fontFamily: Plus Jakarta Sans
    fontSize: 40px
    fontWeight: '800'
    lineHeight: 48px
    letterSpacing: -0.03em
  headline-lg:
    fontFamily: Plus Jakarta Sans
    fontSize: 28px
    fontWeight: '700'
    lineHeight: 36px
    letterSpacing: -0.02em
  headline-section:
    fontFamily: Plus Jakarta Sans
    fontSize: 22px
    fontWeight: '700'
    lineHeight: 28px
    letterSpacing: -0.015em
  headline-card:
    fontFamily: Plus Jakarta Sans
    fontSize: 17px
    fontWeight: '700'
    lineHeight: 24px
    letterSpacing: -0.01em
  body-lg:
    fontFamily: Inter
    fontSize: 16px
    fontWeight: '400'
    lineHeight: 24px
  body-default:
    fontFamily: Inter
    fontSize: 15px
    fontWeight: '400'
    lineHeight: 22px
  body-sm:
    fontFamily: Inter
    fontSize: 13px
    fontWeight: '400'
    lineHeight: 18px
  label-md:
    fontFamily: Plus Jakarta Sans
    fontSize: 14px
    fontWeight: '600'
    lineHeight: 20px
    letterSpacing: 0.01em
  label-sm:
    fontFamily: Plus Jakarta Sans
    fontSize: 12px
    fontWeight: '700'
    lineHeight: 16px
    letterSpacing: 0.03em
  label-badge:
    fontFamily: Plus Jakarta Sans
    fontSize: 11px
    fontWeight: '700'
    lineHeight: 14px
    letterSpacing: 0.04em
rounded:
  sm: 0.25rem
  DEFAULT: 0.5rem
  md: 0.75rem
  lg: 1rem
  xl: 1.5rem
  full: 9999px
spacing:
  gutter: 1.5rem
  gutter-shelf: 2rem
  margin: 2.5rem
  margin-compact: 1.5rem
  space-xs: 0.25rem
  space-sm: 0.5rem
  space-md: 1rem
  space-lg: 1.5rem
  space-xl: 2.25rem
---

## Brand & Style

This design system expresses a cheerful, immersive, and luxurious digital library dedicated to automotive documentation and car ownership records. Drawing inspiration from modern editorial media platforms like Apple Books and Spotify, it treats technical vehicular literature not as stale industrial PDFs, but as tactile, treasured collector objects. 

The aesthetic blends **Glassmorphism** with **Tactile Depth** and **Vibrant Chromatic Gradients**:
- **Atmospheric Warmth:** Surfaces float over layered, luminous color fields—shifting from soft lavender into warm peach with ambient glowing orbs.
- **Dimensional Tactility:** Physical metaphors come alive through 3D book treatments, lacquered spine highlights, clear shelf runners, and layered translucent panels.
- **Editorial Legibility:** Playful, rounded display typography balanced against systematic, highly legible body typography to maintain utilitarian clarity while browsing dense car manuals.

## Colors

The palette delivers an uplifting, luminous experience anchored by a foundational purple-to-violet continuum alongside expressive automaker signature gradients.

### Canvas & Ambient Atmospheric Glows
- **Base Canvas:** Linear gradient from Soft Lavender (`#f4f1ff`) at 0% to Warm Peach (`#fff4ec`) at 100%.
- **Atmospheric Under-Glows:** Absolute-positioned blurred orbs placed beneath glass layers:
  - Violet Glow: `#7c5cff` at 12% opacity (blur radius: 120px)
  - Coral Glow: `#ff7a59` at 10% opacity (blur radius: 100px)
  - Aqua Glow: `#22d3ee` at 10% opacity (blur radius: 100px)

### Text & Interface Tokens
- **Heading Neutral (Deep Ink):** `#1d1b3a` — High-contrast, near-black ink with violet undertones.
- **Body Neutral (Soft Ink):** `#5e5b7a` — Calm, readable secondary slate-purple.
- **Muted / Border Ink:** `#8d8aab` — Subdued labels, placeholders, and meta indicators.

### Action Gradients
- **Primary Brand Gradient:** Linear gradient 135deg from Vivid Violet (`#6d4aff`) to Radiant Orchid (`#a855f7`).
- **Interactive Pill Glow:** Accompanying drop shadow `0 8px 24px -4px rgba(109, 74, 255, 0.40)`.

### Maker Color Worlds
Used for shelf ribbons, spine accents, collection card badges, and branded category headers:
- **Toyota (Sunset Coral):** Linear gradient 135deg from `#ff5f6d` to `#ffc371`.
- **Honda (Electric Azure):** Linear gradient 135deg from `#4776e6` to `#8e54e9`.
- **Nissan (Verdant Mint):** Linear gradient 135deg from `#11998e` to `#38ef7d`.

### Status Indicators
- **Reading:** `#3b82f6` (Electric Blue) with a subtle sweeping linear-gradient sheen.
- **Waiting for you:** Text/Icon `#b45309`, Foreground `#ffb020`, Badge Surface `#fff3d6`.
- **Checked / Completed:** Text/Icon `#047857`, Foreground `#10b981`, Badge Surface `#dcfce7`.
- **Stopped / Archived:** Text/Icon `#475569`, Foreground `#94a3b8`, Badge Surface `#f1f5f9`.
- **Rejected / Alert:** Text/Icon `#be123c`, Foreground `#f43f5e`, Badge Surface `#ffe4e6`.
- **Empty / Placeholder:** Border `#c4b5fd` (1.5px dashed), Surface `rgba(196, 181, 253, 0.12)`.

## Typography

The type scale combines the rounded, welcoming geometries of **Plus Jakarta Sans** for titles, navigation items, brand touches, and card headlines with the clinical legibility of **Inter** for descriptions, vehicle specifications, and tabular meta-information.

- **Hero & Title Display:** Used for library greeting, model manual focus, and featured showcases. Always weighted 700 or 800 with tighter letter tracking to preserve presence against colorful glass backgrounds.
- **Section & Shelf Titles:** 22px Bold drives content discoverability across horizontal media rows.
- **Cards & Manual Labels:** 17px Bold delivers instant recognition of model years and manual versions at browsing velocity.
- **Body & Microcopy:** Inter is deployed across standard reading sizes (15px and 13px), ensuring VIN numbers, page counts, and maintenance logs are sharp.

## Layout & Spacing

The library interface is optimized for desktop web browsing at 1440px with a responsive desktop-first framework:

### Shell Structure
- **Persistent Floating Glass Sidebar:** Fixed width of `280px` floating with `24px` margins from top, left, and bottom edges.
- **Main Viewing Stage:** Flexible content area occupying the remainder of the 1440px canvas, padded with `2.5rem` margins and max-width constrained to `1120px` internally.
- **Shelf Matrix:** Book covers are arranged in 4-column fluid grids or continuous horizontal rail carousels utilizing a dedicated `2rem` shelf gutter (`gutter-shelf`) to provide ample breathing space for 3D manual drop-shadows.

### Rhythmic Scale
Vertical sections cascade with `space-xl` gaps, while related micro-elements (such as maker badges, page progress, and title clusters) group tightly using `space-xs` and `space-sm`.

## Elevation & Depth

Visual depth is achieved through an optical fusion of frosted glass panels, ambient colored under-shadows, and skeuomorphic book glosses.

### 1. Glass Tiering
- **Primary Glass Surface (Floating Sidebar & Modals):**  
  Background `rgba(255, 255, 255, 0.72)`, backdrop-filter `blur(20px)`, border `1px solid rgba(255, 255, 255, 0.60)`.
- **Secondary Glass Surface (Sub-panels & Shelf Headers):**  
  Background `rgba(255, 255, 255, 0.45)`, backdrop-filter `blur(12px)`, border `1px solid rgba(255, 255, 255, 0.40)`.

### 2. Chromatic Elevation Shadows
Panels do not use dead grey shadows; drop shadows inherit the brand violet signature:
- **Floating Panel Shadow:** `0 20px 40px -12px rgba(109, 74, 255, 0.18)`
- **Hover / Active Rise:** `0 28px 56px -16px rgba(109, 74, 255, 0.28)`

### 3. Tactile 3D Manual Depth
Book covers utilize realistic book spine physics:
- **Cover Drop Shadow:** `6px 12px 24px -4px rgba(29, 27, 58, 0.22), 2px 4px 8px -2px rgba(29, 27, 58, 0.14)`.
- **Spine Ridge:** A 12px left vertical gradient band transitioning from `rgba(0,0,0,0.18)` through `rgba(255,255,255,0.25)` to transparent, simulating the curve of a physical binding.
- **Gloss Film Overcoat:** A diagonal linear overlay from top-left `rgba(255,255,255,0.30)` to bottom-right `rgba(255,255,255,0.00)`.

## Shapes

The shape vocabulary emphasizes friendliness, organic curvature, and premium handheld hardware ergonomics:
- **Panels & Canvases:** `24px` border radius (`rounded-xl` variant override for structural glass tiles).
- **Interactive Controls & Buttons:** Fully curved pill shapes (`rounded-full` / `9999px`) to invite touch and cursor interaction.
- **Car Manual Volumes (3:4 ratio):** Outer bounds use a soft `8px` corner radius on the right edge, paired with an authentic `2px` nearly-flat radius on the left spine binding edge.
- **Badges & Meta Chips:** `100px` pill contours for fluid state comprehension.

## Components

### 1. Manual Book Covers (3:4 Aspect Ratio)
- **Geometry:** Height 240px, width 180px.
- **Structure:** Inner high-res cover art framed by a spine strip on the left edge.
- **Specular Layer:** Semi-transparent top highlight simulating lamination.
- **Interactions:** On hover, scales to `1.04`, elevates with an amplified shadow, and rotates slightly (`perspective(1000px) rotateY(-4deg)`).

### 2. Glass Shelf Boards
- **Appearance:** A floating horizontal plinth anchored beneath manual covers featuring a maker-branded micro-gradient runner ribbon (2px height) on the top rim.
- **Composition:** Houses the maker logo, collection name, year filters, and manual count chips.

### 3. Dominant Brand Tile & Navigation Sidebar
- **Brand Tile:** Positioned at top of the sidebar. Deep violet gradient background, white embossed typographic logo, and high-gloss inner border.
- **Navigation Items:** Rounded 12px glass links with icon badges. Active link state: `rgba(109, 74, 255, 0.12)` background with violet text and glowing indicator pip.

### 4. Status Badges & Chips
- **Geometry:** 24px height, full-pill radius, horizontal padding of 10px.
- **Reading Badge:** Electric blue pill with an animated sliding white gloss ray (`shimmer` effect) across its surface.
- **Waiting For You Badge:** Warm amber chip (`#fff3d6`) with `#b45309` typography and a circular warning dot.
- **Checked Badge:** Mint chip (`#dcfce7`) with `#047857` typography and a tiny check icon.

### 5. Glowing Pill Buttons
- **Primary:** Violet gradient fill (`#6d4aff` to `#a855f7`), white bold text, `0 8px 24px -4px rgba(109, 74, 255, 0.40)` glow shadow.
- **Secondary Glass:** White translucent fill (`rgba(255,255,255,0.75)`), Deep Ink text, 1px border (`rgba(255,255,255,0.80)`), resting shadow `0 4px 12px rgba(29,27,58,0.06)`.

### 6. Search & Filter Bar
- **Input:** 48px height, full glass capsule (`rgba(255,255,255,0.85)`), 20px blur, with soft ink placeholder and leading magnifying glass icon tinted in Dominion violet.