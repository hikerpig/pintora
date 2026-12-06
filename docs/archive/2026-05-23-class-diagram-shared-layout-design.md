# Class Diagram Shared Layout Design

Date: 2026-05-23

## Goal

Extract a shared class diagram layout capability that can be used by both SVG and
ASCII rendering without forcing the two renderers to share the same final
coordinates or drawing constraints.

The shared layer should reduce duplicated graph topology logic between:

- `packages/pintora-diagrams/src/class/artist.ts`
- `packages/pintora-diagrams/src/class/ascii/text-plan.ts`

It should not make class ASCII rendering a text reconstruction of SVG marks.
ASCII remains a grid-native renderer with its own route finalization and
compaction.

## Current State

Class SVG and class ASCII both construct a dagre graph from `ClassIR`, but they do
so independently.

SVG currently owns:

- class box measurement through `EntityMarkBuilder`
- SVG mark creation
- dagre node setup
- relation endpoint direction
- relation dummy node setup
- edge splitting into `source -> dummy -> target`
- relation label sizing
- endpoint label sizing
- edge `minlen` adjustments
- SVG edge path and arrow drawing
- note layout and bounds expansion

ASCII currently owns:

- class box rows and grid measurement
- dagre node setup
- relation endpoint direction
- relation dummy node setup
- edge splitting into `source -> dummy -> target`
- relation label sizing in character cells
- endpoint label sizing in character cells
- route snapping, simplification, target approach preservation
- vertical compaction
- `TextDiagramPlan` emission

Recent ASCII fixes show why final layout cannot be blindly shared:

- route simplification is needed to keep text output compact
- target approach preservation is needed so arrowheads point into the target box
- dashed corners must be rendered as joined route corners
- wide CJK characters need grid-aware measurement

These concerns do not belong in the SVG artist.

## Decision

Introduce a shared **class graph layout layer** that builds the dagre graph and
relation edge metadata through renderer-provided measurement and lifecycle
callbacks.

The shared layer owns graph topology and relation semantics. Renderer adapters
own measurement, mark creation, and final route conversion.

```text
ClassIR
  -> class/layout/graph-builder.ts
       shared dagre topology
       relation endpoint semantics
       dummy nodes
       split relation edges
       edge metadata
  -> DagreWrapper.doLayout()
  -> renderer-specific finalizer
       SVG: marks, paths, arrows, label backgrounds, bounds
       ASCII: grid boxes, snapped routes, route simplification, TextDiagramPlan
```

This follows the same architectural direction as `componentDiagram`:

```text
component/layout/graph-builder.ts
  shared graph topology with a layout adapter

component/artist.ts
  SVG adapter and SVG rendering

component/ascii/text-plan.ts
  ASCII adapter and TextDiagramPlan rendering
```

## Non-Goals

This design does not attempt to:

- share SVG pixel coordinates directly with ASCII
- make ASCII match SVG spacing exactly
- remove ASCII route simplification or vertical compaction
- implement class notes in ASCII
- rewrite class SVG rendering wholesale in one step
- change user-facing class diagram config defaults
- update SVG snapshots unless a later implementation intentionally changes SVG
  behavior

## Shared Responsibilities

The shared class layout layer should own:

- creating the dagre graph
- normalizing `layoutDirection`
- applying graph spacing options
- setting class nodes using adapter measurements
- resolving relation endpoints from `ClassRelation`
- handling `reversed` relation syntax
- mapping endpoint labels to source/target labels
- generating stable relation edge indexes
- creating dummy nodes for relationships
- splitting each relation into start and end edge segments
- attaching relation metadata to each dagre edge
- sizing dummy nodes and edges through adapter measurements
- applying label-driven `minlen` adjustments
- preserving multigraph edge names

The layer should avoid importing SVG mark types, ASCII text plan types, or
renderer-specific drawing helpers.

## Renderer Responsibilities

SVG remains responsible for:

- measuring class rows with `calculateTextDimensions`
- creating class group marks
- creating relation text marks and label backgrounds
- drawing relation paths
- drawing UML arrowheads and diamonds
- placing endpoint labels with SVG offsets
- expanding render bounds for relation labels and notes
- drawing notes

ASCII remains responsible for:

- measuring class rows with `widthOf`
- producing grid-native `ClassAsciiNodeBox` values
- snapping routes to box boundaries
- simplifying routes after dagre
- preserving target approach direction
- compacting vertical gaps
- placing endpoint labels in cells
- mapping relations to ASCII arrowheads and marker glyphs
- emitting `TextDiagramPlan`

## Proposed Files

Create:

```text
packages/pintora-diagrams/src/class/layout/types.ts
packages/pintora-diagrams/src/class/layout/graph-builder.ts
packages/pintora-diagrams/src/class/layout/relation.ts
packages/pintora-diagrams/src/class/layout/__tests__/graph-builder.spec.ts
```

