# Dot Diagram ASCII Renderer Design

Date: 2026-05-23

## Goal

Add first-class ASCII rendering for `dotDiagram` by emitting a diagram-owned
`TextDiagramPlan` from `packages/pintora-diagrams`.

The implementation should:

- render DOT nodes, edges, labels, and subgraphs in stable monospace text
- reuse the existing `TextDiagramPlan` contract and generic ASCII renderer
- reuse dagre and shared text-diagram helpers instead of inventing a renderer-side
  layout engine
- keep DOT-specific degradation rules inside `packages/pintora-diagrams/src/dot`
- avoid reconstructing ASCII output from SVG marks, paths, or marker geometry
- keep the first phase focused enough to review without turning the SVG artist into a
  broad refactor

Phase 1 scope:

- directed and undirected graph layouts already represented by `DotIR`
- node labels from explicit `label` attributes or node ids
- edge labels
- root graph labels
- subgraph frames and subgraph labels
- default, dashed, dotted, bold, and invisible edge styles
- box and plaintext node shape degradation
- coarse degradation for ellipse, circle, and diamond node shapes
- directed edge arrowheads represented as generic filled or open ASCII heads
- `layoutDirection`, `nodesep`, `edgesep`, and `ranksep` mapped into ASCII-friendly
  dagre spacing
- `rendererData.ascii.plan` integration in the dot artist

Out of scope for phase 1:

- exact SVG pixel layout matching
- colors, fills, line widths, and font styling in ASCII output
- curved edge rendering
- exact Graphviz arrowhead glyphs for `box`, `obox`, `dot`, `odot`, `diamond`, and
  `ediamond`
- HTML-like labels
- ports and compass-point-specific attachment
- introducing new generic `TextDiagramPlan` primitives
- snapshot-heavy updates without focused semantic assertions

## Decision

Use a DOT-specific ASCII layout pipeline under `packages/pintora-diagrams/src/dot/ascii/`.

The pipeline should rebuild a dagre graph in text-cell units from `DotIR`, collect
node, edge, and subgraph layout data, normalize dagre output into non-negative grid
coordinates, then emit a generic `TextDiagramPlan`.

The renderer remains generic:

```text
pintora-diagrams/dot
  DotIR + DOTConf
  -> DotAsciiLayout
  -> TextDiagramPlan

pintora-renderer
  AsciiRenderer
  -> renderTextDiagramPlan(plan)
  -> <pre> text
```

`AsciiRenderer` must not learn DOT concepts such as subgraphs, DOT arrowhead names,
style inheritance, or node shapes.

## Alternatives Considered

### Build A Diagram-Side ASCII Plan

This is the recommended approach.

It follows the existing sequence, ER, component, activity, mindmap, gantt, and class
ASCII architecture. The DOT diagram owns layout and degradation, while the renderer only
draws generic text, lines, rectangles, and fills.

The cost is some duplication with the SVG artist's dagre setup. The duplication is
acceptable for phase 1 because the SVG artist currently mixes layout, style context,
Mark creation, and dagre callbacks in one flow.

### Make `DOTDraw` Emit SVG And ASCII Together

This would share dagre output more directly, but it would push more responsibility into
`packages/pintora-diagrams/src/dot/artist.ts`.

`DOTDraw` already handles style inheritance, graph traversal, dagre graph setup, node
Mark creation, edge path creation, arrow Mark creation, root frame drawing, and bounds
adjustment. Adding ASCII plan construction there would make the class harder to reason
about and harder to test in isolation.

Do not use this as the phase 1 design.

### Convert Existing Marks To ASCII

This avoids rebuilding DOT semantics, but it would require reverse-engineering path,
marker, text, and rect geometry after SVG-oriented layout has already happened.

This is brittle for curved paths, compound graphs, arrowheads, and labels. It also moves
diagram-specific interpretation toward the renderer boundary. Do not use this design.

## Proposed Files

Create:

```text
packages/pintora-diagrams/src/dot/ascii.ts
packages/pintora-diagrams/src/dot/ascii/types.ts
packages/pintora-diagrams/src/dot/ascii/text-plan.ts
packages/pintora-diagrams/src/dot/__tests__/dot-ascii-text-plan.spec.ts
```

Modify:

```text
packages/pintora-diagrams/src/dot/artist.ts
packages/pintora-renderer/src/renderers/ascii/__tests__/ascii-renderer-cases.spec.ts
```

