# Dual-Target Text Rendering Architecture & Pipeline

Status: Living Design (Engineering Contract); implemented and verified across all 8 diagram types.

Date: 2026-12-06

Related: [ADR-0001](../adr/0001-dual-target-text-compilation.md) · [Authoring Guide](../guide/ascii-text-plan-authoring.md) · [Change Archive & Closure](../changes/archive/dual-target-text-architecture/design.md#delivery--closure)

---

## 1. Architecture Overview

Pintora's Graphic (SVG / Canvas) and Text (Unicode / 7-bit ASCII) targets share upstream `DiagramIR` and semantic/topology models while keeping downstream layout and rendering fully decoupled:

```text
DSL Text
   │  Parser (@pintora/diagrams/<type>/parser)
   ▼
DiagramIR / Shared Topology / SemanticModel
   ├────────────────────────────────────┬──────────────────────────────────┐
   ▼ (Graphic target)                   ▼ (Text target — 100% zero DOM)
GraphicArtist.draw()                 TextArtist.drawText()
 - Canvas/font pixel metrics          - @pintora/core stringCellWidth()
 - Emits GraphicsIR (Mark tree)       - Graph family: GraphScene -> TextGraphBackend
                                      - Sequence: SequenceSemanticModel -> grid solver
                                      - Activity/Mindmap/Gantt: domain block/tree/timeline
                                      - Emits TextDiagramPlan v2
   │                                    │
   ▼                                    ▼
SvgRenderer / CanvasRenderer         renderTextDiagramPlan(plan, { charset }) -> string
                                        ├─► renderToText() / @pintora/cli .txt
                                        └─► AsciiRenderer / mountAsciiText (<pre>)
```

- `GraphicsIR` no longer carries `rendererData`; SVG rendering pays zero text-planning cost, and text rendering has zero DOM / Canvas dependencies.
- All 8/8 diagrams (`sequence`, `er`, `component`, `activity`, `mindmap`, `gantt`, `dot`, `class`) register `textArtist: IDiagramTextArtist`.

---

## 2. `@pintora/core` Text Runtime Contract

### 2.1 Entry Points & 6-Level Config Precedence
- Entry points: `parseAndDrawText(text, opts?)` and `renderToText(text, opts?)` (`packages/pintora-core/src/index.ts`).
- Config shape: `PintoraConfig.core.textRenderer: { charset: 'unicode' | 'ascii', maxWidth?: number, colorMode?: 'none' | 'ansi16' | 'ansi256' | 'truecolor' }`, defaulting to `{ charset: 'unicode', colorMode: 'none' }`.
- Unified 6-level resolution precedence (identical across Node, CLI, WinterCG, and Browser):
  1. Explicit call options (`opts.charset`, `opts.maxWidth`, `opts.colorMode`)
  2. In-diagram `@param` directives (e.g., `@param textCharset ascii`, `@param textMaxWidth 80`, `@param textColor ansi16`)
  3. Preprocessor init block `%%{init: ...}%%` (`diagramIR.overrideConfig?.core?.textRenderer`)
  4. Per-call config override (`opts.config?.core?.textRenderer`)
  5. Global config (`configApi.getConfig().core.textRenderer`)
  6. Built-in default (`{ charset: 'unicode', colorMode: 'none' }`)

### 2.2 Single-Source Grapheme Cell Width & Soft Wrapping
- `packages/pintora-core/src/util/text-grid-metric.ts` exports `splitGraphemes`, `graphemeCellWidth`, `stringCellWidth`, and `wrapTextByCellWidth`.
- Uses `Intl.Segmenter(undefined, { granularity: 'grapheme' })` (with code-point fallback): combining/control/ZWJ clusters = `0`, East Asian Wide/Fullwidth/Regional Indicator flags/Emoji presentation sequences = `2`, all other printable clusters = `1`.

### 2.3 `TextDiagramPlan` v2 & Wide-Character Safe `TextCanvas`
- Op vocabulary (`packages/pintora-core/src/types/graphics.ts`): `box` (`stroke: 'solid' | 'dashed' | 'heavy' | 'double'`, `cornerStyle: 'sharp' | 'round' | 'sloped'`, `opaque`, `dividers`, `layer`, `role`), strictly orthogonal `line` (`startMarker`, `endMarker`, `stroke`, `layer`, `role`, `junctionGroup`), `fill`, and `text`.
- Deterministic layer sort: `bg (0) -> edge (1) -> node (2) -> overlay (3)`, preserving emission order within each layer.
- Closed 13-value `TextEndpointMarker` vocabulary: `none`, `arrow`, `open-arrow`, `triangle`, `diamond`, `open-diamond`, `cross`, `circle`, `er-one`, `er-zero-one`, `er-one-many`, `er-many`, `er-zero-many`, resolved via single-source `resolveTextMarkerSpec`.
- `TextCanvas` (`packages/pintora-core/src/util/text-canvas.ts`) tracks `{ kind: 'single' | 'wide-head' | 'wide-tail' }` cell states, clears paired half-cells on overwrite, merges strokes with precedence `'double' > 'heavy' > 'solid' > 'dashed'`, and supports opt-in ANSI SGR colorization (`colorMode: 'none' | 'ansi16' | 'ansi256' | 'truecolor'`).

### 2.4 `maxWidth` Policy
- `TextGraphBackend` and `SequenceTextArtist` perform one compact-spacing + `wrapTextByCellWidth` soft-wrap retry when `plan.width > maxWidth`. No diagram ever crops columns; if intrinsic content still exceeds `maxWidth`, `parseAndDrawText` emits a single centralized `logger.warn(...)` diagnostic. `rankdir` is never flipped automatically.

---

## 3. Diagram Pipelines & Invariants

### 3.1 Graph Family: `GraphScene -> TextGraphBackend` (`class`, `er`, `component`, `dot`)
Implemented in `packages/pintora-diagrams/src/util/graph-scene/` as a strict 6-stage pure pipeline:

1. `measureGraphScene`: Measures `box`, `compartments` (aligned columns and divider rows), `group`, and `notes`, and pre-sizes boxes using total incident degree (`inDegree + outDegree`).
2. `solveEnvelopeDagre`: Reserves pre-Dagre Note envelopes, handles compound group ranking proxies and ancestor-descendant deferred edges, and runs Dagre.
3. `unpackEnvelopes`: Extracts concrete host `GridBox` and Note coordinates from solved envelopes, then expands parent groups bottom-up.
4. `routeSceneEdges`: Groups endpoints by resolved wall (coalescing explicit `bundleGroup` endpoints such as ER `ISA` inheritances onto one shared port while keeping default edges on distinct non-corner ports `step >= 2`); assigns distinct parallel tracks via deterministic 1D interval coloring (with downstream shift and dogleg jogs to prevent unintended collinear overlaps); detours multi-rank edges around obstacles while avoiding occupied tracks; and re-encloses common ancestor `group` bounds around internal detours.
5. `compactSceneGaps`: Bidirectional empty-slice strip removal (`compactRows` + `compactColumns`); protects concrete nodes, Notes, group headers/footers, route vertices, orthogonal segments, terminal marker stubs, and label spans.
6. `emitTextDiagramPlan`: Shifts coordinates to non-negative integers and emits ops in layers (`bg -> edge (all lines before all edge labels) -> node -> overlay`).

### 3.2 `sequence`: `SequenceSemanticModel` & Pure Grid Solver
- `packages/pintora-diagrams/src/sequence/semantic-model.ts`: `buildSequenceSemanticModel` pure state machine covering participants, participant boxes, `autonumber`, all 8 signal line types (`Record` exhaustive map), notes, dividers, nested `loop/alt/opt/par/rect` blocks (with empty-block/empty-section guards), and activation stacks.
- `packages/pintora-diagrams/src/sequence/text-artist.ts`: O(N²+M) longest-path horizontal column constraint solver, sequential vertical row cursor, and `maxWidth` compact retry.

### 3.3 `activity`, `mindmap`, `gantt`
- Dedicated zero-DOM planners (`activity` block tree with `sloped` decision frames, `mindmap` bidirectional tree, `gantt` timeline with dual-charset `fill` bars and milestones), all emitting pure `TextDiagramPlan` v2 ops.

### 3.4 Renderer, Standalone, CLI & Harness Integration
- `@pintora/renderer`: `AsciiRenderer` and `mountAsciiText(container, text)` mount `<pre>` elements; re-exports `@pintora/core`'s `renderTextDiagramPlan`.
- `@pintora/standalone`: `renderTo` resolves `options.renderer || core.defaultRenderer` and routes `'ascii'` directly through `renderToText` + `mountAsciiText`, bypassing `parseAndDraw`.
- `@pintora/cli`: Supports `text/plain` (`.txt`), `--charset unicode|ascii`, and `--text-color none|ansi16|ansi256|truecolor` (honoring `NO_COLOR`) by calling `pintoraStandalone.renderToText` directly in-process without JSDOM or `node-canvas`.
- `@pintora/harness`: Provides a 3-tier validation loop — zero-DOM `check-text` (Plan v2 geometric invariants including `plan-unintended-collinear-merge` and `plan-excessive-empty-slice` across 18 cases / 8 diagram types), `run-case --target both` (SVG + Text + boundary-aware `checkSvgTextLabelParity`), and serverless `side-by-side-pack` (`comparison.html`).

---

## 4. Verification Entry Points

```bash
pnpm compile                                                      # All 11 workspace packages (exhaustive Record checks)
pnpm test                                                         # Root Jest suite (includes 8/8 @jest-environment node specs)
pnpm --filter @pintora/harness test                               # Harness unit & integration suite (28 suites)
node packages/pintora-harness/lib/cli.js check-text --suite all   # Fast zero-DOM Plan v2 invariant gate (15 cases, 8/8 diagrams)
pnpm ai:lint                                                      # .ai/, docs/, and AGENTS.md link integrity check
```

---

## 5. Known Boundaries & Non-Goals

- **Non-Goals**: Rewriting mature SVG `artist.ts` implementations; adding diagonal/curved Bresenham rasterization to `TextPlanRenderer`; automatically flipping `rankdir` or cropping columns when `maxWidth` is exceeded.
- **Known Non-Blocking Boundaries**:
  1. Nested `activate` spans in `sequence/text-artist.ts` render on the single lifeline column `C[idx]` using `'heavy'` (`┃`, depth 0) and `'double'` (`║`, depth ≥ 1) strokes rather than horizontal offset columns.
  2. `extractExpectedDomainLabels` does not include `class` `namespace` titles in SVG-vs-Text parity checks because the SVG class artist does not currently render namespace group headers.
