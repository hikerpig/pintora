import type { CardinalDir, TextCharset, TextDiagramBoxOp, TextDiagramLineOp, TextDiagramPlan } from '@pintora/core'
import { loadCoreRuntime } from '../../util/workspace-runtime'
import {
  type AsciiMetricSnapshot,
  isCellOccludedByHigherBox,
  resolvePlanOpLayer,
  sortPlanOpsByLayer,
} from '../ascii-metrics'
import { buildDisplayGrid, extractDisplayCrop, getDisplayGlyph } from '../display-grid'
import { HarnessFinding } from '../findings'

const NON_ASCII_DIAGRAM_GLYPH_RE = /[┌┐└┘╭╮╰╯├┤┬┴┼─│═║┏┓┗┛┣┫┳┻╋━┃╔╗╚╝╠╣╦╩╬╌┆▶◀▼▲▷◁▽△◆◇○╟╢╤╧█▓▒✕●◉]/
const HORIZONTAL_PASSTHROUGH_RE = /^[─╌━═\-.= ]$/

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
  const { resolveTextMarkerSpec } = loadCoreRuntime()
  for (let i = 0; i < sortedOps.length; i++) {
    const { op } = sortedOps[i]
    if (op.type !== 'line') continue

    const isHoriz = op.from.y === op.to.y
    const isVert = op.from.x === op.to.x
    if (!isHoriz && !isVert) continue

    const ux = isHoriz ? (op.to.x >= op.from.x ? 1 : -1) : 0
    const uy = isVert ? (op.to.y >= op.from.y ? 1 : -1) : 0
    const segLength = isHoriz ? Math.abs(op.to.x - op.from.x) + 1 : Math.abs(op.to.y - op.from.y) + 1

    if (op.startMarker && op.startMarker !== 'none') {
      const ex = op.from.x
      const ey = op.from.y
      const spec = resolveTextMarkerSpec(op.startMarker, dirFromUnit(-ux, -uy), charset)
      if (!isCellOccludedByHigherBox(ex, ey, sortedOps, i)) {
        const actual = getDisplayGlyph(grid, ex, ey)
        if (actual !== spec.inner) {
          findings.push({
            id: 'plan-marker-clobbered',
            severity: 'error',
            message: `expected startMarker '${op.startMarker}' glyph '${spec.inner}' at (${ex}, ${ey}), got '${
              actual || ' '
            }'`,
            cell: { x: ex, y: ey },
            crop: extractDisplayCrop(grid, ex, ey),
            ownerHint: 'graph-scene/routing',
          })
        }
      }
      if (spec.outer && segLength >= 2) {
        const ox = ex + ux
        const oy = ey + uy
        if (!isCellOccludedByHigherBox(ox, oy, sortedOps, i)) {
          const actualOuter = getDisplayGlyph(grid, ox, oy)
          if (actualOuter !== spec.outer) {
            findings.push({
              id: 'plan-marker-clobbered',
              severity: 'error',
              message: `expected startMarker '${op.startMarker}' outer glyph '${spec.outer}' at (${ox}, ${oy}), got '${
                actualOuter || ' '
              }'`,
              cell: { x: ox, y: oy },
              crop: extractDisplayCrop(grid, ox, oy),
              ownerHint: 'graph-scene/routing',
            })
          }
        }
      }
    }

    if (op.endMarker && op.endMarker !== 'none') {
      const ex = op.to.x
      const ey = op.to.y
      const spec = resolveTextMarkerSpec(op.endMarker, dirFromUnit(ux, uy), charset)
      if (!isCellOccludedByHigherBox(ex, ey, sortedOps, i)) {
        const actual = getDisplayGlyph(grid, ex, ey)
        if (actual !== spec.inner) {
          findings.push({
            id: 'plan-marker-clobbered',
            severity: 'error',
            message: `expected endMarker '${op.endMarker}' glyph '${spec.inner}' at (${ex}, ${ey}), got '${
              actual || ' '
            }'`,
            cell: { x: ex, y: ey },
            crop: extractDisplayCrop(grid, ex, ey),
            ownerHint: 'graph-scene/routing',
          })
        }
      }
      if (spec.outer && segLength >= 2) {
        const ox = ex - ux
        const oy = ey - uy
        if (!isCellOccludedByHigherBox(ox, oy, sortedOps, i)) {
          const actualOuter = getDisplayGlyph(grid, ox, oy)
          if (actualOuter !== spec.outer) {
            findings.push({
              id: 'plan-marker-clobbered',
              severity: 'error',
              message: `expected endMarker '${op.endMarker}' outer glyph '${spec.outer}' at (${ox}, ${oy}), got '${
                actualOuter || ' '
              }'`,
              cell: { x: ox, y: oy },
              crop: extractDisplayCrop(grid, ox, oy),
              ownerHint: 'graph-scene/routing',
            })
          }
        }
      }
    }
  }

  // 4. plan-unintended-collinear-merge: two edge lines with different junctionGroups overlap collinearly
  const groupedEdgeLines = plan.ops.filter(
    (op): op is TextDiagramLineOp =>
      op.type === 'line' && resolvePlanOpLayer(op) === 'edge' && Boolean(op.junctionGroup),
  )
  const reportedPairs = new Set<string>()
  for (let i = 0; i < groupedEdgeLines.length; i++) {
    const a = groupedEdgeLines[i]
    for (let j = i + 1; j < groupedEdgeLines.length; j++) {
      const b = groupedEdgeLines[j]
      if (a.junctionGroup === b.junctionGroup) continue
      const pairKey = [a.junctionGroup!, b.junctionGroup!].sort().join('::')
      if (reportedPairs.has(pairKey)) continue

      if (
        a.from.y === a.to.y &&
        b.from.y === b.to.y &&
        a.from.y === b.from.y &&
        a.from.x !== a.to.x &&
        b.from.x !== b.to.x
      ) {
        const minA = Math.min(a.from.x, a.to.x)
        const maxA = Math.max(a.from.x, a.to.x)
        const minB = Math.min(b.from.x, b.to.x)
        const maxB = Math.max(b.from.x, b.to.x)
        if (Math.max(minA, minB) <= Math.min(maxA, maxB)) {
          const cx = Math.max(minA, minB)
          reportedPairs.add(pairKey)
          findings.push({
            id: 'plan-unintended-collinear-merge',
            severity: 'error',
            message: `unrelated edges '${a.junctionGroup}' and '${b.junctionGroup}' overlap horizontally on y=${a.from.y}`,
            cell: { x: cx, y: a.from.y },
            crop: extractDisplayCrop(grid, cx, a.from.y),
            ownerHint: 'graph-scene/routing',
          })
        }
      } else if (
        a.from.x === a.to.x &&
        b.from.x === b.to.x &&
        a.from.x === b.from.x &&
        a.from.y !== a.to.y &&
        b.from.y !== b.to.y
      ) {
        const minA = Math.min(a.from.y, a.to.y)
        const maxA = Math.max(a.from.y, a.to.y)
        const minB = Math.min(b.from.y, b.to.y)
        const maxB = Math.max(b.from.y, b.to.y)
        if (Math.max(minA, minB) <= Math.min(maxA, maxB)) {
          const cy = Math.max(minA, minB)
          reportedPairs.add(pairKey)
          findings.push({
            id: 'plan-unintended-collinear-merge',
            severity: 'error',
            message: `unrelated edges '${a.junctionGroup}' and '${b.junctionGroup}' overlap vertically on x=${a.from.x}`,
            cell: { x: a.from.x, y: cy },
            crop: extractDisplayCrop(grid, a.from.x, cy),
            ownerHint: 'graph-scene/routing',
          })
        }
      }
    }
  }

  // 5. plan-excessive-empty-slice: > 4 consecutive non-box interior columns containing only horizontal pass-through glyphs/spaces
  if (plan.width >= 20) {
    const boxCols = new Set<number>()
    for (const box of opaqueBoxes) {
      for (let bx = box.x; bx < box.x + box.width; bx++) boxCols.add(bx)
    }
    let run = 0
    for (let x = 1; x < grid.width - 1; x++) {
      if (boxCols.has(x)) {
        run = 0
        continue
      }
      let hasHorizontal = false
      let onlyPassThrough = true
      for (let y = 0; y < grid.height; y++) {
        const glyph = getDisplayGlyph(grid, x, y) || ' '
        if (!HORIZONTAL_PASSTHROUGH_RE.test(glyph)) {
          onlyPassThrough = false
          break
        }
        if (glyph !== ' ') hasHorizontal = true
      }
      if (onlyPassThrough && hasHorizontal) {
        run += 1
        if (run > 4) {
          findings.push({
            id: 'plan-excessive-empty-slice',
            severity: 'warning',
            message: `more than 4 consecutive horizontal pass-through columns ending at x=${x}`,
            cell: { x, y: 0 },
            ownerHint: 'graph-scene/compact',
          })
          break
        }
      } else {
        run = 0
      }
    }
  }

  // 6. ascii-charset-leak: in ascii mode, no Unicode box/marker glyphs may leak into output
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
