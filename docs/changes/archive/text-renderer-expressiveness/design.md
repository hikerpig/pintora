# Text Renderer Expressiveness, Channel Routing & Diagnostics — Design

Status: Archived (promoted to living design).
Date: 2026-12-06
Related: [`spec.md`](spec.md) · [`plan.md`](plan.md) · [Text Rendering Living Design](../../../design/text-rendering.md) · [Pintora Harness Design](../../../design/pintora-harness.md)

---

## 1. `@pintora/core` Contract Extensions

### 1.1 Extended `TextDiagramStroke`, `junctionGroup`, and `TextSemanticRole` (`packages/pintora-core/src/types/graphics.ts`)

```ts
export type TextDiagramStroke = 'solid' | 'dashed' | 'heavy' | 'double'

export type TextSemanticRole =
  | 'border'
  | 'divider'
  | 'edge'
  | 'marker'
  | 'title'
  | 'label'
  | 'muted'
  | 'accent'

export type TextColorMode = 'none' | 'ansi16' | 'ansi256' | 'truecolor'

export interface TextRendererConfig {
  charset: TextCharset
  maxWidth?: number
  colorMode?: TextColorMode
}
```

- `TextDiagramBoxOp`, `TextDiagramLineOp`, `TextDiagramTextOp`, and `TextDiagramFillOp` accept optional `role?: TextSemanticRole`.
- `TextDiagramLineOp` accepts optional `junctionGroup?: string` (used by `@pintora/harness` to distinguish intentional multi-segment / bundled routes from unintended collinear collisions across unrelated edges).

### 1.2 Single-Cell Stroke Resolution (`packages/pintora-core/src/util/text-canvas.ts`)

1. **Stroke precedence**: `STROKE_RANK: Record<TextDiagramStroke, number> = { dashed: 0, solid: 1, heavy: 2, double: 3 }`. When two collinear or corner-joining masks merge on `TextCanvas`, `nextStroke` picks the higher-ranked stroke.
2. **Unicode glyph tables**:
   - `'solid'` / `'dashed'`: unchanged (`─`, `│`, `┌/╭`, `╌`, `┆`).
   - `'heavy'`: `━`, `┃`, `┏`, `┓`, `┗`, `┛`, `┳`, `┻`, `┣`, `┫`, `╋` (if `roundCorner` is set on `'heavy'`, falls back to `┏┓┗┛` as Unicode lacks heavy round corners).
   - `'double'`: `═`, `║`, `╔`, `╗`, `╚`, `╝`, `╦`, `╩`, `╠`, `╣`, `╬`.
3. **7-bit `ascii` glyph degradation**:
   - Horizontal (`LINE_E | LINE_W`): `'dashed' -> '.'`, `'solid' -> '-'`, `'heavy' | 'double' -> '='`.
   - Vertical (`LINE_N | LINE_S`): `'dashed' -> ':'`, `'solid' | 'heavy' | 'double' -> '|'`.
   - Corners & junctions: `'+'`.
4. **Single-source marker lookup (`packages/pintora-core/src/util/text-plan-renderer.ts`)**:
   - Export `CardinalDir` and `resolveTextMarkerSpec(marker: Exclude<TextEndpointMarker, 'none'>, dir: CardinalDir, charset: TextCharset): { inner: string; outer?: string }` from `@pintora/core` so `@pintora/harness` imports the exact glyph mapping instead of maintaining a duplicate table.

### 1.3 Grapheme-Safe Soft Wrapping (`packages/pintora-core/src/util/text-grid-metric.ts`)

Export `wrapTextByCellWidth(text: string, maxCols: number): string[]`:
- Preserves explicit `\n` line breaks first.
- Tokenizes each line into runs of:
  1. Contiguous ASCII non-whitespace (`[\x21-\x7E]+`) — kept atomic so identifiers, types, and URLs like `AlphaService` or `user_id` are never split mid-token.
  2. Whitespace runs (`\s+`) — trimmed at line wraps.
  3. Individual non-ASCII grapheme clusters (CJK ideographs, kana, fullwidth punctuation, emoji via `splitGraphemes`) — breakable at any cluster boundary.
- Greedily packs tokens up to `maxCols` using `stringCellWidth`. If a single atomic ASCII token exceeds `maxCols`, places it on its own line intact without truncation.

### 1.4 Optional ANSI Colorization (`packages/pintora-core/src/util/text-canvas.ts` & `text-plan-renderer.ts`)

- `CanvasCell` stores optional `role?: TextSemanticRole` (defaulting by op type when omitted: `box -> 'border'`, `box divider -> 'divider'`, `line -> 'edge'`, `endpointMarker -> 'marker'`, `text -> 'label'`).
- `TextCanvas.toString(opts?: { colorMode?: TextColorMode })`:
  - When `!colorMode || colorMode === 'none'`: emits plain text (zero overhead, identical to current behavior).
  - When `colorMode` is `'ansi16' | 'ansi256' | 'truecolor'` (unless overridden by `NO_COLOR` in CLI): coalesces adjacent cells on the same row sharing an identical SGR prefix into a single `\x1b[...m...\x1b[0m` run:
    - `'border' | 'divider' | 'muted'`: dim gray (`\x1b[2m` in `ansi16`, `244` in `ansi256`, `#6b7280` in `truecolor`).
    - `'edge'`: neutral slate (`\x1b[37m` / `250` / `#9ca3af`).
    - `'marker' | 'accent'`: cyan/blue accent (`\x1b[36m` / `75` / `#38bdf8`).
    - `'title'`: bold bright (`\x1b[1m`).
    - `'label'`: default terminal foreground (no SGR wrapper needed!).
