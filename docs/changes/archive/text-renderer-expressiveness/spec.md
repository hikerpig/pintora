# Text Renderer Expressiveness, Channel Routing & Diagnostics — Spec

Status: Archived (completed).
Date: 2026-12-06
Branch: `feat-renderer-ascii-v3`
Related: [Research & Landscape Survey](../../../research/diagram-layout-and-ascii-landscape.md) · [Text Rendering Living Design](../../../design/text-rendering.md) · [Pintora Harness Design](../../../design/pintora-harness.md)

---

## 1. Problem Statement

Benchmarking Pintora's zero-DOM Text (`unicode` / `ascii`) pipeline against **Mermaid v13** and **`beautiful-mermaid`** highlighted five concrete expressiveness and geometric gaps:

1. **False junctions on parallel / crossing routes (`packages/pintora-diagrams/src/util/graph-scene/routing.ts:606`)**:
   - `routeSceneEdges` computes `midY` / `midX` bends and `bypassX` / `bypassY` obstacle detours independently per edge.
   - When two unrelated edges (e.g., `A -> D` and `B -> C` across the same rank gap) land on the same horizontal row `midY`, `TextCanvas.putLine` (`packages/pintora-core/src/util/text-canvas.ts:164`) bitwise-ORs their masks into `┬` / `┴`, visually fabricating a non-existent topological connection between `A -> C` and `B -> D`.
   - Meanwhile, intentional shared trunks (such as `er` `ISA` generalizations or unlabeled `class` inheritance trees targeting the same superclass) cannot opt into clean shared-port bundling.
2. **Y-only gap compaction & unenclosed internal group detours (`packages/pintora-diagrams/src/util/graph-scene/compact.ts:23`)**:
   - `compactSceneGaps` only folds empty rows (`Y`), never empty columns (`X`). In `LR` / `RL` graphs, Dagre's `ranksep` and dummy-node spans leave wide runs of pass-through horizontal characters (`─────`).
   - When an edge between two nodes inside the same `group` detours sideways via `buildSideChannelDetour`, parent `group` bounds are not re-expanded to enclose the detour segment.
