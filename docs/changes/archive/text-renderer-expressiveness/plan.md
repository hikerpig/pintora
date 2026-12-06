# Text Renderer Expressiveness, Channel Routing & Diagnostics — Plan

Status: Archived (completed).
Date: 2026-12-06
Related: [`spec.md`](spec.md) · [`design.md`](design.md) · [Landscape Survey](../../../research/diagram-layout-and-ascii-landscape.md)

---

## Phase 1: `@pintora/core` Strokes, Wrapping, Marker Export & Optional ANSI Roles (`S-3`, `S-4`, `S-5`, `S-6`)

1. **Types & Config (`packages/pintora-core/src/`)**:
   - Extend `TextDiagramStroke` (`'heavy' | 'double'`), add `TextSemanticRole`, `TextColorMode`, `junctionGroup?: string`, and `role?: TextSemanticRole` in `packages/pintora-core/src/types/graphics.ts`.
   - Resolve `colorMode` in `packages/pintora-core/src/index.ts` (`opts.colorMode` &gt; `@param textColor` &gt; config > `'none'`).
2. **`TextCanvas`, `TextPlanRenderer` & `wrapTextByCellWidth`**:
   - Implement `'heavy'` / `'double'` Unicode & 7-bit ASCII glyphs, stroke merge precedence (`double > heavy > solid > dashed`), and optional ANSI SGR `toString({ colorMode })` in `packages/pintora-core/src/util/text-canvas.ts`.
   - Export `resolveTextMarkerSpec` and pass `role` / `colorMode` in `packages/pintora-core/src/util/text-plan-renderer.ts`.
   - Implement and export `wrapTextByCellWidth` in `packages/pintora-core/src/util/text-grid-metric.ts`.
   - Add `--text-color` option (respecting `NO_COLOR`) to `@pintora/cli` (`packages/pintora-cli/src/`).
3. **Unit Tests**:
   - Add zero-DOM `@jest-environment node` unit tests in `packages/pintora-core/src/__tests__/` covering `'heavy'`/`'double'` boxes & lines in both charsets, stroke precedence, `wrapTextByCellWidth` (preserving atomic ASCII identifiers while wrapping multi-word & CJK strings), and `colorMode: 'none' | 'ansi16' | 'truecolor'`.

**Phase 1 Verification**:

```bash
pnpm compile
pnpm --filter @pintora/core test
pnpm --filter @pintora/cli test
```

---

## Phase 2: `TextGraphBackend` Track Separation, Bundling & X+Y Compaction (`S-1`, `S-2`, `S-4`)

1. **Types & Measurement (`packages/pintora-diagrams/src/util/graph-scene/`)**:
   - Extend `GraphSceneBoxNode.stroke` and `GraphSceneEdge.stroke` to accept `'heavy' | 'double'`, and add `bundleGroup?: string` on `GraphSceneEdge`.
2. **Track Separation, Bundling & Detour Enclosure (`routing.ts` & `render-plan.ts`)**:
   - Support shared port slots for matching `(nodeId, wall, bundleGroup)` endpoints while keeping default edges on distinct non-corner ports (`step >= 2`).
   - Add deterministic greedy interval coloring for middle Z-bend segments and side-channel detours, expanding downstream node/note coordinates when parallel tracks exceed channel gap.
   - Re-enclose common ancestor `group` bounds around internal detour segments.
   - Emit `junctionGroup: edge.bundleGroup ?? edge.id` and semantic `role` tags in `emitTextDiagramPlan`.
3. **Bidirectional Compaction & `maxWidth` Soft Wrap (`compact.ts` & `index.ts`)**:
   - Add `compactColumns` (protecting boxes, group headers, notes, route vertices, vertical lines, horizontal marker stubs, and label spans) alongside `compactRows` in `compact.ts`.
   - Apply `wrapTextByCellWidth` on `box.lines` and `note.lines` during the `maxWidth` compact retry in `graph-scene/index.ts`.
4. **Unit Tests**:
   - Add `@jest-environment node` tests in `packages/pintora-diagrams/src/util/graph-scene/__tests__/graph-scene.spec.ts` verifying:
     - Interleaved `A -> D` + `B -> C` routes produce zero collinear overlap (`┬`/`┴` free).
     - Explicit `bundleGroup` merges shared-target `ISA` edges cleanly.
     - `LR` graphs fold excessive horizontal pass-through columns without shrinking boxes or 2-cell horizontal ER markers.
     - Internal detours stay enclosed inside parent `group` borders.

