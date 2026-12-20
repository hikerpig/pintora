# Activity Diagram Swimlanes — Execution Spec

Status: Active
Date: 2026-12-20
Branch: `feat/activity-swimlane`

## Problem & Motivation

Pintora's `activityDiagram` supports sequential actions, `if/else`, `switch/case`, `while`, `repeat`, `fork/endfork/endmerge`, `partition`/`group`, notes, and arrow labels, but has no swimlane construct for assigning activities to actors/teams/systems in vertical columns. Unconstrained Dagre layout cannot guarantee fixed lane column order or clean lane headers, so swimlanes require a track-locked vertical layout shared by both SVG and zero-DOM ASCII renderers.

## Goals

- Support PlantUML-style imperative lane switching (`|Lane Name|`, `|"Quoted Lane Name"|`, `|#color|Lane Name|`, and named colors).
- Keep diagrams without swimlanes completely unchanged (zero regressions to existing snapshots and tests).
- Deliver a track-locked vertical layout model shared by both SVG (`artist.ts`) and zero-DOM ASCII (`text-artist.ts`).
- Add theme-aware swimlane config tokens compatible with all 4 built-in themes (`default`, `dark`, `larkLight`, `larkDark`).

## Non-Goals

- Nested swimlanes (multiple stacked swimlane hierarchies).
- Replacing Dagre for non-swimlane activity diagrams.

## Contract

### S-1: Grammar & Lexer

- `PIPE` token (`|`) is recognized in the `main` lexer state after `QUOTED_WORD` so quoted lane names may contain `|`, spaces, special chars, or newlines (`\n` escapes or literal newlines).
- Lane statements accepted anywhere `statement` is valid (top-level, `if`/`else`, `switch`/`case`, `while`, `repeat`, `fork`/`forkagain`, `group`/`partition`):
  - `|Lane Name|`
  - `|"Quoted Lane Name"|`
  - `|#color|Lane Name|` / `|#color|"Quoted Lane Name"|`
  - `|namedColor|Lane Name|` / `|namedColor|"Quoted Lane Name"|`
- `#` is NOT a comment in `activityDiagram` (comments use `%%`), so `#color` lexes via existing `COLOR` token and `#` inside a lane name (e.g. `|Team #1|`) remains valid text.

### S-2: IR & Control-Flow Lane Scoping

- `Swimlane`: `{ id: string; name: string; color?: string }`.
- `ActivityDiagramIR.swimlanes: Swimlane[]` (empty array when no swimlanes exist).
- `Step.laneId?: string` (omitted when no lane is active).
- Lane ordering: consecutive lane lines at the top pre-declare lane order; otherwise lanes are ordered by first appearance.
- First color wins: subsequent `|Lane Name|` switches lanes without overriding the color set on first declaration.
- Control-flow inheritance & restoration:
  - Entering `if`/`else`/`switch`/`while`/`repeat`/`fork`/`group` inherits the current lane and records `laneId` on the block step.
  - Branches (`then`/`else`, each `case`, each `forkBranch`) may switch lanes freely without leaking into sibling branches.
  - Closing the block restores the pre-block lane unless explicitly switched right after.

### S-3: Track-Locked Vertical Layout

- Shared zero-DOM helper (`packages/pintora-diagrams/src/activity/swimlane-layout.ts`) computes:
  - Fixed X tracks: lanes ordered `[lane_0, lane_1, ..., lane_k]`.
  - Local `subCol` slots inside a lane when parallel branches share that lane.
  - Lane width = `max(headerWidth, maxContentWidth + padding, minLaneWidth)`; when `swimlaneWidth === 'same'`, all lanes share the maximum lane width.
  - Monotonic Y rows: parallel branches start aligned at `headRow + 1` and join at `max(branchEndRow) + 1`.
  - Orthogonal cross-lane edges routed through inter-row horizontal channels with track offsets when multiple edges share a channel, avoiding node boxes and lane headers.
  - Cross-lane `fork`/`join` bars span `[min(branchX), max(branchX)]`.
  - `while`/`repeat` loops route back-edges and `while` bypass edges through outer vertical channels.

