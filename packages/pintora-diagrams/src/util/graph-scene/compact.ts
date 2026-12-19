import { stringCellWidth } from '@pintora/core'
import type { CompactedGraphScene, GridBox, RoutedEdge, RoutedGraphScene } from './types'

const MAX_EMPTY_SLICE_RUN_Y = 1
const MAX_EMPTY_SLICE_RUN_X = 2

function remapBoxY(box: GridBox, mapY: (y: number) => number): GridBox {
  const top = mapY(box.top)
  const bottom = mapY(box.bottom)
  const height = bottom - top + 1
  return {
    ...box,
    top,
    bottom,
    height,
    centerY: top + Math.floor(height / 2),
  }
}

function remapBoxX(box: GridBox, mapX: (x: number) => number): GridBox {
  const left = mapX(box.left)
  const right = mapX(box.right)
  const width = right - left + 1
  return {
    ...box,
    left,
    right,
    width,
    centerX: left + Math.floor(width / 2),
  }
}

function alignedHorizontalSpan(
  x: number,
  text: string,
  align: 'left' | 'center' | 'right' = 'center',
): { left: number; right: number } {
  const w = Math.max(1, stringCellWidth(text))
  let left = x
  if (align === 'center') left = x - Math.floor(w / 2)
  else if (align === 'right') left = x - w + 1
  return { left, right: left + w - 1 }
}

function compactRows(routed: RoutedGraphScene): CompactedGraphScene {
  const { unpacked, routedEdges } = routed
  const { solved, nodeBoxes, noteBoxes } = unpacked
  const { measured } = solved
  const { scene, nodes } = measured

  const occupiedRows = new Set<number>()
  let minY = Infinity
  let maxY = -Infinity

  const trackY = (y: number) => {
    if (y < minY) minY = y
    if (y > maxY) maxY = y
  }

  for (const m of nodes) {
    const box = nodeBoxes.get(m.node.id)
    if (!box) continue
    trackY(box.top)
    trackY(box.bottom)
    if (m.node.kind === 'group') {
      const headerRows = m.headerRows ?? 1
      for (let y = box.top; y <= Math.min(box.bottom, box.top + headerRows + 1); y++) {
        occupiedRows.add(y)
      }
      for (let y = Math.max(box.top, box.bottom - 1); y <= box.bottom; y++) {
        occupiedRows.add(y)
      }
    } else {
      for (let y = box.top; y <= box.bottom; y++) {
        occupiedRows.add(y)
      }
    }
  }

  for (const [, box] of noteBoxes) {
    trackY(box.top)
    trackY(box.bottom)
    for (let y = box.top; y <= box.bottom; y++) {
      occupiedRows.add(y)
    }
  }

  for (const re of routedEdges) {
    const { route, measuredEdge, labelPoint, startLabelPoint, endLabelPoint } = re
    for (const p of route) {
      trackY(p.y)
      occupiedRows.add(p.y)
    }

    for (let i = 1; i < route.length; i++) {
      const a = route[i - 1]
      const b = route[i]
      if (a.y === b.y) {
        occupiedRows.add(a.y)
      }
    }

    if (route.length >= 2) {
      const startReq = Math.max(1, measuredEdge.startSpan)
      const sUy = Math.sign(route[1].y - route[0].y)
      if (sUy !== 0) {
        const sSegLen = Math.abs(route[1].y - route[0].y)
        const reserve = Math.min(sSegLen, startReq)
        for (let i = 0; i <= reserve; i++) {
          occupiedRows.add(route[0].y + sUy * i)
        }
      }

      const endReq = Math.max(1, measuredEdge.endSpan)
      const last = route[route.length - 1]
      const prev = route[route.length - 2]
      const eUy = Math.sign(prev.y - last.y)
      if (eUy !== 0) {
        const eSegLen = Math.abs(prev.y - last.y)
        const reserve = Math.min(eSegLen, endReq)
        for (let i = 0; i <= reserve; i++) {
          occupiedRows.add(last.y + eUy * i)
        }
      }
    }

    if (labelPoint) {
      trackY(labelPoint.y)
      occupiedRows.add(labelPoint.y)
    }
    if (startLabelPoint) {
      trackY(startLabelPoint.y)
      occupiedRows.add(startLabelPoint.y)
    }
    if (endLabelPoint) {
      trackY(endLabelPoint.y)
      occupiedRows.add(endLabelPoint.y)
    }
  }

  if (minY === Infinity || maxY === -Infinity) {
    return {
      scene,
      measured,
      nodeBoxes,
      noteBoxes,
      routedEdges,
    }
  }

  const yMapping = new Map<number, number>()
  let outY = minY
  let emptyRun = 0
  for (let y = minY; y <= maxY; y++) {
    if (occupiedRows.has(y)) {
      emptyRun = 0
      yMapping.set(y, outY)
      outY += 1
    } else {
      emptyRun += 1
      if (emptyRun <= MAX_EMPTY_SLICE_RUN_Y) {
        yMapping.set(y, outY)
        outY += 1
      } else {
        yMapping.set(y, outY - 1)
      }
    }
  }

  const mapY = (y: number): number => {
    const mapped = yMapping.get(y)
    if (mapped !== undefined) return mapped
    if (y < minY) return y
    return outY - 1 + (y - maxY)
  }

  const nextNodeBoxes = new Map<string, GridBox>()
  for (const [id, box] of nodeBoxes) {
    nextNodeBoxes.set(id, remapBoxY(box, mapY))
  }

  const nextNoteBoxes = new Map<string, GridBox>()
  for (const [id, box] of noteBoxes) {
    nextNoteBoxes.set(id, remapBoxY(box, mapY))
  }

  const nextRoutedEdges: RoutedEdge[] = routedEdges.map(re => ({
    ...re,
    route: re.route.map(p => ({ x: p.x, y: mapY(p.y) })),
    labelPoint: re.labelPoint ? { x: re.labelPoint.x, y: mapY(re.labelPoint.y) } : undefined,
    startLabelPoint: re.startLabelPoint ? { x: re.startLabelPoint.x, y: mapY(re.startLabelPoint.y) } : undefined,
    endLabelPoint: re.endLabelPoint ? { x: re.endLabelPoint.x, y: mapY(re.endLabelPoint.y) } : undefined,
  }))

  return {
    scene,
    measured,
    nodeBoxes: nextNodeBoxes,
    noteBoxes: nextNoteBoxes,
    routedEdges: nextRoutedEdges,
  }
}

