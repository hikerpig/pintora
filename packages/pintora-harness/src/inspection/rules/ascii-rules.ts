import type { TextCharset, TextDiagramBoxOp, TextDiagramPlan, TextEndpointMarker } from '@pintora/core'
import {
  type AsciiMetricSnapshot,
  isCellOccludedByHigherBox,
  resolvePlanOpLayer,
  sortPlanOpsByLayer,
} from '../ascii-metrics'
import { buildDisplayGrid, extractDisplayCrop, getDisplayGlyph } from '../display-grid'
import { HarnessFinding } from '../findings'

type CardinalDir = 'R' | 'L' | 'D' | 'U'

const NON_ASCII_DIAGRAM_GLYPH_RE = /[┌┐└┘╭╮╰╯├┤┬┴┼─│═║┃╌┆▶◀▼▲▷◁▽△◆◇○╟╢╤╧█▓▒✕●◉]/

const UNICODE_ENDPOINT_MARKERS: Record<Exclude<TextEndpointMarker, 'none'>, Record<CardinalDir, string>> = {
  arrow: { R: '▶', L: '◀', D: '▼', U: '▲' },
  'open-arrow': { R: '▷', L: '◁', D: '▽', U: '△' },
  triangle: { R: '▷', L: '◁', D: '▽', U: '△' },
  diamond: { R: '◆', L: '◆', D: '◆', U: '◆' },
  'open-diamond': { R: '◇', L: '◇', D: '◇', U: '◇' },
  cross: { R: '✕', L: '✕', D: '✕', U: '✕' },
  circle: { R: '○', L: '○', D: '○', U: '○' },
  'er-one': { R: '║', L: '║', D: '═', U: '═' },
  'er-one-many': { R: '╟', L: '╢', D: '╤', U: '╧' },
  'er-many': { R: '╟', L: '╢', D: '╤', U: '╧' },
  'er-zero-one': { R: '│', L: '│', D: '─', U: '─' },
  'er-zero-many': { R: '╟', L: '╢', D: '╤', U: '╧' },
}

const ASCII_ENDPOINT_MARKERS: Record<Exclude<TextEndpointMarker, 'none'>, Record<CardinalDir, string>> = {
  arrow: { R: '>', L: '<', D: 'v', U: '^' },
  'open-arrow': { R: ')', L: '(', D: 'V', U: '^' },
  triangle: { R: '>', L: '<', D: 'v', U: '^' },
  diamond: { R: '*', L: '*', D: '*', U: '*' },
  'open-diamond': { R: 'o', L: 'o', D: 'o', U: 'o' },
  cross: { R: 'x', L: 'x', D: 'x', U: 'x' },
  circle: { R: 'o', L: 'o', D: 'o', U: 'o' },
  'er-one': { R: '|', L: '|', D: '=', U: '=' },
  'er-one-many': { R: '<', L: '>', D: '^', U: 'v' },
  'er-many': { R: '<', L: '>', D: '^', U: 'v' },
  'er-zero-one': { R: '|', L: '|', D: '-', U: '-' },
  'er-zero-many': { R: '<', L: '>', D: '^', U: 'v' },
}

function dirFromUnit(dx: number, dy: number): CardinalDir {
  if (dx > 0) return 'R'
  if (dx < 0) return 'L'
  if (dy > 0) return 'D'
  return 'U'
}