### S-4: Dual Rendering Pipelines

- **SVG** (`artist.ts`): When `ir.swimlanes.length > 0`, renders swimlane column backgrounds, borders, headers (using lane `color` if provided else theme token), nodes, and orthogonal edges from the shared layout model. Otherwise executes the unchanged Dagre path.
- **ASCII** (`text-artist.ts`): When `ir.swimlanes.length > 0`, emits `TextDiagramPlan` v2 ops for lane headers, vertical lane dividers, nodes, and orthogonal edges from the shared layout model. Otherwise executes the unchanged legacy text layout.

### S-5: Theme Config

- Add to `ActivityConf`, `defaultConfig`, `ACTIVITY_PARAM_DIRECTIVE_RULES`, and `getConfigFromTheme`:
  - `swimlaneBorderColor`
  - `swimlaneHeaderBackground`
  - `swimlaneTitleColor`
  - `swimlaneBackground`
  - `swimlaneMinWidth`
  - `swimlaneWidth: 'auto' | 'same'`
- Compatible with all 4 built-in themes (`default`, `dark`, `larkLight`, `larkDark`) with no `PALETTE.normalDark` leakage on dark themes.

### S-6: Backward Compatibility & Verification

- Zero snapshot changes on existing non-swimlane activity diagrams.
- Focused tests cover parser/IR, SVG renderer, zero-DOM ASCII renderer (`@jest-environment node`), theme config, and `diagram-check` cases.

### S-7: Visual `group` / `partition` Framing Across Lanes

- When a `group` or `partition` appears in a swimlane diagram, compute its enclosing frame (`SwimlaneGroupFrame`) across all member nodes and spanned lane tracks, clamping away from lane headers and phase headers.
- Render group frames in both SVG (`activity__swimlane-groups` behind nodes/edges) and zero-DOM ASCII (dashed `bg` box + label).
- Non-swimlane `group`/`partition` rendering remains unchanged.

### S-8: Dense Edge-Label Nudging

- Run deterministic collision avoidance for edge labels in `swimlane-layout.ts` (shared by SVG and ASCII) against:
  - previously placed edge labels,
  - node boxes / decision diamonds,
  - lane and phase header bars.
- Prefer small, predictable nudges near the routed edge segment / track channel so labels stay clearly associated with their edges.

### S-9: `LR` Horizontal Swimlanes

- Add `layoutDirection: 'TB' | 'LR'` (default `'TB'`) to `activity/config.ts`, matching the convention in `er`, `class`, `dot`, and `mindmap`.
- In `LR`, lanes stack vertically as horizontal rows with left-side headers and flow advances monotonically left-to-right across columns via axis transposition in `swimlane-layout.ts` (keeping node text horizontal).
- Default `TB` output is unchanged.

### S-10: `lane × phase` 2D Grid

- Add unambiguous perpendicular phase divider syntax:
  - `== Phase Name ==`
  - `== "Quoted Phase Name" ==`
  - Optional leading color: `== #color | Phase Name ==` / `== namedColor | Phase Name ==`
- `ActivityDb` tracks `currentPhaseId` independently from `currentLaneId`. Switching lane never changes phase; switching phase never changes lane. Control-flow blocks and sibling branches save/restore both.
- `ActivityDiagramIR.phases: Phase[]` (empty array when unused) and `Step.phaseId?: string` (omitted when unused).
- In `TB`: lanes are vertical columns (X) and phases are horizontal bands (Y) with a left-side phase header gutter.
- In `LR`: lanes are horizontal rows (Y) and phases are vertical bands (X) with a top-side phase header gutter.
- Theme config adds `swimlanePhaseBorderColor`, `swimlanePhaseHeaderBackground`, and `swimlanePhaseTitleColor`.
