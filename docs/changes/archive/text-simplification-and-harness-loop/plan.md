# Text Pipeline Simplification & 3-Tier Harness Feedback Loop — Plan

Status: Completed & archived.
Date: 2026-12-06
Related: [`spec.md`](spec.md) · [`design.md`](design.md) · [Text Rendering Living Design](../../../design/text-rendering.md) · [Pintora Harness Design](../../../design/pintora-harness.md)

---

## Phase 1: Multi-Rank Detour Routing, Edge Fixes & Code Simplification (`S-1` .. `S-3`)

1. **`@pintora/core` & `@pintora/standalone`**:
   - Refactor `packages/pintora-core/src/index.ts`: extract shared `prepareDiagramParse`, centralize `maxWidth` exceeded `logger.warn` inside `parseAndDrawText`, and avoid double config resolution in `renderToText`.
   - Fix `packages/pintora-core/src/util/text-canvas.ts`: preserve `'solid'` over `'dashed'` when merging collinear line masks (`existing.lineStroke === 'solid' || stroke === 'solid' ? 'solid' : 'dashed'`), and add a unit test in `packages/pintora-core/src/__tests__/text-plan-renderer.spec.ts`.
   - Fix `packages/pintora-standalone/src/index.ts`: resolve `core.defaultRenderer` fallback before branching into the `'ascii'` `renderToText` path.
2. **`@pintora/diagrams` routing fix & deduplication**:
   - Update `packages/pintora-diagrams/src/util/graph-scene/layout.ts` & `routing.ts`:
     - Export shared `expandGroupsBottomUp` (including `childNotes`) from `layout.ts` and reuse it in `routing.ts`.
     - Collect Dagre `interiorWaypoints` in `routeSceneEdges`, add `routePiercesObstacles`, and implement Dagre-waypoint / side-channel obstacle bypass in `buildOrthogonalBetweenPorts`.
     - Add multi-rank obstacle detour unit tests (`A -> B -> C` + `A -> C` in `TB` and `LR`) in `packages/pintora-diagrams/src/util/graph-scene/__tests__/graph-scene.spec.ts`.
   - Export `normalizeGraphDirection` from `packages/pintora-diagrams/src/util/graph-scene/measure.ts` and remove duplicate `mapLayoutDirection` functions in `class/text-artist.ts`, `er/text-artist.ts`, and `dot/text-artist.ts`.
   - Remove duplicate `maxWidth` `logger.warn` blocks in `graph-scene/index.ts`, `sequence/text-artist.ts`, `activity/text-artist.ts`, `gantt/text-artist.ts`, and `mindmap/text-artist.ts`.
   - Prune unused `snapSourceEndpoint`, `snapTargetEndpoint`, `snapRouteEndpoints`, and `drawRoute` from `packages/pintora-diagrams/src/util/text-diagram.ts` and update `packages/pintora-diagrams/src/util/__tests__/text-diagram.spec.ts`.
   - Consolidate `activity`, `gantt`, and `mindmap` text planners directly into `<type>/text-artist.ts` (re-exporting `to<Type>TextDiagramPlan`) and delete `<type>/ascii.ts` and `<type>/ascii/text-plan.ts` (updating test imports if any).
3. **`@pintora/renderer`**:
   - Update `packages/pintora-renderer/src/renderers/ascii/__tests__/text-plan-renderer.spec.ts` to import from `@pintora/core` and delete `packages/pintora-renderer/src/renderers/ascii/text-plan-renderer.ts`.

**Phase 1 Verification**:
```bash
pnpm compile
pnpm test
pnpm ai:lint
```

---

## Phase 2: 3-Tier `@pintora/harness` Upgrade & 8/8 Registry Suite (`S-4` .. `S-8`)

1. **Grapheme-aware `DisplayGrid` & Pinpoint `HarnessFinding`**:
   - Extend `HarnessFinding` in `packages/pintora-harness/src/inspection/findings.ts` with `cell?: { x: number; y: number }`, `crop?: string[]`, and `ownerHint?: string`.
   - Replace regex `widthOf` / `Array.from` in `packages/pintora-harness/src/inspection/ascii-metrics.ts` and `packages/pintora-harness/src/inspection/label-parity.ts` with `@pintora/core`'s `stringCellWidth` / `splitGraphemes` and a shared `DisplayGrid` + `extractDisplayCrop` helper.
