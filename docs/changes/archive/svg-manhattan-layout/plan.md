# Pure-Data Graph Layout Contract & SVG Manhattan Orthogonal Routing — Plan

Status: Archived (completed).
Date: 2026-12-07
Related: [`spec.md`](spec.md) · [`design.md`](design.md) · [Graph Layout & SVG Manhattan Routing](../../../design/graph-layout-and-manhattan-routing.md) · [Landscape Survey](../../../research/diagram-layout-and-ascii-landscape.md)

---

## Phase 1: Pure-Data `GraphLayoutSolver`, Continuous `ManhattanRouter` & Rounded Ortho Paths (`S-1` .. `S-4`)

1. **Pure-Data Graph Layout Core (`packages/pintora-diagrams/src/util/graph-layout/`)**:
   - Create `types.ts` (`GraphLayoutInput`, `GraphLayoutOutput`, `GraphLayoutSolver`, `PositionedBox`, `PositionedEdge`) and `registry.ts` (`layoutSolverRegistry` with default `'dagre'`).
   - Implement `dagre-solver.ts`: pre-Dagre `NoteEnvelope` sizing, compound `group` padding & ranking proxy edges, ancestor-descendant deferred edges, bottom-up group bounds unpacking, and legacy `polyline` / `curved` waypoint extraction (supporting `polylineSplitWithDummy`).
   - Implement `manhattan-router.ts`:
     - 4-wall selection, crossing-minimized port distribution, single-edge straight-line alignment, diamond/ellipse perimeter projection, and `bundleGroup` port coalescing.
     - Marker-safe perpendicular stubs and exact `sourceNormalRad` / `targetNormalRad`.
     - Fast 0/1/2-bend routing + minimum-bend sparse Hanan visibility-grid A* (`bendPenalty` + `crossingPenalty`) around node and `Note` obstacles.
     - 1D interval graph coloring for parallel channel track nudging + dynamic downstream coordinate shift & group re-enclosure.
     - Collision-aware center `label` and stub-anchored `startLabel` / `endLabel` placement.
2. **Rounded Orthogonal SVG Path Helper (`packages/pintora-diagrams/src/util/line-util.ts`)**:
   - Add `simplifyOrthoPoints`, `getPointsOrthoPath(points, { cornerRadius, startClearance, endClearance })` (`Q` Bezier fillets), and `buildEdgePath(points, edgeType, opts)`.
3. **Dedicated Unit Tests**:
   - Add `packages/pintora-diagrams/src/util/graph-layout/__tests__/manhattan-router.spec.ts` and `packages/pintora-diagrams/src/util/__tests__/line-util.spec.ts` verifying:
     - Strict horizontal/vertical segments, `Q` fillet clamping near marker clearances, and straight-line single-port snapping.
     - 3+ rank obstacle avoidance (`A -> B -> C` + `A -> C`) and `Note` obstacle avoidance.
     - Interleaved `A -> D` + `B -> C` parallel track separation (`>= orthoTrackGap`) and dynamic rank gap expansion.
     - `36px` ER stub preservation vs `18px` arrow stub preservation.

**Phase 1 Verification**:
```bash
pnpm compile
pnpm --filter @pintora/diagrams test
```

---

## Phase 2: Migrate `er` & `class` SVG Artists + `class` `namespace` SVG Parity (`S-2`, `S-4`, `S-5`, `S-6`)

1. **`er` Migration (`packages/pintora-diagrams/src/er/config.ts` & `artist.ts`)**:
   - Add `orthoCornerRadius: 6` to `ErConf`.
   - Refactor `er/artist.ts` to remove module-level mutable `let conf` / `let relCnt`, build `GraphLayoutInput` with crow's-foot stub clearances (`20` / `28` / `36` px), solve via `layoutSolverRegistry.get('dagre')`, and render edges via `buildEdgePath` + `sourceNormalRad`/`targetNormalRad` in `ortho` mode while keeping `polyline`/`curved` snapshots 100% intact.
2. **`class` Migration (`packages/pintora-diagrams/src/class/config.ts` & `artist.ts`)**:
   - Add `orthoCornerRadius: 6` to `ClassConf`.
   - Migrate `ClassDiagramDraw` onto `GraphLayoutInput -> GraphLayoutSolver.solve()`:
     - Emit dashed compound `namespace` group frames and headers when `cls.namespace` is set.
     - Route attached `Note`s through `GraphLayoutInput.notes` (`NoteEnvelope`).
     - Preserve `polylineSplitWithDummy: true` in `polyline`/`curved` mode (keeping all existing `class-artist.spec.ts` assertions intact) while emitting unified single-path rounded Manhattan edges + port-stub multiplicity labels in `ortho` mode.
     - Clean up orphaned `ClassLayoutAdapter` wiring if unused, or keep thin re-export if tested directly by `class/layout/__tests__/graph-builder.spec.ts`.
