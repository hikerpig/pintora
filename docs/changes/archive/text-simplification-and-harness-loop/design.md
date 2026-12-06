# Text Pipeline Simplification & 3-Tier Harness Feedback Loop — Design

Status: Archived engineering design (delivered & promoted).
Date: 2026-12-06
Related: [`spec.md`](spec.md) · [`plan.md`](plan.md) · [Text Rendering Living Design](../../../design/text-rendering.md) · [Pintora Harness Design](../../../design/pintora-harness.md)

---

## 1. Part A: Core Fixes & Code Simplification

### 1.1 Multi-Rank Obstacle-Aware Routing (`packages/pintora-diagrams/src/util/graph-scene/routing.ts`)

**Root cause**: `routeSceneEdges` currently discards Dagre's routed polyline (`edge.points`) and passes `interiorWaypoints = []` into `buildOrthogonalBetweenPorts`. When `A -> C` spans multiple ranks with `B` aligned between `A` and `C`, the straight or midpoint segment pierces `B`.

**Fix**:
1. **Collect Dagre waypoints in `EdgePrep`**:
   - For `splitWithDummy` edges: collect intermediate points from `startEdge.points`, `{ x: dummy.x, y: dummy.y }`, and `endEdge.points` (rounded via `roundPoint`), excluding points inside `sourceBox` or `targetBox`.
   - For `directEdgeIds`: collect interior points `dagreEdge.points.slice(1, -1)` (rounded), excluding points inside `sourceBox` or `targetBox`.
2. **Obstacle intersection check (`segmentHitsObstacle`)**:
   - Collect `obstacleBoxes`: all concrete non-group `GridBox`es (`nodeBoxes` excluding `group`s and excluding `edge.from` / `edge.to`) plus all `noteBoxes`.
   - Helper `routePiercesObstacles(route, obstacleBoxes)`: returns the first obstacle `GridBox` intersected by any orthogonal segment `[a, b]` of `route` (expanded by `0` cells so touching or crossing a box wall counts as collision).
3. **Detour resolution in `buildOrthogonalBetweenPorts`**:
   - First compute the clean candidate route (`direct` or `midpoint` Z-bend).
   - If `!routePiercesObstacles(candidate, obstacleBoxes)`, return `candidate` (keeps 1-hop routes crisp and minimal).
   - Otherwise:
     - **Attempt 1 (Dagre-guided waypoints)**: If `interiorWaypoints.length > 0`, build `simplifyRoute(manhattanize([start, startStub, ...interiorWaypoints, endStub, end]))`. If `!routePiercesObstacles(...)`, return it.
     - **Attempt 2 (Deterministic side-channel bypass)**: Compute the bounding union of all colliding `obstacleBoxes` along the span `[startStub .. endStub]`:
       - For vertical flow (`sourceWall` is `'bottom' | 'top'`): pick `bypassX` as either `unionLeft - 2` or `unionRight + 2` (choosing the side closer to `interiorWaypoints[0]?.x ?? start.x` that does not hit another obstacle; step outward by `2` cells until clear, capped at 4 steps), producing `[start, startStub, { x: bypassX, y: startStub.y }, { x: bypassX, y: endStub.y }, endStub, end]`.
       - For horizontal flow (`sourceWall` is `'right' | 'left'`): symmetrically pick `bypassY = unionTop - 2` or `unionBottom + 2`.

### 1.2 `@pintora/core` & `@pintora/standalone` Refinements

1. **Unified front-end parse helper (`packages/pintora-core/src/index.ts`)**:
   - Extract internal `prepareDiagramParse(text: string, onError?: (err: Error) => void)` returning `{ diagram, diagramIR } | undefined`. Both `parseAndDraw` and `parseAndDrawText` delegate to it.
   - Centralize `maxWidth` warning inside `parseAndDrawText`: if `resolvedTextConfig.maxWidth && plan.width > resolvedTextConfig.maxWidth`, log `logger.warn('[pintora] text diagram width (...) exceeds maxWidth (...)')` once at the exit of `parseAndDrawText`. Remove the 5 duplicate `logger.warn` blocks in `graph-scene/index.ts`, `sequence/text-artist.ts`, `activity/text-artist.ts`, `gantt/text-artist.ts`, and `mindmap/text-artist.ts`.
   - `renderToText` reuses the resolved `charset` without calling `resolveTextRendererConfig` twice.
