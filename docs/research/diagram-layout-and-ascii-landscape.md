# Diagram Graph Abstraction, ASCII Rendering & Manhattan Layout Survey

Status: Architectural Research & Roadmap Reference (non-normative; active contracts remain in `docs/design/`).

Date: 2026-12-06

Related: [Dual-Target Text Rendering](../design/text-rendering.md) · [ADR-0001](../adr/0001-dual-target-text-compilation.md) · [Pintora Harness Design](../design/pintora-harness.md) · [Text Expressiveness Spec](../changes/archive/text-renderer-expressiveness/spec.md)

---

## 1. Executive Summary

1. **ASCII / Text Pipeline Position**: Pintora's decoupled `TextArtist -> TextDiagramPlan v2 -> TextCanvas` architecture outperforms both **Mermaid v13** (`v13-beta`) and **`beautiful-mermaid`** (`v1.x`) on discrete integer-grid geometry invariants, multi-paradigm domain modeling (`GraphScene`, `SequenceSemanticModel`, compositional `activity` block trees), CJK wide-grapheme safety, and automated SVG-vs-Text parity verification (`@pintora/harness`).
2. **Current Text Gaps**: Pintora's text output still lacks parallel edge track separation (causing unrelated collinear edges to merge into false `┬`/`┴` junctions), X-axis empty-slice compaction for `LR`/`RL` graphs, terminal semantic coloring (ANSI 16/256/Truecolor), `heavy`/`double` line weights, and grapheme-aware soft text wrapping.
3. **Overall Graph Abstraction & Manhattan Layout Direction**:
   - Pintora's Graphic (SVG) side remains asymmetric against the Text side: legacy SVG `artist.ts` implementations mutate `Mark` trees via `DagreWrapper` `onLayout` callbacks, split labeled edges manually via dummy nodes, and rely on Canvas text metrics plus `@antv/g-svg`.
   - `@pintora/dagre`'s built-in `splines: 'ortho'` is a post-hoc endpoint-bending pass over polyline layout and cannot deliver true Manhattan routing (port distribution, obstacle avoidance, and parallel channel nudging).
   - **Recommended Two-Tier Layout Strategy**:
     - **Built-in Default (MIT, synchronous, < 15 KB)**: Keep Dagre for node ranking and generalize `TextGraphBackend`'s port/stub router into a unit-agnostic **Hanan-grid + Interval Track Nudging `ManhattanRouter`** shared by SVG and Text.
     - **Optional High-End Plugin (`@pintora/layout-elk`)**: Expose a pure-data `GraphLayoutSolver` interface and wrap **`elkjs`** (`layered` + `ORTHOGONAL` via synchronous `FakeWorker` dispatch) as an opt-in package for complex compound hierarchies and fixed-port diagrams.

---

## 2. Three-Way Comparison: Pintora vs. Mermaid v13 vs. `beautiful-mermaid`

### 2.1 Architecture Matrix

| Dimension | Pintora (Current) | Mermaid v13 (`v13-beta` Rewrite) | `beautiful-mermaid` (v1.x) |
| :--- | :--- | :--- | :--- |
| **Pipeline Split** | Splits after `DiagramIR`: Graphic target runs `GraphicArtist -> GraphicsIR`; Text target runs zero-DOM `TextArtist -> TextDiagramPlan` | Unified up to layout: `preprocess -> parse -> layout(LayoutData) -> render(svg \| ascii)` | Splits after AST: SVG runs `elkjs`; ASCII runs a separate grid + A* engine (`src/ascii/`) |
| **Graph Abstraction** | **Asymmetric**: Text graph family shares declarative `GraphScene`; SVG graph family uses imperative `LayoutGraph` + `onLayout` closures | Uniform `LayoutData { nodes, edges, config }` pure geometry contract with pluggable layout engines | `flowchart`/`state` share `MermaidGraph -> PositionedGraph`; `class`/`er`/`sequence` maintain separate pipelines |
| **Text / ASCII Solver** | **Multi-paradigm**: 6-stage `TextGraphBackend` (`class`/`er`/`component`/`dot`), $O(N^2+M)$ column constraint solver (`sequence`), block/tree/timeline planners (`activity`/`mindmap`/`gantt`) | Reuses continuous layout stage with a **character-cell unit profile & measurer**, followed by diagram `.ascii()` emitters and `core/src/ascii` | Adapted from `mermaid-ascii`: 2D character grid + **A\* pathfinder** + fan-in/fan-out edge bundling |
| **SVG Runtime Dependencies** | Canvas 2D `measureText` (`packages/pintora-core/src/util/text-metric.ts:19`) + `@antv/g-svg` (`svgdom` + `fontkit` on WinterCG) | **100% zero-DOM**, zero third-party runtime dependencies, font-metric lookup + direct SVG string output | **100% zero-DOM**, synchronous `elkjs` (`FakeWorker` bypass) + CSS `color-mix()` SVG string output |
| **Text Styling & Charsets** | `unicode` and 7-bit `ascii`; `Intl.Segmenter` + CJK `wide-head`/`wide-tail` pair clearing; monochrome output | `ascii` / Unicode box-drawing; monochrome output | `unicode` / `ascii` + per-cell **semantic role tracking** (`none`, `ansi16`, `ansi256`, `truecolor`) |
| **Code Splitting** | `@pintora/diagrams` eagerly registers all 8 parsers, SVG artists, and text artists | `mermaid/slim` per-diagram dynamic loader + lazy-loaded `core/src/ascii` | Single synchronous bundle (~1.4 MB minified due to bundled `elkjs`) |

