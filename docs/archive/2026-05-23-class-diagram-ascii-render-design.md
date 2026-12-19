# Class Diagram ASCII Render Design

Date: 2026-05-23

## Goal

Add first-class ASCII rendering for `classDiagram` by emitting a diagram-owned
`TextDiagramPlan` from `pintora-diagrams`.

The design should:

- render class boxes with annotation, fields, methods, and section separators
- render UML relationships with directionally correct markers
- support relation labels and endpoint cardinality labels
- honor class diagram `layoutDirection`
- reuse existing dagre and text diagram helpers
- avoid reconstructing ASCII output from SVG marks or generic geometry
- keep the initial implementation scoped away from broad SVG layout refactors

Phase 1 scope:

- title
- class boxes
- class annotations
- field and method sections
- inheritance, composition, aggregation, association, and link relationships
- dashed relationships
- center relation labels
- endpoint labels from quoted relation labels
- top-bottom and left-right dagre layout directions
- `rendererData.ascii.plan` integration in the class artist

Out of scope for phase 1:

- class notes
- matching SVG pixel layout exactly
- refactoring class SVG drawing into a shared graph-builder
- generic UML marker extensions in `TextDiagramPlan`
- snapshot-heavy golden text coverage for large diagrams

## Decision

Use a class-specific ASCII layout pipeline that mirrors the shape of
`componentDiagram` ASCII rendering.

The first implementation should live under `packages/pintora-diagrams/src/class/ascii/`
and should not require a prior SVG refactor. It should build a dagre graph from
`ClassIR`, convert dagre output into class ASCII boxes and relationship routes, normalize
the layout into text-grid coordinates, and finally emit a generic `TextDiagramPlan`.

The renderer remains generic:

```text
pintora-diagrams/class
  ClassIR
  -> ClassAsciiLayout
  -> TextDiagramPlan

pintora-renderer
  AsciiRenderer
  -> renderTextDiagramPlan(plan)
  -> <pre> text
```

`AsciiRenderer` must not learn class-specific concepts such as `Relation`,
cardinality labels, method sections, or UML markers.

## Why Not Start With A Shared SVG/ASCII Layout Layer

Do not make a shared SVG/ASCII class layout layer a prerequisite for phase 1.

The current class SVG artist mixes several responsibilities in
`packages/pintora-diagrams/src/class/artist.ts`:

- class measurement
- SVG mark creation
- dagre node setup
- relation dummy node setup
- edge layout callbacks
- SVG path drawing
- relation label background drawing
- endpoint label placement
- bounds expansion

Extracting a shared layer first would turn an ASCII feature into a risky SVG layout
refactor. The safer path is:

1. implement the class ASCII pipeline independently, shaped like the component ASCII
   pipeline
2. cover ASCII semantics with focused tests
3. only then consider extracting shared class graph topology into
   `packages/pintora-diagrams/src/class/layout/`

The phase 1 code should still be organized so the later extraction is straightforward.
In practice, this means keeping graph topology functions separate from ASCII rendering
functions.

## Component Diagram Pattern To Reuse

`componentDiagram` already uses the right architectural shape:

```text
component/layout/graph-builder.ts
  common graph topology with a layout adapter

component/artist.ts
  SVG adapter and SVG mark rendering

component/ascii/text-plan.ts
  ASCII adapter, normalization, and TextDiagramPlan conversion
```

For class diagrams, phase 1 should reuse the same mental model without immediately
introducing the full shared `class/layout/graph-builder.ts` layer.

Important component ASCII patterns to copy:

- measure ASCII nodes in cells, not pixels
- read dagre node positions into `{ left, top, right, bottom, centerX, centerY }`
- turn dagre edge points into orthogonal routes with shared helpers
- compact excessive dagre gaps for text output
- normalize negative coordinates and title offset after layout
- keep `layoutToTextDiagramPlan()` as the final drawing-only step

## Proposed Files

