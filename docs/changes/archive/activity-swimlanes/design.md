# Activity Diagram Swimlanes — Design

Status: Active
Date: 2026-12-20

## Architecture Overview

Non-swimlane activity diagrams continue to run the existing Dagre-based SVG pipeline and recursive text block pipeline unchanged. When `ir.swimlanes.length > 0`, both pipelines delegate layout to a single zero-DOM track-locked vertical layout module (`packages/pintora-diagrams/src/activity/swimlane-layout.ts`).

```mermaid
flowchart LR
  DSL["activityDiagram DSL"] --> Parser["activityDiagram.ne / parser.ts"]
  Parser --> DB["ActivityDb (lane stack)"]
  DB --> IR["ActivityDiagramIR (swimlanes, Step.laneId)"]
  IR -->|"swimlanes.length === 0"| Legacy["Legacy Dagre SVG / Block ASCII"]
  IR -->|"swimlanes.length > 0"| Layout["swimlane-layout.ts (shared track-locked)"]
  Layout --> SVG["artist.ts (SVG Marks)"]
  Layout --> ASCII["text-artist.ts (TextDiagramPlan v2)"]
```

## Key Design Decisions

1. **Grammar**: Add `PIPE: /\|/` after `QUOTED_WORD` in `activityDiagram.ne`. Parse optional `swimlaneColor` (`%COLOR %PIPE | %VALID_TEXT %PIPE`) and `swimlaneLabel` (`%QUOTED_WORD | words`). Because `%PIPE` separates color and label, 2-pipe and 3-pipe forms are unambiguous.
2. **DB Lane State Stack**: `ActivityDb` keeps `swimlanes: Swimlane[]`, `swimlaneMap: Map<string, Swimlane>`, and `currentLaneId?: string`. Recursive `apply()` saves and restores `currentLaneId` around every control-flow block and each sibling branch (`then`/`else`, `case`, `forkBranch`). Pre-declared lane headers at the top simply register lanes in order without emitting steps.
3. **Parameterized Layout Metrics**: `swimlane-layout.ts` accepts a `SwimlaneLayoutMetrics` object (node measurement, header height, gaps, track step, `minLaneWidth`, `laneWidthMode`). SVG supplies pixel dimensions via `calculateTextDimensions`; ASCII supplies integer character cell dimensions via `stringCellWidth`.
4. **Sub-Column Allocation**: Inside any parallel block (`if/else`, `switch`, `fork`), each branch records the lanes it occupies and the maximum local sub-column count per lane. The next branch shifts its starting `subCol` offset in overlapping lanes so concurrent nodes in the same lane sit side-by-side without overlapping.
5. **Channel Track Offsetting**: Downward cross-lane edges are grouped by their inter-row horizontal channel (`channelIndex`). Concurrent edges in the same channel receive distinct track indices so horizontal segments separate vertically by `channelTrackStep`. Channel height expands automatically when multiple edges share a gap.
6. **Fork Bars & Loop Outer Channels**:
   - `fork-start` and `fork-end` bars span `[min(branchCenterX) - barPad, max(branchCenterX) + barPad]` and connect straight vertically to/from branch tops/bottoms.
   - `while` loopbacks route via a right-side outer channel; `while` deny bypasses and `repeat` loopbacks route via a left-side outer channel outside the loop body's X range.

## Invariants

- All swimlane layout node coordinates are finite, non-overlapping within any `(lane, subCol, row)` slot, and strictly monotonic in `row` along forward control-flow edges.
- Every routed edge polyline is strictly orthogonal (alternating horizontal and vertical segments).
- When `ir.swimlanes.length === 0`, neither `Step.laneId` nor the swimlane renderer path is entered.
- `ActivityDb.clear()` resets `swimlanes`, `swimlaneMap`, and `currentLaneId`.
- `swimlane-layout.ts` has zero DOM dependencies so it executes under `@jest-environment node`.

## Known Boundaries / Follow-ups

- This delivery now implements all four previously deferred items: visual `group`/`partition` framing across lanes, dense edge-label nudging, `LR` horizontal swimlanes, and 2D `lane × phase` grids.
- **2D Phase Syntax Trade-off**: Using `== Phase Name ==` (with optional `== #color | Phase Name ==`) matches PlantUML/Pintora sequence divider conventions and avoids any ambiguity with `|Lane|`, `:action;`, `#hex`, or `%%` comments. Keeping `currentPhaseId` strictly orthogonal to `currentLaneId` avoids Mermaid's duplicate-node / stray-lane bug.
- **Transpose Strategy for `LR`**: The layout engine solves in canonical flow coordinates (lane axis = internal X, flow axis = internal Y). In `LR` mode, node/header dimensions are swapped before solving so text stays horizontal along the X flow axis, and all solved coordinates/bars/groups/edges are transposed back to screen coordinates before label collision nudging runs in real screen space.

## Delivery & Closure

- Completed: 2026-12-20
- Promoted living design: [Activity Diagram Swimlanes & 2D Lane × Phase Grid](../../../design/activity-swimlanes.md)
- Settled decisions & deviations:
  - Delivered all four initially deferred items (`group`/`partition` framing across lanes, deterministic edge-label nudging, `LR` horizontal swimlanes, and 2D `lane × phase` grid with `== Phase ==` syntax).
  - Kept the original `EXAMPLES.activity` untouched and added a separate `EXAMPLES.activitySwimlane` example for the live editor.
  - Visual Canvas and ASCII walkthroughs fixed three real bugs: `fill: 'none'` rendering solid black in G-Canvas (switched to `'transparent'`), merge nodes staying in earlier phases across cross-phase branches, and channel track grouping running before phase row remapping. Also added attached `node.notes` rendering to swimlane ASCII mode.
- Known non-blocking follow-ups: nested swimlanes remain unsupported; complex cross-lane branches spanning a `partition` frame may still cross the dashed frame border.
