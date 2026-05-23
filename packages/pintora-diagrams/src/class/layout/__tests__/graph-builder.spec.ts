import type { LayoutEdgeOption } from '../../../util/graph'
import { Relation, type ClassIR, type ClassRelation, type TClass } from '../../db'
import { buildClassLayoutGraph } from '../graph-builder'
import { classRelationDummyId, classRelationEdgeName, getClassRelationEndpoints } from '../relation'

function classObj(fullName: string): TClass {
  return {
    name: fullName,
    fullName,
    label: fullName,
    namespace: '',
    members: [],
    itemId: `class-${fullName}`,
  }
}

function classIr(classes: TClass[], relations: ClassRelation[]): ClassIR {
  return {
    title: '',
    configParams: [],
    overrideConfig: {},
    classes: Object.fromEntries(classes.map(c => [c.fullName, c])),
    relations,
    notes: [],
  }
}

describe('class layout relation helpers', () => {
  it('maps non-reversed relation endpoints from left to right', () => {
    const relation: ClassRelation = {
      left: 'Customer',
      right: 'Order',
      relation: Relation.ASSOCIATION,
      labelLeft: '1',
      labelRight: 'many',
    }

    expect(getClassRelationEndpoints(relation)).toEqual({
      sourceId: 'Customer',
      targetId: 'Order',
      startLabel: '1',
      endLabel: 'many',
    })
  })

  it('maps reversed relation endpoints from right to left', () => {
    const relation: ClassRelation = {
      left: 'Animal',
      right: 'Dog',
      relation: Relation.INHERITANCE,
      labelLeft: 'base',
      labelRight: 'child',
      reversed: true,
    }

    expect(getClassRelationEndpoints(relation)).toEqual({
      sourceId: 'Dog',
      targetId: 'Animal',
      startLabel: 'child',
      endLabel: 'base',
    })
  })

  it('creates stable dummy node and edge names per relation index', () => {
    expect(classRelationDummyId(3)).toBe('class-rel-dummy-3')
    expect(classRelationEdgeName(3, 'start')).toBe('class-rel-3-start')
    expect(classRelationEdgeName(3, 'end')).toBe('class-rel-3-end')
  })
})

describe('buildClassLayoutGraph', () => {
  it('sets class nodes and splits each relation through a dummy node', () => {
    const ir = classIr(
      [classObj('A'), classObj('B')],
      [{ left: 'A', right: 'B', relation: Relation.ASSOCIATION, label: 'uses' }],
    )
    const result = buildClassLayoutGraph(
      ir,
      { layoutDirection: 'TB', nodesep: 2, edgesep: 2, ranksep: 2, edgeType: 'polyline' },
      {
        measureClass() {
          return { width: 10, height: 3 }
        },
        measureRelationLabel(relation) {
          return relation.label ? { width: relation.label.length, height: 1 } : null
        },
        measureEndpointLabel(label) {
          return { width: label.length, height: 1 }
        },
      },
    )

    const g = result.graph
    expect(g.node('A')).toMatchObject({ width: 10, height: 3, id: 'A' })
    expect(g.node('B')).toMatchObject({ width: 10, height: 3, id: 'B' })
    expect(g.node('class-rel-dummy-0')).toMatchObject({ width: 4, height: 1, isDummy: true })
    expect(g.edge('A', 'class-rel-dummy-0', 'class-rel-0-start')).toMatchObject({
      relationIndex: 0,
      segment: 'start',
    })
    expect(g.edge('class-rel-dummy-0', 'B', 'class-rel-0-end')).toMatchObject({
      relationIndex: 0,
      segment: 'end',
    })
  })

  it('passes label sizes and segment metadata to adapter edge options', () => {
    const edgeInputs: Array<LayoutEdgeOption & { segment?: string }> = []
    const ir = classIr(
      [classObj('Customer'), classObj('Order')],
      [
        {
          left: 'Customer',
          right: 'Order',
          relation: Relation.ASSOCIATION,
          labelLeft: '1',
          labelRight: 'many',
          label: 'places',
        },
      ],
    )

    buildClassLayoutGraph(
      ir,
      { layoutDirection: 'TB', nodesep: 2, edgesep: 2, ranksep: 2, edgeType: 'polyline' },
      {
        measureClass() {
          return { width: 10, height: 3 }
        },
        measureRelationLabel() {
          return { width: 6, height: 1 }
        },
        measureEndpointLabel(label) {
          return { width: label.length, height: 1 }
        },
        makeRelationEdge(_relation, input) {
          edgeInputs.push({
            segment: input.segment,
            width: Math.max(input.endpointLabelSize?.width || 0, input.relationLabelSize?.width || 0),
            minlen: 1 + Math.ceil((input.endpointLabelSize?.height || 0) / 2),
          })
          return edgeInputs[edgeInputs.length - 1]
        },
      },
    )

    expect(edgeInputs).toEqual([
      expect.objectContaining({ segment: 'start', width: 6, minlen: 2 }),
      expect.objectContaining({ segment: 'end', width: 6, minlen: 2 }),
    ])
  })

  it('normalizes right-to-left and bottom-to-top layout directions', () => {
    const ir = classIr([classObj('A')], [])

    const rl = buildClassLayoutGraph(
      ir,
      { layoutDirection: 'RL', nodesep: 2, edgesep: 2, ranksep: 2, edgeType: 'polyline' },
      { measureClass: () => ({ width: 10, height: 3 }) },
    )
    const bt = buildClassLayoutGraph(
      ir,
      { layoutDirection: 'BT', nodesep: 2, edgesep: 2, ranksep: 2, edgeType: 'polyline' },
      { measureClass: () => ({ width: 10, height: 3 }) },
    )
    const fallback = buildClassLayoutGraph(
      ir,
      { layoutDirection: 'invalid', nodesep: 2, edgesep: 2, ranksep: 2, edgeType: 'polyline' },
      { measureClass: () => ({ width: 10, height: 3 }) },
    )

    expect(rl.graph.graph().rankdir).toBe('RL')
    expect(bt.graph.graph().rankdir).toBe('BT')
    expect(fallback.graph.graph().rankdir).toBe('TB')
  })
})