### 2.2 Where Pintora Leads

1. **Discrete Grid Invariants vs. Continuous Unit Scaling**:
   Running a continuous layout solver with character-cell numbers (Mermaid v13's unit-profile approach) still suffers from half-cell rounding, narrow-wall port collisions, 2-cell UML/ER marker stub collisions (`○╟`, `─▷`), and excessive rank gaps. Pintora's `TextGraphBackend` (`packages/pintora-diagrams/src/util/graph-scene/index.ts:16`) enforces pre-layout `NoteEnvelope`s, dynamic `2k + 1` symmetric wall expansion (`packages/pintora-diagrams/src/util/graph-scene/routing.ts:535`), 1–2 cell orthogonal endpoint stubs, and empty-slice compaction.
2. **Multi-Paradigm Fidelity & Compact Declarative Lowering**:
   Structured PlantUML-style control flow in `activity` (`while`/`repeat`/`switch`/`fork`) stays a clean block tree (`packages/pintora-diagrams/src/activity/text-artist.ts:29`) rather than being flattened into spaghetti DAG back-edges. Meanwhile, `class`, `er`, `component`, and `dot` share one `TextGraphBackend` (~80–200 LOC per diagram) rather than maintaining separate per-diagram ASCII routers or sequential A* searches whose paths depend on edge ordering.
3. **Inspectable Intermediate Plan (`TextDiagramPlan` v2) & CJK Safety**:
   Because diagrams emit typed geometric ops (`box`, `line`, `fill`, `text`) rather than raw glyphs, `@pintora/harness` validates structural invariants before rasterization and checks model-driven label parity across SVG, Unicode, and 7-bit ASCII (`packages/pintora-harness/src/inspection/label-parity.ts:1`). `TextCanvas` (`packages/pintora-core/src/util/text-canvas.ts:93`) prevents East Asian Wide / Emoji half-cell corruption.

### 2.3 Where Pintora Trails

1. **Text Topological Ambiguity & Visual Hierarchy**:
   - **False junctions on parallel edges**: `routeSceneEdges` (`packages/pintora-diagrams/src/util/graph-scene/routing.ts:606`) computes `midY` / `bypassX` per edge without tracking already-occupied parallel tracks. Two unrelated edges sharing a row or column merge via `TextCanvas.putLine` bitmasks into `┬`/`┴`, looking identical to an intentional branch.
   - **Perpendicular crossing ambiguity**: Orthogonal non-connecting edge crossings unconditionally render as `┼`, indistinguishable from 4-way joins; intentional fan-out/fan-in edge bundling (supported in `beautiful-mermaid`) is not yet modeled.
   - **Y-only compaction & unenclosed detours**: `compactSceneGaps` (`packages/pintora-diagrams/src/util/graph-scene/compact.ts:23`) folds empty rows (`Y`) but never folds empty columns (`X`), leaving `LR`/`RL` layouts overly wide; `buildSideChannelDetour` does not re-expand parent `group` boxes if a detour swings outside a group border.
   - **Missing terminal color hierarchy, heavy/double strokes, and soft text wrapping**: Output lacks optional ANSI semantic coloring (`border` dimmed vs. `marker`/`title` accented), `heavy`/`double` box/line strokes (which would also solve nested `sequence` `activate` bars cleanly on a single column), and automatic cell-width wrapping under `maxWidth`.
2. **Asymmetric Upstream Graph Architecture & Non-Zero-DOM SVG**:
   - SVG artists (`packages/pintora-diagrams/src/class/artist.ts:39`, `packages/pintora-diagrams/src/er/artist.ts:40`, `packages/pintora-diagrams/src/component/artist.ts:77`, `packages/pintora-diagrams/src/dot/artist.ts:56`) duplicate layout glue (`onLayout` callbacks, `SkippedEdgeData`, manual post-layout Note placement, module-level `let conf`), and exhibit feature drift (e.g., `class` `namespace` renders dashed group boxes in Text but `compound: false` in SVG `packages/pintora-diagrams/src/class/layout/graph-builder.ts:78`).
   - SVG rendering still requires Canvas `measureText` or `fontkit` + `svgdom` (`packages/pintora-target-wintercg/package.json:28`), whereas both Mermaid v13 and `beautiful-mermaid` emit pure SVG strings with zero DOM dependencies.

---

## 3. Layout Alternatives Beyond Dagre & Manhattan Routing Survey

### 3.1 Root-Cause Diagnosis of `@pintora/dagre` `edgeType: 'ortho'`

Inspecting `@pintora/dagre`'s `assignNodeIntersects` pass alongside Pintora's SVG artists reveals four structural reasons why `splines: 'ortho'` does not produce true Manhattan layouts:

1. **Post-hoc endpoint bending over diagonal dummy chains**: Dagre computes standard polyline ranks first; `assignNodeIntersects` only bends the first and last segments when `labelPoint` lies inside `[leftOne.x, rightOne.x]`. Multi-rank edges (`>= 3` ranks) keep diagonal interior segments, and offset or detour edges fall back to diagonal lines.
2. **Center-ray `intersectRect` instead of discrete ports**: Multiple edges entering the same box wall converge toward the node center, stacking on identical coordinates or crowding corners without perpendicular exit stubs.
3. **Zero parallel channel nudging**: Multiple horizontal segments in the same inter-rank gap receive identical `y` coordinates and overlap into a single line.
4. **Manual dummy-edge splitting in Artists**: `buildClassLayoutGraph` (`packages/pintora-diagrams/src/class/layout/graph-builder.ts:97`) and `er/artist.ts` split one semantic relation into `source -> dummy -> target`, causing staircase double-bends around `1x1` dummy nodes instead of routing a single orthogonal path.

### 3.2 Candidate Layout Engines & Orthogonal Routers

| Library | Scope | License | Bundle (min+gzip) | Sync Execution | Compound Groups | Ports & Orthogonal Nudging | Edge Labels | Fit for Pintora |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **`elkjs`** (`layered` + `ORTHOGONAL`) | Full layered + orthogonal engine | EPL-2.0 | ~130–145 KB | Yes (via immediate `FakeWorker` dispatch) | **Best-in-class** (`INCLUDE_CHILDREN` cross-hierarchy edges) | **Best-in-class** (explicit NSEW ports, track nudging, hyperedge bundling) | Native `HEAD` / `CENTER` / `TAIL` | **Top choice for optional `@pintora/layout-elk` plugin**; too heavy and EPL-licensed for core default |
| **`@msagl/core`** (`microsoft/msagljs`) | Full Sugiyama + standalone `RectilinearEdgeRouter` | **MIT** | ~45–70 KB | **Native sync** | Supported (`Subgraph`) | **Strong** (visibility-graph rectilinear routing + parallel nudging) | Center label native; head/tail custom | **Best MIT-only full engine alternative**; smaller ecosystem and sparser port docs than ELK |
| **`libavoid-js`** (WASM `libavoid`) | **Connector router only** (needs Dagre for nodes) | LGPL-2.1 | ~200+ KB (`.wasm`) | **Async WASM init**, sync routing | Treated as obstacle boxes | **Best-in-class** standalone obstacle + nudging router | Manual | Poor default fit: async WASM init breaks sync `parseAndDraw`, `.wasm` asset friction, LGPL-2.1 |
| **`webcola` (`GridRouter`)** | Constraint layout + orthogonal `GridRouter` | **MIT** | ~40 KB | Native sync | Weak | Moderate (grid routing + parallel nudging, weak port-side control) | Manual | Force/constraint node placement is less suited to UML/ER than Sugiyama |
| **`d3-dag` / `@antv/layout`** | Pure TS DAG rankers | ISC / MIT | ~15–35 KB | Native sync | None in `d3-dag` | **Weak** (no true port + channel-nudging Manhattan router) | Basic | Does not solve orthogonal port/channel routing |
| **Graphviz WASM** (`@viz-js/viz`) | Full `dot` WASM (`splines=ortho`) | EPL-1.0 | ~500+ KB | Async WASM init | Supported (`cluster`) | Moderate (`headport`/`tailport` ignored in `ortho`) | **Poor** (`ortho` edge label limitation) | Heavy async WASM + broken `ortho` edge labels |

### 3.3 Recommended Two-Tier Layout Architecture

1. **Tier 1 — Built-in Core Default (`Dagre + Shared ManhattanRouter`, MIT, < 15 KB, 100% Sync)**:
   - Keep `@pintora/dagre` for fast Sugiyama layer & order assignment, and evolve `packages/pintora-diagrams/src/util/graph-scene/routing.ts` into a unit-parameterized **`ManhattanRouter`** serving both continuous pixels (SVG) and integer cells (Text):
     - **Wall & Port Allocation**: Assign NSEW ports sorted by opposite-endpoint coordinates with guaranteed perpendicular stubs.
     - **Hanan-Grid Obstacle Routing**: Route multi-rank detours on the sparse orthogonal visibility grid induced by obstacle bounding boxes and port lines (minimum-bend A*).
     - **1D Interval Track Nudging**: Color overlapping horizontal/vertical intervals in each inter-rank channel (`dsatur` / sweep-line interval coloring) so unrelated parallel segments receive distinct tracks, expanding inter-rank gap dynamically when $K \times \text{trackGap}$ exceeds `ranksep`.
2. **Tier 2 — Opt-in Heavyweight Plugin (`@pintora/layout-elk`)**:
   - Define a pure-data `GraphLayoutSolver` contract and provide `@pintora/layout-elk` wrapping `elkjs` (`elk.algorithm: 'layered'`, `elk.edgeRouting: 'ORTHOGONAL'`) with synchronous `FakeWorker` dispatch (preserving `parseAndDraw`) plus optional `parseAndDrawAsync` for real Web Worker execution on large diagrams.

### 3.4 Seven Adjustments Required Across Pintora for Full SVG Manhattan Layout

1. **Stop splitting semantic edges into two dummy half-edges** in `class/layout/graph-builder.ts`, `er/artist.ts`, and `graph-scene/layout.ts`; pass single edges with `centerLabel` / `startLabel` / `endLabel` dimensions.
2. **Introduce explicit `LayoutPort`s (`N | S | E | W | AUTO`, optional row/offset)** on nodes, unlocking clean multi-edge distribution as well as future ER attribute-row ports and `activity` diamond branch ports.
3. **Replace `DagreWrapper` `onLayout` mutation callbacks** (`packages/pintora-diagrams/src/util/dagre-wrapper.ts:11`) with a pure 3-step Artist flow: `measure -> LayoutSolver.solve(LayoutInput): LayoutOutput -> emit Marks / TextDiagramPlan`.
4. **Promote attached `Note`s and cross-hierarchy group edges into `LayoutInput`** (reusing `NoteEnvelope` / obstacle boxes on the SVG side and retiring `SkippedEdgeData` in `component/artist.ts`).
5. **Add rounded orthogonal SVG path generation & port-normal arrowheads**:
   - Add `getPointsOrthoPath(points, cornerRadius = 4)` in `packages/pintora-diagrams/src/util/line-util.ts` using quadratic Bezier (`Q`) corner fillets.
   - Derive arrowhead angle from the target port's outward normal rather than `points.slice(-2)`, and anchor endpoint multiplicity labels relative to port stubs instead of hardcoded `points[2]`.
6. **Dynamic inter-rank channel expansion**: Shift downstream ranks when assigned parallel orthogonal tracks exceed initial `ranksep`.
7. **Layout engine registry & subpath lazy loading**: Add `layoutRegistry` (`'dagre'` built-in, `'elk'` pluggable) and subpath exports on `@pintora/diagrams` so SVG-only or Text-only callers avoid unused runtime weight.

---

## 4. Phased Roadmap

| Stage | Initiative | Scope & Deliverables | Status |
| :--- | :--- | :--- | :--- |
| **Stage 1** | **ASCII / Text Renderer Expressiveness & Routing** | Parallel track separation & explicit fan-out/fan-in bundling, crossing bridge/disambiguation, X+Y bidirectional gap compaction, `heavy`/`double` strokes + nested `sequence` activation bars, grapheme soft-wrapping, optional ANSI/CSS semantic roles, and `@pintora/harness` topology invariants | **Completed (2026-12-07)** — see [`docs/changes/archive/text-renderer-expressiveness/plan.md`](../changes/archive/text-renderer-expressiveness/plan.md) |
| **Stage 2** | **Pure-Data Graph Layout Contract & SVG `ManhattanRouter`** | Pure `GraphLayoutInput -> GraphLayoutOutput` + `layoutSolverRegistry`, continuous Hanan-grid + 1D track-nudging `ManhattanRouter`, rounded `getPointsOrthoPath` fillets, 4/4 graph SVG migration (`er`, `class` + `namespace` parity, `component`, `dot`), and `@pintora/harness` SVG ortho rules | **Completed (2026-12-14)** — see [`docs/design/graph-layout-and-manhattan-routing.md`](../design/graph-layout-and-manhattan-routing.md) · [`docs/changes/archive/svg-manhattan-layout/plan.md`](../changes/archive/svg-manhattan-layout/plan.md) |
| **Stage 3** | **Pluggable `@pintora/layout-elk` & Subpath Splits** | Optional `elkjs` package (`@pintora/layout-elk`) and lazy per-diagram / per-target subpath exports (zero-DOM JS font heuristics intentionally skipped due to proportional font shaping/kerning fidelity trade-offs) | Planned |
