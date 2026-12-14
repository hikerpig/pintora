# Pure-Data Graph Layout Contract & SVG Manhattan Orthogonal Routing — Design

Status: Archived (promoted to living design).
Date: 2026-12-07
Related: [`spec.md`](spec.md) · [`plan.md`](plan.md) · [Graph Layout & SVG Manhattan Routing](../../../design/graph-layout-and-manhattan-routing.md) · [Landscape Survey](../../../research/diagram-layout-and-ascii-landscape.md) · [Dual-Target Text Rendering](../../../design/text-rendering.md)

---

## 1. Architecture Overview

Graph-family SVG compilation transitions from imperative `DagreWrapper` `onLayout` callbacks to a pure 3-stage pipeline that mirrors the cleanliness of `TextGraphBackend` while operating in continuous pixel space with real Canvas font metrics:

```text
DiagramIR (er | class | component | dot)
   │
   ▼  Stage A: Measure (real Canvas font metrics, zero premature coordinate mutation)
GraphLayoutInput (pure data: nodes, compound groups, notes, ports, single edges + label sizes)
   │
   ▼  Stage B: Solve (layoutSolverRegistry.get('dagre').solve(input))
   │   ├─ 1. NoteEnvelope wrapping + compound group proxies -> Dagre node ranking
   │   ├─ 2. Unpack host boxes, Note boxes & bottom-up group bounds
   │   └─ 3. Edge routing branch:
   │          ├─ 'polyline' | 'curved' : Dagre waypoints (preserving legacy dummy splits)
   │          └─ 'ortho'               : Continuous ManhattanRouter
   │               (4-wall ports -> marker-safe stubs -> Hanan-grid A* -> 1D track nudging -> label placement)
   ▼
GraphLayoutOutput (pure data: bounds, PositionedBox map, PositionedEdge map with port normals & label anchors)
   │
   ▼  Stage C: Emit Marks (stateless Mark builders + getPointsOrthoPath rounded Q fillets)
GraphicsIR -> SvgRenderer / CanvasRenderer
```

---

## 2. Pure-Data Layout Contract (`packages/pintora-diagrams/src/util/graph-layout/types.ts`)

```ts
export type LayoutDirection = 'TB' | 'BT' | 'LR' | 'RL'
export type EdgeRoutingMode = 'polyline' | 'curved' | 'ortho'
export type PortSide = 'N' | 'S' | 'E' | 'W'

export type LayoutPortSpec = {
  id?: string
  side?: PortSide | 'AUTO'
  /** Optional fixed offset along the wall from top/left (unlocks future ER row ports) */
  offset?: number
}

export type LayoutNodeInput = {
  id: string
  kind: 'node' | 'group'
  parentId?: string
  width: number
  height: number
  padding?: { top: number; right: number; bottom: number; left: number }
  minWidth?: number
  shape?: 'rect' | 'diamond' | 'ellipse' | 'circle' | 'plaintext'
}

export type LayoutAttachedNoteInput = {
  id: string
  targetId: string
  placement: 'left' | 'right' | 'top' | 'bottom'
  width: number
  height: number
  margin: number
}

export type LayoutEdgeInput = {
  id: string
  from: string
  to: string
  sourcePort?: LayoutPortSpec
  targetPort?: LayoutPortSpec
  startStubLength?: number
  endStubLength?: number
  labelSize?: TSize
  startLabelSize?: TSize
  endLabelSize?: TSize
  bundleGroup?: string
  /** Used only when edgeRouting !== 'ortho' to preserve legacy 2-segment dummy polyline behavior */
  polylineSplitWithDummy?: boolean
  invisible?: boolean
  minlen?: number
}

export type GraphLayoutInput = {
  direction: LayoutDirection
  edgeRouting: EdgeRoutingMode
  nodesep: number
  edgesep: number
  ranksep: number
  orthoTrackGap?: number
  portCornerInset?: number
  nodes: LayoutNodeInput[]
  notes?: LayoutAttachedNoteInput[]
  edges: LayoutEdgeInput[]
}

export type PositionedBox = {
  id: string
  x: number
  y: number
  left: number
  top: number
  right: number
  bottom: number
  width: number
  height: number
}

export type PositionedLabelAnchor = {
  point: Point
  textAlign: 'left' | 'center' | 'right'
  textBaseline: 'top' | 'middle' | 'bottom'
}

export type PositionedEdge = {
  id: string
  points: Point[]
  /** Present only when polylineSplitWithDummy is active in non-ortho mode */
  dummySegments?: { startPoints: Point[]; endPoints: Point[]; dummyCenter: Point }
  sourceSide: PortSide
  targetSide: PortSide
  /** Outward wall normal angle in radians (N: -π/2, S: π/2, E: 0, W: π) */
  sourceNormalRad: number
  targetNormalRad: number
  labelCenter?: Point
  startLabelAnchor?: PositionedLabelAnchor
  endLabelAnchor?: PositionedLabelAnchor
}

export type GraphLayoutOutput = {
  bounds: Bounds
  nodes: Map<string, PositionedBox>
  notes: Map<string, PositionedBox>
  edges: Map<string, PositionedEdge>
}

export interface GraphLayoutSolver {
  readonly name: string
  solve(input: GraphLayoutInput): GraphLayoutOutput
}
```