`ascii.ts` should be the public DOT ASCII entry point:

```ts
export { toDotTextDiagramPlan } from './ascii/text-plan'
export type { DotAsciiLayout } from './ascii/types'
```

## Types

Use an explicit layout model so measurement, dagre input, and drawing cannot drift.

```ts
export type DotAsciiPoint = { x: number; y: number }

export type DotAsciiNodeKind = 'node' | 'subgraph'

export type DotAsciiBox = {
  id: string
  kind: DotAsciiNodeKind
  label: string
  shape?: DOTShapeType
  stroke?: 'solid' | 'dashed'
  plaintext?: boolean
  width: number
  height: number
  left: number
  top: number
  right: number
  bottom: number
  centerX: number
  centerY: number
}

export type DotAsciiEdge = {
  sourceId: string
  targetId: string
  label?: string
  stroke?: 'solid' | 'dashed'
  endHead?: 'filled' | 'open'
  route: DotAsciiPoint[]
  labelPoint: DotAsciiPoint
}

export type DotAsciiLayout = {
  title?: string
  width: number
  height: number
  nodes: DotAsciiBox[]
  subgraphs: DotAsciiBox[]
  edges: DotAsciiEdge[]
}
```

`nodes` and `subgraphs` are separate draw groups even though they share box geometry.
Subgraphs should be drawn first, then edges, then concrete nodes, so node labels remain
readable.

## Style Contexts

The ASCII pipeline needs the same inheritance semantics as SVG drawing.

Move the reusable style-context container out of `artist.ts` into a local module only if
the implementation would otherwise duplicate behavior exactly:

```text
packages/pintora-diagrams/src/dot/style-contexts.ts
```

That module can export `StyleContexts` while keeping the existing
`artist/style-context.ts` implementation unchanged.

If extracting it creates unnecessary churn, keep a small ASCII-local traversal context
in `ascii/text-plan.ts` for phase 1. The important requirement is behavioral parity for:

- graph attrs inherited by subgraphs
- node attrs inherited by node statements
- edge attrs inherited by edge statements

## Layout Pipeline

`buildDotAsciiLayout(ir, conf)` should:

1. Walk `DotIR.graph` with style contexts.
2. Collect all subgraph ids so `S1 -> end` treats `S1` as a subgraph, not a concrete
   node.
3. Add subgraphs to a compound dagre graph using their ids.
4. Add concrete nodes with ASCII dimensions.
5. Add implicit nodes referenced only by edges.
6. Add visible edges with edge label dimensions when a label exists.
7. Run dagre.
8. Convert dagre nodes to `DotAsciiBox` values.
9. Convert dagre edge points to grid routes using `roundPoint`, `manhattanize`,
   `snapRouteEndpoints`, and `drawRoute`-compatible points.
10. Normalize all coordinates so the top-left occupied cell starts at zero, with room for
    an optional title row.
11. Compute final layout width and height from boxes, routes, labels, and title.

The dagre graph should still be compound and directed:

```ts
createLayoutGraph({
  multigraph: true,
  directed: true,
  compound: true,
})
```

The dagre graph options should map DOT config to smaller ASCII defaults. Use the config
values as signals, but clamp them so large SVG pixel spacing does not produce sparse
text output:

```ts
rankdir: conf.layoutDirection
nodesep: clampAsciiGap(conf.nodesep, 2, 8)
edgesep: clampAsciiGap(conf.edgesep, 1, 4)
ranksep: clampAsciiGap(conf.ranksep, 3, 10)
splines: 'polyline'
```

`edgeType: 'curved'` should still produce orthogonal ASCII routes. ASCII output should
prefer readable topology over trying to approximate curves.

## Measurement

Measure node labels in text cells with `widthOf` from
`packages/pintora-diagrams/src/util/text-diagram.ts`.

Node sizing rules:

- split labels on `\n`
- trim empty leading and trailing lines
- minimum framed node width: 5
- horizontal padding for framed nodes: 2 cells on each side
- vertical padding for framed nodes: 1 row above and below
- plaintext nodes use text dimensions directly and do not emit a rect
- subgraphs reserve at least enough width for their label plus 4 cells
- subgraph height should include at least one label row and room around child nodes

For phase 1, HTML-like labels are unsupported as structured labels. If the parser
provides an `HTMLString`, render a stable plain fallback string and do not attempt HTML
table rendering in ASCII.

## Drawing Rules

`layoutToTextDiagramPlan(layout)` should emit ops in this order:

1. title text
2. subgraph frames and labels
3. edge routes and edge labels
4. node frames and node labels

Node drawing:

- `shape="plaintext"` emits only text.
- `shape="box"` and missing shape emit `rectOp`.
- `shape="ellipse"` and `shape="circle"` degrade to `rectOp`.
- `shape="diamond"` degrades to `rectOp` in phase 1.
- `style="dashed"` and `style="dotted"` emit dashed rects.
- `style="bold"` emits solid rects.

Edge drawing:

- `style="invis"` is excluded from output.
- `style="dashed"` and `style="dotted"` emit dashed line ops.
- `style="bold"` emits solid line ops.
- directed graphs emit an end arrowhead.
- undirected graphs emit no arrowhead.
- `arrowhead="open"` maps to `endHead: 'open'`.
- other visible DOT arrowheads map to `endHead: 'filled'`.

Labels:

- root graph label is rendered as a centered title row at the top of the ASCII plan.
- subgraph labels are rendered on the top border, left aligned with two cells of inset
  when possible.
- edge labels are rendered at dagre's `labelPoint` if available, otherwise at the route
  midpoint.
- node labels are centered inside framed nodes or written directly for plaintext nodes.

## Artist Integration

Update the DOT artist to attach the plan after SVG drawing has calculated the normal
`GraphicsIR`.

```ts
const graphicsIR: GraphicsIR = {
  mark: rootMark,
  width,
  height,
}

graphicsIR.rendererData = {
  ...(graphicsIR.rendererData || {}),
  ascii: {
    ...(graphicsIR.rendererData?.ascii || {}),
    plan: toDotTextDiagramPlan(ir, conf),
  },
}

return graphicsIR
```

The ASCII plan should not affect SVG bounds, Mark order, theme behavior, or config
interpretation.

## Error Handling

If `ir.graph` is missing, return a minimal empty plan:

```ts
{ width: 1, height: 1, ops: [] }
```

If an edge references a subgraph, use the subgraph box as the endpoint box for snapping.
If the subgraph layout cannot be found, fall back to snapping against the concrete node
only when that node exists; otherwise draw the route from dagre points without endpoint
snapping.

Do not throw for unsupported shape or arrowhead names. Degrade them to the closest phase
1 representation.

## Testing

Add focused tests in `dot-ascii-text-plan.spec.ts` for:

- simple `digraph { a -> b }` renders both node labels and a directed arrowhead
- edge label appears once and does not replace node labels
- dashed or dotted edge produces dashed-line output through `renderTextDiagramPlan`
- `style="invis"` edge does not emit line ops
- `shape="plaintext"` emits text without a rect op for that node
- subgraph label appears and subgraph frame is present
- root graph label appears as the ASCII title
- implicit edge-only node ids are rendered

Add one end-to-end case to `ascii-renderer-cases.spec.ts`:

```ts
const text = renderToAscii(`
dotDiagram
digraph G {
  label="Dot Diagram Example"
  subgraph S1 {
    label="Sub"
    a1
  }
  a1 -> b1 [label="edge", style="dashed", arrowhead="open"]
}
`)

expect(text).toContain('Dot Diagram Example')
expect(text).toContain('Sub')
expect(text).toContain('a1')
expect(text).toContain('b1')
expect(text).toContain('edge')
expect(text.replace(/\s/g, '')).toContain('▷')
```

Run focused verification:

```bash
pnpm exec jest packages/pintora-diagrams/src/dot/__tests__/dot-ascii-text-plan.spec.ts packages/pintora-renderer/src/renderers/ascii/__tests__/ascii-renderer-cases.spec.ts --runInBand
pnpm exec jest packages/pintora-diagrams/src/util/__tests__/text-diagram.spec.ts packages/pintora-renderer/src/renderers/ascii/__tests__/text-plan-renderer.spec.ts --runInBand
```

Do not run Jest with `--updateSnapshot` as part of this work. Snapshot diffs require
human review.

## Review Notes

The main review risk is duplicated DOT traversal and style inheritance between the SVG
artist and ASCII planner. Keep that duplication narrow and mechanical. If the
implementation starts copying large parts of `DOTDraw`, stop and extract only the shared
style traversal or graph collection layer needed by both paths.

The second risk is overfitting to Graphviz visual fidelity. ASCII should preserve the
diagram's readable topology and labels. It does not need to reproduce SVG curves,
colors, exact arrowhead shapes, or pixel spacing.
