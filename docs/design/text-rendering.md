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
- Config shape: `PintoraConfig.core.textRenderer: { charset: 'unicode' | 'ascii', maxWidth?: number }`, defaulting to `{ charset: 'unicode' }`.
- Unified 6-level resolution precedence (identical across Node, CLI, WinterCG, and Browser):
  1. Explicit call options (`opts.charset`, `opts.maxWidth`)
  2. In-diagram `@param` directives (e.g., `@param textCharset ascii`, `@param textMaxWidth 80`)
  3. Preprocessor init block `%%{init: ...}%%` (`diagramIR.overrideConfig?.core?.textRenderer`)
  4. Per-call config override (`opts.config?.core?.textRenderer`)
  5. Global config (`configApi.getConfig().core.textRenderer`)
  6. Built-in default (`{ charset: 'unicode' }`)

### 2.2 Single-Source Grapheme Cell Width
- `packages/pintora-core/src/util/text-grid-metric.ts` exports `splitGraphemes`, `graphemeCellWidth`, and `stringCellWidth`.
- Uses `Intl.Segmenter(undefined, { granularity: 'grapheme' })` (with code-point fallback): combining/control/ZWJ clusters = `0`, East Asian Wide/Fullwidth/Regional Indicator flags/Emoji presentation sequences = `2`, all other printable clusters = `1`.

### 2.3 `TextDiagramPlan` v2 & Wide-Character Safe `TextCanvas`
- Op vocabulary (`packages/pintora-core/src/types/graphics.ts`): `box` (`stroke`, `cornerStyle: 'sharp' | 'round' | 'sloped'`, `opaque`, `dividers`, `layer`), strictly orthogonal `line` (`startMarker`, `endMarker`, `stroke`, `layer`), `fill`, and `text`.
- Deterministic layer sort: `bg (0) -> edge (1) -> node (2) -> overlay (3)`, preserving emission order within each layer.
- Closed 12-value `TextEndpointMarker` vocabulary: `none`, `arrow`, `open-arrow`, `triangle`, `diamond`, `open-diamond`, `cross`, `circle`, `er-one`, `er-zero-one`, `er-many`, `er-zero-many`. Future diagram types must map onto this closed set instead of adding diagram-specific marker names to `@pintora/core`.
- `TextCanvas` (`packages/pintora-core/src/util/text-canvas.ts`) tracks `{ kind: 'single' | 'wide-head' | 'wide-tail' }` cell states, clears the paired half-cell whenever either half of a wide grapheme is overwritten, and preserves `'solid'` stroke over `'dashed'` when collinear line segments merge.

### 2.4 `maxWidth` Policy
- `TextGraphBackend` and `SequenceTextArtist` perform one compact-spacing retry when `plan.width > maxWidth`. No diagram ever crops columns; if intrinsic content still exceeds `maxWidth`, `parseAndDrawText` emits a single centralized `logger.warn(...)` diagnostic. `rankdir` is never flipped automatically.

---

## 3. Diagram Pipelines & Invariants

### 3.1 Graph Family: `GraphScene -> TextGraphBackend` (`class`, `er`, `component`, `dot`)
Implemented in `packages/pintora-diagrams/src/util/graph-scene/` as a strict 6-stage pure pipeline:

1. `measureGraphScene`: Measures `box`, `compartments` (aligned columns and divider rows), `group`, and `notes`, and pre-sizes boxes using total incident degree (`inDegree + outDegree`).
2. `solveEnvelopeDagre`: Reserves pre-Dagre Note envelopes, handles compound group ranking proxies and ancestor-descendant deferred edges, and runs Dagre.
3. `unpackEnvelopes`: Extracts concrete host `GridBox` and Note coordinates from solved envelopes, then expands parent groups bottom-up.
4. `routeSceneEdges`: Groups endpoints by actual resolved wall; if a wall's outer span is smaller than `2k + 1`, expands that wall symmetrically and re-encloses parent groups bottom-up (including attached child Notes), guaranteeing distinct non-corner ports with step `>= 2`; preserves dynamic 1/2-cell orthogonal endpoint stubs; detours multi-rank edges around intermediate obstacle boxes via Dagre interior waypoints or deterministic side-channel bypass; and places labels without overwriting markers or box walls.
5. `compactSceneGaps`: Pure empty-slice strip removal; marks all concrete nodes, Notes, group headers/footers, route vertices `p.y`, horizontal segments, and vertical terminal stub spans as occupied so box heights, bends, and stub lengths remain invariant.
6. `emitTextDiagramPlan`: Shifts coordinates to non-negative integers and emits ops in layers (`bg -> edge (all lines before all edge labels) -> node -> overlay`).

### 3.2 `sequence`: `SequenceSemanticModel` & Pure Grid Solver
- `packages/pintora-diagrams/src/sequence/semantic-model.ts`: `buildSequenceSemanticModel` pure state machine covering participants, participant boxes, `autonumber`, all 8 signal line types (`Record` exhaustive map), notes, dividers, nested `loop/alt/opt/par/rect` blocks (with empty-block/empty-section guards), and activation stacks.
- `packages/pintora-diagrams/src/sequence/text-artist.ts`: O(N²+M) longest-path horizontal column constraint solver, sequential vertical row cursor, and `maxWidth` compact retry.

### 3.3 `activity`, `mindmap`, `gantt`
- Dedicated zero-DOM planners (`activity` block tree with `sloped` decision frames, `mindmap` bidirectional tree, `gantt` timeline with dual-charset `fill` bars and milestones), all emitting pure `TextDiagramPlan` v2 ops.

### 3.4 Renderer, Standalone, CLI & Harness Integration
- `@pintora/renderer`: `AsciiRenderer` and `mountAsciiText(container, text)` mount `<pre>` elements; re-exports `@pintora/core`'s `renderTextDiagramPlan`.
- `@pintora/standalone`: `renderTo` resolves `options.renderer || core.defaultRenderer` and routes `'ascii'` directly through `renderToText` + `mountAsciiText`, bypassing `parseAndDraw`.
- `@pintora/cli`: Supports `text/plain` (`.txt`) and `--charset unicode|ascii` by calling `pintoraStandalone.renderToText` directly in-process without JSDOM or `node-canvas`.
- `@pintora/harness`: Provides a 3-tier validation loop — zero-DOM `check-text` (Plan v2 geometric invariants with pinpoint `(x, y)` + 7×5 `crop` diagnostics across 15 cases / 8 diagram types), `run-case --target both` (SVG + Text + boundary-aware `checkSvgTextLabelParity`), and serverless `side-by-side-pack` (`comparison.html`).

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
  1. Nested `activate` spans in `sequence/text-artist.ts` intentionally render on the lifeline column `C[idx]` rather than offsetting by `activation.level` (preserving single-column `|` without producing `||`).
  2. `extractExpectedDomainLabels` does not include `class` `namespace` titles in SVG-vs-Text parity checks because the SVG class artist does not currently render namespace group headers.