3. **Flat single-weight stroke vocabulary & undifferentiated `sequence` activations (`packages/pintora-core/src/types/graphics.ts:19`)**:
   - `TextDiagramStroke` only supports `'solid' | 'dashed'`. Diagrams cannot express bold/heavy (`┏━┓` / `━━▶` for `dot` `style=bold` or active lifelines) or double-line (`╔═╗` / `║` for `mindmap` root nodes or nested `sequence` activations) using standard 1-cell Unicode box-drawing characters.
   - `sequence/text-artist.ts` (`packages/pintora-diagrams/src/sequence/text-artist.ts:29`) currently suppresses `activate` spans onto the plain `│` lifeline (`docs/design/text-rendering.md` Known Boundary #1).
4. **Monochrome terminal output & non-wrapping long text**:
   - Terminal CLI and coding-agent consumers receive monochrome text where structural borders/lifelines have the same visual weight as labels and directional markers; there is no opt-in semantic ANSI/CSS coloring (`none | ansi16 | ansi256 | truecolor`).
   - Under `maxWidth`, `TextGraphBackend` and `SequenceTextArtist` reduce spacing once (`nodesep: 4 -> 2`) without wrapping multi-word or CJK prose in boxes, notes, or messages.
5. **Duplicated marker glyph tables & missing collinear-overlap rules in `@pintora/harness` (`packages/pintora-harness/src/inspection/rules/ascii-rules.ts:15`)**:
   - `ascii-rules.ts` maintains its own copy of endpoint marker glyphs (which has already drifted from `packages/pintora-core/src/util/text-plan-renderer.ts:32` on `er-one` / `er-zero-one` / `open-arrow`) and does not yet detect unintended collinear edge overlaps or uncompacted `LR` empty slices.

---

## 2. Goals & Non-Goals

### Goals
- **Eliminate false collinear junctions** in `TextGraphBackend` via deterministic 1D interval track separation (with dynamic downstream shift when channel tracks exceed available gap), while supporting explicit `bundleGroup` trunk sharing where semantically appropriate.
- **Generalize `compactSceneGaps` to both Y and X axes** and re-enclose parent `group` frames around internal obstacle detours.
- **Expand `TextDiagramPlan` v2 expressiveness** with single-cell `'heavy' | 'double'` strokes (cleanly degrading in 7-bit `ascii`), single-column `┃` / `║` `sequence` activation spans, `dot` `bold` strokes, `mindmap` root double-framing, and word/CJK-boundary soft wrapping under `maxWidth`.
- **Add backward-compatible semantic roles & opt-in ANSI / CSS colorization** (`colorMode: 'none' | 'ansi16' | 'ansi256' | 'truecolor'`, defaulting to `'none'`).
- **Harden `@pintora/harness`** by sharing `@pintora/core`'s single-source marker glyph resolver and adding `plan-unintended-collinear-merge` and `plan-excessive-empty-slice` checks.

### Non-Goals
- Refactoring legacy SVG `artist.ts` implementations or introducing `elkjs` / SVG `ManhattanRouter` (tracked as Stage 2–3 in [Diagram Layout & ASCII Landscape](../../../research/diagram-layout-and-ascii-landscape.md)).
- Changing default monochrome string output when `colorMode` is omitted or `'none'`.
- Splitting contiguous single-token ASCII identifiers (e.g., `AlphaService`) across lines during `maxWidth` soft wrapping.

---

## 3. Acceptance Criteria (`S-1` .. `S-8`)

- **S-1 (Collinear Track Separation & Group Bundling)**:
  - Given two interleaved edges across the same rank gap (`A -> D` and `B -> C` with `bundleGroup` unset), `routeSceneEdges` assigns distinct parallel tracks (`midY_1 !== midY_2` in `TB`/`BT`, `midX_1 !== midX_2` in `LR`/`RL`), expanding downstream coordinates if needed so zero unrelated edge segments overlap collinearly.
  - Edges sharing an explicit `(nodeId, wall, bundleGroup)` (such as `er` `ISA` inheritances targeting the same superclass) share one port and merge cleanly with `┬`/`┴`, while default `GraphSceneEdge`s continue to allocate distinct non-corner ports (`step >= 2`).
- **S-2 (Bidirectional Y + X Empty-Slice Compaction & Group Detour Bounds)**:
  - `compactSceneGaps` folds empty pass-through rows (`Y`) and empty pass-through columns (`X`) while preserving 100% of box dimensions, terminal marker stubs, route bends, and label widths.
  - Internal edges routed between two descendants of a `group` remain strictly enclosed within that `group`'s bounding box even after side-channel obstacle detours.
- **S-3 (`heavy` & `double` Strokes + Domain Mapping)**:
  - `TextDiagramStroke` supports `'solid' | 'dashed' | 'heavy' | 'double'` across `box` and `line` ops (`┏━┓` / `╔═╗` in `unicode`, clean 7-bit `+`/`=`/`|` fallback in `ascii`, merge precedence `'double' > 'heavy' > 'solid' > 'dashed'`).
  - `sequence` renders active lifeline spans using `'heavy'` (`┃`, depth 1) and `'double'` (`║`, depth $\ge 2$) on column `C[idx]` without widening single-column lifelines; `dot` maps `bold` node/edge styles to `'heavy'`; `mindmap` renders depth-0 root boxes with `'double'`.
- **S-4 (Word/CJK-Safe Soft Wrapping on `maxWidth` Retry)**:
  - `@pintora/core` exports `wrapTextByCellWidth(text, maxCols)` breaking at whitespace and CJK/punctuation boundaries without splitting single-token ASCII words.
  - When `opts.maxWidth` triggers compact retry in `TextGraphBackend` or `SequenceTextArtist`, multi-word / CJK `box` text, `notes`, and `sequence` messages soft-wrap to reduce diagram width without cropping text.
- **S-5 (Semantic Roles & Opt-in ANSI / HTML Colorization)**:
  - `TextDiagramOp` accepts optional `role?: TextSemanticRole`; `renderTextDiagramPlan(plan, { charset, colorMode })` and `renderToText` support `colorMode?: 'none' | 'ansi16' | 'ansi256' | 'truecolor'` (default `'none'`, configurable via options, `@param textColor`, config, and `@pintora/cli --text-color`, honoring `NO_COLOR`).
  - When `colorMode === 'none'` (default), output strings are byte-for-byte free of ANSI escape sequences.
- **S-6 (Single-Source Marker Resolver & New Harness Invariants)**:
  - `@pintora/core` exports `resolveTextMarkerGlyph(marker, dir, charset)` consumed by both `text-plan-renderer.ts` and `@pintora/harness` (`ascii-rules.ts`), eliminating marker-table drift.
  - `inspectPlanInvariants` checks `plan-unintended-collinear-merge` (`error`) and `plan-excessive-empty-slice` (`warning`), and `NON_ASCII_DIAGRAM_GLYPH_RE` covers all `'heavy'` and `'double'` Unicode box-drawing glyphs.
- **S-7 (Expanded Harness Cases & Zero-DOM Node Specs)**:
  - New regression cases in `harness/cases/` cover interleaved crossing tracks, `LR` X-axis compaction, `dot` bold strokes, and `sequence` nested activations; `pintora-harness check-text --suite all` exits `0` across both `unicode` and `ascii`.
- **S-8 (Green Workspace Gate)**:
  - `pnpm compile`, `pnpm test`, `pnpm --filter @pintora/harness test`, and `pnpm ai:lint` all pass.
