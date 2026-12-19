# ASCII / Plain-Text Plan Authoring (`TextDiagramPlan` v2)

`TextDiagramPlan` v2 is the grid-native, zero-DOM text drawing contract shared by
`@pintora/core`, `@pintora/diagrams`, `@pintora/renderer`, `@pintora/standalone`,
and `@pintora/cli`.

Each diagram registers an independent `textArtist: IDiagramTextArtist<IR, Conf>`
alongside its graphic `artist`, so `parseAndDrawText` and `renderToText` execute
without JSDOM, Canvas font metrics, or SVG `Mark` construction.

## Boundary & Core Contract

`TextDiagramPlan` is an already-laid-out integer-cell drawing plan:

- Types live in `packages/pintora-core/src/types/graphics.ts`:
  - `box`: `{ type: 'box', x, y, width, height, stroke?, cornerStyle?, opaque?, dividers?, layer?, role? }`
  - `line`: `{ type: 'line', from, to, stroke?, startMarker?, endMarker?, layer?, role?, junctionGroup? }` (strictly orthogonal; `stroke`: `'solid' | 'dashed' | 'heavy' | 'double'`)
  - `fill`: `{ type: 'fill', x, y, width, height, char, layer?, role? }`
  - `text`: `{ type: 'text', x, y, text, align?, layer?, role? }`
- Layers sort deterministically: `'bg' -> 'edge' -> 'node' -> 'overlay'`.
- Closed `TextEndpointMarker` vocabulary (13 values):
  `'none' | 'arrow' | 'open-arrow' | 'triangle' | 'diamond' | 'open-diamond' | 'cross' | 'circle' | 'er-one' | 'er-zero-one' | 'er-one-many' | 'er-many' | 'er-zero-many'`.
- Renderer lives in `packages/pintora-core/src/util/text-plan-renderer.ts` (`renderTextDiagramPlan(plan, { charset, colorMode })` and single-source `resolveTextMarkerSpec`) backed by the wide-grapheme-safe `TextCanvas` (`packages/pintora-core/src/util/text-canvas.ts`, supporting `'heavy'`/`'double'` strokes and optional ANSI `colorMode: 'none' | 'ansi16' | 'ansi256' | 'truecolor'`).
- Single-source grapheme display width & soft wrapping live in `packages/pintora-core/src/util/text-grid-metric.ts` (`stringCellWidth`, `graphemeCellWidth`, `splitGraphemes`, `wrapTextByCellWidth`). Always import from `@pintora/core`; never duplicate local `widthOf` helpers.

## Authoring Rules

- Never emit structural box-drawing, corner, or arrow/marker glyphs inside `TextDiagramTextOp.text`. Use `box`, `line`, `fill`, and `TextEndpointMarker` so both `charset: 'unicode'` and `charset: 'ascii'` degrade cleanly.
- Lines must be strictly horizontal or vertical (`from.x === to.x || from.y === to.y`).
- Orthogonal turns and joins must share the same pivot cell (`┌──`, not `│──`).
- For decision diamonds/heads, use `box` with `cornerStyle: 'sloped'` (`/` `\` corners and `<` `>` waist).
- For `maxWidth`: perform at most one compact-spacing retry; never crop columns, and emit `logger.warn(...)` if intrinsic content still exceeds `maxWidth`.

## Shared Diagram Backends

- **Graph family (`class`, `er`, `component`, `dot`)**: Map `DiagramIR` to `GraphScene` and compile via `compileGraphSceneToTextPlan(scene, opts)` in `packages/pintora-diagrams/src/util/graph-scene/` (6-stage pipeline: measure -> envelope Dagre -> unpack -> multi-port + interval-track route & group re-enclose -> bidirectional Y+X empty-slice compact -> emit v2 plan).
- **Sequence (`sequence`)**: Build `SequenceSemanticModel` in `packages/pintora-diagrams/src/sequence/semantic-model.ts` and solve via the pure grid constraint solver in `packages/pintora-diagrams/src/sequence/text-artist.ts`.
- **Structured block / tree / timeline (`activity`, `mindmap`, `gantt`)**: Use dedicated DOM-free planners emitting `TextDiagramPlan` v2 ops (`packages/pintora-diagrams/src/<type>/text-artist.ts`).
- Every enum mapping (`Relation`, `Cardinality`, `LineType`, `DOTShapeType`, `LINETYPE`, etc.) must use `Record<EnumType, TargetType>` without a `default` branch so new grammar variants fail `tsc` until mapped.

## Testing

- Every diagram should include a zero-DOM `packages/pintora-diagrams/src/<type>/__tests__/<type>-text-artist.spec.ts` with `/** @jest-environment node */` verifying both `unicode` and `ascii` charsets via `renderToText`.
- `@pintora/diagram-check` validates model-driven SVG vs Unicode vs ASCII label parity in `tools/diagram-check/src/__tests__/label-parity.spec.ts`.
