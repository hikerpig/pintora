# Dual-Target Text Architecture & Shared GraphScene Design

Date: 2026-12-05
Status: Archived (2026-12-06) — Superseded by living design [docs/design/text-rendering.md](../../../design/text-rendering.md)
Related ADR: [ADR-0001](../../../adr/0001-dual-target-text-compilation.md)
Glossary: [`docs/glossary.md`](../../../glossary.md)
Companion Sub-Specs:
- [`TextGraphBackend` Detailed Pipeline & Geometric Invariants](text-graph-backend-pipeline-design.md)
- [`SequenceSemanticModel` & Pure Grid Layout Design](sequence-semantic-and-grid-layout-design.md)

## 1. Goal

Redesign Pintora's character-grid (`Text` / `'ascii'`) architecture for comprehensibility, maintainability, and runtime performance:

1. **Decouple Graphic and Text execution paths**: Eliminate the dual-execution tax where SVG renders compute unused `TextDiagramPlan`s and text renders require JSDOM + Canvas font measurement + full SVG `Mark` construction.
2. **Share topology across targets & unify text graph solving across diagrams**: Share pure `DiagramIR -> Topology` / `SemanticModel` upstream across Graphic and Text targets; unify node-edge text rendering (`class`, `er`, `component`, `dot`) through a cross-diagram text-degradation model `GraphScene -> TextGraphBackend`, while keeping non-graph text planners (`sequence`, `gantt`, `activity` block-tree, `mindmap`) DOM-free.
3. **Upgrade `TextDiagramPlan` to v2**: Support explicit layers, opaque box clearing, box dividers, sloped decision frames, directional semantic endpoint markers, CJK half-cell overwrite safety, and `charset: 'unicode' | 'ascii'`.
4. **Complete 8/8 diagram coverage**: Migrate all 7 existing text-capable diagrams and implement `dotDiagram` on top of `GraphScene -> TextGraphBackend`, plus wire zero-DOM `.txt` output into `@pintora/cli` and label-parity checks into `@pintora/harness`.

### Non-Goals