2. **Solid-over-dashed line precedence (`packages/pintora-core/src/util/text-canvas.ts`)**:
   - When merging onto an existing `lineMask` cell: `nextStroke = existing.lineStroke === 'solid' || stroke === 'solid' ? 'solid' : 'dashed'`.
3. **Default renderer resolution (`packages/pintora-standalone/src/index.ts`)**:
   - Resolve `const effectiveRenderer = options.renderer || configApi.getConfig<PintoraConfig>().core?.defaultRenderer || 'svg'` before checking `effectiveRenderer === 'ascii'`, and pass `renderer: effectiveRenderer as any` downstream.

### 1.3 `@pintora/diagrams` & `@pintora/renderer` Deduplication

1. **Shared `expandGroupsBottomUp` & `normalizeGraphDirection` (`packages/pintora-diagrams/src/util/graph-scene/`)**:
   - Export `expandGroupsBottomUp(measured: MeasuredGraphScene, nodeBoxes: Map<string, GridBox>, noteBoxes: Map<string, GridBox>): void` from `layout.ts` (including `childNotes` bounds) and call it in both `unpackEnvelopes` and `routeSceneEdges` (replacing lines 469–512 of `routing.ts`).
   - Export `normalizeGraphDirection(dir?: string): GraphDirection` from `measure.ts` (and allow `GraphScene['direction']` to be `'TB' | 'BT' | 'LR' | 'RL'`), deleting local `mapLayoutDirection` copies in `class/text-artist.ts`, `er/text-artist.ts`, and `dot/text-artist.ts`.
2. **Prune dead helpers in `packages/pintora-diagrams/src/util/text-diagram.ts`**:
   - Delete `snapSourceEndpoint`, `snapTargetEndpoint`, `snapRouteEndpoints`, and `drawRoute` (zero production callers remain). Keep `widthOf`, `textOp`, `lineOp`, `boxOp`, `fillOp`, `alignedTextLeft`, `measureTextDiagramOps`, `roundPoint`, `midpoint`, `manhattanize`, `translateTextDiagramOps`. Update `util/__tests__/text-diagram.spec.ts` accordingly.
3. **Flatten `activity`, `gantt`, and `mindmap` text modules**:
   - Move the planner implementation directly into `activity/text-artist.ts`, `gantt/text-artist.ts`, and `mindmap/text-artist.ts` (re-exporting `toActivityTextDiagramPlan`, `toGanttTextDiagramPlan`, `toMindmapTextDiagramPlan` from `text-artist.ts`), and delete `activity/ascii.ts`, `activity/ascii/text-plan.ts`, `gantt/ascii.ts`, `gantt/ascii/text-plan.ts`, `mindmap/ascii.ts`, `mindmap/ascii/text-plan.ts`.
4. **Remove 2-line shim in `@pintora/renderer`**:
   - Update `packages/pintora-renderer/src/renderers/ascii/__tests__/text-plan-renderer.spec.ts` to import `renderTextDiagramPlan` from `@pintora/core`, and delete `packages/pintora-renderer/src/renderers/ascii/text-plan-renderer.ts`.

---

## 2. Part B: 3-Tier Harness Validation & Agent Feedback Loop (`@pintora/harness`)

### 2.1 Architecture of the 3-Tier Agent Loop

