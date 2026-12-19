import type {
  TextCharset,
  TextColorMode,
  TextDiagramBoxOp,
  TextDiagramLayer,
  TextDiagramLineOp,
  TextDiagramOp,
  TextDiagramPlan,
  TextDiagramTextOp,
  TextEndpointMarker,
  TextSemanticRole,
} from '../types/graphics'
import { LINE_E, LINE_N, LINE_S, LINE_W, TextCanvas } from './text-canvas'
import { stringCellWidth } from './text-grid-metric'

export type RenderTextPlanOptions = {
  charset?: TextCharset
  colorMode?: TextColorMode
}

export type CardinalDir = 'R' | 'L' | 'D' | 'U'

const LAYER_RANK: Record<TextDiagramLayer, number> = {
  bg: 0,
  edge: 1,
  node: 2,
  overlay: 3,
}

export type MarkerGlyphSpec = {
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
    R: { inner: '║' },
    L: { inner: '║' },
    D: { inner: '═' },
    U: { inner: '═' },
  },
  'er-one-many': {
    R: { outer: '│', inner: '╟' },
    L: { outer: '│', inner: '╢' },
    D: { outer: '─', inner: '╤' },
    U: { outer: '─', inner: '╧' },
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
    R: { inner: ')' },
    L: { inner: '(' },
    D: { inner: 'V' },
    U: { inner: '^' },
  },
  triangle: {
    R: { outer: '|', inner: '>' },
    L: { outer: '|', inner: '<' },
    D: { outer: '-', inner: 'v' },
    U: { outer: '-', inner: '^' },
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
    R: { outer: '|', inner: '|' },
    L: { outer: '|', inner: '|' },
    D: { inner: '=' },
    U: { inner: '=' },
  },
  'er-one-many': {
    R: { outer: '|', inner: '<' },
    L: { outer: '|', inner: '>' },
    D: { outer: '-', inner: '^' },
    U: { outer: '-', inner: 'v' },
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

function resolveOpLayer(op: TextDiagramOp): TextDiagramLayer {
  if (op.layer) return op.layer
  switch (op.type) {
    case 'box':
      return op.opaque === false ? 'bg' : 'node'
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
  const borderRole: TextSemanticRole = op.role ?? 'border'

  if (opaque) {
    canvas.clearRect(x, y, width, height)
  }

  const left = x
  const right = x + width - 1
  const top = y
  const bottom = y + height - 1

  if (width === 1 && height === 1) {
    canvas.putLine(left, top, LINE_E | LINE_W, stroke, { role: borderRole })
    return
  }

  if (cornerStyle === 'sloped' && height >= 3 && width >= 2) {
    canvas.putChar(left, top, '/', borderRole)
    canvas.putChar(right, top, '\\', borderRole)
    canvas.putChar(left, bottom, '\\', borderRole)
    canvas.putChar(right, bottom, '/', borderRole)

    for (let rx = left + 1; rx < right; rx++) {
      canvas.putLine(rx, top, LINE_E | LINE_W, stroke, { role: borderRole })
      canvas.putLine(rx, bottom, LINE_E | LINE_W, stroke, { role: borderRole })
    }

    const midY = top + Math.floor(height / 2)
    for (let ry = top + 1; ry < bottom; ry++) {
      if (ry === midY) {
        canvas.putChar(left, ry, '<', borderRole)
        canvas.putChar(right, ry, '>', borderRole)
      } else {
        canvas.putLine(left, ry, LINE_N | LINE_S, stroke, { role: borderRole })
        canvas.putLine(right, ry, LINE_N | LINE_S, stroke, { role: borderRole })
      }
    }
    return
  }

  const isRound = cornerStyle === 'round'
  canvas.putLine(left, top, LINE_E | LINE_S, stroke, { roundCorner: isRound, role: borderRole })
  if (right > left) {
    canvas.putLine(right, top, LINE_W | LINE_S, stroke, { roundCorner: isRound, role: borderRole })
  }
  if (bottom > top) {
    canvas.putLine(left, bottom, LINE_N | LINE_E, stroke, { roundCorner: isRound, role: borderRole })
  }
  if (right > left && bottom > top) {
    canvas.putLine(right, bottom, LINE_N | LINE_W, stroke, { roundCorner: isRound, role: borderRole })
  }

  for (let rx = left + 1; rx < right; rx++) {
    canvas.putLine(rx, top, LINE_E | LINE_W, stroke, { role: borderRole })
    if (bottom > top) {
      canvas.putLine(rx, bottom, LINE_E | LINE_W, stroke, { role: borderRole })
    }
  }

  for (let ry = top + 1; ry < bottom; ry++) {
    canvas.putLine(left, ry, LINE_N | LINE_S, stroke, { role: borderRole })
    if (right > left) {
      canvas.putLine(right, ry, LINE_N | LINE_S, stroke, { role: borderRole })
    }
  }

  if (op.dividers && op.dividers.length > 0 && right > left) {
    for (const dy of op.dividers) {
      if (dy <= top || dy >= bottom) continue
      canvas.putLine(left, dy, LINE_E, stroke, { role: 'divider' })
      canvas.putLine(right, dy, LINE_W, stroke, { role: 'divider' })
      for (let rx = left + 1; rx < right; rx++) {
        canvas.putLine(rx, dy, LINE_E | LINE_W, stroke, { role: 'divider' })
      }
    }
  }
}

/**
 * Single-source marker glyph lookup shared by TextPlanRenderer and @pintora/diagram-check.
 */
export function resolveTextMarkerSpec(
  marker: Exclude<TextEndpointMarker, 'none'>,
  dir: CardinalDir,
  charset: TextCharset = 'unicode',
): MarkerGlyphSpec {
  const table = charset === 'ascii' ? ASCII_MARKERS : UNICODE_MARKERS
  return table[marker][dir]
}

export const resolveTextMarkerGlyph = resolveTextMarkerSpec

function drawEndpointMarker(
  canvas: TextCanvas,
  marker: TextEndpointMarker | undefined,
  ex: number,
  ey: number,
  ux: number,
  uy: number,
  segLength: number,
  role: TextSemanticRole = 'marker',
): void {
  if (!marker || marker === 'none') return
  const dir: CardinalDir = ux > 0 ? 'R' : ux < 0 ? 'L' : uy > 0 ? 'D' : 'U'
  const spec = resolveTextMarkerSpec(marker, dir, canvas.charset)
  canvas.putChar(ex, ey, spec.inner, role)
  if (spec.outer && segLength >= 2) {
    canvas.putChar(ex - ux, ey - uy, spec.outer, role)
  }
}

function drawLine(canvas: TextCanvas, op: TextDiagramLineOp): void {
  const { from, to } = op
  const stroke = op.stroke ?? 'solid'
  const startMarker = op.startMarker
  const endMarker = op.endMarker
  const lineRole: TextSemanticRole = op.role ?? 'edge'

  if (from.y === to.y) {
    const y = from.y
    const left = Math.min(from.x, to.x)
    const right = Math.max(from.x, to.x)
    const ux = to.x >= from.x ? 1 : -1
    const segLength = right - left + 1

    if (left === right) {
      canvas.putLine(left, y, LINE_E | LINE_W, stroke, { role: lineRole })
    } else {
      for (let x = left; x <= right; x++) {
        const mask = x === left ? LINE_E : x === right ? LINE_W : LINE_E | LINE_W
        canvas.putLine(x, y, mask, stroke, { role: lineRole })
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
      canvas.putLine(x, y, mask, stroke, { role: lineRole })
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

  // Deterministic layer sort: bg -> edge -> node -> overlay, preserving emission order within each layer
  const sortedOps = plan.ops
    .map((op, index) => ({ op, index, rank: LAYER_RANK[resolveOpLayer(op)] }))
    .sort((a, b) => a.rank - b.rank || a.index - b.index)

  for (const { op } of sortedOps) {
    if (op.type === 'box') {
      drawBox(canvas, op)
    } else if (op.type === 'line') {
      drawLine(canvas, op)
    } else if (op.type === 'fill') {
      canvas.fillRect(op.x, op.y, op.width, op.height, op.char, op.role)
    } else if (op.type === 'text') {
      canvas.putText(alignedTextX(op), op.y, op.text, op.role ?? 'label')
    }
  }

  return canvas.toString({ colorMode: opts?.colorMode })
}