- Rewriting mature SVG `artist.ts` implementations (`class`, `er`, `component`, `dot`) onto a new graphic backend in this initiative (preserve 100% existing SVG visual behavior and snapshots).
- Sharing pixel coordinates between `GraphicsIR` and `TextDiagramPlan` (including retiring `sequence`'s pixel-dividing `snapshot-plan.ts`).
- Adding curved/diagonal Bresenham line rasterization to `TextPlanRenderer`.
- Automatically flipping `rankdir` or cropping columns when `maxWidth` is exceeded (only one compact-spacing retry + `logger.warn` diagnostic).

---

## 2. End-to-End Architecture

```text
DSL Text
   │
   ▼  Parser (@pintora/diagrams/<type>/parser)
DiagramIR
   │
   ▼  Shared Topology / SemanticModel (100% shared, zero pixel / zero cell assumptions)
Topology (Graph family)  |  SemanticModel (Sequence / Gantt / Mindmap / Activity AST)
   │
   ├───────────────────────────────────┬───────────────────────────────────┐
   ▼ (Graphic target)                  ▼ (Text target — 100% zero DOM)
GraphicArtist.draw()                TextArtist.drawText()
 - Canvas/font pixel metrics         - @pintora/core grapheme stringCellWidth()
 - Continuous layout (Dagre/D3)      - Graph family: GraphScene -> TextGraphBackend
 - Emits GraphicsIR (Mark tree)      - Other families: domain grid / block planner
                                     - Emits TextDiagramPlan v2
   │                                   │
   ▼                                   ▼
SvgRenderer / CanvasRenderer        renderTextDiagramPlan(plan, { charset }) -> string
                                       │
                                       ├─► Direct return: renderToText() / @pintora/cli .txt
                                       └─► Browser mount: AsciiRenderer (<pre>)
```

---

## 3. Core Package Contracts (`@pintora/core`)

### 3.1 Configuration & Registry Types (`packages/pintora-core/src/config.ts`, `type.ts`)

```ts
export type TextCharset = 'unicode' | 'ascii'

export interface TextRendererConfig {
  charset: TextCharset
  maxWidth?: number
}

export interface PintoraConfig {
  core: {
    defaultRenderer: string
    defaultFontFamily: string
    useMaxWidth: boolean
    textRenderer: TextRendererConfig // default: { charset: 'unicode' }
  }
  themeConfig: {
    theme: string
    darkTheme?: string
    themeVariables: ITheme
  }
}

export type TextArtistOptions = {
  charset?: TextCharset
  maxWidth?: number
}

export interface IDiagramTextArtist<D, Config = unknown> {
  drawText(diagramIR: D, config?: Config, opts?: TextArtistOptions): TextDiagramPlan
}

export interface IDiagram<D = unknown, Config = unknown> {
  pattern: RegExp
  parser: IDiagramParser<D>
  artist: IDiagramArtist<D, Config>
  textArtist?: IDiagramTextArtist<D, Config>
  eventRecognizer?: IDiagramEventRecognizer<D>
  configKey?: string
  clear(): void
}
```

- **Remove `GraphicsIR.rendererData` completely** from `packages/pintora-core/src/types/graphics.ts`.
- Remove all `delete ir.rendererData` workarounds in diagram artist tests and clean `rendererData` out of any affected test snapshots.
- `DIAGRAMS` in `@pintora/diagrams` registers both `artist` and `textArtist` for all 8 diagrams (`sequence`, `er`, `component`, `activity`, `mindmap`, `gantt`, `dot`, `class`) out of the box.

### 3.2 Zero-DOM Public Entry Points (`packages/pintora-core/src/index.ts`)

```ts
export type DrawTextOptions = {
  onError?(error: Error): void
  config?: DeepPartial<PintoraConfig>
} & TextArtistOptions

export function parseAndDrawText(
  text: string,
  opts?: DrawTextOptions,
): { diagramIR: unknown; plan: TextDiagramPlan } | undefined

export function renderToText(text: string, opts?: DrawTextOptions): string
```

- `parseAndDrawText` runs `preprocessExtractor` -> `detectDiagram` -> `diagram.clear()` -> `diagram.parser.parse()` -> `diagram.textArtist.drawText()`. It **never** touches `document`, `window`, or `calculateTextDimensions`.
- **Configuration Resolution Precedence** (unified across Node, CLI, WinterCG, and Browser):
  1. Explicit call options (`opts.charset`, `opts.maxWidth`)
  2. In-diagram `@param` directives (`diagramIR.configParams`, e.g. `@param textCharset ascii`)
  3. Preprocessor init block (`diagramIR.overrideConfig?.core?.textRenderer` from `%%{init: ...}%%`)
  4. Per-call config override (`opts.config?.core?.textRenderer`)
  5. Global config (`configApi.getConfig().core.textRenderer`)
  6. Built-in default (`{ charset: 'unicode' }`)
- `renderToText` calls `parseAndDrawText` and passes `plan` + resolved `charset` into `renderTextDiagramPlan`.

### 3.3 Single-Source Grapheme Cell Width (`packages/pintora-core/src/util/text-grid-metric.ts`)

Export `graphemeCellWidth(cluster: string): 0 | 1 | 2`, `splitGraphemes(text: string): string[]`, and `stringCellWidth(text: string): number` from `@pintora/core`:
- **Grapheme-cluster segmentation**: Uses standard built-in `new Intl.Segmenter(undefined, { granularity: 'grapheme' })` (native in Node $\ge 20$, modern browsers, and WinterCG runtimes; falls back to code-point iteration only if `Intl.Segmenter` is absent).
- **Cluster width rules**:
  - `0` for pure zero-width / control / combining clusters (`ZWJ` `U+200D`, variation selectors `U+FE00..U+FE0F`, `Mn`/`Me`/`Cf`).
  - `2` for clusters containing East Asian Wide / Fullwidth code points (`U+1100..U+115F`, `U+2E80..U+A4CF`, `U+AC00..U+D7A3`, `U+F900..U+FAFF`, `U+FE10..U+FE6F`, `U+FF01..U+FF60`, `U+FFE0..U+FFE6`, `U+20000..U+3FFFD`), Regional Indicator flag pairs (`U+1F1E6..U+1F1FF`), Emoji presentation sequences (`Extended_Pictographic` with `U+FE0F`, skin-tone modifiers `U+1F3FB..U+1F3FF`, or `ZWJ` sequences such as `👩‍💻` / `👨‍👩‍👧‍👦` -> counted as **one** width-2 cluster, never summed per code point), or `U+1F300..U+1FAFF`.
  - `1` for all other printable clusters (ASCII, Greek, Cyrillic, box-drawing `─│`, arrows `→▶`, guillemets `«»`).

Both `@pintora/diagrams` and `TextPlanRenderer` MUST import `stringCellWidth` / `splitGraphemes` from `@pintora/core`. Delete local `widthOf` copies.

### 3.4 `maxWidth` Layout Policy (No Destructive Cropping)

When `maxWidth` is provided (via call options, `@param`, `%%{init}%%`, or `core.textRenderer.maxWidth`):
1. `TextArtist`s first run layout with standard spacing.
2. If `plan.width > maxWidth`, `TextGraphBackend` / domain planners perform **one compact-spacing pass** (tightening horizontal `nodesep` / inter-lane padding down to the minimum legible gap of `2` cells).
3. **Never crop or truncate `TextCanvas` columns**: if intrinsic box/label content still exceeds `maxWidth` after compact spacing, emit the intact plan and log a single diagnostic via `@pintora/core`'s `logger.warn('[pintora] text diagram width (...) exceeds maxWidth (...)')`.

---

## 4. `TextDiagramPlan` v2 & `TextPlanRenderer` (`@pintora/core`)

### 4.1 `TextDiagramPlan` v2 Contract

```ts
export type TextDiagramPoint = { x: number; y: number }

export type TextDiagramLayer = 'bg' | 'edge' | 'node' | 'overlay'

export type TextDiagramStroke = 'solid' | 'dashed'

export type TextBoxCornerStyle = 'sharp' | 'round' | 'sloped'

export type TextEndpointMarker =
  | 'none'
  | 'arrow'
  | 'open-arrow'
  | 'triangle'
  | 'diamond'
  | 'open-diamond'
  | 'cross'
  | 'circle'
  | 'er-one'
  | 'er-zero-one'
  | 'er-many'
  | 'er-zero-many'

export type TextDiagramBoxOp = {
  type: 'box'
  x: number
  y: number
  width: number
  height: number
  stroke?: TextDiagramStroke          // default: 'solid'
  cornerStyle?: TextBoxCornerStyle    // default: 'sharp'
  opaque?: boolean                    // default: true
  dividers?: number[]                 // absolute y rows inside (y, y + height - 1)
  layer?: TextDiagramLayer            // default: opaque === false ? 'bg' : 'node'
}

export type TextDiagramLineOp = {
  type: 'line'
  from: TextDiagramPoint
  to: TextDiagramPoint                // strictly orthogonal: from.x === to.x || from.y === to.y
  stroke?: TextDiagramStroke          // default: 'solid'
  startMarker?: TextEndpointMarker    // default: 'none'
  endMarker?: TextEndpointMarker      // default: 'none'
  layer?: TextDiagramLayer            // default: 'edge'
}

export type TextDiagramFillOp = {
  type: 'fill'
  x: number
  y: number
  width: number
  height: number
  char: string
  layer?: TextDiagramLayer            // default: 'bg'
}

export type TextDiagramTextOp = {
  type: 'text'
  x: number
  y: number
  text: string
  align?: 'left' | 'center' | 'right'
  layer?: TextDiagramLayer            // default: 'node'
}

export type TextDiagramOp =
  | TextDiagramBoxOp
  | TextDiagramLineOp
  | TextDiagramFillOp
  | TextDiagramTextOp

export type TextDiagramPlan = {
  width: number
  height: number
  ops: TextDiagramOp[]
}
```

> **Authoring & Vocabulary Freeze Rules**:
> 1. Diagram `TextArtist`s MUST NOT emit structural box-drawing, corner, or arrow/marker glyphs inside `TextDiagramTextOp.text`. All frames, dividers, and terminators go through `box`, `line`, and `TextEndpointMarker`.
> 2. **`TextEndpointMarker` is a closed vocabulary**: The 12 geometric/UML and crow's-foot values above are frozen in `@pintora/core`. Future diagram types MUST map their relationships onto this closed set rather than adding diagram-specific marker names to `@pintora/core`.

### 4.2 Layer Composition & Wide-Character Safe `TextCanvas`

1. **Deterministic Layer Sort**:
   Stable-sort `plan.ops` by layer rank: `'bg' (0) -> 'edge' (1) -> 'node' (2) -> 'overlay' (3)`. Within the same layer, preserve emission order (e.g., inside `'node'`, emitting a `box` before its `text` rows clears the interior, strokes borders/dividers, and writes text cleanly).
2. **Wide-Grapheme Half-Cell Invariant (Bug Fix)**:
   `putText` iterates `splitGraphemes(text)` (storing a full grapheme cluster string such as `'汉'` or `'👩‍💻'` in one cell, never splitting multi-codepoint ZWJ/flag clusters across cells). Represent each cell in `TextCanvas` with explicit width state: `{ kind: 'single', ch: string } | { kind: 'wide-head', ch: string } | { kind: 'wide-tail' }` (plus directional line bitmask metadata when the cell holds a mergeable line glyph).
   - Before writing or clearing cell `(x, y)`:
     - If `(x, y)` is `'wide-tail'`, reset `(x - 1, y)` to `'single'` `' '`.
     - If `(x, y)` is `'wide-head'`, reset `(x + 1, y)` to `'single'` `' '`.
   - When writing a width-2 character at `(x, y)`, also clean any broken wide pair at `(x + 1, y)` before setting `(x, y) = wide-head` and `(x + 1, y) = wide-tail`.
   This guarantees row display width never drifts by ±1 column when lines, opaque boxes, or labels overwrite CJK text.
3. **`box` Rasterization Rules**:
   - If `opaque !== false`, clear `[x .. x + width - 1] × [y .. y + height - 1]` to `' '` ( clearing line bitmasks in that interior).
   - **`cornerStyle: 'sharp'` / `'round'`**:
     - Corners: `unicode` sharp `┌ ┐ └ ┘`, round `╭ ╮ ╰ ╯`; `ascii` `+ + + +`.
     - Horizontal/vertical edges participate in directional junction merging (`N/E/S/W`), so `dividers` at row `dy` merge with left/right walls into `├` / `┤` (`ascii`: `+`) and any line touching a box border merges cleanly.
   - **`cornerStyle: 'sloped'`** (for decision heads, height $\ge 3$):
     - Top corners `/` and `\`, bottom corners `\` and `/` (identical in `unicode` and `ascii`).
     - Middle row `midY = y + Math.floor(height / 2)` uses `<` at `x` and `>` at `x + width - 1`.
     - If `height > 3`, intermediate side rows `ry !== midY` (`y < ry < y + height - 1`) use vertical wall `│` (`unicode`) or `|` (`ascii`).

### 4.3 Dual-Charset Glyph Lookup Tables

| Element | `unicode` | `ascii` (7-bit) |
| :--- | :--- | :--- |
| Solid H / V line | `─` / `│` | `-` / `\|` |
| Dashed H / V line | `╌` / `┆` | `.` / `:` |
| Orthogonal corners & T/cross junctions | `┌ ┐ └ ┘ ├ ┤ ┬ ┴ ┼` | `+` |
| Round corners | `╭ ╮ ╰ ╯` | `+` |
| Sloped decision corners & waist | `/ \ \ /` + `< >` | `/ \ \ /` + `< >` |
| `arrow` (R / L / D / U) | `▶ ◀ ▼ ▲` | `> < v ^` |
| `open-arrow` (R / L / D / U) | `▷ ◁ ▽ △` | `> < v ^` |
| `triangle` (pointing R / L / D / U) | `▷ ◁ ▽ △` | `> < v ^` |
| `diamond` / `open-diamond` | `◆` / `◇` | `*` / `o` |
| `cross` / `circle` | `✕` / `○` | `x` / `o` |
| `er-one` (attach R / L / D / U) | `│ │ ─ ─` | `\| \| - -` |
| `er-many` (attach R / L / D / U) | `╟ ╢ ╤ ╧` | `< > ^ v` |
| `er-zero-one` (2 cells along shaft: outer → inner) | H: `○│` / `│○`; V: outer `○`, inner `─` | H: `o\|` / `\|o`; V: outer `o`, inner `-` |
| `er-zero-many` (2 cells along shaft: outer → inner) | H: `○╟` / `╢○`; V: outer `○`, inner `╤`/`╧` | H: `o<` / `>o`; V: outer `o`, inner `^`/`v` |

> Direction convention for endpoint markers: determined strictly from the segment's travel vector into the endpoint (`dx = end.x - prev.x`, `dy = end.y - prev.y`). For 2-cell ER markers, the inner glyph sits at the endpoint cell (adjacent to the entity border) and the `○`/`o` sits 1 cell inward along the shaft toward the opposite endpoint.

---

## 5. Browser `AsciiRenderer` & CLI Integration

1. **`@pintora/standalone` (`packages/pintora-standalone/src/index.ts`)**:
   - In `renderTo(code, options)`: when `options.renderer === 'ascii'`, bypass `parseAndDraw()` completely. Call `parseAndDrawText(code, ...)` -> `renderTextDiagramPlan(plan, ...)` and mount via `AsciiRenderer`.
   - Export `parseAndDrawText` and `renderToText` on `pintoraStandalone`.
2. **`@pintora/renderer` (`AsciiRenderer.ts`)**:
   - Accept `{ text: string } | TextDiagramPlan` (via a dedicated helper `mountAsciiText(container, text)` or `new AsciiRenderer(planOrText)`), keeping `<pre>` DOM styling identical.
3. **`@pintora/cli` (`packages/pintora-cli/src/const.ts`, `cli.ts`, `render.ts`)**:
   - Add `'text/plain'` (`.txt`) to `SUPPORTED_MIME_TYPES`, plus optional `--charset unicode|ascii` CLI flag.
   - When `mimeType === 'text/plain'`, call `pintoraStandalone.renderToText(code, { charset })` directly in-process and return the UTF-8 string — **do not** initialize JSDOM, `node-canvas`, or child-process rendering.

---

## 6. Shared `GraphScene` & `TextGraphBackend` (`@pintora/diagrams`)

### 6.1 Module Layout

```text
packages/pintora-diagrams/src/util/graph-scene/
├── types.ts          # GraphScene, GraphSceneNode, GraphSceneNote, GraphSceneEdge
├── measure.ts        # Cell sizing for box, multi-column compartments, groups, notes
├── layout.ts         # Dagre builder, Note envelope reservation, group proxy anchors
├── routing.ts        # manhattanize, snap, simplify, dynamic endpoint approach, label placement
├── compact.ts        # Collision-safe rank/row gap compaction
├── render-plan.ts    # Lower positioned GraphScene into TextDiagramPlan v2
└── index.ts          # compileGraphSceneToTextPlan(scene, opts): TextDiagramPlan
```

### 6.2 `GraphScene` Types

```ts
export type CompartmentCell = { text: string; align?: 'left' | 'center' | 'right' }

export type CompartmentRow =
  | { kind: 'single'; text: string; align?: 'left' | 'center' | 'right' }
  | { kind: 'columns'; cells: CompartmentCell[]; colGap?: number }

export type CompartmentSection = {
  rows: CompartmentRow[]
}

export type GraphSceneNode =
  | {
      kind: 'box'
      id: string
      parentId?: string
      lines: string[]
      stroke?: 'solid' | 'dashed'
      cornerStyle?: 'sharp' | 'round' | 'sloped'
      borderless?: boolean // for DOT plaintext / Component interface label-only forms
      minWidth?: number
    }
  | {
      kind: 'compartments'
      id: string
      parentId?: string
      sections: CompartmentSection[]
      minWidth?: number
    }
  | {
      kind: 'group'
      id: string
      parentId?: string
      label: string
      sublabel?: string
      stroke?: 'solid' | 'dashed'
    }

export type GraphSceneNote = {
  id: string
  targetId: string
  placement: 'left' | 'right' | 'top' | 'bottom'
  lines: string[]
}

export type GraphSceneEdge = {
  id: string
  from: string
  to: string
  stroke: 'solid' | 'dashed' | 'invis'
  startMarker?: TextEndpointMarker
  endMarker?: TextEndpointMarker
  label?: string
  startLabel?: string
  endLabel?: string
  splitWithDummy?: boolean
}

export type GraphScene = {
  title?: string
  direction: 'TB' | 'BT' | 'LR' | 'RL'
  nodes: GraphSceneNode[]
  notes: GraphSceneNote[]
  edges: GraphSceneEdge[]
}
```

### 6.3 Three Mandatory Geometric Rules in `TextGraphBackend`

1. **Dynamic Endpoint Stub Reservation (`routing.ts`)**:
   - Define `endpointMarkerSpan(marker?: TextEndpointMarker): 0 | 1 | 2` (`2` for `'er-zero-one' | 'er-zero-many'`, `0` for `undefined | 'none'`, `1` for all other markers).
   - `preserveEndpointApproach(route, sourceBox, targetBox, startSpan, endSpan)` ensures the first segment leaving `sourceBox` has orthogonal length $\ge \max(1, \text{startSpan})$ and the final segment entering `targetBox` has orthogonal length $\ge \max(1, \text{endSpan})$.
   - `nodesep` / `ranksep` in Dagre automatically floor at `maxMarkerSpan * 2 + 2` when 2-cell markers exist so adjacent ranks never starve stub space.
2. **Pre-Dagre `Note` Envelope Reservation (`layout.ts`)**:
   - Group all `GraphSceneNote`s by `targetId`.
   - Before invoking Dagre, expand the host node's effective Dagre width/height by `(noteWidth + NOTE_GAP)` on `left`/`right` or `(noteHeight + NOTE_GAP)` on `top`/`bottom`, recording the host box's inner offset within that envelope.
   - After Dagre solves coordinates, unpack the host node box and its attached `Note` boxes inside the reserved envelope so Notes never collide with neighboring nodes or routed edges.
3. **Compound `group` Endpoint Proxy Handling (`layout.ts`)**:
   - When an edge's `from` or `to` references a `kind: 'group'` node:
     - If the group contains child nodes, attach a `1×1` invisible proxy anchor inside the group for Dagre ranking (or skip Dagre insertion when connecting ancestor/descendant and reserve group margin), then snap the finalized orthogonal route to the resolved outer `group` bounding box.
     - Both `componentDiagram` and `dotDiagram` (`S1 -> end`) rely on this single mechanism without custom skipped-edge code.

### 6.4 Per-Diagram Mapping Summary (Graph Family)

| Diagram | Shared Topology / Context | `toGraphScene` Mapping (~100–150 LOC each) |
| :--- | :--- | :--- |
| **`class`** | `class/layout/relation.ts` | Classes -> `compartments` (annotation+name, fields, methods); Notes -> `notes`; Relations -> `edges` (`splitWithDummy: true`, UML markers). |
| **`er`** | Entity/Inheritance normalizer | Entities -> `compartments` (header + `columns` rows `[type, name, key/comment]`); Relationships -> `edges` (`er-*` markers); Inheritances -> `edges` (`endMarker: 'triangle'`, `label: 'ISA'`, `splitWithDummy: true`). |
| **`component`** | `component/layout/relationship.ts` | Packages/Groups -> `group`; Components -> `box`; Interfaces -> `box` (`() label`, `borderless: true`); Relationships -> `edges`. |
| **`dot`** | Shared `StyleContexts` (`dot/style-contexts.ts`) | Subgraphs -> `group`; Nodes -> `box` (`plaintext` -> `borderless: true`, `dashed`/`dotted` -> `stroke: 'dashed'`); Edges -> `edges` (`invis` filtered, directed -> `arrow`/`open-arrow`). |

---

## 7. Non-Graph Diagrams (`sequence`, `activity`, `mindmap`, `gantt`)

1. **`sequenceDiagram` (Strict Zero-DOM Decoupling)**:
   - Create `packages/pintora-diagrams/src/sequence/semantic-model.ts` exporting `buildSequenceSemanticModel(ir: SequenceDiagramIR, conf: SequenceConf): SequenceSemanticModel`.
   - Moves participant ordering, `participantBox` grouping, `autonumber` assignment, message arrow classification, matched `activate`/`deactivate` spans, and nested `loop`/`alt`/`opt`/`par` section event intervals out of `SequenceArtist` pixel-drawing state into a pure function.
   - `SequenceTextArtist` (`sequence/text-artist.ts`) computes character column widths from actor box widths + spanning message/note/block labels (evolving `sequence/ascii/plan.ts`) and emits `TextDiagramPlan` v2 (`box` with `dividers` for blocks, `fill` for activations, `line` with `arrow`/`open-arrow`/`cross`).
   - Delete `sequence/ascii/snapshot-plan.ts`, `sequence/ascii/metrics.ts`, and `sequence/layout-result.ts` (`legacyLayout`).
2. **`activityDiagram` (Structured Algebraic Block Tree — Intentionally Non-Dagre)**:
   - Unlike SVG's `activity/artist.ts`, `ActivityDiagramIR` is a pure structured control-flow AST (no arbitrary `goto`), and `activity/ascii/text-plan.ts` (~447 LOC) composes symmetric `{ width, height, entry, exit, ops }` blocks algebraically (`stackBlocks`, `branchBlock`, `whileBlock`, `repeatBlock`, `forkBlock`) without Dagre. Splitting `activity` across `GraphScene` + external decision-bus patching would break block symmetry and encapsulation, so `activity` stays a dedicated block-tree `ActivityTextArtist` upgraded to `TextDiagramPlan` v2 (`box` with `cornerStyle: 'sloped'`, `opaque: true`, and `line` with `endMarker: 'arrow'`).
3. **`mindmap` & `gantt`**:
   - Wrap existing pure IR -> plan builders as `MindmapTextArtist` and `GanttTextArtist`, replacing `widthOf` with `stringCellWidth` and ensuring all non-label fill/bar glyphs go through `fill` / `box` / `line` ops (so `charset: 'ascii'` degrades Gantt bars cleanly, e.g. `#` / `=` / `-` instead of raw Unicode blocks inside `textOp`).

---

## 8. Guardrails & Testing Strategy

1. **Compile-Time Exhaustiveness**:
   - Every mapping from diagram enums (`Relation`, `Cardinality`, `LINETYPE`, `DOTShapeType`) to `GraphScene` / `TextEndpointMarker` uses `Record<EnumType, TargetType>` with no `default` branch so new grammar variants fail `tsc` until mapped.
2. **Unit Tests**:
   - `@pintora/core`: `stringCellWidth.spec.ts` (ASCII, CJK, Greek/arrows/guillemets, Emoji surrogate pairs, combining marks) and `text-plan-renderer.spec.ts` (layer sorting, `opaque` box clearing, `dividers` merging, `sloped` multi-row boxes, all `TextEndpointMarker`s in both `unicode` and `ascii`, and CJK left/right half-cell overwrite cleanup).
   - `@pintora/diagrams`: `graph-scene.spec.ts` covering 2-cell ER marker stub reservation, vertical 2-row ER cardinality, pre-Dagre Note collision avoidance, and compound group edge snapping; plus per-diagram `*-text-artist.spec.ts` (including running in Jest `@jest-environment node` without DOM to prove 100% zero-DOM execution!).
3. **Harness Label-Parity & Dual-Charset Check (`@pintora/harness`)**:
   - Update `renderHarnessAscii` to call `renderToText` directly without JSDOM.
   - **Model-Driven Expected Label Extraction** (avoids false positives from D3 dynamic axis ticks in `gantt` or `<tspan>` line-wrapping splits in SVG):
     - Extract the canonical set of required domain strings directly from `DiagramIR` / `SemanticModel` per diagram type (node titles, class/entity member rows, relation/message labels, note lines, section/task names, diagram title; excluding labels explicitly marked `lowFidelityVisibility: 'omit'`).
     - Normalize consecutive whitespace (`s.replace(/\s+/g, ' ').trim()`) on rendered SVG `<text>` content and rendered Text output, then assert every expected domain string appears in **SVG**, **`unicode` text**, and **`ascii` text** outputs, with zero malformed corner patterns (`│──`, `──│`) or orphaned wide-char widths.

---

## 9. Four-Phase Implementation Plan & Compile-Green Transition Bridge

To guarantee `pnpm compile && pnpm test` passes at the end of **every** phase without breaking unmigrated diagrams mid-rollout:

- **Temporary v1 → v2 Bridge (Active during Phases 1–2, deleted at the end of Phase 3)**:
  - `TextDiagramOp` in `@pintora/core` temporarily accepts `@deprecated` v1 `TextDiagramRectOp` (`type: 'rect'`) and `startHead` / `endHead` (`'none' | 'filled' | 'open'`), normalizing them inside `renderTextDiagramPlan` (`rect` -> `box` with `opaque: false`; `'filled'` -> `'arrow'`; `'open'` -> `'open-arrow'`).
  - `GraphicsIR.rendererData` remains an optional type field during Phases 1–2 while diagrams migrate one group at a time, and is deleted in Phase 3 once all 8 diagrams register `textArtist`.

### Phase 1: `@pintora/core` Text Runtime & `@pintora/cli` `.txt` Support
- Implement `stringCellWidth`, `TextDiagramPlan` v2 types (with temporary v1 op normalization bridge), wide-char safe `TextCanvas`, and dual-charset `renderTextDiagramPlan` in `@pintora/core`.
- Add `IDiagramTextArtist`, `PintoraConfig.core.textRenderer`, `parseAndDrawText` (with full 6-level config precedence), and `renderToText`.
- Re-export `@pintora/core`'s `renderTextDiagramPlan` in `@pintora/renderer` so existing renderer tests stay green.
- Wire `'text/plain'` (`.txt`) and `--charset` into `@pintora/cli`.

### Phase 2: `GraphScene` + `TextGraphBackend` & All 4 Graph Diagrams (`class`, `component`, `er`, `dot`)
- Implement `packages/pintora-diagrams/src/util/graph-scene/` per [`text-graph-backend-pipeline-design.md`](text-graph-backend-pipeline-design.md) (6-stage pipeline, Note envelopes, compound group proxies, dynamic 1/2-cell stubs, Pinned Rows compactor).
- Migrate `class`, `component`, and `er` to register `textArtist` backed by `GraphScene -> TextGraphBackend` and stop computing `rendererData.ascii` in their `artist.draw()`.
- Implement `dot` `TextArtist` (`dot/text-artist.ts` + shared `StyleContexts`) on `GraphScene -> TextGraphBackend`.

### Phase 3: Non-Graph `TextArtist`s (`sequence`, `activity`, `mindmap`, `gantt`) & Legacy Cleanup
- Implement `buildSequenceSemanticModel` and pure cell-grid `SequenceTextArtist` per [`sequence-semantic-and-grid-layout-design.md`](sequence-semantic-and-grid-layout-design.md); delete `snapshot-plan.ts`, `metrics.ts`, and `layout-result.ts`.
- Migrate `activity` (`cornerStyle: 'sloped'`), `mindmap`, and `gantt` to `IDiagramTextArtist` + pure `TextDiagramPlan` v2 ops.
- Route `standalone.renderTo({ renderer: 'ascii' })` through `parseAndDrawText`, update `AsciiRenderer`, **delete the temporary v1 op bridge and `GraphicsIR.rendererData`**, and clean up `delete ir.rendererData` in artist specs and snapshots.

### Phase 4: Harness Parity, Docs & Repo Hygiene
- Update `@pintora/harness` to run zero-DOM `renderToText`, add model-driven SVG-vs-Text label parity + `ascii` charset checks.
- Update `.ai/docs/ascii-text-plan-authoring.md`, `.ai/docs/architecture/overview.md`, `.ai/skills/add-new-diagram/SKILL.md`, and remove the stale `usecase` entry from `AGENTS.md` and `packages/pintora-diagrams/AGENTS.md`.
- Run `pnpm compile`, `pnpm test`, and `pnpm ai:lint`.

---

## Delivery & Closure

- **Completed**: 2026-12-06
- **Branch & Commits**: `feat-renderer-ascii-v3`
  - `466b2aa9` Phase 1 & 2 (`@pintora/core` text runtime, CLI `.txt`, `GraphScene -> TextGraphBackend`, `class`/`er`/`component`/`dot` `TextArtist`)
  - `357cb68a` Phase 3 (`SequenceSemanticModel` + `SequenceTextArtist`, `activity`/`mindmap`/`gantt` v2 migration, `standalone`/`AsciiRenderer` cutover, removal of v1 bridge and `GraphicsIR.rendererData`)
  - `9ea6334c` Phase 4 (`@pintora/harness` zero-DOM `renderHarnessAscii`, 8/8 `checkSvgTextLabelParity`, `.ai/docs` and `AGENTS.md` updates)
- **Promoted Living Docs**:
  - Living Design: [docs/design/text-rendering.md](../../../design/text-rendering.md)
  - ADR: [ADR-0001](../../../adr/0001-dual-target-text-compilation.md)
  - Authoring Guide: [`docs/guide/ascii-text-plan-authoring.md`](../../../guide/ascii-text-plan-authoring.md)
- **Verification Evidence**:
  - `pnpm compile`: 11/11 packages compiled cleanly.
  - `pnpm test`: 53/53 suites, 329/329 tests, 26/26 snapshots passed (all 8/8 diagrams have `@jest-environment node` zero-DOM tests; `er`/`sequence`/`gantt` snapshot updates only deleted deprecated `rendererData` with 0 SVG Mark changes).
  - `pnpm --filter @pintora/harness test`: 26/26 suites, 134/134 tests passed (including 8/8 SVG/Unicode/ASCII label parity).
  - `pnpm ai:lint`: `ai-lint: ok`.
  - Cross-agent CR: approved by `omp` across Phase 1–2, Phase 3, and Phase 4.
- **Known Non-Blocking Follow-ups** (carried into [docs/design/text-rendering.md#5-known-boundaries--non-goals](../../../design/text-rendering.md#5-known-boundaries--non-goals)):
  1. Nested `activate` in `sequence/text-artist.ts` does not offset columns by `activation.level`.
  2. `@pintora/harness` `label-parity.ts` substring matching is permissive for very short labels, and `hasMalformedCorner` indexes by code point rather than display column.
  3. `extractExpectedDomainLabels` does not yet include `class` `namespace` titles.