2. **Plan v2 Geometric Invariants & Corner Rules**:
   - Update `ascii-metrics.ts` and `packages/pintora-harness/src/inspection/rules/ascii-rules.ts` to validate `sharp`, `round`, and `sloped` box corners without false positives, and implement `plan-box-overlap`, `plan-edge-pierces-box`, `plan-marker-clobbered`, and `ascii-charset-leak` with pinpoint `cell` + `crop` + `ownerHint`.
3. **Upgraded `label-parity.ts`**:
   - Add `class` `labelLeft`/`labelRight`, `component` `groupType`, and `activity` branch/loop/arrow labels to `extractExpectedDomainLabels`.
   - Use identifier-boundary regex matching for 1–2 char ASCII labels (`containsExpectedLabel`).
4. **3-Tier CLI, Orchestration & Serverless `side-by-side-pack`**:
   - Add `pintora-harness check-text` command (`--case` | `--input` | `--suite smoke|all`, optional `--out-dir`) using lazy `require` in `cli.ts`.
   - Add optional `target?: 'svg' | 'text' | 'both'` (default `'svg'`) to `run-case` and `run-suite`, folding optional `render.txt`, `ascii-findings.json`, and `parity.json` into `artifact-reader.ts` / `summarize-case.ts` when present.
   - Add `'side-by-side-pack'` review adapter in `packages/pintora-harness/src/review/` generating `ascii-preview.svg` and self-contained `comparison.html`.
5. **8/8 Registry Matrix & Tests**:
   - Add the 6 new `.pintora` cases under `harness/cases/` (`class.multi-rank-detour-ascii-01`, `component.group-and-interface-01`, `dot.subgraph-and-shapes-01`, `activity.decision-and-loops-01`, `mindmap.bidirectional-cjk-01`, `gantt.sections-and-milestones-01`) and register them in `harness/cases/registry.json`.
   - Add unit & integration tests in `packages/pintora-harness/src/__tests__/` covering Plan v2 pinpoint rules, CJK display-column `hasMalformedCorner`, boundary-aware short-label parity, `check-text --suite all`, `run-case --target both`, and `side-by-side-pack`.

**Phase 2 Verification**:
```bash
pnpm compile
pnpm test
pnpm --filter @pintora/harness test
node packages/pintora-harness/lib/cli.js check-text --suite all
pnpm ai:lint
```

---

## Phase 3: Promotion, Docs Sync & Archival (`change-delivery` Step 3)

1. Promote settled contracts and updated boundaries into `docs/design/text-rendering.md` and `docs/design/pintora-harness.md`.
2. Append `## Delivery & Closure` to `plan.md`, move `docs/changes/text-simplification-and-harness-loop/` to `docs/changes/archive/text-simplification-and-harness-loop/`, and update `docs/changes/README.md` and `docs/README.md`.
3. Run final `pnpm compile && pnpm test && pnpm --filter @pintora/harness test && pnpm ai:lint`.

---

## Delivery & Closure

- **Completed**: 2026-12-06 on branch `feat-renderer-ascii-v3` (post-`a792acf1` working tree).
- **Acceptance Criteria (`S-1` .. `S-8`)**: All 8 criteria implemented and verified.
- **Verification Evidence**:
  - **Build / Compilation**: `pnpm compile` passed across all 11 workspace packages (exit 0).
  - **Zero-DOM & Root Test Suite**: `pnpm test` passed (`53/53` suites, `333/333` tests, `26/26` snapshots unchanged).
  - **`@pintora/harness` Suite**: `pnpm --filter @pintora/harness test` passed (`28/28` suites, `146/146` tests).
  - **Tier-1 Fast Invariant Gate**: `node packages/pintora-harness/lib/cli.js check-text --suite all` passed (`status: "ok"`, `15/15` cases ok across all `8/8` diagram types in both `unicode` and `ascii` charsets, `0` findings).
  - **Docs & Link Integrity**: `pnpm ai:lint` passed (`ai-lint: ok`).
- **Promoted Living Docs**:
  - [Dual-Target Text Rendering Architecture & Pipeline](../../../design/text-rendering.md)
  - [Pintora Harness Design](../../../design/pintora-harness.md)
- **Known Non-Blocking Follow-Ups**:
  - SVG `sequence/artist.ts` still runs its own mutable `ir.messages` walk rather than consuming `SequenceSemanticModel` (tracked as optional future consolidation; cross-target parity is guarded by `checkSvgTextLabelParity`).
