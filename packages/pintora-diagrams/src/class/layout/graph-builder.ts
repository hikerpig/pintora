import {
  createLayoutGraph,
  getGraphSplinesOption,
  type LayoutEdgeOption,
  type LayoutNodeOption,
} from '../../util/graph'
import type { ClassIR, ClassRelation } from '../db'
import { classRelationDummyId, classRelationEdgeName, getClassRelationEndpoints } from './relation'
import type {
  ClassLayoutAdapter,
  ClassLayoutEdgeSegment,
  ClassLayoutGraphResult,
  ClassLayoutOptions,
  ClassLayoutRelationEdgeData,
  ClassLayoutSize,
} from './types'

const DEFAULT_DUMMY_SIZE = 1

function normalizeLayoutDirection(layoutDirection?: string) {
  return layoutDirection === 'LR' || layoutDirection === 'RL' || layoutDirection === 'BT' ? layoutDirection : 'TB'
}

function withNodeId(id: string, node: LayoutNodeOption): LayoutNodeOption {
  return {
    ...node,
    id,
  }
}

function labelSizeOrNull(size: ClassLayoutSize | null | undefined): ClassLayoutSize | null {
  return size || null
}

function endpointSize(adapter: ClassLayoutAdapter, label?: string): ClassLayoutSize | null {
  if (!label) return null
  return adapter.measureEndpointLabel ? adapter.measureEndpointLabel(label) : { width: label.length, height: 1 }
}

function relationLabelSize(adapter: ClassLayoutAdapter, relation: ClassRelation): ClassLayoutSize | null {
  if (!relation.label) return null
  if (adapter.measureRelationLabel) return labelSizeOrNull(adapter.measureRelationLabel(relation))
  return { width: relation.label.length, height: 1 }
}

function maxWidth(...sizes: Array<ClassLayoutSize | null>) {
  return Math.max(0, ...sizes.map(size => size?.width || 0))
}

function edgeOptions(
  adapter: ClassLayoutAdapter,
  relation: ClassRelation,
  index: number,
  segment: ClassLayoutEdgeSegment,
  endpointLabelSize: ClassLayoutSize | null,
  relationLabelSizeValue: ClassLayoutSize | null,
): LayoutEdgeOption {
  const base: LayoutEdgeOption = {
    minlen: 1,
    width: maxWidth(endpointLabelSize, relationLabelSizeValue),
  }
  return {
    ...base,
    ...(adapter.makeRelationEdge?.(relation, {
      index,
      segment,
      endpointLabelSize,
      relationLabelSize: relationLabelSizeValue,
    }) || {}),
  }
}

export function buildClassLayoutGraph(
  ir: ClassIR,
  options: ClassLayoutOptions,
  adapter: ClassLayoutAdapter,
): ClassLayoutGraphResult {
  const g = createLayoutGraph({
    multigraph: true,
    directed: true,
    compound: false,
  })
    .setGraph({
      rankdir: normalizeLayoutDirection(options.layoutDirection),
      nodesep: options.nodesep,
      edgesep: options.edgesep,
      ranksep: options.ranksep,
      splines: getGraphSplinesOption(options.edgeType),
      avoid_label_on_border: true,
    })
    .setDefaultEdgeLabel(() => ({}))

  Object.values(ir.classes).forEach(classObj => {
    g.setNode(classObj.fullName, withNodeId(classObj.fullName, adapter.measureClass(classObj)))
  })

  ir.relations.forEach((relation, index) => {
    const endpoints = getClassRelationEndpoints(relation)
    const dummyId = classRelationDummyId(index)
    const relLabelSize = relationLabelSize(adapter, relation)
    const startLabelSize = endpointSize(adapter, endpoints.startLabel)
    const endLabelSize = endpointSize(adapter, endpoints.endLabel)
    const dummyBase: LayoutNodeOption = {
      id: dummyId,
      width: relLabelSize ? Math.max(1, relLabelSize.width) : DEFAULT_DUMMY_SIZE,
      height: relLabelSize ? Math.max(1, relLabelSize.height) : DEFAULT_DUMMY_SIZE,
      isDummy: true,
    }

    g.setNode(dummyId, {
      ...dummyBase,
      ...(adapter.makeRelationDummyNode?.(relation, { index, labelSize: relLabelSize }) || {}),
    })

    const startEdge: ClassLayoutRelationEdgeData = {
      relationIndex: index,
      segment: 'start',
      relation,
      endpoints,
      ...edgeOptions(adapter, relation, index, 'start', startLabelSize, relLabelSize),
    }
    const endEdge: ClassLayoutRelationEdgeData = {
      relationIndex: index,
      segment: 'end',
      relation,
      endpoints,
      ...edgeOptions(adapter, relation, index, 'end', endLabelSize, relLabelSize),
    }

    g.setEdge(endpoints.sourceId, dummyId, startEdge, classRelationEdgeName(index, 'start'))
    g.setEdge(dummyId, endpoints.targetId, endEdge, classRelationEdgeName(index, 'end'))
  })

  return { graph: g }
}
