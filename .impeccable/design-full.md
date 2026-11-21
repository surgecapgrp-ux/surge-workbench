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

## Overview

**Creative North Star: "The Harbor Chart"**

A nautical chart is a working document. It has a deep, steady frame, fine and exact markings, and a single guiding color that shows you where the channel runs. Surge Workbench reads the same way. The Harbor navy frame (the sidebar, the shell bar and primary actions) holds the work steady. Paper and white surfaces carry the ledger. Hairline rules and tabular figures do the measuring. Current teal is the channel marker: it points to where you are and what matters, and it never decorates.

The mood is **calm but warm**. The precision is non-negotiable: flat surfaces, 1px rules, aligned numbers, and status colors that mean one thing each. The warmth comes from the green-tinted Paper canvas instead of grey, soft Selection tints instead of hard inversions, and Current teal markers on active and important elements. Mint appears only on dark Harbor ground, as a live-status dot, the active-tab underline and text selection. Density suits a desktop underwriting workday: 14px body text, 36px controls, 12–16px table cells.

This file documents the Review Desk, which follows the supplied Surge interface kit (`workbench/desk/brand/tokens.reference.json`, applied in `workbench/desk/style.css`) and is the canonical dialect. **Known divergence:** exparsed currently uses its own dialect, with Inter and IBM Plex Mono, Current-filled primary buttons, layered soft shadows, 12–16px radii and a dark theme. That is recorded drift, not an alternative standard. New work in exparsed should move toward this file.

**Key Characteristics:**
- A Harbor navy frame with Paper and white working surfaces. Light theme only.
- Arial throughout, with tabular lining figures wherever numbers align.
- Flat at rest. Shadows appear only on things that float above the page (dialogs, toasts, popovers).
- Current teal as a marker (a border, rule or indicator), never as body text or a fill behind small white text.
- Four status pairs (neutral, accepted, review, error), each a dark foreground on its own light tint.
- Gently curved corners: 6px controls, 8px panels.

## Colors

A deep navy-and-teal palette from the Surge brand, warmed by a green-tinted Paper canvas and kept honest by four strictly semantic status pairs.

