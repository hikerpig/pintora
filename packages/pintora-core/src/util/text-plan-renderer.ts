import type {
  TextCharset,
  TextDiagramArrowHead,
  TextDiagramBoxOp,
  TextDiagramLayer,
  TextDiagramLineOp,
  TextDiagramOp,
  TextDiagramPlan,
  TextDiagramRectOp,
  TextDiagramTextOp,
  TextEndpointMarker,
} from '../types/graphics'
import { LINE_E, LINE_N, LINE_S, LINE_W, TextCanvas } from './text-canvas'
import { stringCellWidth } from './text-grid-metric'

export type RenderTextPlanOptions = {
  charset?: TextCharset
}

type CardinalDir = 'R' | 'L' | 'D' | 'U'

const LAYER_RANK: Record<TextDiagramLayer, number> = {
  bg: 0,
  edge: 1,
  node: 2,
  overlay: 3,
}

type MarkerGlyphSpec = {
  inner: string
  outer?: string
}

const UNICODE_MARKERS: Record<Exclude<TextEndpointMarker, 'none'>, Record<CardinalDir, MarkerGlyphSpec>> = {
  arrow: {
    R: { inner: '▶' },
    L: { inner: '◀' },
    D: { inner: '▼' },
    U: { inner: '▲' },
  },
  'open-arrow': {
    R: { inner: '▷' },
    L: { inner: '◁' },
    D: { inner: '▽' },
    U: { inner: '△' },
  },
  triangle: {
    R: { inner: '▷' },
    L: { inner: '◁' },
    D: { inner: '▽' },
    U: { inner: '△' },
  },
  diamond: {
    R: { inner: '◆' },
    L: { inner: '◆' },
    D: { inner: '◆' },
    U: { inner: '◆' },
  },
  'open-diamond': {
    R: { inner: '◇' },
    L: { inner: '◇' },
    D: { inner: '◇' },
    U: { inner: '◇' },
  },
  cross: {
    R: { inner: '✕' },
    L: { inner: '✕' },
    D: { inner: '✕' },
    U: { inner: '✕' },
  },
  circle: {
    R: { inner: '○' },
    L: { inner: '○' },
    D: { inner: '○' },
    U: { inner: '○' },
  },
  'er-one': {
    R: { inner: '│' },
    L: { inner: '│' },
    D: { inner: '─' },
    U: { inner: '─' },
  },
  'er-many': {
    R: { inner: '╟' },
    L: { inner: '╢' },
    D: { inner: '╤' },
    U: { inner: '╧' },
  },
  'er-zero-one': {
    R: { outer: '○', inner: '│' },
    L: { outer: '○', inner: '│' },
    D: { outer: '○', inner: '─' },
    U: { outer: '○', inner: '─' },
  },
  'er-zero-many': {
    R: { outer: '○', inner: '╟' },
    L: { outer: '○', inner: '╢' },
    D: { outer: '○', inner: '╤' },
    U: { outer: '○', inner: '╧' },
  },
}

const ASCII_MARKERS: Record<Exclude<TextEndpointMarker, 'none'>, Record<CardinalDir, MarkerGlyphSpec>> = {
  arrow: {
    R: { inner: '>' },
    L: { inner: '<' },
    D: { inner: 'v' },
    U: { inner: '^' },
  },
  'open-arrow': {
    R: { inner: '>' },
    L: { inner: '<' },
    D: { inner: 'v' },
    U: { inner: '^' },
  },
  triangle: {
    R: { inner: '>' },
    L: { inner: '<' },
    D: { inner: 'v' },
    U: { inner: '^' },
  },
  diamond: {
    R: { inner: '*' },
    L: { inner: '*' },
    D: { inner: '*' },
    U: { inner: '*' },
  },
  'open-diamond': {
    R: { inner: 'o' },
    L: { inner: 'o' },
    D: { inner: 'o' },
    U: { inner: 'o' },
  },
  cross: {
    R: { inner: 'x' },
    L: { inner: 'x' },
    D: { inner: 'x' },
    U: { inner: 'x' },
  },
  circle: {
    R: { inner: 'o' },
    L: { inner: 'o' },
    D: { inner: 'o' },
    U: { inner: 'o' },
  },
  'er-one': {
    R: { inner: '|' },
    L: { inner: '|' },
    D: { inner: '-' },
    U: { inner: '-' },
  },
  'er-many': {
    R: { inner: '<' },
    L: { inner: '>' },
    D: { inner: '^' },
    U: { inner: 'v' },
  },
  'er-zero-one': {
    R: { outer: 'o', inner: '|' },
    L: { outer: 'o', inner: '|' },
    D: { outer: 'o', inner: '-' },
    U: { outer: 'o', inner: '-' },
  },
  'er-zero-many': {
    R: { outer: 'o', inner: '<' },
    L: { outer: 'o', inner: '>' },
    D: { outer: 'o', inner: '^' },
    U: { outer: 'o', inner: 'v' },
  },
}

