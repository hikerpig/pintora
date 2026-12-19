import type { Point } from '@pintora/core'
import {
  getLayoutSolver,
  layoutSolverRegistry,
  makePositionedBox,
  routeManhattanEdges,
  type GraphLayoutInput,
  type PositionedBox,
} from '../index'

function assertAllSegmentsOrthogonal(points: Point[]) {
  expect(points.length).toBeGreaterThanOrEqual(2)
  for (let i = 0; i < points.length - 1; i++) {
    const dx = Math.abs(points[i + 1].x - points[i].x)
    const dy = Math.abs(points[i + 1].y - points[i].y)
    expect(dx <= 0.5 || dy <= 0.5).toBe(true)
  }
}

function segmentPiercesBox(a: Point, b: Point, box: PositionedBox, inset = 2): boolean {
  const minX = Math.min(a.x, b.x)
  const maxX = Math.max(a.x, b.x)
  const minY = Math.min(a.y, b.y)
  const maxY = Math.max(a.y, b.y)
  return maxX > box.left + inset && minX < box.right - inset && maxY > box.top + inset && minY < box.bottom - inset
}

describe('GraphLayoutSolver & Continuous ManhattanRouter', () => {
  it('registers default dagre solver in layoutSolverRegistry', () => {
    expect(layoutSolverRegistry.has('dagre')).toBe(true)
    const solver = getLayoutSolver('dagre')
    expect(solver.name).toBe('dagre')
  })

  it('snaps single-edge facing walls to a 0-bend straight line when narrow child sits below wide parent', () => {
    const input: GraphLayoutInput = {
      direction: 'TB',
      edgeRouting: 'ortho',
      nodesep: 40,
      edgesep: 20,
      ranksep: 80,
      nodes: [
        { id: 'Parent', kind: 'node', width: 200, height: 60 },
        { id: 'Child', kind: 'node', width: 80, height: 40 },
      ],
      edges: [{ id: 'e1', from: 'Parent', to: 'Child', startStubLength: 20, endStubLength: 36 }],
    }

    const nodeMap = new Map(input.nodes.map(n => [n.id, n]))
    // Narrow child slightly off-center horizontally beneath wide parent
    const nodeBoxes = new Map<string, PositionedBox>([
      ['Parent', makePositionedBox('Parent', 100, 20, 200, 60)],
      ['Child', makePositionedBox('Child', 130, 180, 80, 40)],
    ])

    const routed = routeManhattanEdges({
      input,
      nodeMap,
      nodeBoxes,
      noteBoxes: new Map(),
      notesByTarget: new Map(),
    })

    const edge = routed.get('e1')!
    expect(edge).toBeDefined()
    assertAllSegmentsOrthogonal(edge.points)
    expect(edge.points.length).toBe(2)
    expect(edge.points[0].x).toBeCloseTo(edge.points[1].x, 3)
    expect(edge.sourceSide).toBe('S')
    expect(edge.targetSide).toBe('N')
    expect(edge.sourceNormalRad).toBeCloseTo(Math.PI / 2)
    expect(edge.targetNormalRad).toBeCloseTo(-Math.PI / 2)
  })

  it('detours 3-rank edge A -> C cleanly around intermediate obstacle B and attached Notes', () => {
    const solver = getLayoutSolver('dagre')
    const out = solver.solve({
      direction: 'TB',
      edgeRouting: 'ortho',
      nodesep: 40,
      edgesep: 20,
      ranksep: 80,
      nodes: [
        { id: 'A', kind: 'node', width: 100, height: 50 },
        { id: 'B', kind: 'node', width: 120, height: 60 },
        { id: 'C', kind: 'node', width: 100, height: 50 },
      ],
      notes: [
        {
          id: 'noteB',
          targetId: 'B',
          placement: 'right',
          width: 90,
          height: 40,
          margin: 10,
        },
      ],
      edges: [
        { id: 'ab', from: 'A', to: 'B', startStubLength: 18, endStubLength: 18 },
        { id: 'bc', from: 'B', to: 'C', startStubLength: 18, endStubLength: 18 },
        { id: 'ac', from: 'A', to: 'C', startStubLength: 18, endStubLength: 18, labelSize: { width: 40, height: 16 } },
      ],
    })

    const boxB = out.nodes.get('B')!
    const noteB = out.notes.get('noteB')!
    expect(boxB).toBeDefined()
    expect(noteB).toBeDefined()

    const edgeAC = out.edges.get('ac')!
    assertAllSegmentsOrthogonal(edgeAC.points)

    for (let i = 0; i < edgeAC.points.length - 1; i++) {
      expect(segmentPiercesBox(edgeAC.points[i], edgeAC.points[i + 1], boxB)).toBe(false)
      expect(segmentPiercesBox(edgeAC.points[i], edgeAC.points[i + 1], noteB)).toBe(false)
    }
    expect(edgeAC.labelCenter).toBeDefined()
  })

  it('separates interleaved parallel edges A -> D and B -> C by >= orthoTrackGap and expands tight rank gaps', () => {
    const input: GraphLayoutInput = {
      direction: 'TB',
      edgeRouting: 'ortho',
      nodesep: 40,
      edgesep: 20,
      ranksep: 20,
      orthoTrackGap: 14,
      orthoCornerRadius: 6,
      nodes: [
        { id: 'A', kind: 'node', width: 80, height: 40 },
        { id: 'B', kind: 'node', width: 80, height: 40 },
        { id: 'C', kind: 'node', width: 80, height: 40 },
        { id: 'D', kind: 'node', width: 80, height: 40 },
      ],
      edges: [
        { id: 'ad', from: 'A', to: 'D', startStubLength: 36, endStubLength: 20 },
        { id: 'bc', from: 'B', to: 'C', startStubLength: 18, endStubLength: 18 },
        { id: 'ac', from: 'A', to: 'C', startStubLength: 36, endStubLength: 18 },
      ],
    }

    const nodeMap = new Map(input.nodes.map(n => [n.id, n]))
    // Intentionally tight initial vertical gap of 40px (< 36 + 20 + tracks) to force dynamic expansion
    const nodeBoxes = new Map<string, PositionedBox>([
      ['A', makePositionedBox('A', 0, 0, 80, 40)],
      ['B', makePositionedBox('B', 140, 0, 80, 40)],
      ['C', makePositionedBox('C', 0, 80, 80, 40)],
      ['D', makePositionedBox('D', 140, 80, 80, 40)],
    ])

    const routed = routeManhattanEdges({
      input,
      nodeMap,
      nodeBoxes,
      noteBoxes: new Map(),
      notesByTarget: new Map(),
    })

    const ad = routed.get('ad')!
    const bc = routed.get('bc')!
    assertAllSegmentsOrthogonal(ad.points)
    assertAllSegmentsOrthogonal(bc.points)

    // Interleaved horizontal segments ad.points[1..2] and bc.points[1..2] must sit on separated Y tracks
    const yAD = ad.points[1].y
    const yBC = bc.points[1].y
    expect(Math.abs(yAD - yBC)).toBeGreaterThanOrEqual(14 - 0.01)

    // ER 36px start stub + 6px corner allowance preserved on A -> D
    expect(ad.points[1].y - ad.points[0].y).toBeGreaterThanOrEqual(36)
    // 20px end stub preserved on A -> D after dynamic downstream shift of D
    const shiftedD = nodeBoxes.get('D')!
    expect(shiftedD.top).toBeGreaterThan(80)
    expect(ad.points[ad.points.length - 1].y).toBeCloseTo(shiftedD.top, 3)
    expect(ad.points[ad.points.length - 1].y - ad.points[ad.points.length - 2].y).toBeGreaterThanOrEqual(20)
  })

  it('projects ports onto diamond vertices and ellipse perimeter cleanly', () => {
    const input: GraphLayoutInput = {
      direction: 'TB',
      edgeRouting: 'ortho',
      nodesep: 40,
      edgesep: 20,
      ranksep: 80,
      nodes: [
        { id: 'Dia', kind: 'node', width: 100, height: 60, shape: 'diamond' },
        { id: 'Ell1', kind: 'node', width: 120, height: 60, shape: 'ellipse' },
        { id: 'Ell2', kind: 'node', width: 120, height: 60, shape: 'ellipse' },
      ],
      edges: [
        { id: 'e1', from: 'Dia', to: 'Ell1' },
        { id: 'e2', from: 'Ell2', to: 'Ell1' },
      ],
    }

    const nodeMap = new Map(input.nodes.map(n => [n.id, n]))
    const nodeBoxes = new Map<string, PositionedBox>([
      ['Dia', makePositionedBox('Dia', 40, 0, 100, 60)],
      ['Ell2', makePositionedBox('Ell2', 180, 0, 120, 60)],
      ['Ell1', makePositionedBox('Ell1', 100, 160, 120, 60)],
    ])

    const routed = routeManhattanEdges({
      input,
      nodeMap,
      nodeBoxes,
      noteBoxes: new Map(),
      notesByTarget: new Map(),
    })

    const e1 = routed.get('e1')!
    const diaBox = nodeBoxes.get('Dia')!
    // Diamond 'S' port snaps strictly to bottom cardinal vertex
    expect(e1.points[0]).toEqual({ x: diaBox.x, y: diaBox.bottom })

    // Ellipse 'N' port lies strictly on the ellipse perimeter equation (dx/rx)^2 + (dy/ry)^2 = 1
    const ellBox = nodeBoxes.get('Ell1')!
    const endPt = e1.points[e1.points.length - 1]
    const rx = ellBox.width / 2
    const ry = ellBox.height / 2
    const normEq = Math.pow((endPt.x - ellBox.x) / rx, 2) + Math.pow((endPt.y - ellBox.y) / ry, 2)
    expect(normEq).toBeCloseTo(1, 5)
  })

  it('handles compound groups, ancestor-descendant edges, and endpoint multiplicity labels', () => {
    const solver = getLayoutSolver('dagre')
    const out = solver.solve({
      direction: 'TB',
      edgeRouting: 'ortho',
      nodesep: 40,
      edgesep: 20,
      ranksep: 70,
      nodes: [
        { id: 'Pkg', kind: 'group', width: 80, height: 40, minWidth: 100 },
        { id: 'Child', kind: 'node', parentId: 'Pkg', width: 90, height: 44 },
        { id: 'Ext', kind: 'node', width: 90, height: 44 },
      ],
      edges: [
        {
          id: 'child-to-pkg',
          from: 'Child',
          to: 'Pkg',
          startLabelSize: { width: 12, height: 14 },
          endLabelSize: { width: 24, height: 14 },
        },
        { id: 'pkg-to-ext', from: 'Pkg', to: 'Ext' },
      ],
    })

    const pkgBox = out.nodes.get('Pkg')!
    const childBox = out.nodes.get('Child')!
    expect(pkgBox.left).toBeLessThan(childBox.left)
    expect(pkgBox.right).toBeGreaterThan(childBox.right)
    expect(pkgBox.top).toBeLessThan(childBox.top)
    expect(pkgBox.bottom).toBeGreaterThan(childBox.bottom)

    const crossEdge = out.edges.get('child-to-pkg')!
    assertAllSegmentsOrthogonal(crossEdge.points)
    expect(crossEdge.startLabelAnchor).toBeDefined()
    expect(crossEdge.endLabelAnchor).toBeDefined()
  })

  it('keeps edges and center labels clear of unrelated sibling groups and header strips', () => {
    const input = {
      direction: 'TB' as const,
      edgeRouting: 'ortho' as const,
      nodesep: 40,
      edgesep: 20,
      ranksep: 60,
      nodes: [
        { id: 'Src', kind: 'node' as const, width: 80, height: 40 },
        { id: 'MidGroup', kind: 'group' as const, width: 180, height: 90, headerHeight: 20 },
        { id: 'MidChild', kind: 'node' as const, parentId: 'MidGroup', width: 80, height: 40 },
        { id: 'Dst', kind: 'node' as const, width: 100, height: 40 },
      ],
      edges: [
        {
          id: 'skip',
          from: 'Src',
          to: 'Dst',
          labelSize: { width: 160, height: 16 },
        },
      ],
    }
    const nodeMap = new Map(input.nodes.map(n => [n.id, n]))
    const nodeBoxes = new Map([
      ['Src', makePositionedBox('Src', 160, 0, 80, 40)],
      ['MidGroup', makePositionedBox('MidGroup', 140, 120, 180, 90)],
      ['MidChild', makePositionedBox('MidChild', 160, 150, 80, 40)],
      ['Dst', makePositionedBox('Dst', 20, 280, 100, 40)],
    ])
    const edges = routeManhattanEdges({
      input,
      nodeMap,
      nodeBoxes,
      noteBoxes: new Map(),
      notesByTarget: new Map(),
    })

    const e = edges.get('skip')!
    assertAllSegmentsOrthogonal(e.points)
    const midBox = nodeBoxes.get('MidGroup')!
    // No routed segment should pierce the interior of unrelated sibling MidGroup
    for (let i = 0; i < e.points.length - 1; i++) {
      const a = e.points[i]
      const b = e.points[i + 1]
      const minX = Math.min(a.x, b.x)
      const maxX = Math.max(a.x, b.x)
      const minY = Math.min(a.y, b.y)
      const maxY = Math.max(a.y, b.y)
      const overlapsX = maxX > midBox.left && minX < midBox.right
      const overlapsY = maxY > midBox.top && minY < midBox.bottom
      expect(overlapsX && overlapsY).toBe(false)
    }
    // Center label should not overlap MidGroup's header strip
    const lc = e.labelCenter!
    expect(lc).toBeDefined()
    const lblHitsHeader =
      lc.x + 80 > midBox.left && lc.x - 80 < midBox.right && lc.y + 8 > midBox.top && lc.y - 8 < midBox.top + 24
    expect(lblHitsHeader).toBe(false)
  })
})