function compactColumns(state: CompactedGraphScene): CompactedGraphScene {
  const { scene, measured, nodeBoxes, noteBoxes, routedEdges } = state
  const { nodes } = measured

  const occupiedCols = new Set<number>()
  let minX = Infinity
  let maxX = -Infinity

  const trackX = (x: number) => {
    if (x < minX) minX = x
    if (x > maxX) maxX = x
  }

  const markSpan = (left: number, right: number) => {
    trackX(left)
    trackX(right)
    for (let x = left; x <= right; x++) {
      occupiedCols.add(x)
    }
  }

  for (const m of nodes) {
    const box = nodeBoxes.get(m.node.id)
    if (!box) continue
    trackX(box.left)
    trackX(box.right)
    if (m.node.kind === 'group') {
      const headerTextW = Math.max(
        m.node.label ? stringCellWidth(m.node.label) : 0,
        m.node.sublabel ? stringCellWidth(m.node.sublabel) : 0,
      )
      const leftProtectEnd = Math.min(box.right, box.left + headerTextW + 3)
      for (let x = box.left; x <= leftProtectEnd; x++) {
        occupiedCols.add(x)
      }
      for (let x = Math.max(box.left, box.right - 1); x <= box.right; x++) {
        occupiedCols.add(x)
      }
    } else {
      for (let x = box.left; x <= box.right; x++) {
        occupiedCols.add(x)
      }
    }
  }

  for (const [, box] of noteBoxes) {
    markSpan(box.left, box.right)
  }

  for (const re of routedEdges) {
    const { route, measuredEdge, labelPoint, startLabelPoint, startLabelAlign, endLabelPoint, endLabelAlign } = re
    for (const p of route) {
      trackX(p.x)
      occupiedCols.add(p.x)
    }

    for (let i = 1; i < route.length; i++) {
      const a = route[i - 1]
      const b = route[i]
      if (a.x === b.x) {
        occupiedCols.add(a.x)
      }
    }

    if (route.length >= 2) {
      const startReq = Math.max(1, measuredEdge.startSpan)
      const sUx = Math.sign(route[1].x - route[0].x)
      if (sUx !== 0) {
        const sSegLen = Math.abs(route[1].x - route[0].x)
        const reserve = Math.min(sSegLen, startReq)
        for (let i = 0; i <= reserve; i++) {
          occupiedCols.add(route[0].x + sUx * i)
        }
      }

      const endReq = Math.max(1, measuredEdge.endSpan)
      const last = route[route.length - 1]
      const prev = route[route.length - 2]
      const eUx = Math.sign(prev.x - last.x)
      if (eUx !== 0) {
        const eSegLen = Math.abs(prev.x - last.x)
        const reserve = Math.min(eSegLen, endReq)
        for (let i = 0; i <= reserve; i++) {
          occupiedCols.add(last.x + eUx * i)
        }
      }
    }

    if (labelPoint && measuredEdge.edge.label) {
      const span = alignedHorizontalSpan(labelPoint.x, measuredEdge.edge.label, 'center')
      markSpan(span.left, span.right)
    }
    if (startLabelPoint && measuredEdge.edge.startLabel) {
      const span = alignedHorizontalSpan(startLabelPoint.x, measuredEdge.edge.startLabel, startLabelAlign ?? 'left')
      markSpan(span.left, span.right)
    }
    if (endLabelPoint && measuredEdge.edge.endLabel) {
      const span = alignedHorizontalSpan(endLabelPoint.x, measuredEdge.edge.endLabel, endLabelAlign ?? 'left')
      markSpan(span.left, span.right)
    }
  }

  if (minX === Infinity || maxX === -Infinity) {
    return state
  }

  const xMapping = new Map<number, number>()
  let outX = minX
  let emptyRun = 0
  for (let x = minX; x <= maxX; x++) {
    if (occupiedCols.has(x)) {
      emptyRun = 0
      xMapping.set(x, outX)
      outX += 1
    } else {
      emptyRun += 1
      if (emptyRun <= MAX_EMPTY_SLICE_RUN_X) {
        xMapping.set(x, outX)
        outX += 1
      } else {
        xMapping.set(x, outX - 1)
      }
    }
  }

  const mapX = (x: number): number => {
    const mapped = xMapping.get(x)
    if (mapped !== undefined) return mapped
    if (x < minX) return x
    return outX - 1 + (x - maxX)
  }

  const nextNodeBoxes = new Map<string, GridBox>()
  for (const [id, box] of nodeBoxes) {
    nextNodeBoxes.set(id, remapBoxX(box, mapX))
  }

  const nextNoteBoxes = new Map<string, GridBox>()
  for (const [id, box] of noteBoxes) {
    nextNoteBoxes.set(id, remapBoxX(box, mapX))
  }

  const nextRoutedEdges: RoutedEdge[] = routedEdges.map(re => ({
    ...re,
    route: re.route.map(p => ({ x: mapX(p.x), y: p.y })),
    labelPoint: re.labelPoint ? { x: mapX(re.labelPoint.x), y: re.labelPoint.y } : undefined,
    startLabelPoint: re.startLabelPoint ? { x: mapX(re.startLabelPoint.x), y: re.startLabelPoint.y } : undefined,
    endLabelPoint: re.endLabelPoint ? { x: mapX(re.endLabelPoint.x), y: re.endLabelPoint.y } : undefined,
  }))

  return {
    scene,
    measured,
    nodeBoxes: nextNodeBoxes,
    noteBoxes: nextNoteBoxes,
    routedEdges: nextRoutedEdges,
  }
}

/**
 * Stage 5: Pure Empty-Slice Strip Removal (Y rows + X columns).
 * Removes globally empty vertical pass-through rows and horizontal pass-through columns
 * while preserving 100% of box dimensions, group headers, route bends, terminal marker stubs, and labels.
 */
export function compactSceneGaps(routed: RoutedGraphScene): CompactedGraphScene {
  return compactColumns(compactRows(routed))
}
