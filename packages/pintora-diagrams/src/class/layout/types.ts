import type { BaseEdgeData, LayoutEdgeOption, LayoutGraph, LayoutNodeOption } from '../../util/graph'
import type { EdgeType } from '../../util/config'
import type { ClassRelation, TClass } from '../db'

export type ClassLayoutPoint = { x: number; y: number }

export type ClassLayoutOptions = {
  layoutDirection: string
  nodesep: number
  edgesep: number
  ranksep: number
  edgeType: EdgeType
}

export type ClassRelationEndpointInfo = {
  sourceId: string
  targetId: string
  startLabel?: string
  endLabel?: string
}

export type ClassLayoutEdgeSegment = 'start' | 'end'

export type ClassLayoutRelationEdgeData = Partial<BaseEdgeData> & {
  relationIndex: number
  segment: ClassLayoutEdgeSegment
  relation: ClassRelation
  endpoints: ClassRelationEndpointInfo
}

export type ClassLayoutSize = {
  width: number
  height: number
}

export type ClassLayoutAdapter = {
  measureClass(classObj: TClass): LayoutNodeOption
  measureRelationLabel?(relation: ClassRelation): ClassLayoutSize | null
  measureEndpointLabel?(label: string): ClassLayoutSize
  makeRelationDummyNode?(
    relation: ClassRelation,
    input: { index: number; labelSize: ClassLayoutSize | null },
  ): Partial<LayoutNodeOption>
  makeRelationEdge?(
    relation: ClassRelation,
    input: {
      index: number
      segment: ClassLayoutEdgeSegment
      endpointLabelSize: ClassLayoutSize | null
      relationLabelSize: ClassLayoutSize | null
    },
  ): Partial<LayoutEdgeOption>
}

export type ClassLayoutGraphResult = {
  graph: LayoutGraph
}
