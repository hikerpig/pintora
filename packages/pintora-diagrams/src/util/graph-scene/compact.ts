import type { CompactedGraphScene, GridBox, RoutedEdge, RoutedGraphScene } from './types'

const MAX_EMPTY_SLICE_RUN = 1

function remapBox(box: GridBox, mapY: (y: number) => number): GridBox {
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

/**
 * Stage 5: Pure Empty-Slice Strip Removal.
 * Removes globally empty vertical pass-through rows while preserving 100% of box heights,
 * group headers, horizontal route segments, terminal marker stubs, and labels.
 */
export function compactSceneGaps(routed: RoutedGraphScene): CompactedGraphScene {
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

  // 1. Concrete nodes and groups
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

  // 2. Attached Notes
  for (const [, box] of noteBoxes) {
    trackY(box.top)
    trackY(box.bottom)
    for (let y = box.top; y <= box.bottom; y++) {
      occupiedRows.add(y)
    }
  }

  // 3. Routed edges: every route vertex/corner row, horizontal segments, terminal marker stubs, and labels
  for (const re of routedEdges) {
    const { route, measuredEdge, labelPoint, startLabelPoint, endLabelPoint } = re
    for (const p of route) {
      trackY(p.y)
      // Never fold any row containing a route endpoint or bend vertex
      occupiedRows.add(p.y)
    }

    for (let i = 1; i < route.length; i++) {
      const a = route[i - 1]
      const b = route[i]
      if (a.y === b.y) {
        occupiedRows.add(a.y)
      }
    }

    // Reserve start & end terminal marker stub rows (including the bend row past the marker)
    // so orthogonal exit/entry length >= max(1, markerSpan) is strictly invariant under compaction.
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

  // Strictly monotonic strip folding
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
      if (emptyRun <= MAX_EMPTY_SLICE_RUN) {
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
    nextNodeBoxes.set(id, remapBox(box, mapY))
  }

  const nextNoteBoxes = new Map<string, GridBox>()
  for (const [id, box] of noteBoxes) {
    nextNoteBoxes.set(id, remapBox(box, mapY))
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
