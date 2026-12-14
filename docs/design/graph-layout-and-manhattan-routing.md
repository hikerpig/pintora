# Pure-Data Graph Layout Contract & SVG Manhattan Orthogonal Routing

Status: Living Design (Engineering Contract); implemented across `er`, `class`, `component`, and `dot`.

Date: 2026-12-14

Related: [Dual-Target Text Rendering](text-rendering.md) · [Pintora Harness Design](pintora-harness.md) · [Architecture Overview](../architecture/overview.md) · [Closure Record](../changes/archive/svg-manhattan-layout/plan.md#delivery--closure)

---

## 1. Architecture Overview

Graph-family SVG compilation (`er`, `class`, `component`, `dot`) uses a pure-data 3-stage pipeline (`packages/pintora-diagrams/src/util/graph-layout/`), decoupling diagram artists from `@pintora/graphlib` mutation callbacks and preparing a pluggable solver boundary:

```text
DiagramIR (er | class | component | dot)
   │
   ▼  Stage A: Measure (Canvas font metrics, zero premature coordinate mutation)
GraphLayoutInput (pure data: nodes, compound groups, notes, ports, single edges + label sizes)
   │
   ▼  Stage B: Solve (layoutSolverRegistry.get('dagre').solve(input))
   │   ├─ 1. NoteEnvelope sizing + compound group ranking proxies -> Dagre node ranking
   │   ├─ 2. Unpack host boxes, Note boxes & bottom-up compound group bounds
   │   └─ 3. Edge routing branch:
   │          ├─ 'polyline' | 'curved' : Dagre waypoints (preserving legacy dummy splits)
   │          └─ 'ortho'               : Continuous ManhattanRouter
   │               (4-wall ports -> marker-safe stubs -> Hanan-grid A* -> 1D track nudging -> label placement)
   ▼
GraphLayoutOutput (pure data: bounds, PositionedBox map, PositionedEdge map with port normals & label anchors)
   │
   ▼  Stage C: Emit Marks (stateless Mark builders + buildEdgePath / getPointsOrthoPath Q fillets)
GraphicsIR -> SvgRenderer / CanvasRenderer
```

---

## 2. Pure-Data Layout Contract (`packages/pintora-diagrams/src/util/graph-layout/`)

- **`types.ts`**:
  - `GraphLayoutInput`: `direction` (`'TB' | 'BT' | 'LR' | 'RL'`), `edgeRouting` (`'polyline' | 'curved' | 'ortho'`), `nodesep`, `edgesep`, `ranksep`, `orthoTrackGap`, `orthoCornerRadius`, `portCornerInset`, `nodes: LayoutNodeInput[]`, `notes?: LayoutAttachedNoteInput[]`, and `edges: LayoutEdgeInput[]`.
  - `GraphLayoutOutput`: `bounds`, `nodes: Map<string, PositionedBox>`, `notes: Map<string, PositionedBox>`, and `edges: Map<string, PositionedEdge>`.
  - `PositionedEdge`: `points`, `sourceSide`, `targetSide`, exact outward wall normals `sourceNormalRad` / `targetNormalRad` (`N: -π/2`, `S: π/2`, `E: 0`, `W: π`), `labelCenter`, `startLabelAnchor`, `endLabelAnchor`, and optional `dummySegments` (non-ortho legacy compatibility).
  - Zero `Mark` references and zero `onLayout` closures appear anywhere in `graph-layout/`.
- **`registry.ts`**:
  - `layoutSolverRegistry` registers `'dagre'` (`DagreGraphLayoutSolver`) by default and exposes `registerLayoutSolver(name, solver)` and `getLayoutSolver(name = 'dagre')` as the extension point for external solvers (such as an opt-in `@pintora/layout-elk` package).

---

## 3. Continuous `ManhattanRouter` Invariants (`edgeType: 'ortho'`)

1. **4-Wall Selection, Port Distribution & Shape Projection**:
   - Resolves `(sourceSide, targetSide)` from explicit `LayoutPortSpec`, `direction`, relative box bounds, and ancestor-descendant containment (assigning perpendicular walls for nested cross-hierarchy edges to prevent 180° foldbacks).
   - Orders slots per `(nodeId, side)` by outward-normal angle `atan2(crossDelta, max(1, normalDelta))` (with deterministic edge-index tie-breaking) to minimize stub crossings, while coalescing endpoints that share a non-empty `bundleGroup`.
   - **Single-edge straight-line alignment**: When two facing opposite walls each carry a single port and their usable wall intervals overlap, both ports snap to the overlap midpoint for a 0-bend straight line.
   - **Shape-aware perimeter projection**: Projects ports onto `'rect'`/`'plaintext'` walls, `'diamond'` cardinal vertices, or exact `'ellipse'`/`'circle'` perimeters $(x - c_x)^2 / r_x^2 + (y - c_y)^2 / r_y^2 = 1$.
2. **Marker-Safe Perpendicular Stubs & Exact Port-Normal Orientation**:
   - Reserves perpendicular exit/entry straight stubs strictly exceeding endpoint marker spans (`20` / `28` / `36px` for ER crow's-foot markers; `18`–`22px` for UML/component/DOT arrowheads, plus `orthoCornerRadius` bend allowance).
   - Arrowheads orient from `targetNormalRad + π` (inward) and ER cardinality markers orient from `sourceNormalRad` / `targetNormalRad` (outward), eliminating short-segment floating-point angle jitter.
3. **Obstacle Avoidance (Fast 0/1/2-Bend + Sparse Hanan Visibility-Grid A\*)**:
   - Accepts obstacle-free 0-bend straight, 1-bend L, or 2-bend Z/U candidates in $O(V)$.
   - Falls back to minimum-bend A* over the sparse Hanan visibility grid induced by stub endpoints, inflated concrete node and `Note` obstacle boxes, inter-box gap midpoints, and outer frame channels (`length + bendPenalty + crossingPenalty + overlapPenalty`).
4. **1D Interval Track Nudging & Dynamic Downstream Gap Expansion**:
   - Colors overlapping movable interior horizontal/vertical segments in each corridor via greedy 1D interval coloring (coalescing matching `bundleGroup`s and accounting for label thickness).
   - When required track pitches plus terminal stub margins exceed corridor width, shifts downstream `nodes`, `notes`, and route coordinates monotonically and re-encloses compound `group` bounds bottom-up.
5. **Collision-Aware Center & Endpoint Multiplicity Labels**:
   - Places center `label`s on the best horizontal/longest straight segment outside terminal marker stubs, nudging along or perpendicular to the segment to avoid sibling labels and obstacles.
   - Anchors `startLabel` / `endLabel` relative to port coordinates and outward wall normals (`startLabelAnchor` / `endLabelAnchor`).

---

## 4. Rounded Orthogonal SVG Paths & Diagram Config

- `packages/pintora-core/src/types/graphics.ts` supports quadratic Bezier `['Q' | 'q', x1, y1, x, y]` in `PathCommand`.
- `packages/pintora-diagrams/src/util/line-util.ts` exports `simplifyOrthoPoints`, `getPointsOrthoPath(points, { cornerRadius, startClearance, endClearance })`, and `buildEdgePath(points, edgeType, opts)`.
- `er`, `class`, `component`, and `dot` expose `orthoCornerRadius` (default `6`; `0` emits sharp 90° corners). Fillet radii clamp against `startClearance` / `endClearance` on terminal segments and half of interior segment lengths so adjacent fillets never overlap and curves never encroach into markers.
- `class/artist.ts` renders dashed compound `namespace` group frames (`class__namespace`) in SVG, aligning SVG and Text domain labels.

---

## 5. Verification Entry Points & Known Boundaries

```bash
pnpm compile
pnpm test
pnpm --filter @pintora/harness test
node packages/pintora-harness/lib/cli.js check-text --suite all
pnpm ai:lint
```

- **`@pintora/harness` SVG Orthogonal Rules** (`packages/pintora-harness/src/inspection/`):
  - Auto-enabled when inspecting cases tagged `ortho`, declaring `svg-ortho` in `checks`, or containing `@param edgeType ortho`:
  - `svg-ortho-non-orthogonal-segment` (`error`), `svg-ortho-edge-pierces-node` (`error`), and `svg-ortho-collinear-overlap` (`warning`).
- **Known Boundaries**:
  - Default `edgeType` remains `'polyline'` across all diagrams for 100% backward snapshot compatibility.
  - `activity/artist.ts` retains its dedicated structured control-flow layout builder.
  - External `elkjs` integration remains an opt-in future package (`@pintora/layout-elk`) plugging into `layoutSolverRegistry`.