export function runAsciiRules(metrics: AsciiMetricSnapshot): HarnessFinding[] {
  const findings: HarnessFinding[] = []
  const cornerCounts = Object.values(metrics.boxCornerCounts)
  const hasCornerMismatch = metrics.plan
    ? metrics.plan.cornerMismatchCount > 0
    : cornerCounts.some(count => count !== cornerCounts[0])

  if (hasCornerMismatch) {
    findings.push({
      id: 'ascii-box-corner-mismatch',
      severity: 'error',
      message: 'box corner glyph counts are inconsistent',
      ownerHint: 'text-canvas',
    })
  }

  if (metrics.plan?.opOutOfBoundsCount) {
    findings.push({
      id: 'ascii-op-out-of-bounds',
      severity: 'error',
      message: 'text diagram plan contains operations outside its viewport',
      ownerHint: 'diagram-text-artist',
    })
  }

  if (metrics.plan?.textRenderMismatchCount) {
    findings.push({
      id: 'ascii-text-render-mismatch',
      severity: 'error',
      message: 'rendered ASCII text does not match planned text cells',
      ownerHint: 'text-canvas',
    })
  }

  if (metrics.plan?.textLineConflictCount) {
    findings.push({
      id: 'ascii-text-line-conflict',
      severity: 'warning',
      message: 'text diagram plan places text on top of planned line cells',
      ownerHint: 'graph-scene/routing',
    })
  }

  if (metrics.plan?.switchHeadIntrusionCount) {
    findings.push({
      id: 'ascii-switch-head-intrusion',
      severity: 'warning',
      message: 'switch head connector line intrudes into the switch label shape',
      ownerHint: 'diagram-text-artist',
    })
  }

  if (metrics.plan?.adjacentLineJoinCount) {
    findings.push({
      id: 'ascii-adjacent-line-join',
      severity: 'warning',
      message: 'ASCII output contains adjacent vertical and horizontal line glyphs where a shared corner is expected',
      ownerHint: 'graph-scene/routing',
    })
  }

  if (metrics.plan?.lineCornerMissingCount) {
    findings.push({
      id: 'ascii-line-corner-missing',
      severity: 'warning',
      message: 'text diagram plan expects a solid line corner but the rendered glyph does not join the route',
      ownerHint: 'text-canvas',
    })
  }

  return findings
}

