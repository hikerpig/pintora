# `TextGraphBackend` Detailed Pipeline & Geometric Invariants

Date: 2026-12-05
Parent Spec: [Dual-Target Text Architecture & Shared GraphScene Design](2026-12-05-dual-target-text-architecture-design.md)

## 1. Purpose

Define the exact stage-by-stage data structures, execution order, and geometric invariants inside `packages/pintora-diagrams/src/util/graph-scene/` so `class`, `er`, `component`, and `dot` share one deterministic grid layout and orthogonal routing engine without stage-ordering bugs.

---

## 2. Six-Stage Pipeline Overview

Every stage is a pure function transforming an explicit immutable value:

```text
GraphScene
  │  1. measureGraphScene()
  ▼
MeasuredGraphScene        (intrinsic integer cell sizes for nodes, compartments, groups, notes, labels)
  │  2. solveEnvelopeDagre()
  ▼
SolvedEnvelopeGraph       (Dagre coordinates with Note envelopes & compound group proxy edges)
  │  3. unpackEnvelopes()
  ▼
UnpackedBoxScene          (concrete GridBox for every node, group, and attached Note)
  │  4. routeSceneEdges()
  ▼
RoutedGraphScene          (distinct multi-edge ports, dynamic 1/2-cell stubs, collision-safe labels)
  │  5. compactSceneGaps()
  ▼
CompactedGraphScene       (pure empty-slice strip removal; box heights & route topology 100% invariant)
  │  6. emitTextDiagramPlan()
  ▼
TextDiagramPlan v2        (non-negative coordinates, title offset, layered box/line/text ops; maxWidth retry)
```

> **Why this exact order is mandatory**:
> - **Unpack (Stage 3) MUST precede Route (Stage 4)**: Dagre positions the combined `(Host + Notes)` envelope, whereas edges must snap to the **real host node border** and route around unpacked Note boxes.
> - **Route (Stage 4) MUST precede Compact (Stage 5)**: Stage 5 only removes globally empty horizontal strips (rows containing *strictly* vertical pass-through shafts or whitespace, outside any terminal stub). Knowing where horizontal segments, stubs, and labels sit after Stage 4 guarantees zero box height distortion and zero route invalidation.

---

## 3. Stage Data Structures & Algorithms

### Stage 1: `measureGraphScene(scene: GraphScene): MeasuredGraphScene`

1. **`box` Node**:
   - `contentWidth = max(1, ...lines.map(stringCellWidth))`
   - If `borderless === true`: `width = contentWidth`, `height = max(1, lines.length)`.
   - Otherwise: `width = max(minWidth ?? 5, contentWidth + 4)` (1 border + 1 space padding per side), `height = max(3, lines.length + 2)`.
2. **`compartments` Node** (shared by `class` and `er`):
   - Compute per-column max widths across all `{ kind: 'columns' }` rows (`colWidths[k] = max(stringCellWidth(cell.text))`), using `colGap = row.colGap ?? 2`.
   - `rowWidth`: for `'single'`, `stringCellWidth(row.text)`; for `'columns'`, `sum(colWidths) + colGap * (colWidths.length - 1)`.
   - Omit empty `CompartmentSection`s (`section.rows.length === 0`). Between non-empty sections, allocate `1` divider row.
   - `width = max(minWidth ?? 8, maxRowWidth + 4)`
   - `height = sum(section.rows.length) + (nonEmptySections.length - 1) + 2` (top & bottom borders).
3. **`group` Node**:
   - `headerRows = 1 + (group.sublabel ? 1 : 0)` (drawn inside top of group frame).
   - `minOuterWidth = max(10, stringCellWidth(group.label) + 4, group.sublabel ? stringCellWidth(group.sublabel) + 4 : 0)`.
   - `minOuterHeight = headerRows + 2`.
4. **`GraphSceneNote`**:
   - `width = max(5, max(...lines.map(stringCellWidth)) + 4)`
   - `height = max(3, lines.length + 2)`.
