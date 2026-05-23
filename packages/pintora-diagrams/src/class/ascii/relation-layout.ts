import type { TextDiagramLineOp } from '@pintora/core'
import { widthOf } from '../../util/text-diagram'
import { Relation, type ClassRelation } from '../db'
import type { ClassAsciiPoint, ClassAsciiRelationEdge, ClassRelationEndpointInfo } from './types'

export type EndpointSide = 'left' | 'right' | 'upper' | 'lower'

export function relationEndpoints(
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

export function relationStroke(
  relation: Pick<ClassRelation | ClassAsciiRelationEdge, 'dashed'>,
): TextDiagramLineOp['stroke'] {
  return relation.dashed ? 'dashed' : 'solid'
}

export function relationArrowHeads(
  relation: Pick<ClassRelation | ClassAsciiRelationEdge, 'relation'>,
): Pick<TextDiagramLineOp, 'startHead' | 'endHead'> {
  if (relation.relation === Relation.INHERITANCE) return { endHead: 'open' }
  if (relation.relation === Relation.ASSOCIATION) return { endHead: 'filled' }
  return {}
}

export function relationEndpointMarker(relation: Pick<ClassRelation | ClassAsciiRelationEdge, 'relation'>) {
  if (relation.relation === Relation.COMPOSITION) return '◆'
  if (relation.relation === Relation.AGGREGATION) return '◇'
  return ''
}

export function startEndpointSide(point: ClassAsciiPoint, next: ClassAsciiPoint): EndpointSide {
  if (next.x > point.x) return 'left'
  if (next.x < point.x) return 'right'
  if (next.y > point.y) return 'upper'
  return 'lower'
}

export function endEndpointSide(point: ClassAsciiPoint, previous: ClassAsciiPoint): EndpointSide {
  if (previous.x < point.x) return 'right'
  if (previous.x > point.x) return 'left'
  if (previous.y < point.y) return 'lower'
  return 'upper'
}

export function endpointLabelPoint(
  point: ClassAsciiPoint,
  label: string,
  side: EndpointSide,
  markerAware = false,
): ClassAsciiPoint {
  const gap = 1
  const labelWidth = widthOf(label)
  let next: ClassAsciiPoint

  if (side === 'left') {
    next = { x: point.x + gap, y: point.y - 1 }
  } else if (side === 'right') {
    next = { x: point.x - labelWidth - gap + 1, y: point.y - 1 }
  } else if (side === 'upper') {
    next = { x: point.x + gap + 1, y: point.y }
  } else {
    next = { x: point.x + gap + 1, y: point.y }
  }

  if (!markerAware) return next
  if (side === 'left') return { ...next, x: next.x + 2 }
  if (side === 'right') return { ...next, x: next.x - 2 }
  if (side === 'upper') return { ...next, y: next.y - 1 }
  return { ...next, y: next.y + 1 }
}
