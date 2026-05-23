import type { ClassRelation } from '../db'
import type { ClassLayoutEdgeSegment, ClassRelationEndpointInfo } from './types'

export function getClassRelationEndpoints(
  relation: Pick<ClassRelation, 'left' | 'right' | 'labelLeft' | 'labelRight' | 'reversed'>,
): ClassRelationEndpointInfo {
  return relation.reversed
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
}

export function classRelationDummyId(index: number) {
  return `class-rel-dummy-${index}`
}

export function classRelationEdgeName(index: number, segment: ClassLayoutEdgeSegment) {
  return `class-rel-${index}-${segment}`
}
