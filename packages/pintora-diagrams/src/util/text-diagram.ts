import { stringCellWidth } from '@pintora/core'

export type TextDiagramPoint = { x: number; y: number }
type TextDiagramOp = import('@pintora/core').TextDiagramOp

export function widthOf(text: string) {
  return stringCellWidth(text)
}

export function textOp(x: number, y: number, text: string, align?: 'left' | 'center' | 'right'): TextDiagramOp {
  return align ? { type: 'text', x, y, text, align } : { type: 'text', x, y, text }
}

export function lineOp(
  from: TextDiagramPoint,
  to: TextDiagramPoint,
  extra: Pick<Extract<TextDiagramOp, { type: 'line' }>, 'stroke' | 'startMarker' | 'endMarker' | 'layer'> = {},
): TextDiagramOp {
  return { type: 'line', from, to, ...extra }
}

export function boxOp(x: number, y: number, width: number, height: number, stroke?: 'solid' | 'dashed'): TextDiagramOp {
  return stroke ? { type: 'box', x, y, width, height, stroke } : { type: 'box', x, y, width, height }
}

export function fillOp(x: number, y: number, width: number, height: number, char: string): TextDiagramOp {
  return { type: 'fill', x, y, width, height, char }
}

export function alignedTextLeft(x: number, text: string, align?: 'left' | 'center' | 'right') {
  if (align === 'center') return x - Math.floor(widthOf(text) / 2)
  if (align === 'right') return x - widthOf(text) + 1
  return x
}

export function measureTextDiagramOps(ops: TextDiagramOp[], fallbackWidth = 1) {
  let width = fallbackWidth
  let height = 1
  ops.forEach(op => {
    if (op.type === 'text') {
      const left = alignedTextLeft(op.x, op.text, op.align)
      width = Math.max(width, left + widthOf(op.text))
      height = Math.max(height, op.y + 1)
    } else if (op.type === 'box' || op.type === 'fill') {
      width = Math.max(width, op.x + op.width)
      height = Math.max(height, op.y + op.height)
    } else {
      width = Math.max(width, op.from.x + 1, op.to.x + 1)
      height = Math.max(height, op.from.y + 1, op.to.y + 1)
    }
  })
  return { width: Math.max(1, width), height: Math.max(1, height) }
}

export function roundPoint(point: TextDiagramPoint): TextDiagramPoint {
  return {
    x: Math.round(point.x),
    y: Math.round(point.y),
  }
}

export function midpoint(points: TextDiagramPoint[]) {
  if (!points.length) return { x: 0, y: 0 }
  const middle = Math.floor(points.length / 2)
  if (points.length % 2 === 1) return points[middle]
  const previous = points[middle - 1]
  const next = points[middle]
  return {
    x: Math.round((previous.x + next.x) / 2),
    y: Math.round((previous.y + next.y) / 2),
  }
}

export function manhattanize(points: TextDiagramPoint[]) {
  if (points.length <= 1) return points
  const route: TextDiagramPoint[] = [points[0]]
  for (let i = 1; i < points.length; i++) {
    const previous = route[route.length - 1]
    const next = points[i]
    if (previous.x !== next.x && previous.y !== next.y) {
      route.push({ x: previous.x, y: next.y })
    }
    route.push(next)
  }
  return route.filter((point, index) => {
    const previous = route[index - 1]
    return !previous || previous.x !== point.x || previous.y !== point.y
  })
}

export function translateTextDiagramOps(ops: TextDiagramOp[], dx: number, dy: number): TextDiagramOp[] {
  return ops.map(op => {
    if (op.type === 'text') return { ...op, x: op.x + dx, y: op.y + dy }
    if (op.type === 'box') {
      return {
        ...op,
        x: op.x + dx,
        y: op.y + dy,
        ...(op.dividers ? { dividers: op.dividers.map(d => d + dy) } : {}),
      }
    }
    if (op.type === 'fill') return { ...op, x: op.x + dx, y: op.y + dy }
    return {
      ...op,
      from: { x: op.from.x + dx, y: op.from.y + dy },
      to: { x: op.to.x + dx, y: op.to.y + dy },
    }
  })
}