5. **Multi-Edge Port Capacity Sizing (Prevents Endpoint Stacking on Narrow Walls)**:
   - Count visible incident edges per node along the primary flow sides (`top`/`bottom` when `direction` is `TB`/`BT`; `left`/`right` when `direction` is `LR`/`RL`; self-edges count `+1` on two adjacent sides or `+2` on one side).
   - For $k$ edges attaching to the same wall, ports must exclude the 2 corner cells and leave at least `1` blank cell between adjacent ports, requiring minimum outer wall length:
     $$\text{minWallSpan}(k) = \begin{cases} 3 & k \le 1 \\ 2k + 1 & k \ge 2 \end{cases}$$
   - In `LR` / `RL` layouts, enforce `node.height = max(intrinsicHeight, minWallSpan(max(inDegree, outDegree)))` (e.g., a single-line box with 2 outgoing edges grows from height `3` to `5`; 3 outgoing edges grows to `7`).
   - In `TB` / `BT` layouts, enforce `node.width = max(intrinsicWidth, minWallSpan(max(inDegree, outDegree)))` (plus extra clearance when `startLabel`/`endLabel` multiplicities coexist on the same wall).

---

### Stage 2: `solveEnvelopeDagre(measured: MeasuredGraphScene): SolvedEnvelopeGraph`

#### 2.1 Pre-Dagre Note Envelope Expansion
For each concrete host node `u`, collect attached notes grouped by `placement` (`left`, `right`, `top`, `bottom`), with `NOTE_GAP = 2`:
- Stack multiple notes on the same side along the orthogonal axis with `1` cell gap between them.
- Compute side expansions:
  - `padLeft = leftNotes.length ? max(n.width) + NOTE_GAP : 0`
  - `padRight = rightNotes.length ? max(n.width) + NOTE_GAP : 0`
  - `padTop = topNotes.length ? sum(n.height) + NOTE_GAP * topNotes.length : 0`
  - `padBottom = bottomNotes.length ? sum(n.height) + NOTE_GAP * bottomNotes.length : 0`
- Register `u` in Dagre with envelope dimensions:
  - `envWidth = max(u.width + padLeft + padRight, topBottomMaxNoteWidth)`
  - `envHeight = max(u.height + padTop + padBottom, leftRightTotalNoteHeight)`
- Record `{ padLeft, padRight, padTop, padBottom }` on `u` so Stage 3 recovers the exact host box inside the solved envelope.

#### 2.2 Compound Hierarchy & Group Edge Handling
Build a compound multigraph (`createLayoutGraph({ multigraph: true, directed: true, compound: true })`):
1. Register all nodes and `g.setParent(node.id, node.parentId)` when `parentId` exists.
2. For each `group`, set `margint = group.headerRows + 1`, `marginb = 1`, `marginl = 2`, `marginr = 2` so Dagre reserves room for the group title/sublabel above child nodes.
3. Classify every visible edge (`stroke !== 'invis'`):
   - **Case A — Ancestor ↔ Descendant (`isAncestor(from, to) || isAncestor(to, from)`)**:
     - Do **not** add to Dagre (avoids compound cycle crash). Add `2` cells to `margint`/`marginb` on the descendant node and push the edge to `deferredEdges` for post-Dagre routing in Stage 4.
   - **Case B — Endpoint is a non-empty `group` (and not Case A)**:
     - Find `firstLeafDescendant(groupId)`. Add an invisible layout-only ranking edge (`isRankingProxy: true`) connected to `firstLeafDescendant` so Dagre orders ranks properly, while keeping the real `GraphSceneEdge` in `deferredGroupEdges` so Stage 4 snaps its visible route to the outer `group` frame.
   - **Case C — Standard Node ↔ Node edge**:
     - Compute `startSpan = endpointMarkerSpan(edge.startMarker)`, `endSpan = endpointMarkerSpan(edge.endMarker)`.
     - Compute required clearance along primary rank axis:
       `requiredSpan = startSpan + endSpan + (edge.label ? 1 : 0) + (edge.startLabel ? 1 : 0) + (edge.endLabel ? 1 : 0) + 1`
     - If `edge.splitWithDummy`:
       - Insert dummy node `dummy:${edge.id}` (`width: max(1, labelWidth)`, `height: 1`, `isDummy: true`).
       - Add `from -> dummy` (`minlen: max(1, ceil((startSpan + (startLabel ? 1 : 0)) / ranksep))`) and `dummy -> to` (`minlen: max(1, ceil((endSpan + (endLabel ? 1 : 0)) / ranksep))`).
     - Else:
       - Add direct Dagre edge `from -> to` with `width: max(1, labelWidth)`, `height: edge.label ? 1 : 0`, `minlen: max(1, ceil(requiredSpan / ranksep))`.