- Config resolution (`packages/pintora-core/src/index.ts`):
  - Extend the 6-level `resolveTextRendererConfig` precedence with `colorMode` (`opts.colorMode` > `@param textColor` > `overrideConfig` > `opts.config` > global config > `'none'`).

---

## 2. `TextGraphBackend` Routing, Bundling & Bidirectional Compaction

### 2.1 Explicit `bundleGroup` Port Sharing (`packages/pintora-diagrams/src/util/graph-scene/routing.ts`)

- Add optional `bundleGroup?: string` on `GraphSceneEdge`.
- In `routeSceneEdges` Step 2 (wall port allocation):
  - Group `PendingEndpoint`s on `(nodeId, wall)` into **port slots**:
    - Endpoints with `bundleGroup === undefined` each occupy their own slot (preserving existing distinct-port behavior and `step >= 2` tests).
    - Endpoints sharing the same non-empty `bundleGroup` on the same `(nodeId, wall)` coalesce into a **single shared port slot** (whose `sortKey` is the average of member opposite-endpoint coordinates) and emit segments sharing `junctionGroup: bundleGroup`.
  - Apply in `er/text-artist.ts`: set `bundleGroup: 'er-isa:' + inh.sup` on `ir.inheritances` edges so multiple subtypes inheriting from the same super-entity cleanly converge onto one `ISA` `▷` port.

### 2.2 Deterministic 1D Interval Track Separation (`packages/pintora-diagrams/src/util/graph-scene/routing.ts`)

**Goal**: Prevent two edges with different `junctionGroup`s (`edge.bundleGroup ?? edge.id`) from sharing collinear segments in inter-rank channels or side-channel detours.

1. **Inter-rank Z-bend Track Assignment**:
   - Group opposite-wall Z-bend candidates (`bottom -> top` / `top -> bottom` in vertical layouts; `right -> left` / `left -> right` in horizontal layouts) by **channel bucket** (identified by `[minStubCoord .. maxStubCoord]` overlap).
   - Each Z-bend edge $e$ has a middle orthogonal segment spanning interval $[u_e, v_e]$ along the cross-axis (`[min(start.x, end.x), max(start.x, end.x)]` in `TB`/`BT`; `[min(start.y, end.y), max(start.y, end.y)]` in `LR`/`RL`).
   - Run deterministic greedy interval graph coloring (sorted by `u_e`, then `v_e`, then `edgeIdx`):
     - Edges with the **same** `junctionGroup` may share the same track index `t`.
     - Edges with **different** `junctionGroup`s whose cross-axis intervals $[u_1, v_1]$ and $[u_2, v_2]$ intersect (`Math.max(u1, u2) <= Math.min(v1, v2)`) must receive distinct track indices $t_1 \neq t_2$.
   - Track spacing: each track requires `1` row/column (`2` if an edge label sits on that middle segment).
   - **Channel expansion when $T$ tracks exceed available gap**:
     - Available interior channel span is `avail = channelEnd - channelStart + 1` (between source marker stubs and target marker stubs).
     - If `requiredSpan > avail`, shift all `nodeBoxes`, `noteBoxes`, and `interiorWaypoints` strictly downstream of `channelStart` by `delta = requiredSpan - avail` along the primary flow axis (then re-run `expandGroupsBottomUp` so enclosing groups grow with shifted children).
     - Assign each track $t \in [0 .. T-1]$ its distinct coordinate `channelStart + offset(t)`.
2. **Side-Channel Detour Track Separation (`buildSideChannelDetour`)**:
   - Maintain a `usedVerticalTracks: Map<number, Array<[number, number, string]>>` and `usedHorizontalTracks` across edges as routes are finalized.
   - A candidate `bypassX` (or `bypassY`) is valid only if it neither pierces `obstacleBoxes` **nor** overlaps `[minCoord, maxCoord]` with an already-assigned segment of a different `junctionGroup` on that `x` (or `y`), stepping outward by `2` cells until clear (removing the hard `step < 4` cap in favor of `step < 16`).
3. **Group Re-Enclosure After Routing**:
   - After all routes are finalized, for each `routedEdge` whose `from` and `to` share a common ancestor `group` $G$, expand $G$'s `GridBox` (and its ancestors bottom-up) to enclose `[pt.x - 1 .. pt.x + 1] × [pt.y - 1 .. pt.y + 1]` of every interior bend point on `route`.

### 2.3 Bidirectional Empty-Slice Compaction (`packages/pintora-diagrams/src/util/graph-scene/compact.ts`)

