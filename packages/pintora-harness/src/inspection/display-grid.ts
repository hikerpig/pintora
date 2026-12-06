import { loadCoreRuntime } from '../util/workspace-runtime'

export type DisplayCell = {
  glyph: string
  width: 1 | 2
  isContinuation: boolean
}

export type DisplayGrid = {
  width: number
  height: number
  rowWidths: number[]
  rows: Array<Map<number, DisplayCell>>
}

export function buildDisplayGrid(text: string): DisplayGrid {
  const { splitGraphemes, graphemeCellWidth } = loadCoreRuntime()
  const lines = text.split(/\r?\n/)
  const rows: Array<Map<number, DisplayCell>> = []
  const rowWidths: number[] = []
  let maxWidth = 0

  for (const line of lines) {
    const row = new Map<number, DisplayCell>()
    let cursorX = 0
    for (const cluster of splitGraphemes(line)) {
      const w = graphemeCellWidth(cluster)
      if (w === 0) continue
      if (w === 2) {
        row.set(cursorX, { glyph: cluster, width: 2, isContinuation: false })
        row.set(cursorX + 1, { glyph: cluster, width: 2, isContinuation: true })
        cursorX += 2
      } else {
        row.set(cursorX, { glyph: cluster, width: 1, isContinuation: false })
        cursorX += 1
      }
    }
    rows.push(row)
    rowWidths.push(cursorX)
    if (cursorX > maxWidth) maxWidth = cursorX
  }

  return {
    width: maxWidth,
    height: rows.length,
    rowWidths,
    rows,
  }
}

export function getDisplayCell(grid: DisplayGrid, x: number, y: number): DisplayCell | undefined {
  if (y < 0 || y >= grid.height || x < 0) return undefined
  return grid.rows[y]?.get(x)
}

export function getDisplayGlyph(grid: DisplayGrid, x: number, y: number): string {
  const cell = getDisplayCell(grid, x, y)
  if (!cell || cell.isContinuation) return ''
  return cell.glyph
}

/**
 * Extract a display-column slice centered around (cx, cy), replacing half-clipped wide
 * graphemes at crop borders with spaces.
 */
export function extractDisplayCrop(grid: DisplayGrid, cx: number, cy: number, halfW = 5, halfH = 2): string[] {
  if (grid.height === 0) return []
  const yStart = Math.max(0, cy - halfH)
  const yEnd = Math.min(grid.height - 1, cy + halfH)
  const xStart = Math.max(0, cx - halfW)
  const xEnd = Math.max(xStart, Math.min(Math.max(0, grid.width - 1), cx + halfW))

  const out: string[] = []
  for (let y = yStart; y <= yEnd; y++) {
    const row = grid.rows[y]
    let line = ''
    for (let x = xStart; x <= xEnd; x++) {
      const cell = row?.get(x)
      if (!cell) {
        line += ' '
        continue
      }
      if (cell.isContinuation) {
        if (x === xStart) {
          line += ' '
        }
        continue
      }
      if (cell.width === 2 && x === xEnd) {
        line += ' '
        continue
      }
      line += cell.glyph
    }
    out.push(line.replace(/\s+$/g, ''))
  }
  return out
}
