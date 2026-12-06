import type {
  TextCharset,
  TextDiagramBoxOp,
  TextDiagramLayer,
  TextDiagramLineOp,
  TextDiagramOp,
  TextDiagramPlan,
  TextDiagramTextOp,
} from '@pintora/core'
import { loadCoreRuntime } from '../util/workspace-runtime'
import { buildDisplayGrid, getDisplayGlyph, type DisplayGrid } from './display-grid'

export type AsciiMetricSnapshot = {
  lineCount: number
  maxDisplayWidth: number
  trailingWhitespaceLineCount: number
  boxCornerCounts: Record<'topLeft' | 'topRight' | 'bottomLeft' | 'bottomRight', number>
  plan: null | {
    width: number
    height: number
    opCount: number
    textOpCount: number
    rectOpCount: number
    lineOpCount: number
    adjacentLineJoinCount: number
    opOutOfBoundsCount: number
    switchHeadIntrusionCount: number
    textRenderMismatchCount: number
    textLineConflictCount: number
    lineCornerMissingCount: number
    cornerMismatchCount: number
  }
}

type LineDirection = 'up' | 'right' | 'down' | 'left'

const LAYER_RANK: Record<TextDiagramLayer, number> = {
  bg: 0,
  edge: 1,
  node: 2,
  overlay: 3,
}

const GLYPH_DIRECTIONS = new Map<string, LineDirection[]>([
  ['─', ['left', 'right']],
  ['│', ['up', 'down']],
  ['┌', ['right', 'down']],
  ['┐', ['left', 'down']],
  ['└', ['right', 'up']],
  ['┘', ['left', 'up']],
  ['╭', ['right', 'down']],
  ['╮', ['left', 'down']],
  ['╰', ['right', 'up']],
  ['╯', ['left', 'up']],
  ['┬', ['left', 'right', 'down']],
  ['┴', ['left', 'right', 'up']],
  ['├', ['up', 'right', 'down']],
  ['┤', ['up', 'left', 'down']],
  ['┼', ['up', 'right', 'down', 'left']],
  ['━', ['left', 'right']],
  ['┃', ['up', 'down']],
  ['┏', ['right', 'down']],
  ['┓', ['left', 'down']],
  ['┗', ['right', 'up']],
  ['┛', ['left', 'up']],
  ['┳', ['left', 'right', 'down']],
  ['┻', ['left', 'right', 'up']],
  ['┣', ['up', 'right', 'down']],
  ['┫', ['up', 'left', 'down']],
  ['╋', ['up', 'right', 'down', 'left']],
  ['═', ['left', 'right']],
  ['║', ['up', 'down']],
  ['╔', ['right', 'down']],
  ['╗', ['left', 'down']],
  ['╚', ['right', 'up']],
  ['╝', ['left', 'up']],
  ['╦', ['left', 'right', 'down']],
  ['╩', ['left', 'right', 'up']],
  ['╠', ['up', 'right', 'down']],
  ['╣', ['up', 'left', 'down']],
  ['╬', ['up', 'right', 'down', 'left']],
])