Factor `compactSceneGaps` into two symmetric monotonic passes: `compactRows(routed)` followed by `compactColumns(afterRows)`:

- **`occupiedCols` protection rules** (exact X-axis dual of `occupiedRows`):
  1. Concrete non-group `nodeBoxes`: protect `[box.left .. box.right]`.
  2. `group` boxes: protect left wall `[box.left .. Math.min(box.right, box.left + headerTextWidth + 3)]` and right wall `[Math.max(box.left, box.right - 1) .. box.right]`.
  3. `noteBoxes`: protect `[box.left .. box.right]`.
  4. `routedEdges`:
     - Every vertex `p.x` on `route`.
     - Every vertical segment (`a.x === b.x -> occupiedCols.add(a.x)`).
     - Horizontal terminal marker stubs (`sUx !== 0` at start, `eUx !== 0` at end: protect `0 .. Math.min(segLen, req)` cells from the wall port so horizontal arrowheads and 2-cell ER markers never fold!).
     - Horizontal extents `[left .. right]` of `labelPoint` (`alignedSpan(labelPoint.x, edge.label, 'center')`), `startLabelPoint`, and `endLabelPoint`.
- Keep `MAX_EMPTY_SLICE_RUN = 1` on Y and `MAX_EMPTY_SLICE_RUN_X = 2` on X (since horizontal characters are ~2× narrower visually than terminal line height, leaving up to 2 `─` cells between columns preserves pleasant aspect ratio while collapsing huge 12-column Dagre gaps down to 2).

---

## 3. Domain Expressiveness & `maxWidth` Wrapping

1. **`sequence/text-artist.ts`**:
   - Paint active lifeline spans (`model.activations`) after the base `│` lifeline (still in `layer: 'bg'` or `'edge'` before `node` boxes/notes):
     - `activation.level === 0` (outermost active span): `line` op from `{ x: col, y: topRow }` to `{ x: col, y: bottomRow }` with `stroke: 'heavy'`, `role: 'accent'`.
     - `activation.level >= 1` (nested self-call activation): `stroke: 'double'`, `role: 'accent'`.
   - Update `docs/design/text-rendering.md` upon promotion (resolving Known Boundary #1!).
2. **`dot/text-artist.ts` & `mindmap/text-artist.ts`**:
   - `dot`: update `DOT_NODE_STYLE_MAP.bold = 'heavy'` and `DOT_EDGE_STYLE_MAP.bold = 'heavy'` (propagated via `GraphSceneBoxNode.stroke` and `GraphSceneEdge.stroke`).
   - `mindmap`: emit `stroke: 'double'` and `role: 'title'` on depth-0 root topic boxes.
3. **Soft Wrapping on `maxWidth` Retry**:
   - `compileGraphSceneToTextPlan(scene, opts)`: when `opts?.maxWidth && plan.width > opts.maxWidth`, wrap `box.lines` and `note.lines` via `wrapTextByCellWidth(line, wrapCols)` where `wrapCols = Math.max(16, Math.min(36, Math.floor(opts.maxWidth * 0.45)))` before running the compact-spacing pass.
   - `sequence/text-artist.ts`: when `opts?.maxWidth && plan.width > opts.maxWidth`, wrap message labels and note texts via `wrapTextByCellWidth(line, wrapCols)` where `wrapCols = Math.max(16, Math.min(36, Math.floor(opts.maxWidth * 0.4)))` in the compact retry pass.

---

## 4. `@pintora/harness` Invariant Upgrades (`packages/pintora-harness`)

1. **Single-source marker table**:
   - Replace `UNICODE_ENDPOINT_MARKERS` and `ASCII_ENDPOINT_MARKERS` in `packages/pintora-harness/src/inspection/rules/ascii-rules.ts` with `resolveTextMarkerSpec` imported from `@pintora/core`, verifying both `inner` and (when segment length $\ge 2$) `outer` marker glyphs!
   - Update `NON_ASCII_DIAGRAM_GLYPH_RE` to include `┏┓┗┛┣┫┳┻╋━╔╗╚╝╠╣╦╩╬`.
2. **New Plan v2 Invariants in `inspectPlanInvariants`**:
   - `plan-unintended-collinear-merge` (`error`, `ownerHint: 'graph-scene/routing'`):
     - Collect all `line` ops in `layer === 'edge'` that carry an explicit `junctionGroup` (emitted by `TextGraphBackend` as `edge.bundleGroup ?? edge.id`).
     - Flag an error if two `line` ops with **different** non-empty `junctionGroup`s are both horizontal on the same `y` with overlapping `[xMin .. xMax]`, or both vertical on the same `x` with overlapping `[yMin .. yMax]`.
   - `plan-excessive-empty-slice` (`warning`, `ownerHint: 'graph-scene/compact'`):
     - When `plan.width >= 20`, check if more than `4` consecutive interior columns contain **only** horizontal pass-through characters (`─`/`╌`/`━`/`═`/`-`/`.`/`=`) and spaces (with zero corners, junctions, markers, vertical lines, or text).