Modify:

```text
packages/pintora-diagrams/src/class/artist.ts
packages/pintora-diagrams/src/class/ascii/text-plan.ts
packages/pintora-diagrams/src/class/ascii/relation-layout.ts
packages/pintora-diagrams/src/class/__tests__/class-ascii-text-plan.spec.ts
packages/pintora-diagrams/src/class/__tests__/class-artist.spec.ts
```

The final file names can be adjusted during implementation if existing package
conventions suggest a better split, but the graph-builder boundary should stay.

## Adapter API

The shared graph builder should use an adapter instead of hardcoding SVG or ASCII
measurement.

Proposed shape:

```ts
export type ClassLayoutOptions = {
  layoutDirection: string
  nodesep: number
  edgesep: number
  ranksep: number
  edgeType: EdgeType
}

export type ClassRelationEndpoints = {
  sourceId: string
  targetId: string
  startLabel?: string
  endLabel?: string
}

export type ClassLayoutEdgeSegment = 'start' | 'end'

export type ClassLayoutRelationEdgeData = {
  relationIndex: number
  segment: ClassLayoutEdgeSegment
  relation: ClassRelation
  endpoints: ClassRelationEndpoints
  points?: ClassLayoutPoint[]
  labelPoint?: ClassLayoutPoint
}

export type ClassLayoutAdapter<NodeData = unknown> = {
  measureClass(classObj: TClass): LayoutNodeOption & NodeData
  measureRelationLabel?(relation: ClassRelation): { width: number; height: number }
  measureEndpointLabel?(label: string): { width: number; height: number }
  makeRelationDummyNode?(
    relation: ClassRelation,
    input: { index: number; labelSize: { width: number; height: number } | null },
  ): Partial<LayoutNodeOption>
  makeRelationEdge?(
    relation: ClassRelation,
    input: {
      index: number
      segment: ClassLayoutEdgeSegment
      endpointLabelSize: { width: number; height: number } | null
      relationLabelSize: { width: number; height: number } | null
    },
  ): Partial<LayoutEdge>
}

export type ClassLayoutGraphResult = {
  graph: LayoutGraph
  relationEdges: ClassLayoutRelationEdgeData[]
}
```

The exact generic types should align with `packages/pintora-diagrams/src/util/graph.ts`
and `@pintora/dagre` types during implementation.

## Relation Semantics

Move relation endpoint resolution into the shared layer.

Current ASCII helper behavior should be preserved:

```text
non-reversed:
  source = left
  target = right
  startLabel = labelLeft
  endLabel = labelRight

reversed:
  source = right
  target = left
  startLabel = labelRight
  endLabel = labelLeft
```

This is used by both SVG and ASCII today, but SVG currently computes the same
logic locally in `drawRelation`.

The shared layer should expose a helper similar to:

```ts
export function getClassRelationEndpoints(relation: ClassRelation): ClassRelationEndpoints
```

ASCII can either re-export this helper from its current `relation-layout.ts` or
import it directly from `class/layout/relation.ts`.

## Dummy Node Strategy

The shared graph builder should preserve the existing two-segment relation model:

```text
source class -> relation dummy node -> target class
```

Reasons:

- supports center relation labels
- supports multiple edges between the same classes
- preserves current SVG behavior
- gives ASCII a stable label point before its own route finalization

The dummy node id should be stable and renderer-independent:

```text
class-rel-dummy-${sourceId}--${targetId}-${edgeIndex}
```

or an equivalent collision-safe shape.

Implementation must preserve multigraph edge names for the two edge segments:

```text
class-rel-${edgeIndex}-start
class-rel-${edgeIndex}-end
```

## Label Sizing And `minlen`

SVG and ASCII need different label size units, but the graph topology should use
the same algorithm.

The shared builder should ask the adapter for:

- relation label size
- start endpoint label size
- end endpoint label size

Then it should compute:

- dummy node size
- edge width used by dagre
- segment `minlen`

The formula can remain equivalent to current SVG behavior:

```text
minlen = 1 + ceil(endpointLabelHeight / ranksep)
```

ASCII can supply `height = 1` for endpoint labels and use ASCII-specific
`ranksep`. SVG can supply measured pixel height and use SVG `ranksep`.

## SVG Migration Strategy

SVG migration should happen after ASCII is moved to the shared builder.

For SVG, create an adapter inside `class/artist.ts` or a local helper file. The
adapter should:

- create `EntityMarkBuilder`
- add header and member sections
- push the group mark into `rootMark`
- return node size and `onLayout`
- create relation label marks before layout
- return measured label sizes
- return edge options compatible with current SVG edge behavior

