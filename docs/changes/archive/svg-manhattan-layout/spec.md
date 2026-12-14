# Pure-Data Graph Layout Contract & SVG Manhattan Orthogonal Routing — Spec

Status: Archived (completed).
Date: 2026-12-07
Related: [Landscape Survey](../../../research/diagram-layout-and-ascii-landscape.md) · [Graph Layout & SVG Manhattan Routing](../../../design/graph-layout-and-manhattan-routing.md) · [Dual-Target Text Rendering](../../../design/text-rendering.md) · [Pintora Harness Design](../../../design/pintora-harness.md)

---

## 1. Problem Statement

Pintora's four graph-family diagrams (`er`, `class`, `component`, `dot`) expose `edgeType: 'polyline' | 'ortho' | 'curved'`, yet SVG orthogonal layout (`edgeType: 'ortho'`) and the underlying SVG graph-layout abstraction suffer from five structural issues:

1. **Incomplete `splines: 'ortho'` in `@pintora/dagre`**:
   - `@pintora/dagre`'s `assignNodeIntersects` runs after polyline dummy-node ranking and only inserts terminal right-angle bends when `labelPoint` lies inside `[leftOne.x, rightOne.x]`.
   - Edges spanning $\ge 3$ ranks keep diagonal interior segments; offset edges, detours, and cross-hierarchy edges silently degrade back to diagonal lines.
2. **No discrete 4-wall ports or marker-safe orthogonal stubs**:
   - Endpoints are computed via center-ray `intersectRect`, causing multiple edges on the same box wall to stack or crowd corners without perpendicular stubs.
   - In `er` (`packages/pintora-diagrams/src/er/artist-util.ts:20`), crow's-foot circles (`x = 28, r = 6`, requiring $\ge 36\text{px}$ straight clearance) float off the line shaft if an orthogonal bend occurs too close to the entity border.
3. **Overlapping parallel tracks & obstacle piercing**:
   - Multiple horizontal/vertical segments in the same inter-rank channel receive identical coordinates and render on top of one another.
   - Attached `Note`s (`packages/pintora-diagrams/src/class/artist.ts:289`) and cross-hierarchy group edges (`SkippedEdgeData` in `packages/pintora-diagrams/src/component/artist.ts:53`) are placed outside layout without obstacle avoidance, allowing orthogonal routes to slice across `Note`s and sibling nodes.
4. **Imperative `onLayout` mutation & manual dummy-edge splitting across SVG Artists**:
   - SVG artists pre-create `Mark` nodes at `(0, 0)` and attach mutation closures onto `@pintora/graphlib` via `DagreWrapper` (`packages/pintora-diagrams/src/util/dagre-wrapper.ts:11`), tightly coupling diagram rendering to `graphlib` instances and blocking future layout plugins (such as `@pintora/layout-elk`).
   - `buildClassLayoutGraph` (`packages/pintora-diagrams/src/class/layout/graph-builder.ts:97`) splits every relation into `source -> dummy -> target` two half-edges, creating staircase double-bends under orthogonal routing; `class/artist.ts` also hardcodes `data.points[2]` for endpoint multiplicity labels (`packages/pintora-diagrams/src/class/artist.ts:253`) and omits `namespace` group frames (`compound: false`), diverging from `class/text-artist.ts`.
5. **Sharp 90° SVG corners & missing SVG orthogonal harness checks**:
   - `getPointsLinearPath` (`packages/pintora-diagrams/src/util/line-util.ts:9`) emits unrounded `L` miters even for orthogonal routes, and `@pintora/harness` `inspect-svg` lacks geometric rules verifying strict segment orthogonality, obstacle clearance, and parallel track separation.

---

## 2. Goals & Non-Goals

### Goals
- **Pure-Data Graph Layout Contract (`GraphLayoutSolver`)**: Introduce a `Mark`-free, `graphlib`-free layout layer (`GraphLayoutInput -> GraphLayoutOutput` + `layoutSolverRegistry`) in `packages/pintora-diagrams/src/util/graph-layout/` supporting compound `group`s, attached `NoteEnvelope` obstacles, explicit/auto 4-wall `Port`s (`N | S | E | W`), and single semantic edges with center/start/end label dimensions.
- **True Continuous `ManhattanRouter` for `edgeType: 'ortho'`**:
  - Distribute ports evenly along NSEW box walls (with straight-line single-port alignment when facing walls overlap, diamond-tip / ellipse-perimeter snapping, and optional `bundleGroup` trunk sharing).
  - Enforce marker-safe perpendicular exit/entry stubs (e.g., $\ge 36\text{px}$ for ER `ZERO_OR_ONE` / `ZERO_OR_MORE`, $\ge 18\text{px}$ for UML/component/DOT arrowheads).
  - Route around node and `Note` obstacles via fast 0/1/2-bend candidates backed by **minimum-bend sparse Hanan visibility-grid A\*** (`length + bendPenalty + crossingPenalty`).
  - Separate overlapping parallel segments in every inter-rank/side channel via **1D interval graph coloring (track nudging)**, dynamically shifting downstream coordinates when $T \times \text{orthoTrackGap}$ exceeds available gap.
  - Place center labels on longest straight segments (avoiding marker stubs and sibling label boxes) and anchor start/end multiplicity labels relative to port stubs and outward wall normals.