- **`layoutSolverRegistry` (`packages/pintora-diagrams/src/util/graph-layout/registry.ts`)**:
  - Registers `'dagre'` (`DagreGraphLayoutSolver`) by default.
  - Exposes `registerLayoutSolver(name, solver)` and `getLayoutSolver(name = 'dagre')` so `@pintora/layout-elk` can later plug in without touching any diagram artist.

---

## 3. Continuous `ManhattanRouter` (`packages/pintora-diagrams/src/util/graph-layout/manhattan-router.ts`)

Executed whenever `input.edgeRouting === 'ortho'`:

### 3.1 Wall Selection & Port Distribution

1. **Wall Selection (`choosePortSides`)**:
   - Honors explicit `sourcePort?.side` / `targetPort?.side` (`N | S | E | W`).
   - Otherwise resolves `(sourceSide, targetSide)` from `direction` and non-overlapping relative box bounds (`TB`/`BT` prefers `S -> N` or `N -> S`, switching to `E -> W` / `W -> E` when two boxes share vertical overlap in the same rank; `LR`/`RL` symmetrically prefers `E -> W` / `W -> E`).
   - Self-loops (`from === to`) exit `E` (upper slot) and enter `S` (or `E` lower slot when `box.height >= 48`).
2. **Port Allocation & Straight-Line Snap**:
   - Coalesces endpoints on `(nodeId, side)` that share a non-empty `bundleGroup` into one shared slot; all other edges receive distinct slots sorted by the opposite box's cross-axis center (minimizing stub crossings).
   - **Single-edge straight-line optimization**: When both `source` (`k_s === 1`) and `target` (`k_t === 1`) face each other along opposite walls (`S <-> N` or `E <-> W`) and their usable wall intervals `[start + inset, end - inset]` overlap, snap **both** ports to the midpoint of that overlap interval! This eliminates needless 2-bend Z-jogs when a narrow child sits beneath a wide parent table.
   - **Shape-aware perimeter projection**:
     - `'rect'` / `'plaintext'`: ports sit flush on `left / right / top / bottom`.
     - `'diamond'`: ports snap to the 4 cardinal diamond vertices.
     - `'ellipse'` / `'circle'`: ports project onto the exact ellipse boundary $(x - c_x)^2 / r_x^2 + (y - c_y)^2 / r_y^2 = 1$ at the assigned slot coordinate so orthogonal lines touch curved walls cleanly without gaps.

### 3.2 Marker-Safe Perpendicular Stubs