```text
┌────────────────────────────────────────────────────────────────────────────┐
│ Tier 1: Inner Loop (`pintora-harness check-text`) — < 300ms, Zero DOM      │
│   Input (.pintora / --case / --suite)                                      │
│     -> parseAndDrawText + renderTextDiagramPlan (unicode & ascii)          │
│     -> Plan v2 Geometric Invariants + Charset Cleanliness                  │
│     -> Pinpoint Findings: { id, severity, cell:{x,y}, crop:7x5, ownerHint }│
└────────────────────────────────────┬───────────────────────────────────────┘
                                     │ pass
                                     ▼
┌────────────────────────────────────────────────────────────────────────────┐
│ Tier 2: Cross-Target Parity (`run-case --target both` / `check-parity`)    │
│   SVG render + inspect-svg + Text (unicode & ascii) + Label Parity         │
│     -> Boundary-aware domain label parity across all 8 diagram types       │
│     -> Unified `summary.json` (merges svg + text findings & parity diff)   │
└────────────────────────────────────┬───────────────────────────────────────┘
                                     │ suspicious or visual taste review
                                     ▼
┌────────────────────────────────────────────────────────────────────────────┐
│ Tier 3: Serverless Visual Escalation (`review-case --adapter side-by-side`)│
│   Generates `ascii-preview.svg` + self-contained `comparison.html`         │
│   (side-by-side Vector SVG vs Monospace Grid SVG + findings digest)        │
│     -> Ready for multimodal judge subagent or human review -> apply-review │
└────────────────────────────────────────────────────────────────────────────┘
```

### 2.2 Enriched Pinpoint `HarnessFinding` Contract (`packages/pintora-harness/src/inspection/findings.ts`)

```ts
export type HarnessFinding = {
  id: string
  severity: 'warning' | 'error'
  message: string
  cell?: { x: number; y: number }
  crop?: string[]       // 7 cols × 5 rows display-column slice centered on `cell`
  ownerHint?: string    // e.g. 'graph-scene/routing' | 'text-canvas' | 'diagram-text-artist'
}
```

**Display-column grid indexing (`buildDisplayGrid(text)`)**:
- Split each line via `splitGraphemes(line)` from `@pintora/core`.
- Map display column `col` (`0 .. maxDisplayWidth - 1`) to `{ glyph: string, isContinuation: boolean }` using `graphemeCellWidth(cluster)`.
- `extractDisplayCrop(grid, cx, cy, halfW = 5, halfH = 2): string[]` slices `[cy - halfH .. cy + halfH]` × `[cx - halfW .. cx + halfW]` cleanly by display columns (replacing half-clipped wide chars at crop boundaries with `' '`).
- Use this exact `DisplayGrid` in **both** `ascii-metrics.ts` and `label-parity.ts` (`hasMalformedCorner`), eliminating CJK column-shift bugs.

### 2.3 Plan v2 Geometric Invariant Rules (`ascii-metrics.ts` & `ascii-rules.ts`)

1. **Corner validation (`cornerMismatchCount`)**:
   - Instead of counting raw `'┌'` against `rectOpCount`, iterate each `box` op (`width >= 2 && height >= 2`):
     - For `cornerStyle === 'sloped'` (`height >= 3`): verify `(left, top) === '/'`, `(right, top) === '\\'`, `(left, bottom) === '\\'`, `(right, bottom) === '/'` (unless intentionally occluded by a higher-layer opaque box).
     - For `cornerStyle === 'round'` or `'sharp'`: verify the rendered glyph at each of the 4 corners either matches the expected corner (`╭/┌` in `unicode`, `+` in `ascii`) OR is a valid merged junction containing that corner's two inward directions (`right+down` for top-left, etc.).
2. **New Plan v2 Structural Checks (`inspectPlanInvariants(text, plan, charset)`)**:
   - `plan-box-overlap` (`error`, `ownerHint: 'graph-scene/layout'`): Any two `box` ops with `opaque !== false` (excluding identical bounds) whose `[x .. x + width - 1] × [y .. y + height - 1]` rectangles intersect. `cell` = top-left of intersection.
   - `plan-edge-pierces-box` (`error`, `ownerHint: 'graph-scene/routing'`): Any `line` op in `layer === 'edge'` (or default `'edge'`) that passes strictly through the interior (`box.x < lx < box.x + box.width - 1` and `box.y < ly < box.y + box.height - 1`) of any `opaque !== false` `box` in `layer === 'node'`. `cell` = first interior cell pierced.
   - `plan-marker-clobbered` (`error`, `ownerHint: 'graph-scene/routing'`): Any `line` op with `startMarker` or `endMarker` (`!== 'none'`) where the endpoint cell `(ex, ey)` is not covered by a higher-layer opaque `box`, yet the rendered glyph at `(ex, ey)` does not match the expected marker glyph for `(marker, dir, charset)`.
   - `ascii-charset-leak` (`error`, `ownerHint: 'diagram-text-artist'`): When `charset === 'ascii'`, any non-ASCII structural box/marker character (`NON_ASCII_DIAGRAM_GLYPH_RE`) appears in the output.