Create:

```text
packages/pintora-diagrams/src/class/ascii.ts
packages/pintora-diagrams/src/class/ascii/types.ts
packages/pintora-diagrams/src/class/ascii/relation-layout.ts
packages/pintora-diagrams/src/class/ascii/text-plan.ts
packages/pintora-diagrams/src/class/__tests__/class-ascii-text-plan.spec.ts
```

Modify:

```text
packages/pintora-diagrams/src/class/artist.ts
packages/pintora-diagrams/src/class/__tests__/class-artist.spec.ts
```

`ascii.ts` should be the public class ASCII entry point:

```ts
export { toClassTextDiagramPlan } from './ascii/text-plan'
export type { ClassAsciiLayout } from './ascii/types'
```

## Class ASCII Types

Use a row-based model for class boxes so measurement and rendering cannot drift.

```ts
export type ClassAsciiPoint = { x: number; y: number }

export type ClassAsciiBoxRow =
  | { kind: 'text'; text: string; align: 'center' | 'left' }
  | { kind: 'separator' }

export type ClassAsciiNodeBox = {
  id: string
  classObj: TClass
  rows: ClassAsciiBoxRow[]
  width: number
  height: number
  left: number
  top: number
  right: number
  bottom: number
  centerX: number
  centerY: number
}

export type ClassAsciiRelationEdge = {
  sourceId: string
  targetId: string
  relation: Relation
  dashed?: boolean
  label?: string
  startLabel?: string
  endLabel?: string
  route: ClassAsciiPoint[]
  labelPoint: ClassAsciiPoint
}

export type ClassAsciiLayout = {
  title?: string
  width: number
  height: number
  nodes: ClassAsciiNodeBox[]
  relationships: ClassAsciiRelationEdge[]
}
```

The graph node id must use `TClass.fullName`. The displayed class text should use
`TClass.label || TClass.fullName` so `class "Label" as ClassName` is represented in
ASCII output.

## Class Box Layout

Build class rows from `TClass`:

```text
annotation row, if present: <<annotation>>
class label row
separator row, if fields or methods exist
field rows
separator row, if methods exist
method rows
```

Example:

```text
┌────────────────┐
│ <<interface>>  │
│ Fruit          │
├────────────────┤
│ +float sugar   │
│ -float age     │
├────────────────┤
│ +getAge()      │
└────────────────┘
```

If a class has methods but no fields, render a header separator and then method rows.
Do not add an artificial empty field row in phase 1.

Measure in text cells:

```ts
const contentWidth = Math.max(
  CLASS_MIN_WIDTH - CLASS_PADDING_X * 2,
  ...textRows.map(row => widthOf(row.text)),
)

const width = contentWidth + CLASS_PADDING_X * 2
const height = rows.length + 2
```

Use helpers from `packages/pintora-diagrams/src/util/text-diagram.ts`:

- `widthOf`
- `rectOp`
- `lineOp`
- `textOp`

Do not use `calculateTextDimensions()` in ASCII layout.

## Dagre Layout

Build a dagre graph inside `buildClassAsciiLayout()`.

Use small ASCII spacing constants rather than SVG pixel config values directly:

```ts
const ASCII_NODESEP = 6
const ASCII_RANKSEP = 5
const ASCII_EDGESEP = 2
```

The graph configuration should normalize `layoutDirection`:

```ts
rankdir: normalizeLayoutDirection(conf.layoutDirection)
nodesep: ASCII_NODESEP
ranksep: ASCII_RANKSEP
edgesep: ASCII_EDGESEP
splines: 'ortho'
avoid_label_on_border: true
```

Accept `TB`, `BT`, `LR`, and `RL`; default to `TB` for unknown values.

Class nodes:

```ts
g.setNode(box.id, {
  id: box.id,
  width: box.width,
  height: box.height,
})
```

After `new DagreWrapper(g).doLayout()`, convert graph nodes to placed ASCII boxes:

```ts
const left = Math.round(node.x - node.width / 2)
const top = Math.round(node.y - node.height / 2)
```

Then fill `right`, `bottom`, `centerX`, and `centerY` from the placed box.

## Relationship Topology

Use the same semantic direction as the existing class SVG artist.

For every `ClassRelation`:

```ts
const sourceId = relation.reversed ? relation.right : relation.left
const targetId = relation.reversed ? relation.left : relation.right
```

The route must end at the semantic target, because arrowheads and UML markers belong
there.

Create one dummy label node per relation, even when the relation has no center label.
This keeps multi-edge behavior stable and matches the existing SVG approach.

```ts
const dummyId = `class-rel-dummy-${index}`
const startEdgeName = `class-rel-${index}-start`
const endEdgeName = `class-rel-${index}-end`
```

Dummy node size:

```ts
width: Math.max(1, widthOf(relation.label || ''))
height: 1
isDummy: true
```

Edges:

```ts
g.setEdge(sourceId, dummyId, edgeData, startEdgeName)
g.setEdge(dummyId, targetId, edgeData, endEdgeName)
```

Edge data should include:

```ts
{
  relationIndex: index,
  segment: 'start' | 'end',
  relation,
}
```

Read edge layout data by scanning `g.edges()` and grouping by `relationIndex` and
`segment`. This avoids relying on named-edge lookup behavior in graphlib.

## Relationship Routes

Build each relationship route from the two dagre edge segments:

```ts
const rawPoints = [...startEdge.points, ...endEdge.points].map(roundPoint)
const route = snapRouteEndpoints(manhattanize(rawPoints), sourceBox, targetBox)
```

Use helpers from `packages/pintora-diagrams/src/util/text-diagram.ts`:

- `roundPoint`
- `manhattanize`
- `snapRouteEndpoints`
- `drawRoute`
- `midpoint`

If either source or target box is missing, keep a safe fallback route instead of
throwing. The parser/db normally creates missing relation classes, but tests may build
partial IR objects.

The center relation label point should prefer the dummy node center:

```ts
const labelPoint = dummyNode
  ? roundPoint({ x: dummyNode.x, y: dummyNode.y })
  : midpoint(route)
```

## Relationship Labels And Markers

Move relation semantics into `ascii/relation-layout.ts`.

Required helpers:

```ts
relationEndpoints(relation)
relationStroke(relation)
relationArrowHeads(relation)
relationEndpointMarker(relation)
startEndpointSide(point, next)
endEndpointSide(point, previous)
endpointLabelPoint(point, label, side, markerAware)
```

Endpoint mapping:

```ts
relation.reversed
  ? {
      sourceId: relation.right,
      targetId: relation.left,
      startLabel: relation.labelRight,
      endLabel: relation.labelLeft,
    }
  : {
      sourceId: relation.left,
      targetId: relation.right,
      startLabel: relation.labelLeft,
      endLabel: relation.labelRight,
    }
```

Stroke:

```ts
relation.dashed ? 'dashed' : 'solid'
```

Arrowheads:

- `Relation.INHERITANCE` -> `{ endHead: 'open' }`
- `Relation.ASSOCIATION` -> `{ endHead: 'filled' }`
- `Relation.LINK` -> no head
- `Relation.COMPOSITION` -> no generic arrowhead; draw diamond marker
- `Relation.AGGREGATION` -> no generic arrowhead; draw diamond marker

Markers:

- `Relation.COMPOSITION` -> `◆`
- `Relation.AGGREGATION` -> `◇`

The marker is placed on the final route point and intentionally overwrites the line
cell:

```ts
const end = route[route.length - 1]
ops.push(textOp(end.x, end.y, marker))
```

This avoids extending the generic `TextDiagramPlan` arrowhead contract for UML-specific
diamonds.

Endpoint labels should be placed based on endpoint side, not with a fixed `x + 1`
offset. The label placement must be included in bounds collection so labels are not
cropped during normalization.