- Outward unit normal $\vec{n}$ per wall: `N: (0, -1)`, `S: (0, 1)`, `E: (1, 0)`, `W: (-1, 0)`.
- Arrow/marker direction angle:
  - For Pintora's `drawArrowTo(dest, size, rad)` (which points in direction `rad`, i.e., **into** the target wall): `inwardRad = atan2(-ny, -nx)`.
  - For ER's `drawMarkerTo(dest, card, rad)` (`packages/pintora-diagrams/src/er/artist-util.ts:70`, whose local `+X` axis extends **outward** from `dest` along the shaft): `outwardRad = atan2(ny, nx)`.
  - Exposing `sourceNormalRad` and `targetNormalRad` on `PositionedEdge` makes both conventions exact multiples of $\pi/2$, completely immune to short-segment floating-point jitter.
- Default perpendicular stub clearances:
  - `er`: `ONLY_ONE -> 20px`, `ONE_OR_MORE -> 28px`, `ZERO_OR_ONE | ZERO_OR_MORE -> 36px` (clearing `circle` at `x = 28, r = 6`).
  - `class`: `INHERITANCE | COMPOSITION | AGGREGATION -> 22px`, `ASSOCIATION -> 18px`, `LINK -> 12px` (+ `6px` when `startLabel` / `endLabel` is present).
  - `component` / `dot`: `18px` when arrowed, `12px` otherwise.

### 3.3 Obstacle-Avoiding Orthogonal Search (Fast Candidate + Hanan Visibility Grid A\*)

- **Obstacle set**: All concrete `node` boxes (`kind === 'node'`) and `notes` boxes inflated by `obstacleMargin = 8px` (source and target boxes allow their own perpendicular `[port -> stub]` ray).
- **Fast candidate check**:
  1. Collinear straight segment `[startPort, endPort]` (0 bends).
  2. Opposite-wall midpoint Z-bend `[startPort, {x: start.x, y: midY}, {x: end.x, y: midY}, endPort]` (2 bends) or perpendicular-wall L-bend `[startPort, corner, endPort]` (1 bend), respecting `startStub` and `endStub`.
  - If the fast candidate does not intersect any inflated obstacle box, accept it immediately ($O(V)$).
- **Sparse Hanan Visibility Grid A\*** (fallback when an obstacle blocks the fast candidate, or for U-turns / back-edges / cross-hierarchy group edges):
  - Collect unique sorted coordinates:
    - $X = \{ \text{startStub}.x, \text{endStub}.x \} \cup \bigcup_{b \in \text{boxes}} \{ b.\text{left} - m, b.\text{right} + m \} \cup \{ \text{gap midpoints} \} \cup \{ \text{outer frame} \pm 24 \}$.
    - $Y = \{ \text{startStub}.y, \text{endStub}.y \} \cup \bigcup_{b \in \text{boxes}} \{ b.\text{top} - m, b.\text{bottom} + m \} \cup \{ \text{gap midpoints} \} \cup \{ \text{outer frame} \pm 24 \}$.
  - Run A* on state `(ix, iy, dir)` from `startStub` to `endStub`:
    - Edge transitions blocked if segment intersects any inflated obstacle interior.
    - Transition cost: $\Delta d + (\text{turn} ? \text{BEND\_PENALTY} : 0) + (\text{crossesExistingSeg} ? \text{CROSS\_PENALTY} : 0)$ with $\text{BEND\_PENALTY} = 80$, $\text{CROSS\_PENALTY} = 35$, and admissible heuristic $|x - x_{\text{goal}}| + |y - y_{\text{goal}}| + (\text{misaligned} ? \text{BEND\_PENALTY} : 0)$.
  - Guarantees minimum-bend obstacle-free orthogonal paths in $< 2\text{ ms}$ on typical diagrams.

### 3.4 1D Interval Track Nudging & Dynamic Gap Expansion