#### 2.3 Spacing Constants & `maxWidth` Compact Pass
- `maxMarkerSpan = max(1, ...edges.flatMap(e => [span(e.startMarker), span(e.endMarker)]))`
- Standard pass: `ranksep = max(3, maxMarkerSpan * 2 + 1)`, `nodesep = 4`, `edgesep = 2`.
- **`maxWidth` compact retry**: When `opts.maxWidth` is set and the resulting `TextDiagramPlan.width > opts.maxWidth`, re-run Stages 2–6 once with tightened horizontal spacing (`nodesep = 2`, `edgesep = 1`, `NOTE_GAP = 1`). If `plan.width` still exceeds `opts.maxWidth`, return the uncropped plan and emit `logger.warn(...)`.

---

### Stage 3: `unpackEnvelopes(solved: SolvedEnvelopeGraph): UnpackedBoxScene`

1. Convert each solved node `v` from Dagre center `(v.x, v.y)` to envelope integer bounds:
   - `envLeft = Math.round(v.x - envWidth / 2)`, `envTop = Math.round(v.y - envHeight / 2)`.
2. Extract the **host `GridBox`**:
   - `left = envLeft + padLeft`, `top = envTop + padTop`
   - `right = left + hostWidth - 1`, `bottom = top + hostHeight - 1`
   - `centerX = left + Math.floor(hostWidth / 2)`, `centerY = top + Math.floor(hostHeight / 2)`.
3. Place attached `Note` boxes at exact offsets relative to the host `GridBox`:
   - `left`: `note.right = host.left - NOTE_GAP - 1`
   - `right`: `note.left = host.right + NOTE_GAP + 1`
   - `top`: `note.bottom = host.top - NOTE_GAP - 1`
   - `bottom`: `note.top = host.bottom + NOTE_GAP + 1`.
4. Expand every `group` `GridBox` bottom-up (post-order from deepest child group to root group) so `group` bounds strictly enclose all child host boxes **and** child Note boxes with at least `headerRows` rows clear inside the top border and `1` cell margin on left/right/bottom.

---

### Stage 4: `routeSceneEdges(unpacked: UnpackedBoxScene): RoutedGraphScene`

1. **Raw Polyline Assembly**:
   - Standard direct edge: `edge.points.map(roundPoint)`.
   - `splitWithDummy` edge: `[...startEdge.points, { x: dummy.x, y: dummy.y }, ...endEdge.points].map(roundPoint)`, with `rawLabelPoint = roundPoint({ x: dummy.x, y: dummy.y })`.
   - `deferredEdges` / `deferredGroupEdges`: orthogonal L-shape or U-channel connecting `sourceBox` and `targetBox` outer borders (`directOrthogonalRoute(sourceBox, targetBox, direction)`).