export function inspectPlanInvariants(
  text: string,
  plan: TextDiagramPlan,
  charset: TextCharset = 'unicode',
): HarnessFinding[] {
  const findings: HarnessFinding[] = []
  const grid = buildDisplayGrid(text)
  const sortedOps = sortPlanOpsByLayer(plan)

  // 1. plan-box-overlap: two concrete opaque box ops with non-identical bounds intersect
  const opaqueBoxes = plan.ops.filter(
    (op): op is TextDiagramBoxOp => op.type === 'box' && op.opaque !== false && op.width > 0 && op.height > 0,
  )
  for (let i = 0; i < opaqueBoxes.length; i++) {
    const a = opaqueBoxes[i]
    for (let j = i + 1; j < opaqueBoxes.length; j++) {
      const b = opaqueBoxes[j]
      if (a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height) continue
      const ix1 = Math.max(a.x, b.x)
      const iy1 = Math.max(a.y, b.y)
      const ix2 = Math.min(a.x + a.width - 1, b.x + b.width - 1)
      const iy2 = Math.min(a.y + a.height - 1, b.y + b.height - 1)
      if (ix1 <= ix2 && iy1 <= iy2) {
        findings.push({
          id: 'plan-box-overlap',
          severity: 'error',
          message: `opaque box ops overlap at (${ix1}, ${iy1})`,
          cell: { x: ix1, y: iy1 },
          crop: extractDisplayCrop(grid, ix1, iy1),
          ownerHint: 'graph-scene/layout',
        })
      }
    }
  }

  // 2. plan-edge-pierces-box: edge-layer line passes strictly through interior of a node-layer opaque box
  const nodeOpaqueBoxes = opaqueBoxes.filter(op => resolvePlanOpLayer(op) === 'node' && op.width >= 3 && op.height >= 3)
  for (const op of plan.ops) {
    if (op.type !== 'line' || resolvePlanOpLayer(op) !== 'edge') continue
    if (op.from.y === op.to.y) {
      const y = op.from.y
      const xMin = Math.min(op.from.x, op.to.x)
      const xMax = Math.max(op.from.x, op.to.x)
      for (const box of nodeOpaqueBoxes) {
        if (y > box.y && y < box.y + box.height - 1) {
          const hitX = Math.max(xMin, box.x + 1)
          if (hitX <= Math.min(xMax, box.x + box.width - 2)) {
            findings.push({
              id: 'plan-edge-pierces-box',
              severity: 'error',
              message: `edge line pierces interior of node box at (${hitX}, ${y})`,
              cell: { x: hitX, y },
              crop: extractDisplayCrop(grid, hitX, y),
              ownerHint: 'graph-scene/routing',
            })
            break
          }
        }
      }
    } else if (op.from.x === op.to.x) {
      const x = op.from.x
      const yMin = Math.min(op.from.y, op.to.y)
      const yMax = Math.max(op.from.y, op.to.y)
      for (const box of nodeOpaqueBoxes) {
        if (x > box.x && x < box.x + box.width - 1) {
          const hitY = Math.max(yMin, box.y + 1)
          if (hitY <= Math.min(yMax, box.y + box.height - 2)) {
            findings.push({
              id: 'plan-edge-pierces-box',
              severity: 'error',
              message: `edge line pierces interior of node box at (${x}, ${hitY})`,
              cell: { x, y: hitY },
              crop: extractDisplayCrop(grid, x, hitY),
              ownerHint: 'graph-scene/routing',
            })
            break
          }
        }
      }
    }
  }

  // 3. plan-marker-clobbered: line endpoint marker glyph does not match expected glyph (when not occluded)
  const markerTable = charset === 'ascii' ? ASCII_ENDPOINT_MARKERS : UNICODE_ENDPOINT_MARKERS
  for (let i = 0; i < sortedOps.length; i++) {
    const { op } = sortedOps[i]
    if (op.type !== 'line') continue

    const isHoriz = op.from.y === op.to.y
    const isVert = op.from.x === op.to.x
    if (!isHoriz && !isVert) continue

    const ux = isHoriz ? (op.to.x >= op.from.x ? 1 : -1) : 0
    const uy = isVert ? (op.to.y >= op.from.y ? 1 : -1) : 0

    if (op.startMarker && op.startMarker !== 'none') {
      const ex = op.from.x
      const ey = op.from.y
      if (!isCellOccludedByHigherBox(ex, ey, sortedOps, i)) {
        const expected = markerTable[op.startMarker][dirFromUnit(-ux, -uy)]
        const actual = getDisplayGlyph(grid, ex, ey)
        if (actual !== expected) {
          findings.push({
            id: 'plan-marker-clobbered',
            severity: 'error',
            message: `expected startMarker '${op.startMarker}' glyph '${expected}' at (${ex}, ${ey}), got '${
              actual || ' '
            }'`,
            cell: { x: ex, y: ey },
            crop: extractDisplayCrop(grid, ex, ey),
            ownerHint: 'graph-scene/routing',
          })
        }
      }
    }

    if (op.endMarker && op.endMarker !== 'none') {
      const ex = op.to.x
      const ey = op.to.y
      if (!isCellOccludedByHigherBox(ex, ey, sortedOps, i)) {
        const expected = markerTable[op.endMarker][dirFromUnit(ux, uy)]
        const actual = getDisplayGlyph(grid, ex, ey)
        if (actual !== expected) {
          findings.push({
            id: 'plan-marker-clobbered',
            severity: 'error',
            message: `expected endMarker '${op.endMarker}' glyph '${expected}' at (${ex}, ${ey}), got '${
              actual || ' '
            }'`,
            cell: { x: ex, y: ey },
            crop: extractDisplayCrop(grid, ex, ey),
            ownerHint: 'graph-scene/routing',
          })
        }
      }
    }
  }

  // 4. ascii-charset-leak: in ascii mode, no Unicode box/marker glyphs may leak into output
  if (charset === 'ascii') {
    outer: for (let y = 0; y < grid.height; y++) {
      const row = grid.rows[y]
      if (!row) continue
      const cols = Array.from(row.keys()).sort((a, b) => a - b)
      for (const x of cols) {
        const cell = row.get(x)
        if (!cell || cell.isContinuation) continue
        if (NON_ASCII_DIAGRAM_GLYPH_RE.test(cell.glyph)) {
          findings.push({
            id: 'ascii-charset-leak',
            severity: 'error',
            message: `non-ASCII diagram glyph '${cell.glyph}' leaked into ascii output at (${x}, ${y})`,
            cell: { x, y },
            crop: extractDisplayCrop(grid, x, y),
            ownerHint: 'diagram-text-artist',
          })
          break outer
        }
      }
    }
  }

  return findings
}

export function runErAsciiRules(input: { text: string }): HarnessFinding[] {
  const findings: HarnessFinding[] = []
  if (/\b[A-Za-z0-9_-]+\s+[|}o][|{][-.]{2}[o|][|{]\s+[A-Za-z0-9_-]+\s*:/.test(input.text)) {
    findings.push({
      id: 'er-raw-relationship-legend',
      severity: 'error',
      message: 'ER ASCII output still contains raw relationship DSL instead of visual connector layout',
    })
  }
  if (/\binherit\b/.test(input.text)) {
    findings.push({
      id: 'er-raw-inheritance-legend',
      severity: 'error',
      message: 'ER ASCII output still contains raw inheritance text instead of an ISA connector',
    })
  }
  return findings
}