### Primary
- **Harbor** (#102E38): The brand's anchor. It is the text color for everything, the sidebar and shell-bar ground, the primary button fill and the focus ring. Harbor-raised (#1B414C) is its hover state on dark ground.
- **Current** (#008A79): The channel marker. It is the active nav item's left edge, the report header's top rule, the left border of notes and the engine summary, and the hover border on view cards. It reaches only 4.3:1 against white, so it marks things rather than speaking.

### Secondary
- **Mint** (#7CE6C3): Light on dark. It is the live-status dot in the sidebar footer, the selected-tab underline in the shell bar, the text-selection highlight, and the brand-link focus ring on Harbor.

### Neutral
- **Paper** (#F2F7F5): The page canvas, table header ground, hover row tint, modal footer and drop-zone fill.
- **White** (#FFFFFF): Panels, the top bar, inputs, secondary buttons and dialogs.
- **Muted** (#52656B): Secondary text, labels, captions, table headers and subtle buttons.
- **Control** (#70828A): Borders on inputs, selects and buttons, which is the 3:1 stroke for interactive edges.
- **Line** (#D8E2DE): Hairline dividers between panels, table rows and stat cells. Also the nav text color on Harbor.
- **Selection** (#E5F2EE): The active nav item ground and the avatar fill.
- **Neutral tint** (#EEF2F3): The ground of neutral badges.
- **Sidebar quiet** (#A8C2C6): Section labels and footer text on the Harbor sidebar.

### Status
- **Accepted** (#176447 on #E8F4EC): Confirmed or passing evidence.
- **Review** (#855000 on #FFF4D6): Needs a reviewer, unverified or a warning. The callout border is #D9BF85.
- **Error** (#A12832 on #FDECEE): Failures, breaks and destructive actions. Error toasts use Error as the fill.

### Named Rules
**The Marker Rule.** Current teal marks; it never speaks. Use it for borders, rules and indicators. Never use it for text or as a fill behind white text smaller than 18.66px bold.

**The One Meaning Rule.** Each status pair means exactly one thing. Never use Accepted green for a brand accent, Review amber for emphasis, or Error red for anything that isn't a failure or a destructive action.

**The Paper, Not Grey Rule.** Neutral grounds carry the green tint of Paper (#F2F7F5). Never introduce a cold grey canvas.

## Typography

**Display, Body and Label font:** Arial (with Helvetica, sans-serif)
**Mono font:** ui-monospace (with SFMono-Regular, monospace), only for IDs, hashes and raw source text.

**Character:** A single plain grotesque, chosen for legibility and fidelity in exports rather than for personality. Hierarchy comes from weight (700 against 400) and size, never from a second family.

### Hierarchy
- **Display** (700, clamp(1.6875rem → 2.5rem), 1.1, −0.025em): Only for the engine summary verdict, the one answer a reader looks for first.
- **Headline** (700, 1.5rem, 1.25, −0.4px): Page titles (`h1`), the report header title, and stat values.
- **Title** (700, 1rem, 1.5): Panel heads, section headings in the report and modal titles (1.25rem).
- **Body** (400, 0.875rem / 14px, 1.4286): Table cells, form fields, buttons (weight 700) and running text. Subtitles are capped at 72ch and summaries at 65ch.
- **Label** (700, 0.75rem, 0.8px, uppercase): Eyebrows above page titles. Table headers use the same size and weight with 0.2px tracking.
- **Metadata** (400, 0.75rem, 1.5): Captions, hints, footnotes, badge text (weight 700) and source references.

### Named Rules
**The Tabular Rule.** Every number that can sit above or beside another number uses `font-variant-numeric: tabular-nums lining-nums` and is right-aligned in tables.

**The rem Rule.** All type sizes are written in `rem` against a 100% root, with `body` at 0.875rem. On coarse pointers, form fields never drop below 16px.

## Layout

The Desk is a two-column app shell. A sticky 248px Harbor sidebar sits beside a fluid content column with a 56px white top bar and `main` capped at 1800px. Gutters are 24px, or 32px at 1500px and wider. Panels stack with 16px between them, with 20px internal padding. Stat summaries are a 4-up grid inside one bordered panel, divided by hairlines rather than gaps. Spacing follows a 4px base (4, 8, 12, 16, 24, 32, 48, 64).

The combined shell adds a 44px Harbor bar with numbered tool tabs above full-height iframes.

Responsive steps:
- **1100px:** the sidebar narrows to 232px.
- **760px:** the sidebar becomes a horizontal scrolling nav and the active marker moves to a 3px bottom border.
- **700px:** the top bar wraps.
- **380px:** grids collapse to one column.

Desktop is primary. The narrow-screen rules exist to keep the layout intact, not to optimise for phones. Print hides all chrome and lets tables run unclipped.

## Elevation & Depth

The system is flat at rest. Depth comes from tonal layering: white panels on the Paper canvas, Paper table headers on white panels, and a Harbor frame around both, separated by 1px Line hairlines. Shadows appear only on surfaces that genuinely float above the page, and they are Harbor-tinted, never black.

### Shadow Vocabulary
- **Dialog** (`box-shadow: 0 25px 80px #102E3830`): Modal dialogs, over a `#102E3870` backdrop with a 3px blur.
- **Float** (`box-shadow: 0 8px 30px #102E3830`): Toasts and the Messages popover.
- **Pressed tab** (`box-shadow: 0 1px 3px #1232`): The selected segment of pill tabs.

### Named Rules
**The Flat-By-Default Rule.** Panels, cards, tables and stats never carry a shadow. If something needs to stand out, give it a rule, a tint or a Current marker.

## Shapes

Corners are gently curved, and their radius follows the object's role. Badges and index links use 4px. Controls (buttons, inputs and selects) use 6px. Panels, stat groups and popovers use 8px. Dialogs use 12px. Nav items use 5px. Edges are 1px solid hairlines: Line for structure and Control for anything interactive. The drop zone is the one dashed border. Accent edges are thick and on one side only: a 3px left marker on the active nav item, a 3px top rule on the report header, and a 3–4px left border on notes and the engine summary.

## Components

### Buttons
Solid, compact and unmistakably clickable.
- **Shape:** gently curved (6px), at least 36px tall (44px on coarse pointers), bold 0.875rem label.
- **Primary:** Harbor fill with white text. Hover lifts to Harbor-raised. Use one per view, for the main forward action (Add source, Send, Apply).
- **Secondary:** white with a Control border and Harbor text. Hover shows the Paper tint.
- **Subtle:** transparent with Muted text. Hover shows the Paper tint with Harbor text. Use it for tertiary and inline actions.
- **Danger:** white with an Error border and Error text. It is never filled.
- **Focus:** a 2px Harbor outline at 2px offset, plus a 2px white halo so it reads on any ground.
- **Disabled:** 45% opacity with a not-allowed cursor.

### Inputs / Fields
- **Style:** white fill, 1px Control border, 6px radius, 10px × 11px padding, 0.875rem text. Labels sit above in Muted metadata weight 700.
- **Focus:** the shared Harbor outline with its white halo.
- **Error:** an Error-tint message block with Error text below the field. When focused, it takes a 3px Review-amber outline.

### Navigation
- **Sidebar:** Harbor ground with Line-colored 0.8125rem items 44px tall. Hover shows Harbor-raised with white text.
- **Active item:** a Selection fill with Harbor bold text and a 3px Current left marker. Below 760px it becomes a horizontal strip with a bottom marker.
- **Shell tabs:** pale text on Harbor with a 3px Mint underline on the selected tab.

### Badges
- **Style:** a 4px radius and bold 0.75rem text on a status tint (neutral, accepted, review or error). Badges never use an outline-only or filled-dark variant.

### Panels / Containers
- **Corner style:** 8px.
- **Background:** white on the Paper canvas.
- **Shadow strategy:** none (see Elevation & Depth).
- **Border:** a 1px Line border, with a Line rule under the panel head.
- **Internal padding:** 20px, or 16px below 760px.

### Data Tables
The heart of the product.
- **Header:** a sticky Paper ground with Muted uppercase 0.75rem labels.
- **Cells:** 12px × 16px with a 1px Line rule between rows. The hover row takes the Paper tint.
- **Numbers:** right-aligned and tabular.
- **Description cells:** wrap with a bold Harbor first line and a Muted second line.
- **Source references:** underlined Harbor text buttons.

### Engine Summary (signature)
The underwriting verdict block: a 4px Current left border on white, a Display-size verdict, the reason in bold just under the verdict, and a definition list of key figures in bold tabular numbers. It is the only place Display type appears.

### Callouts and Notes
- **Callout:** Review tint with a #D9BF85 border and Review text. The `info` variant uses Paper, Line and Muted.
- **Note:** a Paper ground with a 3px Current left border. Use it for explanatory asides.

### Toasts
Harbor fill with white text, a 7px radius and the Float shadow, in the bottom-right corner. An error toast uses an Error fill and stays until closed. Other toasts close after six seconds, but pause while hovered or focused. Every message is also kept in the Messages log.

## Do's and Don'ts

### Do:
- **Do** use Harbor (#102E38) for all body text and primary buttons, on Paper (#F2F7F5) or white grounds.
- **Do** mark the current location or key result with Current (#008A79) as a 3–4px edge or rule.
- **Do** set every aligned number in `tabular-nums lining-nums` and right-align numeric columns.
- **Do** write sizes in `rem` and keep body text at 0.875rem.
- **Do** use the shared focus treatment: a 2px Harbor outline at 2px offset with a 2px white halo.
- **Do** support `forced-colors: active` by mapping tokens to system colors, as the Desk does today.
- **Do** keep the report vocabulary (UNAVAILABLE, UNVERIFIED, N/A, NONE OBSERVED) visually distinct from figures, using Muted text or a neutral badge, never a status color that implies a pass or fail.

### Don't:
- **Don't** put Current teal behind small white text or use it as a text color. At 4.3:1 against white it fails body-text contrast.
- **Don't** add shadows to panels, cards, tables or stat groups.
- **Don't** introduce a second type family for UI text. Mono is only for IDs, hashes and raw source text.
- **Don't** use a status color for decoration or brand emphasis.
- **Don't** add new exparsed-dialect tokens (Inter, 12–16px radii, soft layered shadows, dark theme) to the Desk or to new surfaces.
- **Don't** use Mint on light grounds.