### 2.4 `label-parity.ts` Precision Upgrades

1. **Complete domain label extraction**:
   - `class`: add `rel.labelLeft` and `rel.labelRight`.
   - `component`: add `group.groupType` (when `group.groupType` is present and rendered).
   - `activity`: extract `condition.then.label`, `condition.else.label`, `while.confirmLabel`, `while.denyLabel`, `repeat.confirmLabel`, `case.confirmLabel`, and `ir.arrowLabels[].text`.
2. **Short-label token-boundary matching (`containsExpectedLabel(haystack, label)`)**:
   - If `label` matches `/^[A-Za-z0-9_]{1,2}$/` (1–2 char ASCII identifier/multiplicity like `A`, `B`, `1`): test with word/non-identifier boundary `new RegExp('(^|[^A-Za-z0-9_])' + escapeRegExp(label) + '($|[^A-Za-z0-9_])')` instead of raw `.includes()`, so `'A'` no longer falsely matches `'API'` or `'ISA'`.
   - For longer or CJK labels, keep normalized `.includes()`.

### 2.5 CLI Commands & Summary Integration

1. **`pintora-harness check-text` (Tier 1 fast command)**:
   ```bash
   pintora-harness check-text (--case <id> | --input <file> | --suite smoke|all) [--out-dir <dir>]
   ```
   - Runs purely in-memory (writes `render.txt`, `render.ascii.txt`, `plan.json`, `ascii-findings.json` only if `--out-dir` is passed).
   - Evaluates both `unicode` and `ascii` renders against `inspectPlanInvariants` + `runAsciiRules`.
   - Prints `{ status: 'ok' | 'suspicious' | 'fail', totalCases, failedCases, findings }` JSON to stdout; exits `0` / `10` / `20`.
2. **`run-case` & `run-suite` `--target svg | text | both`**:
   - Default `--target svg` preserves 100% backward compatibility with existing unit tests (`run-case.spec.ts`, `run-suite.spec.ts`, `cli.spec.ts`).
   - When `target === 'both'`: runs SVG (`render-svg` + `inspect-svg`), Text (`render-ascii` + `inspect-ascii`), and `checkSvgTextLabelParity` (writing `parity.json` and merging parity/text findings into `summary.json` via `artifact-reader.ts`).
   - When `target === 'text'`: runs `render-ascii` + `inspect-ascii` and summarizes without JSDOM/SVG.
3. **Serverless `side-by-side-pack` Review Adapter**:
   - Register `'side-by-side-pack'` in `packages/pintora-harness/src/review/review-adapter.ts` (and enhance `manual-review-pack` when `render.txt` is present).
   - Generates `ascii-preview.svg` (if not already present) and writes `<pack-dir>/comparison.html` containing inline `render.svg`, inline `ascii-preview.svg`, raw `render.txt`, and `findings` table side by side — viewable directly by humans or headless/multimodal review agents with zero dev server.
4. **8/8 Registry Suite Expansion (`harness/cases/`)**:
   - Add 6 new `.pintora` cases covering all remaining diagram types and key invariants:
     - `class.multi-rank-detour-ascii-01` (3-rank `A -> B -> C` + `A -> C` obstacle detour)
     - `component.group-and-interface-01` (nested package group + `() interface` + cross-group edge)
     - `dot.subgraph-and-shapes-01` (compound subgraph + `diamond`/`plaintext`/`dashed` styles)
     - `activity.decision-and-loops-01` (`if/else`, `switch`, `while`, attached note)
     - `mindmap.bidirectional-cjk-01` (left/right branches + CJK + emoji labels)
     - `gantt.sections-and-milestones-01` (sections, `done`, `milestone`, `markDate`)
