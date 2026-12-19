import type { TextCharset, TextColorMode, TextDiagramStroke, TextSemanticRole } from '../types/graphics'
import { graphemeCellWidth, splitGraphemes } from './text-grid-metric'

export const LINE_N = 1
export const LINE_E = 2
export const LINE_S = 4
export const LINE_W = 8

const STROKE_RANK: Record<TextDiagramStroke, number> = {
  dashed: 0,
  solid: 1,
  heavy: 2,
  double: 3,
}

type SingleCell = {
  kind: 'single'
  ch: string
  lineMask?: number
  lineStroke?: TextDiagramStroke
  roundCorner?: boolean
  role?: TextSemanticRole
}

type WideHeadCell = {
  kind: 'wide-head'
  ch: string
  role?: TextSemanticRole
}

type WideTailCell = {
  kind: 'wide-tail'
}

type CanvasCell = SingleCell | WideHeadCell | WideTailCell

function resolveLineGlyph(mask: number, stroke: TextDiagramStroke, roundCorner: boolean, charset: TextCharset): string {
  if (charset === 'ascii') {
    if (mask === LINE_E || mask === LINE_W || mask === (LINE_E | LINE_W)) {
      if (stroke === 'dashed') return '.'
      if (stroke === 'heavy' || stroke === 'double') return '='
      return '-'
    }
    if (mask === LINE_N || mask === LINE_S || mask === (LINE_N | LINE_S)) {
      return stroke === 'dashed' ? ':' : '|'
    }
    return '+'
  }

  if (stroke === 'double') {
    switch (mask) {
      case LINE_E:
      case LINE_W:
      case LINE_E | LINE_W:
        return '═'
      case LINE_N:
      case LINE_S:
      case LINE_N | LINE_S:
        return '║'
      case LINE_E | LINE_S:
        return '╔'
      case LINE_W | LINE_S:
        return '╗'
      case LINE_N | LINE_E:
        return '╚'
      case LINE_N | LINE_W:
        return '╝'
      case LINE_E | LINE_S | LINE_W:
        return '╦'
      case LINE_N | LINE_E | LINE_W:
        return '╩'
      case LINE_N | LINE_E | LINE_S:
        return '╠'
      case LINE_N | LINE_S | LINE_W:
        return '╣'
      case LINE_N | LINE_E | LINE_S | LINE_W:
        return '╬'
      default:
        return '═'
    }
  }

  if (stroke === 'heavy') {
    switch (mask) {
      case LINE_E:
      case LINE_W:
      case LINE_E | LINE_W:
        return '━'
      case LINE_N:
      case LINE_S:
      case LINE_N | LINE_S:
        return '┃'
      case LINE_E | LINE_S:
        return '┏'
      case LINE_W | LINE_S:
        return '┓'
      case LINE_N | LINE_E:
        return '┗'
      case LINE_N | LINE_W:
        return '┛'
      case LINE_E | LINE_S | LINE_W:
        return '┳'
      case LINE_N | LINE_E | LINE_W:
        return '┻'
      case LINE_N | LINE_E | LINE_S:
        return '┣'
      case LINE_N | LINE_S | LINE_W:
        return '┫'
      case LINE_N | LINE_E | LINE_S | LINE_W:
        return '╋'
      default:
        return '━'
    }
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

function resolveAnsiPrefix(role: TextSemanticRole | undefined, colorMode: TextColorMode): string {
  if (!role || role === 'label' || colorMode === 'none') return ''
  switch (role) {
    case 'border':
    case 'divider':
    case 'muted':
      if (colorMode === 'ansi16') return '\x1b[2m'
      if (colorMode === 'ansi256') return '\x1b[38;5;244m'
      return '\x1b[38;2;107;114;128m'
    case 'edge':
      if (colorMode === 'ansi16') return '\x1b[37m'
      if (colorMode === 'ansi256') return '\x1b[38;5;250m'
      return '\x1b[38;2;156;163;175m'
    case 'marker':
    case 'accent':
      if (colorMode === 'ansi16') return '\x1b[36m'
      if (colorMode === 'ansi256') return '\x1b[38;5;75m'
      return '\x1b[38;2;56;189;248m'
    case 'title':
      return '\x1b[1m'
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

  putChar(x: number, y: number, ch: string, role?: TextSemanticRole): void {
    if (!this.inBounds(x, y)) return
    this.clearCell(x, y)
    this.grid[y][x] = role ? { kind: 'single', ch, role } : { kind: 'single', ch }
  }

  putWideChar(x: number, y: number, ch: string, role?: TextSemanticRole): void {
    if (!this.inBounds(x, y)) return
    if (x + 1 >= this.width) {
      this.clearCell(x, y)
      return
    }
    this.clearCell(x, y)
    this.clearCell(x + 1, y)
    this.grid[y][x] = role ? { kind: 'wide-head', ch, role } : { kind: 'wide-head', ch }
    this.grid[y][x + 1] = { kind: 'wide-tail' }
  }

  putText(x: number, y: number, text: string, role?: TextSemanticRole): void {
    if (y < 0 || y >= this.height) return
    let cursorX = x
    for (const cluster of splitGraphemes(text)) {
      const w = graphemeCellWidth(cluster)
      if (w === 0) continue
      if (w === 2) {
        this.putWideChar(cursorX, y, cluster, role)
      } else {
        this.putChar(cursorX, y, cluster, role)
      }
      cursorX += w
    }
  }

  putLine(
    x: number,
    y: number,
    mask: number,
    stroke: TextDiagramStroke = 'solid',
    opts?: { roundCorner?: boolean; role?: TextSemanticRole },
  ): void {
    if (!this.inBounds(x, y)) return
    const existing = this.grid[y][x]
    let nextMask = mask
    let nextStroke: TextDiagramStroke = stroke
    let roundCorner = Boolean(opts?.roundCorner)
    let nextRole: TextSemanticRole | undefined = opts?.role

    if (existing.kind === 'single' && existing.lineMask) {
      nextMask = existing.lineMask | mask
      const prevStroke = existing.lineStroke ?? 'solid'
      nextStroke = STROKE_RANK[prevStroke] >= STROKE_RANK[stroke] ? prevStroke : stroke
      roundCorner = Boolean(existing.roundCorner || opts?.roundCorner)
      nextRole = opts?.role ?? existing.role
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
      ...(nextRole ? { role: nextRole } : {}),
    }
  }

  fillRect(x: number, y: number, width: number, height: number, char: string, role?: TextSemanticRole): void {
    const clusters = splitGraphemes(char)
    const glyph = clusters[0] ?? ' '
    const w = graphemeCellWidth(glyph)
    const xEnd = x + width - 1
    const yEnd = y + height - 1
    for (let ry = y; ry <= yEnd; ry++) {
      for (let rx = x; rx <= xEnd; rx += Math.max(1, w)) {
        if (w === 2) {
          this.putWideChar(rx, ry, glyph, role)
        } else {
          this.putChar(rx, ry, glyph, role)
        }
      }
    }
  }

  toString(opts?: { colorMode?: TextColorMode }): string {
    const colorMode = opts?.colorMode ?? 'none'
    if (colorMode === 'none') {
      return this.grid
        .map(row =>
          row
            .map(cell => (cell.kind === 'wide-tail' ? '' : cell.ch))
            .join('')
            .replace(/\s+$/g, ''),
        )
        .join('\n')
    }

    return this.grid
      .map(row => {
        let lastNonSpace = row.length - 1
        while (lastNonSpace >= 0) {
          const cell = row[lastNonSpace]
          if (cell.kind === 'wide-tail' || (cell.kind === 'single' && cell.ch === ' ')) {
            if (cell.kind === 'wide-tail') break
            lastNonSpace--
          } else {
            break
          }
        }
        if (lastNonSpace < 0) return ''

        let out = ''
        let activePrefix = ''
        for (let i = 0; i <= lastNonSpace; i++) {
          const cell = row[i]
          if (cell.kind === 'wide-tail') continue
          const prefix = cell.ch === ' ' ? '' : resolveAnsiPrefix(cell.role, colorMode)
          if (prefix !== activePrefix) {
            if (activePrefix) out += '\x1b[0m'
            if (prefix) out += prefix
            activePrefix = prefix
          }
          out += cell.ch
        }
        if (activePrefix) out += '\x1b[0m'
        return out
      })
      .join('\n')
  }
}
