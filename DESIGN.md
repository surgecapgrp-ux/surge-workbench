---
name: Surge Workbench
description: Evidence-bound MCA underwriting tools for Surge Capital Group, in the supplied Surge interface kit.
colors:
  harbor: "#102E38"
  harbor-raised: "#1B414C"
  current: "#008A79"
  mint: "#7CE6C3"
  paper: "#F2F7F5"
  white: "#FFFFFF"
  muted: "#52656B"
  control: "#70828A"
  line: "#D8E2DE"
  selection: "#E5F2EE"
  neutral-tint: "#EEF2F3"
  sidebar-quiet: "#A8C2C6"
  accepted: "#176447"
  accepted-tint: "#E8F4EC"
  review: "#855000"
  review-tint: "#FFF4D6"
  error: "#A12832"
  error-tint: "#FDECEE"
typography:
  display:
    fontFamily: "Arial, Helvetica, sans-serif"
    fontSize: "clamp(1.6875rem, 1rem + 1.75vw, 2.5rem)"
    fontWeight: 700
    lineHeight: 1.1
    letterSpacing: "-0.025em"
  headline:
    fontFamily: "Arial, Helvetica, sans-serif"
    fontSize: "1.5rem"
    fontWeight: 700
    lineHeight: 1.25
    letterSpacing: "-0.4px"
  title:
    fontFamily: "Arial, Helvetica, sans-serif"
    fontSize: "1rem"
    fontWeight: 700
    lineHeight: 1.5
  body:
    fontFamily: "Arial, Helvetica, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 400
    lineHeight: 1.4286
    fontFeature: "tnum, lnum"
  label:
    fontFamily: "Arial, Helvetica, sans-serif"
    fontSize: "0.75rem"
    fontWeight: 700
    lineHeight: 1.5
    letterSpacing: "0.8px"
  metadata:
    fontFamily: "Arial, Helvetica, sans-serif"
    fontSize: "0.75rem"
    fontWeight: 400
    lineHeight: 1.5
  mono:
    fontFamily: "ui-monospace, SFMono-Regular, monospace"
    fontSize: "0.75rem"
    fontWeight: 400
    lineHeight: 1.5
rounded:
  badge: "4px"
  control: "6px"
  panel: "8px"
  dialog: "12px"
spacing:
  "1": "4px"
  "2": "8px"
  "3": "12px"
  "4": "16px"
  "5": "24px"
  "6": "32px"
  "7": "48px"
  "8": "64px"
components:
  button-primary:
    backgroundColor: "{colors.harbor}"
    textColor: "{colors.white}"
    typography: "{typography.body}"
    rounded: "{rounded.control}"
    padding: "8px 14px"
    height: "36px"
  button-primary-hover:
    backgroundColor: "{colors.harbor-raised}"
    textColor: "{colors.white}"
  button-secondary:
    backgroundColor: "{colors.white}"
    textColor: "{colors.harbor}"
    rounded: "{rounded.control}"
    padding: "8px 14px"
    height: "36px"
  button-secondary-hover:
    backgroundColor: "{colors.paper}"
  button-subtle:
    textColor: "{colors.muted}"
    rounded: "{rounded.control}"
    padding: "8px 14px"
  button-danger:
    backgroundColor: "{colors.white}"
    textColor: "{colors.error}"
    rounded: "{rounded.control}"
    padding: "8px 14px"
  input:
    backgroundColor: "{colors.white}"
    textColor: "{colors.harbor}"
    typography: "{typography.body}"
    rounded: "{rounded.control}"
    padding: "10px 11px"
  nav-item:
    textColor: "{colors.line}"
    rounded: "5px"
    padding: "10px"
    height: "44px"
  nav-item-active:
    backgroundColor: "{colors.selection}"
    textColor: "{colors.harbor}"
  badge-neutral:
    backgroundColor: "{colors.neutral-tint}"
    textColor: "{colors.muted}"
    rounded: "{rounded.badge}"
    padding: "4px 8px"
  badge-accepted:
    backgroundColor: "{colors.accepted-tint}"
    textColor: "{colors.accepted}"
    rounded: "{rounded.badge}"
    padding: "4px 8px"
  badge-review:
    backgroundColor: "{colors.review-tint}"
    textColor: "{colors.review}"
    rounded: "{rounded.badge}"
    padding: "4px 8px"
  badge-error:
    backgroundColor: "{colors.error-tint}"
    textColor: "{colors.error}"
    rounded: "{rounded.badge}"
    padding: "4px 8px"
  panel:
    backgroundColor: "{colors.white}"
    rounded: "{rounded.panel}"
    padding: "20px"
---

# Design System: Surge Workbench

<!-- impeccable:design-map -->
Name: Surge Workbench
Colors: primary: harbor #102E38; secondary: mint #7CE6C3; neutral: paper #F2F7F5; status: accepted #176447; primary: harbor-raised #1B414C; primary: current #008A79; neutral: white #FFFFFF (+11 more in the sidecar)
Fonts: Arial (display, headline, title, body, label, metadata); ui-monospace (mono)
Spacing: 1 4px, 2 8px, 3 12px, 4 16px, 5 24px, 6 32px, 7 48px, 8 64px
Radius: badge 4px, control 6px, panel 8px, dialog 12px
North Star: "The Harbor Chart"
Rules:
- The Marker Rule. Current teal marks; it never speaks.
- The One Meaning Rule. Each status pair means exactly one thing.
- The Paper, Not Grey Rule. Neutral grounds carry the green tint of Paper (#F2F7F5).
- The Tabular Rule. Every number that can sit above or beside another number uses `font-variant-numeric: tabular-nums lining-nums` and is right-aligned in tables.
- The rem Rule. All type sizes are written in `rem` against a 100% root, with `body` at 0.875rem.
- The Flat-By-Default Rule. Panels, cards, tables and stats never carry a shadow.
Elevation:
- Dialog: 0 25px 80px #102E3830
- Float: 0 8px 30px #102E3830
- Pressed tab: 0 1px 3px #1232
Don't:
- Don't put Current teal behind small white text or use it as a text color.
- Don't add shadows to panels, cards, tables or stat groups.
- Don't introduce a second type family for UI text.
- Don't use a status color for decoration or brand emphasis.
- Don't add new exparsed-dialect tokens (Inter, 12–16px radii, soft layered shadows, dark theme) to the Desk or to new surfaces.
- Don't use Mint on light grounds.
Do:
- Do use Harbor (#102E38) for all body text and primary buttons, on Paper (#F2F7F5) or white grounds.
- Do mark the current location or key result with Current (#008A79) as a 3–4px edge or rule.
- Do set every aligned number in `tabular-nums lining-nums` and right-align numeric columns.
- Do write sizes in `rem` and keep body text at 0.875rem.
- Do use the shared focus treatment: a 2px Harbor outline at 2px offset with a 2px white halo.
- Do support `forced-colors: active` by mapping tokens to system colors, as the Desk does today.
- (+1 more)
Map: workbench/desk/brand/tokens.reference.json
Map: workbench/desk/style.css
Full: .impeccable/design-full.md (read a section when you need its detail)