- **Rounded Orthogonal SVG Paths & Port-Normal Markers**:
  - Add `getPointsOrthoPath(points, { cornerRadius, startClearance, endClearance })` (`Q` quadratic Bezier fillets, default `orthoCornerRadius: 6`, `0` for sharp right angles) and orient arrowheads/markers directly from `sourceNormalRad` / `targetNormalRad`.
- **Migrate all 4 Graph-Family SVG Artists (`er`, `class`, `component`, `dot`)** onto `GraphLayoutSolver`, add `class` SVG `namespace` group frames (closing SVG-vs-Text parity gap #2 in `docs/design/text-rendering.md`), and preserve 100% of existing default `edgeType: 'polyline'` snapshots and unit tests.
- **SVG Orthogonal Harness Rules**: Extend `@pintora/harness` `inspect-svg` with orthogonal segment, box-piercing, and parallel-overlap checks across new `ortho` registry cases.

### Non-Goals
- Bundling `elkjs` in `@pintora/diagrams` in this change (the new `GraphLayoutSolver` interface & `layoutSolverRegistry` prepare the exact extension point for an opt-in `@pintora/layout-elk` package in Stage 3).
- Refactoring `activity/artist.ts`'s bespoke control-flow graph builder (1,456 lines of `fork`/`switch`/`while` step wiring), except optionally sharing `getPointsOrthoPath` corner fillets when `activity` uses `edgeType: 'ortho'`.
- Changing default `edgeType` away from `'polyline'` or altering existing `polyline` / `curved` Jest snapshots.

---

## 3. Acceptance Criteria (`S-1` .. `S-8`)

- **S-1 (Pure-Data `GraphLayoutSolver` & `layoutSolverRegistry`)**:
  - `packages/pintora-diagrams/src/util/graph-layout/` defines `GraphLayoutInput`, `GraphLayoutOutput`, `GraphLayoutSolver`, and `layoutSolverRegistry` (defaulting to `'dagre'`) with zero `Mark` references or `onLayout` callbacks.
  - Handles pre-layout `NoteEnvelope`s, nested compound `group` padding/bounds, and cross-hierarchy edges without `SkippedEdgeData` post-hoc line hacks.
- **S-2 (Port Distribution, Marker-Safe Stubs & Single-Edge `ortho` Routing)**:
  - Under `edgeType: 'ortho'`, every routed edge in `er`, `class`, `component`, and `dot` consists exclusively of horizontal and vertical segments (plus quadratic `Q` corner fillets when `orthoCornerRadius > 0`), emitted as a **single** `<path>` per semantic edge (no dummy half-edge splitting).
  - Multiple incident edges on the same wall receive distinct non-corner ports ordered to minimize crossings; terminal straight stubs strictly exceed marker span ($\ge 36\text{px}$ for 2-part ER crow's-foot markers, $\ge 18\text{px}$ for standard arrowheads) so fillets never bend inside markers; arrowheads/markers align strictly with the wall's outward normal (`0`, $\pm\pi/2$, $\pi$).
- **S-3 (Hanan-Grid Obstacle Avoidance & Parallel Track Nudging)**:
  - Multi-rank edges (`A -> B -> C` plus `A -> C`), back-edges, self-loops, and edges passing attached `Note`s detour cleanly around all non-endpoint node and `Note` bounding boxes.
  - Interleaved edges across the same gap (`A -> D` and `B -> C`) receive distinct parallel tracks separated by $\ge \text{orthoTrackGap}$ (default `12px`), expanding downstream coordinates when track count exceeds initial `ranksep`.
- **S-4 (Rounded Orthogonal SVG Paths & Config)**:
  - `getPointsOrthoPath` in `packages/pintora-diagrams/src/util/line-util.ts` renders smooth `Q` corner fillets controlled by `orthoCornerRadius` (default `6`, `0` disables rounding) across `er`, `class`, `component`, and `dot`, clamping fillet radius to half of available non-stub segment length.
- **S-5 (4/4 Graph-Family SVG Migration & `class` `namespace` Parity)**:
  - `er/artist.ts`, `class/artist.ts`, `component/artist.ts`, and `dot/artist.ts` consume `GraphLayoutSolver` (`measure -> solve -> emit Marks`), removing module-level mutable `let conf` state in `er`/`component` and retiring single-caller `ClassLayoutAdapter` / `ComponentLayoutAdapter` mutation callbacks.
  - `class/artist.ts` renders `namespace` dashed group frames in SVG, and `@pintora/harness` `extractExpectedDomainLabels` enables `class` `namespace` label parity across SVG, Unicode, and ASCII.
- **S-6 (100% Backward Compatibility on Default `edgeType: 'polyline'`)**:
  - All existing `polyline` and `curved` Jest unit tests and snapshots across `er`, `class`, `component`, and `dot` pass without regression (including `class-artist.spec.ts` multi-relation tests and `er-artist.spec.ts` snapshots).
- **S-7 (`@pintora/harness` SVG Manhattan Rules & Suite)**:
  - `inspect-svg` validates `svg-ortho-non-orthogonal-segment` (`error`), `svg-ortho-edge-pierces-node` (`error`), and `svg-ortho-collinear-overlap` (`warning`) when inspecting orthogonal SVG cases.
  - New `ortho` cases for `er`, `class`, `component`, and `dot` are registered in `harness/cases/registry.json` and pass `run-case --target both` with `0` errors.
- **S-8 (Green Workspace Gate)**:
  - `pnpm compile`, `pnpm test`, `pnpm --filter @pintora/harness test`, `node packages/pintora-harness/lib/cli.js check-text --suite all`, and `node scripts/ai-lint.mjs` all pass.