## Text Plan Emission

`classLayoutToTextDiagramPlan()` converts a finished `ClassAsciiLayout` into
`TextDiagramPlan`.

Operation order:

1. title
2. relationship routes
3. relationship center labels
4. relationship endpoint labels and UML diamond markers
5. class boxes

Text ops render after line/rect ops in the generic renderer, so labels and markers can
intentionally cover route cells where needed.

Class box rendering:

```ts
ops.push(rectOp(node.left, node.top, node.width, node.height))

node.rows.forEach((row, index) => {
  const y = node.top + 1 + index
  if (row.kind === 'separator') {
    ops.push(lineOp({ x: node.left, y }, { x: node.right, y }))
  } else if (row.align === 'center') {
    ops.push(textOp(node.centerX, y, row.text, 'center'))
  } else {
    ops.push(textOp(node.left + CLASS_PADDING_X, y, row.text))
  }
})
```

Relationship rendering:

```ts
ops.push(...drawRoute(edge.route, {
  stroke: relationStroke(edge),
  ...relationArrowHeads(edge),
}))
```

Then emit center label, diamond marker, and endpoint labels as text ops.

## Layout Normalization

Follow the component ASCII approach.

After dagre layout and route construction:

1. compact large vertical gaps
2. collect bounds from nodes, routes, labels, endpoint labels, markers, and title
3. shift all nodes and route points so the minimum x/y starts at zero
4. apply a two-row title offset when `ir.title` exists
5. compute final plan width and height

Bounds collection must include text width for:

- relation center labels
- endpoint labels
- title

Use `alignedTextLeft()` and `widthOf()` for text bounds. Node-internal text is already
covered by node box bounds.

## Artist Integration

Modify `ClassArtist.customDraw()` to attach the ASCII plan without changing SVG drawing:

```ts
return {
  mark: rootMark,
  width,
  height,
  rendererData: {
    ascii: {
      layout: ir,
      plan: toClassTextDiagramPlan(ir, { conf }),
    },
  },
}
```

This mirrors existing diagram integrations and keeps `BaseArtist.draw()` style
application unchanged.

## Phase 2 Shared Graph Builder

After phase 1 tests are stable, consider extracting common class graph topology:

```text
packages/pintora-diagrams/src/class/layout/types.ts
packages/pintora-diagrams/src/class/layout/graph-builder.ts
```

The shared layer should only build dagre graph topology. It should not render SVG marks
or ASCII ops.

Possible API:

```ts
export type ClassLayoutOptions = {
  nodesep: number
  edgesep: number
  ranksep: number
  layoutDirection: string
  edgeType?: EdgeType
}

export type ClassLayoutAdapter = {
  measureClass(classObj: TClass): LayoutNodeOption
  measureRelationLabel?(relation: ClassRelation): LayoutNodeOption
  makeRelationEdge?(
    relation: ClassRelation,
    segment: 'start' | 'end',
  ): LayoutEdgeOption
}

export type ClassLayoutRelation = {
  index: number
  relation: ClassRelation
  sourceId: string
  targetId: string
  dummyId: string
  startEdgeName: string
  endEdgeName: string
}

export function buildClassLayoutGraph(
  ir: ClassIR,
  options: ClassLayoutOptions,
  adapter: ClassLayoutAdapter,
): { graph: LayoutGraph; relations: ClassLayoutRelation[] }
```

Extraction criteria:

- class ASCII tests pass
- existing class SVG tests pass
- relation reversed/dummy/multi-edge logic is confirmed equivalent in both paths
- duplicated relation topology is large enough to justify the refactor

Do not extract the shared graph builder in the same change as the first ASCII feature
unless the duplication becomes harder to review than the abstraction.

## Testing Strategy

Add focused tests in `class-ascii-text-plan.spec.ts`.

Prefer semantic assertions over large text snapshots. Good assertions include:

- rendered text contains specific class labels and members
- rendered text contains section separators
- rendered text contains expected open or filled arrowhead glyphs
- rendered text contains `◆` and `◇` for composition and aggregation
- rendered text contains dashed line glyphs for dashed relations
- rendered text contains relation center labels and endpoint labels
- text ops for `layoutDirection: 'LR'` place source class left of target class

Suggested fixtures:

```pintora
classDiagram
  class User
```

```pintora
classDiagram
  class Fruit {
    <<interface>>
    +float sweetness
    -float age
    +float getAge()
  }
```

```pintora
classDiagram
  Animal <|-- Dog
  Dog --|> Animal
```

```pintora
classDiagram
  Car *-- Wheel
  Team o-- Player
```

```pintora
classDiagram
  A --> B : uses
  C -- D
  E ..> F : async
```

```pintora
classDiagram
  Customer "1" --> "many" Order : places
```

```pintora
classDiagram
  A --> B : one
  A ..> B : two
  A --> B : three
```

Update `class-artist.spec.ts` with an integration assertion that
`result.graphicIR.rendererData?.ascii?.plan` exists and can render through
`renderTextDiagramPlan()`.

Focused verification command:

```bash
pnpm exec jest packages/pintora-diagrams/src/class/__tests__/class-ascii-text-plan.spec.ts --runInBand
```

Regression verification command:

```bash
pnpm exec jest packages/pintora-diagrams/src/class/__tests__/class-artist.spec.ts packages/pintora-diagrams/src/util/__tests__/text-diagram.spec.ts packages/pintora-renderer/src/renderers/ascii/__tests__/text-plan-renderer.spec.ts --runInBand
```

Do not run Jest with `--updateSnapshot` as part of this work unless a human explicitly
reviews and approves the snapshot change.

## Risks And Mitigations

### Relation Direction Regressions

Risk: reversed relation syntax places the marker on the wrong class.

Mitigation: all source/target and endpoint-label decisions must go through a single
`relationEndpoints()` helper, with unit tests for both reversed and non-reversed
relations.

### Text Cropping

Risk: endpoint labels placed left of a route are shifted outside the final plan.

Mitigation: `collectBounds()` must include endpoint label left and right bounds before
normalization.

### Pixel/Grid Confusion

Risk: SVG measurement helpers leak into ASCII.

Mitigation: ASCII layout uses `widthOf()` only. `calculateTextDimensions()` stays in
SVG artist code.

### Over-Abstracting Too Early

Risk: extracting shared SVG/ASCII graph-builder changes existing SVG behavior while
adding ASCII.

Mitigation: phase 1 keeps SVG drawing unchanged except for attaching
`rendererData.ascii.plan`.

### Dagre Route Oddities

Risk: dagre emits repeated points or non-axis-aligned point sequences.

Mitigation: always apply `roundPoint()`, `manhattanize()`, and
`snapRouteEndpoints()` before emitting route line ops.

### UML Diamond Fidelity

Risk: composition and aggregation markers are not part of generic line arrowheads.

Mitigation: draw `◆` and `◇` as text ops at the semantic target endpoint. This is an
intentional phase 1 degradation that avoids adding class-specific marker concepts to
`TextDiagramPlan`.

## Acceptance Criteria

- `classDiagram` emits `graphicsIR.rendererData.ascii.plan`.
- The generic `AsciiRenderer` can render a class diagram from that plan.
- Class boxes render annotation, class label, fields, methods, and separators.
- Inheritance, association, composition, aggregation, link, and dashed relations render
  with distinguishable ASCII semantics.
- Relation center labels and endpoint labels render without being cropped.
- `layoutDirection: 'LR'` changes the ASCII graph orientation.
- Existing class SVG artist behavior remains covered by current tests.
- The implementation uses shared text diagram helpers instead of duplicating route,
  width, line, rect, or text op utilities.
- No snapshot updates are made without human review.
