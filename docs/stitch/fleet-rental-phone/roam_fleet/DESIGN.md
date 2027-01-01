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
  display-lg:
    fontFamily: Plus Jakarta Sans
    fontSize: 28px
    fontWeight: '700'
    lineHeight: 34px
    letterSpacing: -0.02em
  headline-lg:
    fontFamily: Plus Jakarta Sans
    fontSize: 24px
    fontWeight: '700'
    lineHeight: 30px
    letterSpacing: -0.015em
  top-bar-title:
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
  title-sm:
    fontFamily: Plus Jakarta Sans
    fontSize: 15px
    fontWeight: '600'
    lineHeight: 20px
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
  small-print:
    fontFamily: Inter
    fontSize: 13px
    fontWeight: '400'
    lineHeight: 18px
  label-lg:
    fontFamily: Plus Jakarta Sans
    fontSize: 15px
    fontWeight: '600'
    lineHeight: 20px
  label-chip:
    fontFamily: Plus Jakarta Sans
    fontSize: 13px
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
  gutter: 1rem
  margin: 1.25rem
  space-xs: 0.25rem
  space-sm: 0.5rem
  space-md: 1rem
  space-lg: 1.25rem
  space-xl: 1.5rem
---

## Brand & Style

This design system powers a bright, colourful, and premium consumer mobile experience for vehicle and fleet rentals, designed for a 390px-wide viewport. It draws inspiration from the clarity and warmth of modern travel, fintech, and airline applications—balancing effortless usability with an optimistic, energetic aesthetic.

The visual language blends **Modern Consumer Minimalism** with **Soft Atmospheric Depth**. Crisp white surfaces float over a cool, airy canvas accented by a gentle pastel wash, while high-contrast ink typography and vibrant, purposeful status indicators keep operational details scannable at a glance. Every interaction feels tactile, responsive, and trustworthy, evoking the confidence of booking a flight or managing a modern digital wallet.

## Colors

The palette is anchored in `light` mode, pairing a cool, luminous canvas with electric indigo and bright sky accents.

- **Canvas & Atmospheric Wash:** The base canvas is `#f7f8fc`. Across the top `280px` of the viewport, a soft colour wash transitions from periwinkle (`#e0e7ff`) through sky (`#e0f2fe`) to blush (`#fce7f3`), fading seamlessly into the `#f7f8fc` canvas. A subtle soft violet (`#8b5cf6`) glow sits at 10% opacity in the top-right corner.
- **Surfaces:** Primary cards are pure white (`#ffffff`). Inner panels and nested groupings use light lavender (`#f5f6fe`).
- **Primary Gradient ("Roam dusk"):** A linear gradient from electric indigo (`#4f46e5`) to bright sky (`#0ea5e9`), reserved for primary actions and key brand moments.
- **Typography & Borders:** Headings use deep ink (`#0b1026`), body copy uses slate (`#475569`), and small print uses muted slate (`#64748b`). Hairline dividers use `#e9ecf5`, card borders use `#eef0f6`, and secondary button borders use `#d7dbe8`.
- **Semantic Status Palette:**
  - **Booked:** Indigo `#4338ca` text/icon on `#e0e7ff`
  - **Out:** Emerald `#047857` text/icon on `#d1fae5`
  - **Overdue:** Rose `#be123c` text/icon on `#ffe4e6`
  - **Returned:** Sky `#0369a1` text/icon on `#e0f2fe`
  - **Cancelled:** Slate `#334155` text/icon on `#f1f5f9`
  - **In the shop:** Amber `#b45309` text/icon on `#fef3c7`
  - **Free:** Emerald `#047857` text/icon with an emerald outline on a transparent/white surface

## Typography

The type system pairs **Plus Jakarta Sans** for headings, UI labels, and all numerical values with **Inter** for body copy and secondary descriptions.

- **Tabular Figures:** Every number—including prices, dates, mileages, durations, and counts—must use `Plus Jakarta Sans` with `font-variant-numeric: tabular-nums` enabled so columns and counters align cleanly without jitter.
- **Hierarchy:** Top bar titles are set at `20px` bold (`#0b1026`), card titles at `17px` bold (`#0b1026`), standard body text at `15px` (`#475569`), and small print or metadata at `13px` (`#64748b`).