After layout, SVG should still call:

- `dagreWrapper.callNodeOnLayout()`
- `dagreWrapper.callEdgeOnLayout()`

The edge callbacks can remain SVG-specific. The shared builder only needs to
install the edges with enough metadata and callbacks provided by the adapter.

## ASCII Migration Strategy

ASCII should be migrated first because its behavior is already covered by
focused tests and harness cases.

The ASCII adapter should:

- build `ClassAsciiNodeBox` row models
- return grid dimensions for each class node
- return relation label width/height in cells
- return endpoint label width/height in cells
- request `splines: 'ortho'`
- preserve current `ASCII_NODESEP`, `ASCII_RANKSEP`, `ASCII_EDGESEP`

After dagre layout, ASCII should keep its current finalization:

- `placeClassBox`
- collect relation segment points
- `manhattanize`
- `snapRouteEndpoints`
- `simplifyRoute`
- `preserveTargetApproach`
- `compactVerticalGaps`
- `normalizeLayout`
- `classLayoutToTextDiagramPlan`

This keeps the shared layer from absorbing grid-only behavior.

## Testing

Add shared graph-builder tests for:

- non-reversed endpoint resolution
- reversed endpoint resolution
- relation dummy node creation
- two edge segments per relation
- multiple edges between the same classes produce distinct edge names
- label sizes are passed into edge/dummy options
- `layoutDirection` normalization

Keep existing tests:

- `class-ascii-text-plan.spec.ts`
- `class-artist.spec.ts`
- renderer ASCII tests
- harness class ASCII cases

After SVG migration, run at minimum:

```bash
pnpm exec jest packages/pintora-diagrams/src/class/__tests__/class-artist.spec.ts packages/pintora-diagrams/src/class/__tests__/class-ascii-text-plan.spec.ts --runInBand
pnpm exec jest packages/pintora-renderer/src/renderers/ascii/__tests__/text-plan-renderer.spec.ts --runInBand
pnpm exec jest --config packages/pintora-harness/jest.config.js packages/pintora-harness/src/__tests__/case-registry.spec.ts packages/pintora-harness/src/__tests__/render-ascii.spec.ts packages/pintora-harness/src/__tests__/inspect-ascii.spec.ts --runInBand --forceExit
pnpm --filter @pintora/diagrams compile
pnpm --filter @pintora/renderer compile
pnpm --filter @pintora/harness compile
```

Snapshot updates are not part of the first shared-builder extraction. If SVG
snapshots change, stop and review whether the shared layer changed behavior.

## Rollout Plan

### Phase 1: Extract Shared Relation Semantics

Move relation endpoint helpers and relation edge metadata types into
`class/layout/`. Keep SVG and ASCII layout builders otherwise unchanged.

Expected risk: low.

### Phase 2: Shared Graph Builder For ASCII

Create `buildClassLayoutGraph()` and migrate ASCII to use it. Preserve existing
ASCII output, including recent route fixes.

Expected risk: medium-low.

### Phase 3: Shared Graph Builder For SVG

Migrate SVG `ClassDiagramDraw` to use the shared builder with an SVG adapter.
Preserve current marks and callbacks.

Expected risk: medium-high because SVG bounds and label placement are more
coupled to `artist.ts`.

### Phase 4: Remove Duplication

Remove duplicated dummy id, edge index, endpoint label, and label size logic from
the old locations after both renderers use the shared builder.

Expected risk: low after phases 2 and 3 are verified.

## Open Questions

1. Should class notes eventually be represented in the shared graph builder?

   Not in this phase. SVG notes currently mutate target node margins and expand
   bounds. ASCII does not render notes yet. Add notes only after ASCII note
   support has a separate design.

2. Should dashed and solid route corner behavior live in the shared layer?

   No. This belongs to the ASCII renderer and `TextDiagramPlan` rendering.

3. Should `layoutDirection` use `conf.layoutDirection` for SVG?

   The shared builder should support it, but SVG migration must verify current
   behavior first. If SVG currently ignores part of this config, changing that is
   a separate behavior change.

4. Should `ClassAsciiLayout` be replaced by the shared layout result?

   No. `ClassAsciiLayout` is a renderer-specific finalized layout. It can be
   built from the shared dagre graph result, but it should not be the shared
   graph result itself.

## Success Criteria

- ASCII and SVG no longer duplicate relation graph topology code.
- ASCII output remains compact and visually clean.
- Existing class ASCII harness cases remain `ok`.
- Existing class SVG behavior remains unchanged.
- Shared layout files contain no SVG mark creation and no ASCII text plan ops.
- Future relation fixes can be made in one shared place when they are topology
  fixes, and in renderer-specific finalizers when they are renderer constraints.