export function resolvePlanOpLayer(op: TextDiagramOp): TextDiagramLayer {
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

export function sortPlanOpsByLayer(plan: TextDiagramPlan): Array<{ op: TextDiagramOp; index: number; rank: number }> {
  return plan.ops
    .map((op, index) => ({ op, index, rank: LAYER_RANK[resolvePlanOpLayer(op)] }))
    .sort((a, b) => a.rank - b.rank || a.index - b.index)
}

export function isCellOccludedByHigherBox(
  x: number,
  y: number,
  sortedOps: Array<{ op: TextDiagramOp; index: number; rank: number }>,
  afterSortedPos: number,
): boolean {
  for (let i = afterSortedPos + 1; i < sortedOps.length; i++) {
    const later = sortedOps[i].op
    if (later.type === 'box' && later.opaque !== false) {
      if (x >= later.x && x < later.x + later.width && y >= later.y && y < later.y + later.height) {
        return true
      }
    }
  }
  return false
}

function alignedTextX(op: TextDiagramTextOp, stringCellWidth: (s: string) => number) {
  const w = stringCellWidth(op.text)
  if (op.align === 'center') return op.x - Math.floor(w / 2)
  if (op.align === 'right') return op.x - w + 1
  return op.x
}

function pointKey(x: number, y: number) {
  return `${x},${y}`
}

function collectLineCells(op: TextDiagramLineOp) {
  const cells = new Set<string>()
  if (op.from.y === op.to.y) {
    const left = Math.min(op.from.x, op.to.x)
    const right = Math.max(op.from.x, op.to.x)
    for (let x = left; x <= right; x++) cells.add(pointKey(x, op.from.y))
  } else if (op.from.x === op.to.x) {
    const top = Math.min(op.from.y, op.to.y)
    const bottom = Math.max(op.from.y, op.to.y)
    for (let y = top; y <= bottom; y++) cells.add(pointKey(op.from.x, y))
  }
  return cells
}

function collectTextCellChars(
  op: TextDiagramTextOp,
  stringCellWidth: (s: string) => number,
  splitGraphemes: (s: string) => string[],
  graphemeCellWidth: (s: string) => number,
) {
  const cells = new Map<string, string>()
  const startX = alignedTextX(op, stringCellWidth)
  let cursorX = startX
  for (const cluster of splitGraphemes(op.text)) {
    const width = graphemeCellWidth(cluster)
    if (width === 0) continue
    for (let offset = 0; offset < width; offset++) {
      cells.set(pointKey(cursorX + offset, op.y), cluster)
    }
    cursorX += width
  }
  return cells
}

function collectRenderedCells(grid: DisplayGrid) {
  const cells = new Map<string, string>()
  for (let y = 0; y < grid.height; y++) {
    const row = grid.rows[y]
    if (!row) continue
    for (const [x, cell] of row) {
      cells.set(pointKey(x, y), cell.glyph)
    }
  }
  return cells
}

function addDirection(map: Map<string, Set<LineDirection>>, x: number, y: number, direction: LineDirection) {
  const key = pointKey(x, y)
  let directions = map.get(key)
  if (!directions) {
    directions = new Set()
    map.set(key, directions)
  }
  directions.add(direction)
}

function collectSolidLineDirections(plan: TextDiagramPlan) {
  const directionsByCell = new Map<string, Set<LineDirection>>()
  plan.ops.forEach(op => {
    if (op.type !== 'line' || op.stroke === 'dashed') return

    const skipStart = Boolean(op.startMarker && op.startMarker !== 'none')
    const skipEnd = Boolean(op.endMarker && op.endMarker !== 'none')
    if (op.from.y === op.to.y) {
      const y = op.from.y
      const left = Math.min(op.from.x, op.to.x)
      const right = Math.max(op.from.x, op.to.x)
      for (let x = left; x <= right; x++) {
        const isStart = x === op.from.x
        const isEnd = x === op.to.x
        if ((skipStart && isStart) || (skipEnd && isEnd)) continue
        if (x > left) addDirection(directionsByCell, x, y, 'left')
        if (x < right) addDirection(directionsByCell, x, y, 'right')
      }
    } else if (op.from.x === op.to.x) {
      const x = op.from.x
      const top = Math.min(op.from.y, op.to.y)
      const bottom = Math.max(op.from.y, op.to.y)
      for (let y = top; y <= bottom; y++) {
        const isStart = y === op.from.y
        const isEnd = y === op.to.y
        if ((skipStart && isStart) || (skipEnd && isEnd)) continue
        if (y > top) addDirection(directionsByCell, x, y, 'up')
        if (y < bottom) addDirection(directionsByCell, x, y, 'down')
      }
    }
  })
  return directionsByCell
}

function isOpOutOfBounds(op: TextDiagramOp, plan: TextDiagramPlan, stringCellWidth: (s: string) => number) {
  if (op.type === 'text') {
    const x = alignedTextX(op, stringCellWidth)
    return x < 0 || op.y < 0 || x + stringCellWidth(op.text) > plan.width || op.y >= plan.height
  }
  if (op.type === 'line') {
    return (
      op.from.x < 0 ||
      op.from.y < 0 ||
      op.to.x < 0 ||
      op.to.y < 0 ||
      op.from.x >= plan.width ||
      op.to.x >= plan.width ||
      op.from.y >= plan.height ||
      op.to.y >= plan.height
    )
  }
  return op.x < 0 || op.y < 0 || op.x + op.width > plan.width || op.y + op.height > plan.height
}

function countTextLineConflicts(
  grid: DisplayGrid,
  plan: TextDiagramPlan,
  stringCellWidth: (s: string) => number,
  splitGraphemes: (s: string) => string[],
  graphemeCellWidth: (s: string) => number,
) {
  const lineCells = new Set<string>()
  const renderedCells = collectRenderedCells(grid)
  plan.ops.forEach(op => {
    if (op.type !== 'line') return
    collectLineCells(op).forEach(cell => lineCells.add(cell))
  })

  let conflicts = 0
  plan.ops.forEach(op => {
    if (op.type !== 'text') return
    collectTextCellChars(op, stringCellWidth, splitGraphemes, graphemeCellWidth).forEach((ch, cell) => {
      if (lineCells.has(cell) && renderedCells.get(cell) !== ch) conflicts += 1
    })
  })
  return conflicts
}

function countTextRenderMismatches(
  grid: DisplayGrid,
  plan: TextDiagramPlan,
  stringCellWidth: (s: string) => number,
  splitGraphemes: (s: string) => string[],
  graphemeCellWidth: (s: string) => number,
) {
  const renderedCells = collectRenderedCells(grid)
  let mismatches = 0
  plan.ops.forEach(op => {
    if (op.type !== 'text') return
    collectTextCellChars(op, stringCellWidth, splitGraphemes, graphemeCellWidth).forEach((ch, cell) => {
      if (renderedCells.get(cell) !== ch) mismatches += 1
    })
  })
  return mismatches
}

function hasHorizontalDirection(directions: Set<LineDirection>) {
  return directions.has('left') || directions.has('right')
}

function hasVerticalDirection(directions: Set<LineDirection>) {
  return directions.has('up') || directions.has('down')
}

function renderedGlyphHasDirections(ch: string | undefined, expected: Set<LineDirection>, charset: TextCharset) {
  if (!ch) return false
  if (charset === 'ascii') return ch === '+'
  const renderedDirections = new Set(GLYPH_DIRECTIONS.get(ch) || [])
  return Array.from(expected).every(direction => renderedDirections.has(direction))
}

function collectNonLineOverlayCells(
  plan: TextDiagramPlan,
  stringCellWidth: (s: string) => number,
  splitGraphemes: (s: string) => string[],
  graphemeCellWidth: (s: string) => number,
) {
  const cells = new Set<string>()
  for (const op of plan.ops) {
    if (op.type === 'text') {
      collectTextCellChars(op, stringCellWidth, splitGraphemes, graphemeCellWidth).forEach((_ch, key) => {
        cells.add(key)
      })
    } else if (op.type === 'fill') {
      for (let y = op.y; y < op.y + op.height; y++) {
        for (let x = op.x; x < op.x + op.width; x++) {
          cells.add(pointKey(x, y))
        }
      }
    } else if (op.type === 'box' && op.opaque !== false) {
      for (let y = op.y; y < op.y + op.height; y++) {
        for (let x = op.x; x < op.x + op.width; x++) {
          cells.add(pointKey(x, y))
        }
      }
    }
  }
  return cells
}

function countLineCornerMissing(
  grid: DisplayGrid,
  plan: TextDiagramPlan,
  charset: TextCharset,
  stringCellWidth: (s: string) => number,
  splitGraphemes: (s: string) => string[],
  graphemeCellWidth: (s: string) => number,
) {
  const renderedCells = collectRenderedCells(grid)
  const occludedCells = collectNonLineOverlayCells(plan, stringCellWidth, splitGraphemes, graphemeCellWidth)
  let missing = 0
  collectSolidLineDirections(plan).forEach((directions, cell) => {
    if (occludedCells.has(cell)) return
    if (!hasHorizontalDirection(directions) || !hasVerticalDirection(directions)) return
    if (!renderedGlyphHasDirections(renderedCells.get(cell), directions, charset)) missing += 1
  })
  return missing
}

function isValidBoxCornerGlyph(
  glyph: string,
  corner: 'tl' | 'tr' | 'bl' | 'br',
  cornerStyle: TextDiagramBoxOp['cornerStyle'],
  charset: TextCharset,
): boolean {
  if (cornerStyle === 'sloped') {
    if (corner === 'tl' || corner === 'br') return glyph === '/'
    return glyph === '\\'
  }
  if (charset === 'ascii') {
    return glyph === '+'
  }
  switch (corner) {
    case 'tl':
      return (
        glyph === (cornerStyle === 'round' ? '╭' : '┌') ||
        glyph === '┌' ||
        glyph === '┏' ||
        glyph === '╔' ||
        glyph === '┬' ||
        glyph === '┳' ||
        glyph === '╦' ||
        glyph === '├' ||
        glyph === '┣' ||
        glyph === '╠' ||
        glyph === '┼' ||
        glyph === '╋' ||
        glyph === '╬'
      )
    case 'tr':
      return (
        glyph === (cornerStyle === 'round' ? '╮' : '┐') ||
        glyph === '┐' ||
        glyph === '┓' ||
        glyph === '╗' ||
        glyph === '┬' ||
        glyph === '┳' ||
        glyph === '╦' ||
        glyph === '┤' ||
        glyph === '┫' ||
        glyph === '╣' ||
        glyph === '┼' ||
        glyph === '╋' ||
        glyph === '╬'
      )
    case 'bl':
      return (
        glyph === (cornerStyle === 'round' ? '╰' : '└') ||
        glyph === '└' ||
        glyph === '┗' ||
        glyph === '╚' ||
        glyph === '┴' ||
        glyph === '┻' ||
        glyph === '╩' ||
        glyph === '├' ||
        glyph === '┣' ||
        glyph === '╠' ||
        glyph === '┼' ||
        glyph === '╋' ||
        glyph === '╬'
      )
    case 'br':
      return (
        glyph === (cornerStyle === 'round' ? '╯' : '┘') ||
        glyph === '┘' ||
        glyph === '┛' ||
        glyph === '╝' ||
        glyph === '┴' ||
        glyph === '┻' ||
        glyph === '╩' ||
        glyph === '┤' ||
        glyph === '┫' ||
        glyph === '╣' ||
        glyph === '┼' ||
        glyph === '╋' ||
        glyph === '╬'
      )
  }
}

function countBoxCornerMismatches(grid: DisplayGrid, plan: TextDiagramPlan, charset: TextCharset): number {
  const sortedOps = sortPlanOpsByLayer(plan)
  let mismatches = 0

  for (let i = 0; i < sortedOps.length; i++) {
    const { op } = sortedOps[i]
    if (op.type !== 'box') continue
    if (op.width < 2 || op.height < 2) continue

    const left = op.x
    const right = op.x + op.width - 1
    const top = op.y
    const bottom = op.y + op.height - 1
    const style = op.cornerStyle === 'sloped' && op.height < 3 ? 'sharp' : op.cornerStyle ?? 'sharp'

    const corners: Array<{ x: number; y: number; corner: 'tl' | 'tr' | 'bl' | 'br' }> = [
      { x: left, y: top, corner: 'tl' },
      { x: right, y: top, corner: 'tr' },
      { x: left, y: bottom, corner: 'bl' },
      { x: right, y: bottom, corner: 'br' },
    ]

    for (const { x, y, corner } of corners) {
      if (isCellOccludedByHigherBox(x, y, sortedOps, i)) continue
      const glyph = getDisplayGlyph(grid, x, y)
      if (!isValidBoxCornerGlyph(glyph, corner, style, charset)) {
        mismatches += 1
      }
    }
  }

  return mismatches
}

function countSwitchHeadIntrusions(plan: TextDiagramPlan) {
  const verticalLineCells = new Set<string>()
  plan.ops.forEach(op => {
    if (op.type !== 'line' || op.from.x !== op.to.x) return
    collectLineCells(op).forEach(cell => verticalLineCells.add(cell))
  })

  return plan.ops.filter(
    op => op.type === 'text' && /^< .+ >$/.test(op.text) && verticalLineCells.has(pointKey(op.x, op.y + 1)),
  ).length
}

function countAdjacentLineJoins(
  text: string,
  plan: TextDiagramPlan | null | undefined,
  stringCellWidth: (s: string) => number,
) {
  const boxWallCells = new Set<string>()
  if (plan) {
    for (const op of plan.ops) {
      if (op.type !== 'box' || op.width <= 0 || op.height <= 0) continue
      const left = op.x
      const right = op.x + op.width - 1
      for (let y = op.y; y < op.y + op.height; y++) {
        boxWallCells.add(pointKey(left, y))
        boxWallCells.add(pointKey(right, y))
      }
    }
  }

  let count = 0
  const lines = text.split(/\n/)
  const patterns = [
    { re: /(?:│─{2,}|┆╌{2,})/g, barOffset: 0 },
    { re: /(?:─{2,}│|╌{2,}┆)/g, barOffset: -1 },
  ]
  lines.forEach((line, y) => {
    for (const { re, barOffset } of patterns) {
      re.lastIndex = 0
      let match: RegExpExecArray | null
      while ((match = re.exec(line)) !== null) {
        if (plan) {
          const barStrIndex = barOffset === 0 ? match.index : match.index + match[0].length - 1
          const barCol = stringCellWidth(line.slice(0, barStrIndex))
          if (boxWallCells.has(pointKey(barCol, y))) continue
        }
        count += 1
      }
    }
  })
  return count
}

export function buildAsciiMetrics(
  text: string,
  plan?: TextDiagramPlan | null,
  opts?: { charset?: TextCharset },
): AsciiMetricSnapshot {
  const { stringCellWidth, splitGraphemes, graphemeCellWidth } = loadCoreRuntime()
  const lines = text.split(/\n/)
  const grid = buildDisplayGrid(text)
  const charset: TextCharset = opts?.charset ?? 'unicode'

  const boxCornerCounts = {
    topLeft: 0,
    topRight: 0,
    bottomLeft: 0,
    bottomRight: 0,
  }

  lines.forEach(line => {
    for (const ch of splitGraphemes(line)) {
      if (ch === '┌' || ch === '┏' || ch === '╔') boxCornerCounts.topLeft += 1
      else if (ch === '┐' || ch === '┓' || ch === '╗') boxCornerCounts.topRight += 1
      else if (ch === '└' || ch === '┗' || ch === '╚') boxCornerCounts.bottomLeft += 1
      else if (ch === '┘' || ch === '┛' || ch === '╝') boxCornerCounts.bottomRight += 1
    }
  })

  return {
    lineCount: lines.length,
    maxDisplayWidth: grid.width,
    trailingWhitespaceLineCount: lines.filter(line => /\s+$/.test(line)).length,
    boxCornerCounts,
    plan: plan
      ? {
          width: plan.width,
          height: plan.height,
          opCount: plan.ops.length,
          textOpCount: plan.ops.filter(op => op.type === 'text').length,
          rectOpCount: plan.ops.filter(op => op.type === 'box').length,
          lineOpCount: plan.ops.filter(op => op.type === 'line').length,
          adjacentLineJoinCount: countAdjacentLineJoins(text, plan, stringCellWidth),
          opOutOfBoundsCount: plan.ops.filter(op => isOpOutOfBounds(op, plan, stringCellWidth)).length,
          switchHeadIntrusionCount: countSwitchHeadIntrusions(plan),
          textRenderMismatchCount: countTextRenderMismatches(
            grid,
            plan,
            stringCellWidth,
            splitGraphemes,
            graphemeCellWidth,
          ),
          textLineConflictCount: countTextLineConflicts(grid, plan, stringCellWidth, splitGraphemes, graphemeCellWidth),
          lineCornerMissingCount: countLineCornerMissing(
            grid,
            plan,
            charset,
            stringCellWidth,
            splitGraphemes,
            graphemeCellWidth,
          ),
          cornerMismatchCount: countBoxCornerMismatches(grid, plan, charset),
        }
      : null,
  }
}