**Phase 2 Verification**:

```bash
pnpm compile
pnpm --filter @pintora/diagrams test
```

---

## Phase 3: Diagram Expressiveness Upgrades (`sequence`, `dot`, `mindmap`, `er`) (`S-1`, `S-3`, `S-4`)

1. **`sequence` (`packages/pintora-diagrams/src/sequence/text-artist.ts`)**:
   - Emit `'heavy'` (depth 0) and `'double'` (depth $\ge 1$) vertical line spans for `model.activations` on lifeline columns, semantic roles (`title`, `border`, `muted` lifelines, `marker`), and `wrapTextByCellWidth` on messages/notes during `maxWidth` retry.
2. **`dot`, `mindmap`, `er`**:
   - Map `bold` node/edge styles to `'heavy'` in `packages/pintora-diagrams/src/dot/text-artist.ts`.
   - Use `'double'` stroke on root depth-0 boxes in `packages/pintora-diagrams/src/mindmap/text-artist.ts`.
   - Set `bundleGroup: 'er-isa:' + inh.sup` on inheritance edges in `packages/pintora-diagrams/src/er/text-artist.ts`.
3. **Unit Tests**:
   - Update/add `@jest-environment node` assertions in `sequence-text-artist.spec.ts`, `dot-text-artist.spec.ts`, `mindmap-text-artist.spec.ts`, and `er-text-artist.spec.ts`.

**Phase 3 Verification**:

```bash
pnpm compile
pnpm test
```

---

## Phase 4: `@pintora/harness` Invariants, Case Suite & Docs Promotion (`S-6`, `S-7`, `S-8`)

1. **Harness Rules (`packages/pintora-harness/src/inspection/`)**:
   - Replace local marker tables in `rules/ascii-rules.ts` with `resolveTextMarkerSpec` from `@pintora/core` (checking both `inner` and `outer` glyphs), update corner checks and `NON_ASCII_DIAGRAM_GLYPH_RE` for `'heavy'` / `'double'` strokes, and add `plan-unintended-collinear-merge` + `plan-excessive-empty-slice`.
2. **Harness Registry Cases (`harness/cases/`)**:
   - Add regression `.pintora` cases covering crossing track separation, `LR` compaction + `dot` bold strokes, and `sequence` nested activations; verify `check-text --suite all` exits `0`.
3. **Promotion & Closure (`change-delivery` Step 3)**:
   - Promote settled contracts into `docs/design/text-rendering.md`, `docs/design/pintora-harness.md`, and `docs/guide/ascii-text-plan-authoring.md`, record `## Delivery & Closure`, archive `docs/changes/text-renderer-expressiveness/`, and run final gates.

**Phase 4 Verification**:

```bash
pnpm compile
pnpm test
pnpm --filter @pintora/harness test
node packages/pintora-harness/lib/cli.js check-text --suite all
pnpm ai:lint
```

---

## Delivery & Closure

- **Promoted Living Docs**:
  - [Dual-Target Text Rendering Architecture & Pipeline](../../../design/text-rendering.md)
  - [ASCII / Plain-Text Plan Authoring (`TextDiagramPlan` v2)](../../../guide/ascii-text-plan-authoring.md)
- **Verification Evidence**:
  - `pnpm compile`: 11/11 workspace packages compiled cleanly.
  - `pnpm test`: 53/53 suites, 355/355 tests, 26/26 snapshots passed.
  - `pnpm --filter @pintora/harness test`: 28/28 suites, 147/147 tests passed.
  - `node packages/pintora-harness/lib/cli.js check-text --suite all`: 18/18 cases `ok` (0 findings across `unicode` and `ascii`).
  - `pnpm ai:lint`: `ai-lint: ok`.
- **Known Non-Blocking Follow-ups**:
  - `mindmap` text planner currently renders horizontally (`LR`) regardless of `layoutDirection: 'TB'`.
  - Optional HTML/CSS colorized `[[ORCA_RICH_MD:0a82bc80a3d623ffcfd43ba06e2899b1:inline-html:%3Cpre%3E]]` mode in `AsciiRenderer` remains future work (ANSI terminal coloring via `colorMode` is complete).