1. Extract movable interior horizontal segments (bounded between vertical turns) and movable interior vertical segments across all routed edges.
2. Bucket segments that fall within the same inter-obstacle corridor (between `corridorMin` and `corridorMax`).
3. Within each corridor, run deterministic greedy interval coloring (coalescing segments with identical non-empty `bundleGroup`):
   - Track pitch for track $t$: $\max(\text{orthoTrackGap}, \text{maxLabelThicknessOnTrack}(t) + 8)$ where default `orthoTrackGap = 12px`.
   - Total corridor thickness needed: $W_{\text{req}} = \sum_{t=0}^{T-1} \text{pitch}(t) + 2 \cdot \text{margin}$.
   - If $W_{\text{req}} > (\text{corridorMax} - \text{corridorMin})$: shift all `nodes`, `notes`, and route coordinates strictly downstream of `corridorMin` by $\delta = W_{\text{req}} - (\text{corridorMax} - \text{corridorMin})$ and re-expand enclosing `group` bounds bottom-up.
4. Distribute tracks symmetrically across the corridor, ordered by average endpoint coordinate so outer branches wrap cleanly around inner branches without unnecessary double-crossings.

### 3.5 Collision-Aware Edge & Endpoint Label Placement

- **Center `label`**:
  - Prefer the longest horizontal interior segment with length $\ge \text{labelSize.width} + 8$; otherwise choose the longest interior segment overall.
  - Check against already-placed `labelRects` and obstacle boxes; nudge along the segment (or offset perpendicular if segment is short) so parallel labeled edges never overlap labels.
- **Endpoint `startLabel` / `endLabel`**:
  - Anchor at `port + outwardNormal * max(10, stubLength * 0.55)` shifted perpendicular to the stub by `6px`:
    - `S` wall (`ny = +1`): `{ x: port.x + 6, y: port.y + offset }`, `textAlign: 'left'`, `textBaseline: 'top'`.
    - `N` wall (`ny = -1`): `{ x: port.x + 6, y: port.y - offset }`, `textAlign: 'left'`, `textBaseline: 'bottom'`.
    - `E` wall (`nx = +1`): `{ x: port.x + offset, y: port.y - 6 }`, `textAlign: 'left'`, `textBaseline: 'bottom'`.
    - `W` wall (`nx = -1`): `{ x: port.x - offset, y: port.y - 6 }`, `textAlign: 'right'`, `textBaseline: 'bottom'`.

---

## 4. Rounded Orthogonal SVG Paths (`packages/pintora-diagrams/src/util/line-util.ts`)

Add `orthoCornerRadius: number` (default `6`) to `er`, `class`, `component`, and `dot` configs, plus shared helpers in `line-util.ts`:

```ts
export type OrthoPathOptions = {
  cornerRadius?: number
  startClearance?: number
  endClearance?: number
}

export function getPointsOrthoPath(points: Point[], opts?: OrthoPathOptions): PathCommand[]
export function buildEdgePath(points: Point[], edgeType: EdgeType, opts?: OrthoPathOptions): string | PathCommand[]
```

- Simplifies duplicate/collinear consecutive points first.
- For each interior bend $P_i$ ($1 \le i \le n - 2$):
  - Available incoming length: $L_{\text{in}} = \|P_i - P_{i-1}\| - (i === 1 ? \text{startClearance} : 0)$.
  - Available outgoing length: $L_{\text{out}} = \|P_{i+1} - P_i\| - (i === n - 2 ? \text{endClearance} : 0)$.
  - Effective fillet radius: $r = \max(0, \min(\text{cornerRadius}, L_{\text{in}} / 2, L_{\text{out}} / 2))$.
  - If $r \le 0.5$: emit sharp `['L', P_i.x, P_i.y]`; else emit `['L', entry.x, entry.y]` and `['Q', P_i.x, P_i.y, exit.x, exit.y]`.

---

