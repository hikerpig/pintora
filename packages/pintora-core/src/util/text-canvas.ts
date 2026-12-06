import type { TextCharset, TextDiagramStroke } from '../types/graphics'
import { graphemeCellWidth, splitGraphemes } from './text-grid-metric'

export const LINE_N = 1
export const LINE_E = 2
export const LINE_S = 4
export const LINE_W = 8

type SingleCell = {
  kind: 'single'
  ch: string
  lineMask?: number
  lineStroke?: TextDiagramStroke
  roundCorner?: boolean
}

type WideHeadCell = {
  kind: 'wide-head'
  ch: string
}

type WideTailCell = {
  kind: 'wide-tail'
}

type CanvasCell = SingleCell | WideHeadCell | WideTailCell

function resolveLineGlyph(mask: number, stroke: TextDiagramStroke, roundCorner: boolean, charset: TextCharset): string {
  if (charset === 'ascii') {
    if (mask === LINE_E || mask === LINE_W || mask === (LINE_E | LINE_W)) {
      return stroke === 'dashed' ? '.' : '-'
    }
    if (mask === LINE_N || mask === LINE_S || mask === (LINE_N | LINE_S)) {
      return stroke === 'dashed' ? ':' : '|'
    }
    return '+'
  }

  switch (mask) {
    case LINE_E:
    case LINE_W:
    case LINE_E | LINE_W:
      return stroke === 'dashed' ? '╌' : '─'
    case LINE_N:
    case LINE_S:
    case LINE_N | LINE_S:
      return stroke === 'dashed' ? '┆' : '│'
    case LINE_E | LINE_S:
      return roundCorner ? '╭' : '┌'
    case LINE_W | LINE_S:
      return roundCorner ? '╮' : '┐'
    case LINE_N | LINE_E:
      return roundCorner ? '╰' : '└'
    case LINE_N | LINE_W:
      return roundCorner ? '╯' : '┘'
    case LINE_E | LINE_S | LINE_W:
      return '┬'
    case LINE_N | LINE_E | LINE_W:
      return '┴'
    case LINE_N | LINE_E | LINE_S:
      return '├'
    case LINE_N | LINE_S | LINE_W:
      return '┤'
    case LINE_N | LINE_E | LINE_S | LINE_W:
      return '┼'
    default:
      return stroke === 'dashed' ? '╌' : '─'
  }
}

export class TextCanvas {
  readonly width: number
  readonly height: number
  readonly charset: TextCharset
  private grid: CanvasCell[][]

  constructor(width: number, height: number, charset: TextCharset = 'unicode') {
    this.width = Math.max(0, Math.floor(width))
    this.height = Math.max(0, Math.floor(height))
    this.charset = charset
    this.grid = Array.from({ length: this.height }, () =>
      Array.from({ length: this.width }, (): SingleCell => ({ kind: 'single', ch: ' ' })),
    )
  }

  inBounds(x: number, y: number): boolean {
    return y >= 0 && y < this.height && x >= 0 && x < this.width
  }

  /**
   * Reset cell (x, y) to a single space while preserving wide-grapheme pair integrity.
   */
  clearCell(x: number, y: number): void {
    if (!this.inBounds(x, y)) return
    const existing = this.grid[y][x]
    if (existing.kind === 'wide-tail') {
      if (x - 1 >= 0 && this.grid[y][x - 1].kind === 'wide-head') {
        this.grid[y][x - 1] = { kind: 'single', ch: ' ' }
      }
    } else if (existing.kind === 'wide-head') {
      if (x + 1 < this.width && this.grid[y][x + 1].kind === 'wide-tail') {
        this.grid[y][x + 1] = { kind: 'single', ch: ' ' }
      }
    }
    this.grid[y][x] = { kind: 'single', ch: ' ' }
  }

  clearRect(x: number, y: number, width: number, height: number): void {
    const xEnd = x + width - 1
    const yEnd = y + height - 1
    for (let ry = y; ry <= yEnd; ry++) {
      for (let rx = x; rx <= xEnd; rx++) {
        this.clearCell(rx, ry)
      }
    }
  }

  putChar(x: number, y: number, ch: string): void {
    if (!this.inBounds(x, y)) return
    this.clearCell(x, y)
    this.grid[y][x] = { kind: 'single', ch }
  }

  putWideChar(x: number, y: number, ch: string): void {
    if (!this.inBounds(x, y)) return
    if (x + 1 >= this.width) {
      this.clearCell(x, y)
      return
    }
    this.clearCell(x, y)
    this.clearCell(x + 1, y)
    this.grid[y][x] = { kind: 'wide-head', ch }
    this.grid[y][x + 1] = { kind: 'wide-tail' }
  }

  putText(x: number, y: number, text: string): void {
    if (y < 0 || y >= this.height) return
    let cursorX = x
    for (const cluster of splitGraphemes(text)) {
      const w = graphemeCellWidth(cluster)
      if (w === 0) continue
      if (w === 2) {
        this.putWideChar(cursorX, y, cluster)
      } else {
        this.putChar(cursorX, y, cluster)
      }
      cursorX += w
    }
  }

  putLine(
    x: number,
    y: number,
    mask: number,
    stroke: TextDiagramStroke = 'solid',
    opts?: { roundCorner?: boolean },
  ): void {
    if (!this.inBounds(x, y)) return
    const existing = this.grid[y][x]
    let nextMask = mask
    let nextStroke: TextDiagramStroke = stroke
    let roundCorner = Boolean(opts?.roundCorner)

    if (existing.kind === 'single' && existing.lineMask) {
      nextMask = existing.lineMask | mask
      nextStroke = existing.lineStroke === 'solid' || stroke === 'solid' ? 'solid' : 'dashed'
      roundCorner = Boolean(existing.roundCorner || opts?.roundCorner)
    } else {
      this.clearCell(x, y)
    }

    const ch = resolveLineGlyph(nextMask, nextStroke, roundCorner, this.charset)
    this.grid[y][x] = {
      kind: 'single',
      ch,
      lineMask: nextMask,
      lineStroke: nextStroke,
      roundCorner,
    }
  }

  fillRect(x: number, y: number, width: number, height: number, char: string): void {
    const clusters = splitGraphemes(char)
    const glyph = clusters[0] ?? ' '
    const w = graphemeCellWidth(glyph)
    const xEnd = x + width - 1
    const yEnd = y + height - 1
    for (let ry = y; ry <= yEnd; ry++) {
      for (let rx = x; rx <= xEnd; rx += Math.max(1, w)) {
        if (w === 2) {
          this.putWideChar(rx, ry, glyph)
        } else {
          this.putChar(rx, ry, glyph)
        }
      }
    }
  }

  toString(): string {
    return this.grid
      .map(row =>
        row
          .map(cell => (cell.kind === 'wide-tail' ? '' : cell.ch))
          .join('')
          .replace(/\s+$/g, ''),
      )
      .join('\n')
  }
}