function legacyHeadToMarker(head?: TextDiagramArrowHead): TextEndpointMarker | undefined {
  if (head === 'filled') return 'arrow'
  if (head === 'open') return 'open-arrow'
  if (head === 'none') return 'none'
  return undefined
}

function normalizeRectOp(op: TextDiagramRectOp): TextDiagramBoxOp {
  return {
    type: 'box',
    x: op.x,
    y: op.y,
    width: op.width,
    height: op.height,
    stroke: op.stroke,
    opaque: false,
    layer: op.layer ?? 'bg',
  }
}

function resolveOpLayer(op: TextDiagramOp): TextDiagramLayer {
  if (op.layer) return op.layer
  switch (op.type) {
    case 'box':
      return op.opaque === false ? 'bg' : 'node'
    case 'rect':
      return 'bg'
    case 'fill':
      return 'bg'
    case 'line':
      return 'edge'
    case 'text':
      return 'node'
  }
}

function alignedTextX(op: TextDiagramTextOp): number {
  const w = stringCellWidth(op.text)
  if (op.align === 'center') return op.x - Math.floor(w / 2)
  if (op.align === 'right') return op.x - w + 1
  return op.x
}

function drawBox(canvas: TextCanvas, op: TextDiagramBoxOp): void {
  const { x, y, width, height } = op
  if (width <= 0 || height <= 0) return

  const stroke = op.stroke ?? 'solid'
  const cornerStyle = op.cornerStyle ?? 'sharp'
  const opaque = op.opaque !== false

  if (opaque) {
    canvas.clearRect(x, y, width, height)
  }

  const left = x
  const right = x + width - 1
  const top = y
  const bottom = y + height - 1

  if (width === 1 && height === 1) {
    canvas.putLine(left, top, LINE_E | LINE_W, stroke)
    return
  }

  if (cornerStyle === 'sloped' && height >= 3 && width >= 2) {
    canvas.putChar(left, top, '/')
    canvas.putChar(right, top, '\\')
    canvas.putChar(left, bottom, '\\')
    canvas.putChar(right, bottom, '/')

    for (let rx = left + 1; rx < right; rx++) {
      canvas.putLine(rx, top, LINE_E | LINE_W, stroke)
      canvas.putLine(rx, bottom, LINE_E | LINE_W, stroke)
    }

    const midY = top + Math.floor(height / 2)
    for (let ry = top + 1; ry < bottom; ry++) {
      if (ry === midY) {
        canvas.putChar(left, ry, '<')
        canvas.putChar(right, ry, '>')
      } else {
        canvas.putLine(left, ry, LINE_N | LINE_S, stroke)
        canvas.putLine(right, ry, LINE_N | LINE_S, stroke)
      }
    }
    return
  }

  const isRound = cornerStyle === 'round'
  canvas.putLine(left, top, LINE_E | LINE_S, stroke, { roundCorner: isRound })
  if (right > left) {
    canvas.putLine(right, top, LINE_W | LINE_S, stroke, { roundCorner: isRound })
  }
  if (bottom > top) {
    canvas.putLine(left, bottom, LINE_N | LINE_E, stroke, { roundCorner: isRound })
  }
  if (right > left && bottom > top) {
    canvas.putLine(right, bottom, LINE_N | LINE_W, stroke, { roundCorner: isRound })
  }

  for (let rx = left + 1; rx < right; rx++) {
    canvas.putLine(rx, top, LINE_E | LINE_W, stroke)
    if (bottom > top) {
      canvas.putLine(rx, bottom, LINE_E | LINE_W, stroke)
    }
  }

  for (let ry = top + 1; ry < bottom; ry++) {
    canvas.putLine(left, ry, LINE_N | LINE_S, stroke)
    if (right > left) {
      canvas.putLine(right, ry, LINE_N | LINE_S, stroke)
    }
  }

  if (op.dividers && op.dividers.length > 0 && right > left) {
    for (const dy of op.dividers) {
      if (dy <= top || dy >= bottom) continue
      canvas.putLine(left, dy, LINE_E, stroke)
      canvas.putLine(right, dy, LINE_W, stroke)
      for (let rx = left + 1; rx < right; rx++) {
        canvas.putLine(rx, dy, LINE_E | LINE_W, stroke)
      }
    }
  }
}