3. **Tests**:
   - Add `edgeType: 'ortho'` test suites in `er-artist.spec.ts` and `class-artist.spec.ts` covering parallel relations, multi-rank obstacle detours, attached notes, crow's-foot stub clearance, multiplicity labels, and `namespace` frames.

**Phase 2 Verification**:
```bash
pnpm compile
pnpm --filter @pintora/diagrams test
```

---

## Phase 3: Migrate `component` & `dot` SVG Artists (`S-2`, `S-4`, `S-5`, `S-6`)

1. **`component` Migration (`packages/pintora-diagrams/src/component/config.ts` & `artist.ts`)**:
   - Add `orthoCornerRadius: 6` to `ComponentConf`.
   - Remove module-level `let conf` / `let fontConfig` and `SkippedEdgeData`; compile nested `groups`, `components`, `interfaces`, and cross-hierarchy `relationships` through `GraphLayoutSolver` + `buildEdgePath`.
2. **`dot` Migration (`packages/pintora-diagrams/src/dot/config.ts` & `artist.ts`)**:
   - Add `orthoCornerRadius: 6` to `DOTConf`.
   - Split `DOTDraw` into pure measurement (`GraphLayoutInput` with `shape` hints and `invisible` edges) followed by `Mark` emission from `GraphLayoutOutput` + `buildEdgePath`.
3. **Tests**:
   - Add `edgeType: 'ortho'` specs in `component-artist.spec.js` and `dot-artist.spec.js` (including nested subgraphs, ancestor-descendant edges, and `diamond`/`ellipse` port snapping), verifying zero regressions on existing `polyline` snapshots.

**Phase 3 Verification**:
```bash
pnpm compile
pnpm test
```

---

## Phase 4: `@pintora/harness` SVG Manhattan Rules, `namespace` Parity & Docs Promotion (`S-5`, `S-7`, `S-8`)

1. **Harness SVG Orthogonal Inspector & Label Parity (`packages/pintora-harness/src/inspection/`)**:
   - Add `svg-ortho-non-orthogonal-segment`, `svg-ortho-edge-pierces-node`, and `svg-ortho-collinear-overlap` checks to `inspect-svg` for orthogonal cases.
   - Enable `class` `namespace` titles in `packages/pintora-harness/src/inspection/label-parity.ts` (`extractExpectedDomainLabels`) now that both SVG and Text render `namespace` headers.
   - Register 4 new `ortho` `.pintora` cases (`er`, `class`, `component`, `dot`) in `harness/cases/registry.json` and add unit/E2E tests in `packages/pintora-harness/src/__tests__/`.
2. **Living Design Promotion & Archival (`change-delivery` Step 3)**:
   - Promote the pure-data `GraphLayoutSolver` & `ManhattanRouter` contract to `docs/design/graph-layout-and-manhattan-routing.md`, update `docs/design/text-rendering.md` (removing Known Boundary #2), `docs/design/pintora-harness.md`, `docs/architecture/overview.md`, and `docs/research/diagram-layout-and-ascii-landscape.md`.
   - Append `## Delivery & Closure`, archive `docs/changes/svg-manhattan-layout/`, and run full verification gates.

**Phase 4 Verification**:
```bash
pnpm compile
pnpm test
pnpm --filter @pintora/harness test
node packages/pintora-harness/lib/cli.js check-text --suite all
node scripts/ai-lint.mjs
```

---

## Delivery & Closure

- **Completed**: 2026-12-14
- **Promoted Living Docs**:
  - [Pure-Data Graph Layout Contract & SVG Manhattan Orthogonal Routing](../../../design/graph-layout-and-manhattan-routing.md)
  - [Dual-Target Text Rendering Architecture & Pipeline](../../../design/text-rendering.md)
  - [Pintora Harness Design](../../../design/pintora-harness.md)
  - [Architecture Overview](../../../architecture/overview.md)
- **Key Settled Decisions**:
  - Extended `@pintora/core` `PathCommand` union to include quadratic Bezier `['Q' | 'q', x1, y1, x, y]` commands so `getPointsOrthoPath` emits native SVG/Canvas rounded corner fillets without string-only path fallbacks.
  - Added `orthoCornerRadius` (default `6`, `0` for sharp corners) across `er`, `class`, `component`, and `dot` while keeping `edgeType: 'polyline'` as default so all existing polyline/curved snapshots remain 100% intact.
  - Added SVG dashed `namespace` compound group frames in `class/artist.ts` and enabled `namespace` label parity in `@pintora/harness` across SVG, Unicode, and ASCII.
  - Retired `component/layout/` (`ComponentLayoutAdapter` and `SkippedEdgeData`) in favor of `GraphLayoutSolver`; retained `class/layout/graph-builder.ts` for its existing standalone unit test suite while migrating `class/artist.ts` onto `GraphLayoutSolver`.
- **Known Non-Blocking Follow-ups**:
  - Opt-in `@pintora/layout-elk` solver package (`elkjs` `layered` + `ORTHOGONAL`) plugging into `layoutSolverRegistry` remains Stage 3 future work.
  - `activity/artist.ts` retains its dedicated structured control-flow layout builder.
