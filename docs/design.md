---
name: Nana
description: A quiet, paper-and-graphite workspace for notes, boards, and chat.
colors:
  canvas: "#0c0c0d"
  canvas-light: "#faf9f7"
  canvas-deep: "#080809"
  canvas-deep-light: "#f2f1ee"
  surface: "#131315"
  surface-light: "#ffffff"
  surface-raised: "#1b1b1e"
  surface-raised-light: "#f7f6f3"
  surface-sunken: "#0f0f10"
  surface-sunken-light: "#f3f2ef"
  line: "rgb(255 255 255 / 0.07)"
  line-light: "rgb(26 26 24 / 0.08)"
  line-strong: "rgb(255 255 255 / 0.18)"
  line-strong-light: "rgb(26 26 24 / 0.18)"
  ink: "#f5f5f4"
  ink-light: "#1a1a18"
  ink-secondary: "#a3a39e"
  ink-secondary-light: "#52524e"
  ink-muted: "#8a8a84"
  ink-muted-light: "#6b6b65"
  signal: "#ff7a54"
  signal-light: "#b7431e"
  signal-strong: "#ff9b7c"
  signal-strong-light: "#943314"
  signal-bright: "#ff7048"
  signal-bright-light: "#b7431e"
  signal-bright-strong: "#ff8a66"
  signal-bright-strong-light: "#9c3718"
  signal-soft: "rgb(255 112 72 / 0.12)"
  signal-soft-light: "rgb(183 67 30 / 0.08)"
  on-signal: "#1a0b06"
  on-signal-light: "#ffffff"
  warning: "#e3b25f"
  warning-light: "#855600"
  success: "#74c69d"
  success-light: "#1f6b45"
  danger: "#ff7b72"
  danger-light: "#b42318"
  on-danger: "#200a08"
  on-danger-light: "#ffffff"
  scrim: "rgb(0 0 0 / 0.66)"
  scrim-light: "rgb(20 20 18 / 0.36)"
  cover: "#09090a"
  cover-surface: "#121214"
  cover-line: "rgb(255 255 255 / 0.08)"
  cover-ink: "#f5f5f4"
  cover-muted: "#9b9b95"
  cover-signal: "#ff7a54"
typography:
  display:
    fontFamily: "Geist, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif"
    fontSize: "3rem"
    fontWeight: 600
    lineHeight: 1.02
    letterSpacing: "-0.035em"
  headline:
    fontFamily: "Geist, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif"
    fontSize: "2.125rem"
    fontWeight: 600
    lineHeight: 1.08
    letterSpacing: "-0.032em"
  title:
    fontFamily: "Geist, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif"
    fontSize: "1.0625rem"
    fontWeight: 600
    lineHeight: 1.35
    letterSpacing: "-0.015em"
  body:
    fontFamily: "Geist, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 400
    lineHeight: 1.75
  label:
    fontFamily: "Geist, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif"
    fontSize: "0.78125rem"
    fontWeight: 500
    lineHeight: 1.2
    letterSpacing: "-0.005em"
  mono:
    fontFamily: "Geist Mono, ui-monospace, SFMono-Regular, SF Mono, Menlo, Consolas, monospace"
    fontSize: "0.8125rem"
    fontWeight: 400
    lineHeight: 1.5
rounded:
  control: "6px"
  panel: "10px"
  sheet: "16px"
  task: "7px"
  badge: "5px"
  pill: "999px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "16px"
  lg: "24px"
  xl: "32px"
  page: "48px"
components:
  button-primary:
    backgroundColor: "{colors.signal-bright}"
    textColor: "{colors.on-signal}"
    rounded: "{rounded.control}"
    padding: "0 16px"
    height: "36px"
  button-primary-hover:
    backgroundColor: "{colors.signal-bright-strong}"
    textColor: "{colors.on-signal}"
    rounded: "{rounded.control}"
    padding: "0 16px"
    height: "36px"
  button-secondary:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.control}"
    padding: "0 16px"
    height: "36px"
  button-ghost:
    backgroundColor: "transparent"
    textColor: "{colors.ink-secondary}"
    rounded: "{rounded.control}"
    padding: "0 12px"
    height: "32px"
  button-danger:
    backgroundColor: "{colors.danger}"
    textColor: "{colors.on-danger}"
    rounded: "{rounded.control}"
    padding: "0 16px"
    height: "36px"
  input-default:
    backgroundColor: "{colors.surface-sunken}"
    textColor: "{colors.ink}"
    rounded: "{rounded.control}"
    padding: "0 14px"
    height: "40px"
  card-panel:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.panel}"
    padding: "16px"
  badge-outline:
    backgroundColor: "transparent"
    textColor: "{colors.ink-secondary}"
    rounded: "{rounded.badge}"
    padding: "2px 6px"
  nav-active:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.control}"
    padding: "0 12px"
    height: "32px"
  board-card:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.task}"
    padding: "12px"
---

# Design System: Nana

<!-- impeccable:design-map -->
Name: Nana
Colors: canvas #0c0c0d, canvas-light #faf9f7, canvas-deep #080809, canvas-deep-light #f2f1ee, surface #131315, surface-light #ffffff, surface-raised #1b1b1e, surface-raised-light #f7f6f3, surface-sunken #0f0f10, surface-sunken-light #f3f2ef (+38 more in the frontmatter)
Fonts: Geist (display, headline, title, body, label); Geist Mono (mono)
Spacing: xs 4px, sm 8px, md 16px, lg 24px, xl 32px, page 48px
Radius: control 6px, panel 10px, sheet 16px, task 7px, badge 5px, pill 999px
North Star: "The Graphite Desk"
Rules:
- The One Accent Rule. Ember is action, focus, selection, and progress.
- The Filled Ember Rule. Filled ember uses `signal-bright` with `on-signal`.
- The No Raw Colour Rule. Use the semantic utility, never a raw colour.
- The Flat Surface Rule. No gradients, grain, glass, glow, or serif faces.
- The Lane Colour Rule. Status dots are the only permanent colour in a board lane: Todo (`backlog`) is `ink-muted`, Next up is `warning`, In progress is `signal`, Done is `success`.
- The One Voice Rule. There is no display face, no separate label face, and no mono metadata.
- The Self-Hosted Font Rule. Font files live in `src/assets/fonts/` and are served from the app origin with CSP `font-src 'self'`.
- The Flat-By-Default Rule. Page-level cards never carry a shadow.
Elevation:
- Float: 0 16px 48px -16px rgb(0 0 0 / 0.7), 0 2px 8px -2px rgb(0 0 0 / 0.45)
Don't:
- Do not put a shadow on a page-level card; shadows belong to overlays.
- Do not nest cards.
- Don't use raw Tailwind colour families (`gray`, `stone`, `zinc`, `blue`, `amber`, `orange`) or `dark:` / `light:` variants.
- Don't add gradients, grain, glass, glow, serif faces, or a second accent family.
- Don't put shadows on page-level cards or frame route content in an outer card, border, radius, or inset.
- Don't use a centered `Dialog` for data entry or build a bespoke modal overlay.
- Don't set interface labels in mono, uppercase, or wide tracking; reserve `font-mono` for code, ids, URLs, and keyboard hints.
- Don't add emoji to UI copy or call the mascot a fox.
- Don't copy the auth cover onto a normal page with `canvas` or `ink`; it is theme-invariant and uses `cover` tokens.
Do:
- Do use the semantic token utilities and `PageShell` / `PageHeader` once per authenticated route.
- (+5 more)
Map: product.md
Map: frontend.md
Map: ai.md
Full: .impeccable/design-full.md (read a section when you need its detail)
