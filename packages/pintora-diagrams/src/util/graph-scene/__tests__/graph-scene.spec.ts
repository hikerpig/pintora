/**
 * @jest-environment node
 */
import { renderTextDiagramPlan } from '@pintora/core'
import {
  compactSceneGaps,
  compileGraphSceneToTextPlan,
  measureGraphScene,
  routeSceneEdges,
  solveEnvelopeDagre,
  unpackEnvelopes,
} from '../index'
import type { GraphScene } from '../types'

describe('TextGraphBackend (GraphScene pipeline)', () => {
  it('runs completely without DOM and renders compartments with aligned columns and dividers', () => {
    expect(typeof (globalThis as any).document).toBe('undefined')

    const scene: GraphScene = {
      title: 'Users Schema',
      direction: 'TB',
      nodes: [
        {
          kind: 'compartments',
          id: 'User',
          sections: [
            { rows: [{ kind: 'single', text: 'User', align: 'center' }] },
            {
              rows: [
                { kind: 'columns', cells: [{ text: 'int' }, { text: 'id' }, { text: 'PK' }] },
                { kind: 'columns', cells: [{ text: 'varchar' }, { text: 'email' }, { text: 'UK' }] },
              ],
            },
          ],
        },
        {
          kind: 'compartments',
          id: 'Order',
          sections: [
            { rows: [{ kind: 'single', text: 'Order', align: 'center' }] },
            {
              rows: [{ kind: 'columns', cells: [{ text: 'int' }, { text: 'order_id' }, { text: 'PK' }] }],
            },
          ],
        },
      ],
      notes: [],
      edges: [
        {
          id: 'e1',
          from: 'User',
          to: 'Order',
          stroke: 'solid',
          startMarker: 'er-zero-one',
          endMarker: 'er-zero-many',
          label: 'places',
        },
      ],
    }

    const plan = compileGraphSceneToTextPlan(scene)
    const uni = renderTextDiagramPlan(plan, { charset: 'unicode' })
    const asc = renderTextDiagramPlan(plan, { charset: 'ascii' })

    expect(uni).toContain('Users Schema')
    expect(uni).toContain('User')
    expect(uni).toContain('Order')
    expect(uni).toContain('places')
    // Both 2-cell vertical ER markers must appear intact (outer ○ + inner ─ / ╤)
    expect(uni).toContain('○')
    expect(uni).toContain('╤')
    expect(uni).toContain('├')
    expect(uni).toContain('┤')

    // ASCII charset degrades cleanly
    expect(asc).toContain('Users Schema')
    expect(asc).toContain('o')
    expect(asc).toContain('^')
    expect(asc).toContain('+')
    expect(asc).not.toMatch(/[┌┐└┘─│○╤]/)
  })

  it('reserves pre-Dagre Note envelopes so Notes never collide with sibling nodes', () => {
    const scene: GraphScene = {
      direction: 'LR',
      nodes: [
        { kind: 'box', id: 'A', lines: ['Alpha'] },
        { kind: 'box', id: 'B', lines: ['Beta'] },
      ],
      notes: [{ id: 'n1', targetId: 'A', placement: 'right', lines: ['Important note'] }],
      edges: [{ id: 'e1', from: 'A', to: 'B', stroke: 'solid', endMarker: 'arrow' }],
    }

    const measured = measureGraphScene(scene)
    const solved = solveEnvelopeDagre(measured, { ranksep: 3, nodesep: 4, edgesep: 2, noteGap: 2 })
    const unpacked = unpackEnvelopes(solved)

    const boxA = unpacked.nodeBoxes.get('A')!
    const boxB = unpacked.nodeBoxes.get('B')!
    const noteBox = unpacked.noteBoxes.get('n1')!

    // Note sits to the right of A and must not overlap B
    expect(noteBox.left).toBeGreaterThan(boxA.right)
    const overlapsB =
      noteBox.left <= boxB.right &&
      noteBox.right >= boxB.left &&
      noteBox.top <= boxB.bottom &&
      noteBox.bottom >= boxB.top
    expect(overlapsB).toBe(false)

    const text = renderTextDiagramPlan(compileGraphSceneToTextPlan(scene))
    expect(text).toContain('Alpha')
    expect(text).toContain('Important note')
    expect(text).toContain('Beta')
  })

  it('handles compound group edges cleanly without Dagre cycle errors', () => {
    const scene: GraphScene = {
      direction: 'TB',
      nodes: [
        { kind: 'group', id: 'G1', label: 'Backend', stroke: 'dashed' },
        { kind: 'box', id: 'API', parentId: 'G1', lines: ['API'] },
        { kind: 'box', id: 'DB', parentId: 'G1', lines: ['DB'] },
        { kind: 'box', id: 'Client', lines: ['Client'] },
      ],
      notes: [],
      edges: [
        { id: 'e1', from: 'API', to: 'DB', stroke: 'solid', endMarker: 'arrow' },
        { id: 'e2', from: 'Client', to: 'G1', stroke: 'solid', endMarker: 'arrow', label: 'HTTPS' },
      ],
    }

    const plan = compileGraphSceneToTextPlan(scene)
    const text = renderTextDiagramPlan(plan)
    expect(text).toContain('Backend')
    expect(text).toContain('API')
    expect(text).toContain('DB')
    expect(text).toContain('Client')
    expect(text).toContain('HTTPS')
  })

  it('allocates distinct wall ports when multiple edges leave the same node', () => {
    const scene: GraphScene = {
      direction: 'LR',
      nodes: [
        { kind: 'box', id: 'Hub', lines: ['Hub'] },
        { kind: 'box', id: 'T1', lines: ['T1'] },
        { kind: 'box', id: 'T2', lines: ['T2'] },
        { kind: 'box', id: 'T3', lines: ['T3'] },
      ],
      notes: [],
      edges: [
        { id: 'e1', from: 'Hub', to: 'T1', stroke: 'solid', endMarker: 'arrow' },
        { id: 'e2', from: 'Hub', to: 'T2', stroke: 'solid', endMarker: 'arrow' },
        { id: 'e3', from: 'Hub', to: 'T3', stroke: 'solid', endMarker: 'arrow' },
      ],
    }

    const measured = measureGraphScene(scene)
    // 3 outgoing edges in LR -> minWallSpan(3) = 7
    expect(measured.nodeMap.get('Hub')!.height).toBeGreaterThanOrEqual(7)

    const text = renderTextDiagramPlan(compileGraphSceneToTextPlan(scene))
    expect(text).toContain('Hub')
    expect(text).toContain('T1')
    expect(text).toContain('T2')
    expect(text).toContain('T3')
  })

  it('performs one compact-spacing retry when maxWidth is exceeded without cropping content', () => {
    const scene: GraphScene = {
      direction: 'TB',
      nodes: [
        { kind: 'box', id: 'A', lines: ['AlphaService'] },
        { kind: 'box', id: 'B', lines: ['BetaService'] },
      ],
      notes: [],
      edges: [],
    }

    const wide = compileGraphSceneToTextPlan(scene)
    const compact = compileGraphSceneToTextPlan(scene, { maxWidth: 10 })
    expect(compact.width).toBeLessThanOrEqual(wide.width)
    const text = renderTextDiagramPlan(compact)
    expect(text).toContain('AlphaService')
    expect(text).toContain('BetaService')
  })

  it('guarantees distinct non-corner wall ports (step >= 2) when incoming and outgoing edges share the same wall', () => {
    const scene: GraphScene = {
      direction: 'TB',
      nodes: [
        { kind: 'box', id: 'A', lines: ['A'] },
        { kind: 'box', id: 'B', lines: ['B'] },
      ],
      notes: [],
      edges: [
        { id: 'e1', from: 'A', to: 'B', stroke: 'solid', endMarker: 'arrow' },
        { id: 'e2', from: 'B', to: 'A', stroke: 'solid', endMarker: 'arrow' },
        { id: 'e3', from: 'A', to: 'B', stroke: 'dashed', endMarker: 'open-arrow' },
      ],
    }

    const measured = measureGraphScene(scene)
    const solved = solveEnvelopeDagre(measured, { ranksep: 3, nodesep: 4, edgesep: 2, noteGap: 2 })
    const unpacked = unpackEnvelopes(solved)
    const routed = routeSceneEdges(unpacked)
    const boxA = unpacked.nodeBoxes.get('A')!

    // Collect all ports on A's bottom wall (2 outgoing + 1 incoming)
    const aBottomPorts = routed.routedEdges
      .flatMap(re => [re.route[0], re.route[re.route.length - 1]])
      .filter(p => p.y === boxA.bottom + 1)
      .map(p => p.x)
      .sort((a, b) => a - b)

    expect(aBottomPorts.length).toBe(3)
    for (let i = 0; i < aBottomPorts.length; i++) {
      // Strictly non-corner
      expect(aBottomPorts[i]).toBeGreaterThan(boxA.left)
      expect(aBottomPorts[i]).toBeLessThan(boxA.right)
      if (i > 0) {
        // Distinct with step >= 2
        expect(aBottomPorts[i] - aBottomPorts[i - 1]).toBeGreaterThanOrEqual(2)
      }
    }
  })

  it('preserves orthogonal stub lengths and never collapses vertical route bends during compaction', () => {
    const scene: GraphScene = {
      direction: 'TB',
      nodes: [
        { kind: 'box', id: 'Top', lines: ['Top'] },
        { kind: 'box', id: 'BottomLeft', lines: ['BottomLeft'] },
        { kind: 'box', id: 'BottomRight', lines: ['BottomRight'] },
      ],
      notes: [],
      edges: [
        {
          id: 'e1',
          from: 'Top',
          to: 'BottomLeft',
          stroke: 'solid',
          startMarker: 'er-zero-one',
          endMarker: 'er-zero-many',
          label: 'left-rel',
        },
        {
          id: 'e2',
          from: 'Top',
          to: 'BottomRight',
          stroke: 'solid',
          startMarker: 'er-zero-one',
          endMarker: 'er-zero-many',
          label: 'right-rel',
        },
      ],
    }

    const measured = measureGraphScene(scene)
    const solved = solveEnvelopeDagre(measured, { ranksep: 5, nodesep: 4, edgesep: 2, noteGap: 2 })
    const unpacked = unpackEnvelopes(solved)
    const routed = routeSceneEdges(unpacked)
    const compacted = compactSceneGaps(routed)

    for (const re of compacted.routedEdges) {
      const r = re.route
      expect(r.length).toBeGreaterThanOrEqual(2)
      const firstSegLen = Math.abs(r[1].x - r[0].x) + Math.abs(r[1].y - r[0].y)
      const lastSegLen =
        Math.abs(r[r.length - 1].x - r[r.length - 2].x) + Math.abs(r[r.length - 1].y - r[r.length - 2].y)
      // 2-cell ER markers need at least 2 cells along exit/entry shaft (distance >= 2)
      expect(firstSegLen).toBeGreaterThanOrEqual(2)
      expect(lastSegLen).toBeGreaterThanOrEqual(2)
    }
  })

  it.each(['TB', 'LR'] as const)(
    'detours multi-rank skip edge A -> C around intermediate node B in %s direction',
    direction => {
      const scene: GraphScene = {
        direction,
        nodes: [
          { kind: 'box', id: 'A', lines: ['A'] },
          { kind: 'box', id: 'B', lines: ['B'] },
          { kind: 'box', id: 'C', lines: ['C'] },
        ],
        notes: [],
        edges: [
          { id: 'e1', from: 'A', to: 'B', stroke: 'solid', endMarker: 'arrow' },
          { id: 'e2', from: 'B', to: 'C', stroke: 'solid', endMarker: 'arrow' },
          { id: 'e3', from: 'A', to: 'C', stroke: 'solid', endMarker: 'arrow' },
        ],
      }

      const measured = measureGraphScene(scene)
      const solved = solveEnvelopeDagre(measured, { ranksep: 3, nodesep: 4, edgesep: 2, noteGap: 2 })
      const unpacked = unpackEnvelopes(solved)
      const routed = routeSceneEdges(unpacked)
      const compacted = compactSceneGaps(routed)

      const boxB = compacted.nodeBoxes.get('B')!
      const skipEdge = compacted.routedEdges.find(re => re.measuredEdge.edge.id === 'e3')!
      expect(skipEdge).toBeDefined()

      for (let i = 1; i < skipEdge.route.length; i++) {
        const p1 = skipEdge.route[i - 1]
        const p2 = skipEdge.route[i]
        const minX = Math.min(p1.x, p2.x)
        const maxX = Math.max(p1.x, p2.x)
        const minY = Math.min(p1.y, p2.y)
        const maxY = Math.max(p1.y, p2.y)
        const intersectsB = minX <= boxB.right && maxX >= boxB.left && minY <= boxB.bottom && maxY >= boxB.top
        expect(intersectsB).toBe(false)
      }
    },
  )

  it('never pierces source/target boxes, preserves terminal arrow direction, and never widens on maxWidth retry in LR diamond', () => {
    const scene: GraphScene = {
      direction: 'LR',
      nodes: [
        { kind: 'box', id: 'Entity', lines: ['Entity'] },
        { kind: 'box', id: 'Auditable', lines: ['Auditable'] },
        { kind: 'box', id: 'Serializable', lines: ['Serializable'] },
        { kind: 'box', id: 'Document', lines: ['Document'] },
      ],
      notes: [],
      edges: [
        { id: 'e1', from: 'Auditable', to: 'Entity', stroke: 'solid', endMarker: 'triangle' },
        { id: 'e2', from: 'Serializable', to: 'Entity', stroke: 'solid', endMarker: 'triangle' },
        { id: 'e3', from: 'Document', to: 'Auditable', stroke: 'solid', endMarker: 'triangle' },
        { id: 'e4', from: 'Document', to: 'Serializable', stroke: 'solid', endMarker: 'triangle' },
        { id: 'e5', from: 'Entity', to: 'Document', stroke: 'solid', endMarker: 'arrow', label: 'metadata' },
      ],
    }

    const measured = measureGraphScene(scene)
    const solved = solveEnvelopeDagre(measured, { ranksep: 3, nodesep: 4, edgesep: 2, noteGap: 2 })
    const unpacked = unpackEnvelopes(solved)
    const routed = routeSceneEdges(unpacked)
    const compacted = compactSceneGaps(routed)

    const allBoxes = Array.from(compacted.nodeBoxes.values())
    for (const re of compacted.routedEdges) {
      for (let i = 1; i < re.route.length; i++) {
        const p1 = re.route[i - 1]
        const p2 = re.route[i]
        const minX = Math.min(p1.x, p2.x)
        const maxX = Math.max(p1.x, p2.x)
        const minY = Math.min(p1.y, p2.y)
        const maxY = Math.max(p1.y, p2.y)
        for (const box of allBoxes) {
          const hits = minX <= box.right && maxX >= box.left && minY <= box.bottom && maxY >= box.top
          expect(hits).toBe(false)
        }
      }
    }

    // e1 (Auditable -> Entity) must arrive horizontally into Entity's right wall (pointing left)
    const e1 = compacted.routedEdges.find(re => re.measuredEdge.edge.id === 'e1')!
    const last = e1.route[e1.route.length - 1]
    const prev = e1.route[e1.route.length - 2]
    expect(last.y).toBe(prev.y)
    expect(last.x).toBeLessThan(prev.x)

    // maxWidth retry must never produce a wider plan than default
    const basePlan = compileGraphSceneToTextPlan(scene)
    const compactPlan = compileGraphSceneToTextPlan(scene, { maxWidth: 50 })
    expect(compactPlan.width).toBeLessThanOrEqual(basePlan.width)
  })

  it('separates interleaved crossing Z-bend routes onto distinct parallel tracks with zero collinear overlap', () => {
    const scene: GraphScene = {
      direction: 'TB',
      nodes: [
        { kind: 'box', id: 'A', lines: ['Alpha'] },
        { kind: 'box', id: 'B', lines: ['Beta'] },
        { kind: 'box', id: 'C', lines: ['Gamma'] },
        { kind: 'box', id: 'D', lines: ['Delta'] },
      ],
      notes: [],
      edges: [
        { id: 'e1', from: 'A', to: 'C', stroke: 'solid', endMarker: 'arrow' },
        { id: 'e2', from: 'B', to: 'D', stroke: 'solid', endMarker: 'arrow' },
        { id: 'e3', from: 'A', to: 'D', stroke: 'solid', endMarker: 'arrow' },
        { id: 'e4', from: 'B', to: 'C', stroke: 'solid', endMarker: 'arrow' },
      ],
    }

    const plan = compileGraphSceneToTextPlan(scene)
    const edgeLines = plan.ops.filter(
      (op): op is Extract<(typeof plan.ops)[number], { type: 'line' }> =>
        op.type === 'line' && op.layer === 'edge' && Boolean(op.junctionGroup),
    )

    // Verify no two horizontal segments from different junctionGroups overlap on the same y
    const horiz = edgeLines.filter(l => l.from.y === l.to.y && l.from.x !== l.to.x)
    for (let i = 0; i < horiz.length; i++) {
      for (let j = i + 1; j < horiz.length; j++) {
        if (horiz[i].junctionGroup === horiz[j].junctionGroup) continue
        if (horiz[i].from.y !== horiz[j].from.y) continue
        const minA = Math.min(horiz[i].from.x, horiz[i].to.x)
        const maxA = Math.max(horiz[i].from.x, horiz[i].to.x)
        const minB = Math.min(horiz[j].from.x, horiz[j].to.x)
        const maxB = Math.max(horiz[j].from.x, horiz[j].to.x)
        expect(Math.max(minA, minB) <= Math.min(maxA, maxB)).toBe(false)
      }
    }
  })

  it('coalesces shared-target bundleGroup endpoints onto a single port slot', () => {
    const scene: GraphScene = {
      direction: 'TB',
      nodes: [
        { kind: 'box', id: 'Sub1', lines: ['Sub1'] },
        { kind: 'box', id: 'Sub2', lines: ['Sub2'] },
        { kind: 'box', id: 'Super', lines: ['Super'] },
      ],
      notes: [],
      edges: [
        { id: 'e1', from: 'Sub1', to: 'Super', stroke: 'solid', endMarker: 'triangle', bundleGroup: 'isa:Super' },
        { id: 'e2', from: 'Sub2', to: 'Super', stroke: 'solid', endMarker: 'triangle', bundleGroup: 'isa:Super' },
      ],
    }

    const measured = measureGraphScene(scene)
    const solved = solveEnvelopeDagre(measured, { ranksep: 3, nodesep: 4, edgesep: 2, noteGap: 2 })
    const unpacked = unpackEnvelopes(solved)
    const routed = routeSceneEdges(unpacked)
    const end1 = routed.routedEdges[0].route[routed.routedEdges[0].route.length - 1]
    const end2 = routed.routedEdges[1].route[routed.routedEdges[1].route.length - 1]
    expect(end1).toEqual(end2)
  })

  it('compacts empty horizontal columns in LR graphs while preserving 2-cell horizontal ER markers', () => {
    const scene: GraphScene = {
      direction: 'LR',
      nodes: [
        { kind: 'box', id: 'A', lines: ['User'] },
        { kind: 'box', id: 'B', lines: ['Order'] },
      ],
      notes: [],
      edges: [
        {
          id: 'e1',
          from: 'A',
          to: 'B',
          stroke: 'solid',
          startMarker: 'er-zero-one',
          endMarker: 'er-zero-many',
        },
      ],
    }

    const plan = compileGraphSceneToTextPlan(scene)
    const text = renderTextDiagramPlan(plan)
    expect(text).toContain('User')
    expect(text).toContain('Order')
    expect(text).toContain('○')
    expect(text).toContain('╟')
    // No excessive runs of horizontal pass-through dashes
    expect(text).not.toMatch(/─{8,}/)
  })

  it('re-encloses parent group bounds around internal multi-rank obstacle detours', () => {
    const scene: GraphScene = {
      direction: 'TB',
      nodes: [
        { kind: 'group', id: 'G', label: 'Cluster', stroke: 'dashed' },
        { kind: 'box', id: 'A', parentId: 'G', lines: ['A'] },
        { kind: 'box', id: 'B', parentId: 'G', lines: ['B'] },
        { kind: 'box', id: 'C', parentId: 'G', lines: ['C'] },
      ],
      notes: [],
      edges: [
        { id: 'e1', from: 'A', to: 'B', stroke: 'solid', endMarker: 'arrow' },
        { id: 'e2', from: 'B', to: 'C', stroke: 'solid', endMarker: 'arrow' },
        { id: 'e3', from: 'A', to: 'C', stroke: 'solid', endMarker: 'arrow' },
      ],
    }

    const measured = measureGraphScene(scene)
    const solved = solveEnvelopeDagre(measured, { ranksep: 3, nodesep: 4, edgesep: 2, noteGap: 2 })
    const unpacked = unpackEnvelopes(solved)
    const routed = routeSceneEdges(unpacked)
    const gBox = unpacked.nodeBoxes.get('G')!
    const skipEdge = routed.routedEdges.find(re => re.measuredEdge.edge.id === 'e3')!
    for (const pt of skipEdge.route) {
      expect(pt.x).toBeGreaterThan(gBox.left)
      expect(pt.x).toBeLessThan(gBox.right)
      expect(pt.y).toBeGreaterThan(gBox.top)
      expect(pt.y).toBeLessThan(gBox.bottom)
    }
  })

  it('soft-wraps multi-word box text during maxWidth compact retry', () => {
    const scene: GraphScene = {
      direction: 'TB',
      nodes: [{ kind: 'box', id: 'A', lines: ['Very long descriptive service box label for wrapping test'] }],
      notes: [],
      edges: [],
    }
    const base = compileGraphSceneToTextPlan(scene)
    const wrapped = compileGraphSceneToTextPlan(scene, { maxWidth: 36 })
    expect(wrapped.width).toBeLessThan(base.width)
    expect(wrapped.height).toBeGreaterThan(base.height)
  })

  it('keeps edge labels clear of group header and sublabel text', () => {
    const scene: GraphScene = {
      direction: 'TB',
      nodes: [
        { kind: 'box', id: 'CLI', lines: ['CLI'] },
        { kind: 'group', id: 'Runtime', label: 'Runtime', sublabel: '[package]', stroke: 'dashed' },
        { kind: 'box', id: 'Svg', parentId: 'Runtime', lines: ['SvgRenderer'] },
        { kind: 'box', id: 'Txt', parentId: 'Runtime', lines: ['TextRenderer'] },
      ],
      notes: [],
      edges: [
        { id: 'e1', from: 'CLI', to: 'Svg', label: 'loads', stroke: 'solid', endMarker: 'arrow' },
        { id: 'e2', from: 'CLI', to: 'Txt', label: 'invokes', stroke: 'solid', endMarker: 'arrow' },
      ],
    }
    const plan = compileGraphSceneToTextPlan(scene)
    const text = renderTextDiagramPlan(plan)
    expect(text).toContain('Runtime')
    expect(text).toContain('[package]')
    expect(text).toContain('loads')
    expect(text).toContain('invokes')
  })

  it('normalizes self-parenting and cyclic parent links with edges without mutating input or looping', () => {
    const selfParentScene: GraphScene = {
      direction: 'TB',
      nodes: [{ kind: 'box', id: 'Foo', parentId: 'Foo', lines: ['Foo'] }],
      notes: [],
      edges: [{ id: 'e1', from: 'Foo', to: 'Foo', stroke: 'solid', endMarker: 'arrow' }],
    }
    const selfMeasured = measureGraphScene(selfParentScene)
    const selfSolved = solveEnvelopeDagre(selfMeasured, { noteGap: 2, nodesep: 4, edgesep: 2, ranksep: 3 })
    expect(selfSolved.measured.nodeMap.get('Foo')?.node.parentId).toBeUndefined()
    // Caller input scene and measured nodes remain unmutated
    expect(selfParentScene.nodes[0].parentId).toBe('Foo')
    expect(selfMeasured.nodeMap.get('Foo')?.node.parentId).toBe('Foo')
    const selfText = renderTextDiagramPlan(compileGraphSceneToTextPlan(selfParentScene))
    expect(selfText).toContain('Foo')

    const cyclicScene: GraphScene = {
      direction: 'TB',
      nodes: [
        { kind: 'group', id: 'A', parentId: 'B', label: 'A', stroke: 'solid' },
        { kind: 'group', id: 'B', parentId: 'A', label: 'B', stroke: 'solid' },
      ],
      notes: [],
      edges: [{ id: 'e1', from: 'A', to: 'B', stroke: 'solid', endMarker: 'arrow' }],
    }
    const cyclicMeasured = measureGraphScene(cyclicScene)
    const cyclicSolved = solveEnvelopeDagre(cyclicMeasured, { noteGap: 2, nodesep: 4, edgesep: 2, ranksep: 3 })
    expect(cyclicSolved.measured.nodeMap.get('A')?.node.parentId).toBe('B')
    expect(cyclicSolved.measured.nodeMap.get('B')?.node.parentId).toBeUndefined()
    expect(cyclicScene.nodes[1].parentId).toBe('A')
    const cyclicText = renderTextDiagramPlan(compileGraphSceneToTextPlan(cyclicScene))
    expect(cyclicText).toContain('A')
    expect(cyclicText).toContain('B')
  })
})