function drawEndpointMarker(
  canvas: TextCanvas,
  marker: TextEndpointMarker | undefined,
  ex: number,
  ey: number,
  ux: number,
  uy: number,
  segLength: number,
): void {
  if (!marker || marker === 'none') return
  const dir: CardinalDir = ux > 0 ? 'R' : ux < 0 ? 'L' : uy > 0 ? 'D' : 'U'
  const table = canvas.charset === 'ascii' ? ASCII_MARKERS : UNICODE_MARKERS
  const spec = table[marker][dir]
  canvas.putChar(ex, ey, spec.inner)
  if (spec.outer && segLength >= 2) {
    canvas.putChar(ex - ux, ey - uy, spec.outer)
  }
}

function drawLine(canvas: TextCanvas, op: TextDiagramLineOp): void {
  const { from, to } = op
  const stroke = op.stroke ?? 'solid'
  const startMarker = op.startMarker ?? legacyHeadToMarker(op.startHead)
  const endMarker = op.endMarker ?? legacyHeadToMarker(op.endHead)

  if (from.y === to.y) {
    const y = from.y
    const left = Math.min(from.x, to.x)
    const right = Math.max(from.x, to.x)
    const ux = to.x >= from.x ? 1 : -1
    const segLength = right - left + 1

    if (left === right) {
      canvas.putLine(left, y, LINE_E | LINE_W, stroke)
    } else {
      for (let x = left; x <= right; x++) {
        const mask = x === left ? LINE_E : x === right ? LINE_W : LINE_E | LINE_W
        canvas.putLine(x, y, mask, stroke)
      }
    }

    drawEndpointMarker(canvas, startMarker, from.x, y, -ux, 0, segLength)
    drawEndpointMarker(canvas, endMarker, to.x, y, ux, 0, segLength)
    return
  }

  if (from.x === to.x) {
    const x = from.x
    const top = Math.min(from.y, to.y)
    const bottom = Math.max(from.y, to.y)
    const uy = to.y >= from.y ? 1 : -1
    const segLength = bottom - top + 1

    for (let y = top; y <= bottom; y++) {
      const mask = y === top ? LINE_S : y === bottom ? LINE_N : LINE_N | LINE_S
      canvas.putLine(x, y, mask, stroke)
    }

    drawEndpointMarker(canvas, startMarker, x, from.y, 0, -uy, segLength)
    drawEndpointMarker(canvas, endMarker, x, to.y, 0, uy, segLength)
    return
  }

  throw new Error('TextDiagramPlan line ops must be axis-aligned')
}

export function renderTextDiagramPlan(plan: TextDiagramPlan, opts?: RenderTextPlanOptions): string {
  const charset: TextCharset = opts?.charset ?? 'unicode'
  const canvas = new TextCanvas(plan.width, plan.height, charset)

  const isV2Plan = plan.ops.some(op => op.layer !== undefined || op.type === 'box')

  // Temporary v1 bridge (removed in Phase 3): v1 plans without layers/box ops draw
  // non-text ops in emission order and text ops last.
  const sortedOps = isV2Plan
    ? plan.ops
        .map((op, index) => ({ op, index, rank: LAYER_RANK[resolveOpLayer(op)] }))
        .sort((a, b) => a.rank - b.rank || a.index - b.index)
    : plan.ops
        .map((op, index) => ({ op, index, rank: op.type === 'text' ? 1 : 0 }))
        .sort((a, b) => a.rank - b.rank || a.index - b.index)

  for (const { op } of sortedOps) {
    if (op.type === 'box') {
      drawBox(canvas, op)
    } else if (op.type === 'rect') {
      drawBox(canvas, normalizeRectOp(op))
    } else if (op.type === 'line') {
      drawLine(canvas, op)
    } else if (op.type === 'fill') {
      canvas.fillRect(op.x, op.y, op.width, op.height, op.char)
    } else if (op.type === 'text') {
      canvas.putText(alignedTextX(op), op.y, op.text)
    }
  }

  return canvas.toString()
}