2. **Orthogonalization & Multi-Port Wall Assignment (`assignWallPorts`)**:
   - `r1 = manhattanize(rawPoints)`
   - Determine exit wall (`top | bottom | left | right`) on `sourceBox` and entry wall on `targetBox` from each edge's approach vector.
   - **Distinct port allocation**: Group all edge endpoints sharing the same `(nodeId, wall)`. Sort them monotonically by their approach coordinate (or opposite endpoint center as tie-breaker), and assign distinct non-corner cells in `[wallStart + 1 .. wallEnd - 1]` with step $\ge 2$ cells (guaranteed feasible by Stage 1's `2k + 1` sizing!). Never independently `clamp` multiple edges onto the same `(x, y)` port cell.
   - `r2 = manhattanize(withAssignedEndpointCells)`
   - `r3 = simplifyRoute(r2)` (removes duplicate and collinear intermediate points).
3. **Dynamic Endpoint Approach Preservation (`preserveEndpointApproach`)**:
   - Let `startReq = Math.max(1, endpointMarkerSpan(edge.startMarker))` and `endReq = Math.max(1, endpointMarkerSpan(edge.endMarker))`.
   - Check the final segment `[prev, end]` against `targetBox`:
     - Let `outwardVec` be the unit vector pointing orthogonally *away* from `targetBox` at `end` (e.g., `(0, -1)` if `end.y === targetBox.top - 1`).
     - Required stub outer point is `stubStart = { x: end.x + outwardVec.x * (endReq - 1), y: end.y + outwardVec.y * (endReq - 1) }`, and the approach bend must sit at least 1 cell further out (`approachBend = { x: end.x + outwardVec.x * endReq, y: end.y + outwardVec.y * endReq }`) whenever the previous segment runs parallel to the target border!
     - Symmetrically enforce `startReq` at `[start, next]` leaving `sourceBox`.
   - Re-run `simplifyRoute` while keeping stub bends intact.
4. **Edge & Endpoint Label Placement (Zero Marker Overwrite)**:
   - **Center `label`**:
     - Candidate `p = rawLabelPoint ?? midpoint(route)`.
     - Clamp `p` off any cell occupied by `startMarker` (`0 .. startReq - 1` from `route[0]`) or `endMarker` (`0 .. endReq - 1` from `route[last]`). If the entire segment is shorter than `startReq + endReq + 1` (e.g., tight rank), shift `p.x` sideward off the vertical shaft (`p.x + Math.ceil(stringCellWidth(label) / 2) + 2`) instead of overwriting an arrowhead or cardinality glyph!
   - **`startLabel` / `endLabel` (UML multiplicities)**:
     - Offset perpendicular to the terminal stub by `1` cell, and offset inward along the stub past `startReq` / `endReq` cells so multiplicity text never collides with `'◆'`, `'◇'`, `'▷'`, or box borders.

---

### Stage 5: `compactSceneGaps(routed: RoutedGraphScene): CompactedGraphScene`

Even with small `ranksep`, Dagre's `splitWithDummy` two-rank edges and compound `group` border dummy nodes frequently introduce 8–12 rows of empty vertical space. Stage 5 removes this bloat using **Pure Empty-Slice Strip Removal** — a strictly monotonic global coordinate transform that **never** changes any box's height and **never** invalidates any orthogonal route.

#### Collapsible Row Criterion (Necessary & Sufficient)
Across the entire canvas width ($-\infty < x < +\infty$), a row $y$ is marked **occupied** (`occupiedRows.add(y)`) if ANY of the following holds:
1. Any concrete node (`box`, `compartments`) or `Note` box covers $y$ (`box.top <= y <= box.bottom`).
2. Any `group` header band (`group.top .. group.top + group.headerRows`) or bottom border (`group.bottom - 1 .. group.bottom`) covers $y$.
3. Any horizontal route segment lies on row $y$ (`seg.from.y === y && seg.to.y === y`), plus a 1-row bend buffer when adjacent to a marker stub.
4. Any terminal marker stub covers $y$ (the `startReq` cells from `route[0]` and `endReq` cells into `route[last]`), preserving 2-cell vertical ER markers (`○` + `╤`/`╧`) intact.
5. Any `edge.label`, `edge.startLabel`, or `edge.endLabel` lies on row $y$.

Every row $y \notin \text{occupiedRows}$ is a **pure pass-through slice** (across the entire X-axis it contains only vertical shaft characters `│`/`┆` or whitespace).

#### Strictly Monotonic Strip Folding
- Scan integer rows from `minY` to `maxY`:
  - Every occupied row advances `outY` by `1` (`node.bottom - node.top` is 100% invariant for all concrete boxes and notes!).
  - In any maximal contiguous run of unoccupied rows `[y_a .. y_b]` of length $L = y_b - y_a + 1$, keep at most `MAX_EMPTY_SLICE_RUN = 1` row (or `0` if zero vertical shafts cross that strip and gap $\ge 2$ is already provided by adjacent borders, keeping minimum inter-rank visual gap of `2` rows between box borders) and fold the remaining $L - \text{kept}$ rows uniformly across all $y > y_b$.
- Apply `mapY(y)` uniformly to all box bounds, group bounds, route vertices, and label points. Because only pure vertical-shaft-only slices are shortened, zero corners move horizontally, zero boxes collide, and **zero post-compaction re-routing is ever needed**.

---

### Stage 6: `emitTextDiagramPlan(compacted: CompactedGraphScene): TextDiagramPlan`

1. Compute global `minX`, `minY` across all boxes, groups, notes, routes, and aligned text spans (`alignedLeft .. alignedLeft + stringCellWidth(text) - 1`).
2. Shift all coordinates by `dx = -minX`, `dy = -minY + (scene.title ? 2 : 0)`.
3. Emit ops with explicit layers:
   - `layer: 'bg'`: `group` boxes (`opaque: false`, `stroke`), followed by group `label` / `sublabel` `text` ops (`layer: 'bg'`).
   - `layer: 'edge'`: routed `line` ops (attaching `startMarker` only on first segment and `endMarker` only on last segment), followed by edge `label` / `startLabel` / `endLabel` `text` ops (`layer: 'edge'`).
   - `layer: 'node'`: concrete `box` / `compartments` (`opaque: true`, `dividers` for compartment separators) + their row `text` ops, and `Note` `box`es (`opaque: true`, `cornerStyle: 'round'`) + Note `text` ops.
   - `layer: 'overlay'`: optional diagram `title` centered at `y = 0`.
