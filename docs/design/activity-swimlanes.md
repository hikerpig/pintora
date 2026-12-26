# Activity Diagram Swimlanes & 2D Lane × Phase Grid

Status: Living Design (Engineering Contract)
Date: 2026-12-20

## Overview

Non-swimlane `activityDiagram` documents continue to use the legacy Dagre SVG layout and block-stacking ASCII renderer unchanged. Whenever `ir.swimlanes.length > 0` or `ir.phases.length > 0`, both SVG (`packages/pintora-diagrams/src/activity/artist.ts`) and zero-DOM ASCII (`packages/pintora-diagrams/src/activity/text-artist.ts`) compile through the shared zero-DOM track-locked layout module (`packages/pintora-diagrams/src/activity/swimlane-layout.ts`).

## Grammar & IR Contract

- **Swimlane syntax** (`packages/pintora-diagrams/src/activity/parser/activityDiagram.ne`):
  - `|Lane Name|` / `|"Quoted Lane Name"|`
  - `|#color|Lane Name|` / `|namedColor|Lane Name|` (first-color-wins; later `|Lane Name|` switches lanes without overriding the first color)
  - Consecutive lane lines at the top pre-declare lane order; otherwise lanes order by first appearance.
  - `PIPE` (`|`) sits after `QUOTED_WORD` so quoted names may contain spaces, `|`, or newlines. `#` is not a comment token in `activityDiagram` (`%%` starts comments).
- **Phase syntax** (orthogonal 2D grid):
  - `== Phase Name ==` / `== "Quoted Phase Name" ==`
  - Optional leading color: `== #color | Phase Name ==` / `== namedColor | Phase Name ==` (first-color-wins)
  - `PHASE_SEP` (`==`) sits after `QUOTED_WORD` so quoted names stay unambiguous.
- **DB scoping** (`packages/pintora-diagrams/src/activity/db.ts`):
  - `ActivityDiagramIR` carries `swimlanes: Swimlane[]` and `phases: Phase[]` (empty arrays when unused).
  - `Step` carries optional `laneId?: string` and `phaseId?: string` (omitted when unused).
  - `currentLaneId` and `currentPhaseId` are tracked independently. Entering `if`/`else`, `switch`/`case`, `while`, `repeat`, `fork`/`forkBranch`, or `group`/`partition` inherits both; sibling branches do not leak into each other; closing the block restores the pre-block values.
  - `ActivityDb.clear()` resets `swimlanes`, `swimlaneMap`, `currentLaneId`, `phases`, `phaseMap`, `currentPhaseId`, and `arrowLabels`.

## Shared Track-Locked Layout & Invariants

Implemented in `packages/pintora-diagrams/src/activity/swimlane-layout.ts` (zero DOM dependencies):

- **Fixed lane tracks & sub-columns**: Parallel branches (`if/else`, `switch`, `fork`) allocate non-overlapping local `subCol` slots whenever sibling branches share a lane. Lane width is `max(headerWidth, contentWidth + padding, minLaneWidth)`; `swimlaneWidth: 'same'` equalizes all lanes to the widest lane.
- **2D phase partitioning**: When phases exist, `merge` / `fork-end` nodes advance to at least the maximum `phaseIndex` of their non-back-edge predecessors so forward edges never flow backward across phase boundaries. Rows are remapped contiguously into phase bands **before** channel track grouping so inter-row horizontal channels always match final row indices.
- **Orthogonal routing**:
  - Cross-column downward edges route through inter-row channels with distinct track offsets when multiple edges share a channel.
  - `fork-start` / `fork-end` bars span `[min(branchCenter), max(branchCenter)]` (horizontal in `TB`, vertical in `LR`).
  - `while` loopbacks use a right-side outer channel; `while` bypasses and `repeat` loopbacks use a left-side outer channel.
- **Group/partition framing**: Enclosing `SwimlaneGroupFrame` boxes wrap member nodes across spanned lane tracks, clamped clear of lane headers and phase headers. Phase band boundaries expand upward when a group starts on the band's first row so group titles never intersect phase dividers.
- **`LR` transposition**: In `LR` mode, node and header dimensions are swapped prior to solving so text stays horizontal along the X flow axis; solved coordinates, bars, phase bands, groups, and edges are then transposed to screen coordinates before label nudging runs in real screen space.
- **Deterministic edge-label nudging**: Labels are placed in deterministic `(y, x)` order with bounded nudging against node boxes, lane/phase headers, and previously placed labels.

## Dual Renderer Notes

- **SVG / Canvas** (`artist.ts`): Phase band rects use `fill: 'transparent'` (never `'none'`) so G-Canvas does not fill the background solid black.
- **ASCII** (`text-artist.ts`): Terminal arrows are pulled back 1 cell outside target node boxes/glyphs; group labels render on `layer: 'overlay'`; attached `node.notes` render as dashed `overlay` boxes in swimlane mode.

## Configuration Tokens

In `packages/pintora-diagrams/src/activity/config.ts`:

- `layoutDirection`: `'TB' | 'LR'` (default `'TB'`)
- `swimlaneWidth`: `'auto' | 'same'` (default `'auto'`)
- `swimlaneMinWidth`: `number` (default `160`)
- `swimlaneBorderColor`, `swimlaneHeaderBackground`, `swimlaneTitleColor`, `swimlaneBackground`
- `swimlanePhaseBorderColor`, `swimlanePhaseHeaderBackground`, `swimlanePhaseTitleColor`

All color tokens map from theme variables via `getConfigFromTheme` across all built-in themes (`default`, `dark`, `larkLight`, `larkDark`).

## Verification Entry Points

- Parser / IR: `packages/pintora-diagrams/src/activity/__tests__/activity-parser.spec.js`
- SVG / Canvas layout: `packages/pintora-diagrams/src/activity/__tests__/activity-artist.spec.ts`
- Zero-DOM ASCII: `packages/pintora-diagrams/src/activity/__tests__/activity-text-artist.spec.ts`
- Theme config: `packages/pintora-diagrams/src/__tests__/theme-config.spec.ts`
- Automated checks: `tools/diagram-check/cases/activity/` (`swimlanes-01`, `swimlanes-lr-01`, `swimlanes-grid-01`)
- User-facing docs: `website/docs/diagrams/activity-diagram.mdx` and `website/i18n/zh-CN/docusaurus-plugin-content-docs/current/diagrams/activity-diagram.mdx`
- Live editor example: `EXAMPLES.activitySwimlane` in `packages/test-shared/src/data/examples.ts`

## Known Boundaries

- Nested swimlanes (hierarchical lanes inside lanes) are not supported.
- On complex diagrams with both cross-lane branches and `partition` frames inside a phase band, an incoming branch edge may visually cross a group's border line even when node boxes and labels remain unobstructed.