## Layout & Spacing

Designed specifically for a `390px`-wide mobile viewport, the layout uses a single-column fluid grid with `20px` (`1.25rem`) horizontal screen margins and `16px` (`1rem`) vertical gutters between stacked cards.

- **Card & Panel Rhythm:** Primary cards use `20px` (`space-lg`) internal padding. Nested elements within cards use `12px` to `16px` (`space-md`) gaps, while compact metadata rows use `4px` (`space-xs`) or `8px` (`space-sm`) spacing.
- **Responsive Adaptation:** On wider viewports (tablet or desktop), the `390px` mobile column should remain centered as a focusedapp shell or expand into a multi-column card grid while preserving the `16px` gutter and `20px` card padding.

## Elevation & Depth

Depth is achieved through a combination of **tinted ambient shadows**, **crisp hairline borders**, and **atmospheric background washes** rather than heavy dark drop shadows.

- **Cards:** Pure white (`#ffffff`) cards sit above the `#f7f8fc` canvas with a `1px` solid `#eef0f6` border and a soft, indigo-tinted ambient shadow: `0 20px 40px -20px rgba(79, 70, 229, 0.25)`.
- **Primary Actions:** Primary buttons using the Roam dusk gradient cast a focused, colourful glow: `0 10px 24px -8px rgba(79, 70, 229, 0.45)`.
- **Inner Panels:** Nested `#f5f6fe` panels sit flush within cards without shadows, relying on tonal contrast to establish hierarchy.

## Shapes

The shape language is friendly, modern, and generously rounded, softening technical fleet data into an approachable consumer experience.

- **Cards:** `24px` border radius.
- **Inner Panels & Placeholders:** `16px` border radius.
- **Buttons & Inputs:** `14px` border radius.
- **Status Chips & Badges:** Fully rounded pills (`9999px` border radius).

## Components

- **Buttons:** All primary and secondary buttons are `52px` tall with `14px` rounded corners and `15px` semibold `Plus Jakarta Sans` labels.
  - **Primary:** Uses the Roam dusk gradient (`#4f46e5` to `#0ea5e9`), white text (`#ffffff`), and the `0 10px 24px -8px rgba(79, 70, 229, 0.45)` glow.
  - **Secondary:** Pure white (`#ffffff`) background, `1.5px` solid `#d7dbe8` border, and deep ink (`#0b1026`) text.
- **Status Chips:** Fully rounded pills (`9999px`), `13px` semibold `Plus Jakarta Sans`, containing a leading `16px` rounded Material Symbols outline icon + single-word or short status label. Use the exact semantic colour pairings defined in the Colors section (Booked, Out, Overdue, Returned, Cancelled, In the shop, Free).
- **Cards:** Pure white (`#ffffff`), `24px` rounded corners, `1px` `#eef0f6` border, `20px` padding, and the indigo-tinted ambient shadow. Inner groupings use `#f5f6fe` panels with `16px` corners.
- **Icons & Media Placeholders:** Use rounded **Material Symbols** (outline style) throughout. Do not use photographic images or faces; represent vehicles, user avatars, or media slots with light-grey (`#eef0f5`) rounded boxes (`16px` radius) containing a centered outline icon.
- **Lists:** Clean vertical stacks separated by `1px` `#e9ecf5` hairline dividers or `12px`–`16px` gaps inside `#f5f6fe` inner panels.
- **Input Fields:** `52px` height, `14px` rounded corners, `#ffffff` or `#f5f6fe` fill, `1px` `#d7dbe8` border (shifting to `#4f46e5` on focus), `15px` `Inter` text, and `13px` `#64748b` helper/small print.
- **Checkboxes & Radio Buttons:** `20px`–`22px` touch-friendly controls with `6px` rounded corners for checkboxes and full circles for radios, using `#4f46e5` when selected and `#d7dbe8` borders when unselected.