## 5. Per-Diagram SVG Artist Refactoring & Backward Compatibility

1. **`er` (`packages/pintora-diagrams/src/er/artist.ts`)**:
   - Remove module-level `let conf` and `let relCnt`; encapsulate in a stateless `ErDiagramDraw` instance.
   - Build `GraphLayoutInput` from measured `TableBuilder` entity dimensions, relationships (with exact crow's-foot `startStubLength` / `endStubLength`), and inheritances:
     - In `polyline` / `curved` mode: keep the `ISA` triangle node (`inherit-${sup}-${sub}`) so existing `er-artist.spec.ts.snap` matches 100%.
     - In `ortho` mode: route `sub -> sup` with `bundleGroup: 'er-isa:' + sup`, `labelSize` for `'ISA'`, or clean orthogonal ports into the `ISA` triangle node with perpendicular stubs.
2. **`class` (`packages/pintora-diagrams/src/class/artist.ts`)**:
   - Retire `DagreWrapper` and `ClassLayoutAdapter` callbacks in favor of `GraphLayoutInput -> GraphLayoutSolver.solve()`.
   - Add compound `group` nodes (`ns:${cls.namespace}`) when classes declare a `namespace`, rendering dashed rounded namespace frames with top-left bold headers in SVG (matching `class/text-artist.ts` and enabling `namespace` parity in `@pintora/harness` `label-parity.ts`).
   - Pass attached `Note`s via `GraphLayoutInput.notes` (`NoteEnvelope`) so orthogonal edges route cleanly around notes.
   - In `polyline` / `curved` mode: preserve `polylineSplitWithDummy: true` (`dummySegments`) so existing `class-artist.spec.ts` (`expect(lineCount).toBe(6)` for 3 parallel relations) passes unchanged; in `ortho` mode: emit 1 unified rounded `<path class="class__rel-line">` per relation using `targetNormalRad` and `startLabelAnchor` / `endLabelAnchor`.
3. **`component` (`packages/pintora-diagrams/src/component/artist.ts`)**:
   - Remove module-level `let conf` and `let fontConfig`, retire `ComponentLayoutAdapter` & `SkippedEdgeData`, and lower `groups`, `components`, `interfaces`, and `relationships` (including ancestor-descendant edges!) directly into `GraphLayoutInput`.
4. **`dot` (`packages/pintora-diagrams/src/dot/artist.ts`)**:
   - Separate style/node/subgraph measurement walk from `Mark` emission: collect `GraphLayoutInput` (passing `shape: 'diamond' | 'ellipse' | 'circle' | 'plaintext' | 'rect'` and `invisible: true` for `style=invis` edges), run `GraphLayoutSolver`, then emit subgraph frames, node shapes, and `buildEdgePath` connectors.

---

## 6. `@pintora/harness` SVG Orthogonal Invariants (`packages/pintora-harness/src/inspection/`)

Extend `packages/pintora-harness/src/inspection/svg-metrics.ts` and `rules.ts` with an opt-in / auto-detected orthogonal path inspector (active whenever a case has `ortho` tag or `@param edgeType ortho`):

1. **`svg-ortho-non-orthogonal-segment` (`error`)**:
   - Parse edge `<path>` `d` strings into `M`, `L`, `Q` primitives. Verify every `L` segment (outside `Q` corner fillets) satisfies $|\Delta x| \le 0.5$ or $|\Delta y| \le 0.5$.
2. **`svg-ortho-edge-pierces-node` (`error`)**:
   - Extract world-space node bounding boxes (applying `<g transform="matrix(...)">` translations) and verify no edge `L` segment passes strictly through the interior (inset by `2px`) of a non-endpoint node box.
3. **`svg-ortho-collinear-overlap` (`warning`)**:
   - Flag any pair of distinct unbundled edge `L` segments that overlap collinearly within `2px` cross-axis distance over a span $> 10\text{px}$.
