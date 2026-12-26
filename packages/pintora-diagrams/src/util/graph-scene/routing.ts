import { stringCellWidth } from '@pintora/core'
import type { LayoutNode } from '../graph'
import { manhattanize, midpoint, roundPoint } from '../text-diagram'
import { expandGroupsBottomUp } from './layout'
import type { GridBox, GridPoint, MeasuredEdge, RoutedEdge, RoutedGraphScene, UnpackedBoxScene } from './types'

type Wall = 'top' | 'bottom' | 'left' | 'right'

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n))
}

export function simplifyRoute(points: GridPoint[]): GridPoint[] {
  if (points.length <= 2) {
    if (points.length === 2 && points[0].x === points[1].x && points[0].y === points[1].y) {
      return [points[0]]
    }
    return points.slice()
  }

  // Remove consecutive duplicates first
  const deduped: GridPoint[] = [points[0]]
  for (let i = 1; i < points.length; i++) {
    const prev = deduped[deduped.length - 1]
    if (points[i].x !== prev.x || points[i].y !== prev.y) {
      deduped.push(points[i])
    }
  }
  if (deduped.length <= 2) return deduped

  // Remove collinear intermediate points
  const out: GridPoint[] = [deduped[0]]
  for (let i = 1; i < deduped.length - 1; i++) {
    const prev = out[out.length - 1]
    const curr = deduped[i]
    const next = deduped[i + 1]
    const sameX = prev.x === curr.x && curr.x === next.x
    const sameY = prev.y === curr.y && curr.y === next.y
    if (!sameX && !sameY) {
      out.push(curr)
    }
  }
  out.push(deduped[deduped.length - 1])
  return out
}

function outwardVector(wall: Wall): GridPoint {
  switch (wall) {
    case 'top':
      return { x: 0, y: -1 }
    case 'bottom':
      return { x: 0, y: 1 }
    case 'left':
      return { x: -1, y: 0 }
    case 'right':
      return { x: 1, y: 0 }
  }
}

function chooseWalls(
  sourceBox: GridBox,
  targetBox: GridBox,
  direction: 'TB' | 'BT' | 'LR' | 'RL',
): { sourceWall: Wall; targetWall: Wall } {
  const isHorizontal = direction === 'LR' || direction === 'RL'

  const targetBelow = targetBox.top > sourceBox.bottom
  const targetAbove = targetBox.bottom < sourceBox.top
  const targetRight = targetBox.left > sourceBox.right
  const targetLeft = targetBox.right < sourceBox.left

  if (isHorizontal) {
    if (targetRight) return { sourceWall: 'right', targetWall: 'left' }
    if (targetLeft) return { sourceWall: 'left', targetWall: 'right' }
    if (targetBelow) return { sourceWall: 'bottom', targetWall: 'top' }
    if (targetAbove) return { sourceWall: 'top', targetWall: 'bottom' }
  } else {
    if (targetBelow) return { sourceWall: 'bottom', targetWall: 'top' }
    if (targetAbove) return { sourceWall: 'top', targetWall: 'bottom' }
    if (targetRight) return { sourceWall: 'right', targetWall: 'left' }
    if (targetLeft) return { sourceWall: 'left', targetWall: 'right' }
  }

  // Fallback for overlapping / nested boxes (e.g. ancestor <-> descendant)
  const dx = targetBox.centerX - sourceBox.centerX
  const dy = targetBox.centerY - sourceBox.centerY
  if (Math.abs(dx) >= Math.abs(dy)) {
    return dx >= 0 ? { sourceWall: 'right', targetWall: 'left' } : { sourceWall: 'left', targetWall: 'right' }
  }
  return dy >= 0 ? { sourceWall: 'bottom', targetWall: 'top' } : { sourceWall: 'top', targetWall: 'bottom' }
}

function wallPortPoint(box: GridBox, wall: Wall, slot: number): GridPoint {
  switch (wall) {
    case 'top':
      return { x: slot, y: box.top - 1 }
    case 'bottom':
      return { x: slot, y: box.bottom + 1 }
    case 'left':
      return { x: box.left - 1, y: slot }
    case 'right':
      return { x: box.right + 1, y: slot }
  }
}

function segmentHitsBox(a: GridPoint, b: GridPoint, box: GridBox): boolean {
  const minX = Math.min(a.x, b.x)
  const maxX = Math.max(a.x, b.x)
  const minY = Math.min(a.y, b.y)
  const maxY = Math.max(a.y, b.y)
  return minX <= box.right && maxX >= box.left && minY <= box.bottom && maxY >= box.top
}

function findPiercedObstacles(route: GridPoint[], obstacleBoxes: GridBox[]): GridBox[] {
  const hit: GridBox[] = []
  for (const box of obstacleBoxes) {
    for (let i = 1; i < route.length; i++) {
      if (segmentHitsBox(route[i - 1], route[i], box)) {
        hit.push(box)
        break
      }
    }
  }
  return hit
}

function routePiercesObstacles(route: GridPoint[], obstacleBoxes: GridBox[]): GridBox | undefined {
  return findPiercedObstacles(route, obstacleBoxes)[0]
}

type TrackEntry = { min: number; max: number; group: string }

class TrackRegistry {
  private horiz = new Map<number, TrackEntry[]>()
  private vert = new Map<number, TrackEntry[]>()

  hasSegmentConflict(a: GridPoint, b: GridPoint, group: string): boolean {
    if (a.y === b.y && a.x !== b.x) {
      const list = this.horiz.get(a.y)
      if (!list) return false
      const min = Math.min(a.x, b.x)
      const max = Math.max(a.x, b.x)
      return list.some(e => e.group !== group && Math.max(e.min, min) <= Math.min(e.max, max))
    }
    if (a.x === b.x && a.y !== b.y) {
      const list = this.vert.get(a.x)
      if (!list) return false
      const min = Math.min(a.y, b.y)
      const max = Math.max(a.y, b.y)
      return list.some(e => e.group !== group && Math.max(e.min, min) <= Math.min(e.max, max))
    }
    return false
  }

  hasRouteConflict(route: GridPoint[], group: string): boolean {
    for (let i = 1; i < route.length; i++) {
      if (this.hasSegmentConflict(route[i - 1], route[i], group)) return true
    }
    return false
  }

  recordRoute(route: GridPoint[], group: string): void {
    for (let i = 1; i < route.length; i++) {
      const a = route[i - 1]
      const b = route[i]
      if (a.y === b.y && a.x !== b.x) {
        const list = this.horiz.get(a.y) ?? []
        list.push({ min: Math.min(a.x, b.x), max: Math.max(a.x, b.x), group })
        this.horiz.set(a.y, list)
      } else if (a.x === b.x && a.y !== b.y) {
        const list = this.vert.get(a.x) ?? []
        list.push({ min: Math.min(a.y, b.y), max: Math.max(a.y, b.y), group })
        this.vert.set(a.x, list)
      }
    }
  }
}

function buildSideChannelDetour(
  start: GridPoint,
  startStub: GridPoint,
  endStub: GridPoint,
  end: GridPoint,
  sourceWall: Wall,
  pierced: GridBox[],
  interiorWaypoints: GridPoint[],
  obstacleBoxes: GridBox[],
  tracks?: TrackRegistry,
  junctionGroup = '',
): GridPoint[] | undefined {
  const isVerticalFlow = sourceWall === 'bottom' || sourceWall === 'top'
  if (isVerticalFlow) {
    const unionLeft = Math.min(...pierced.map(b => b.left))
    const unionRight = Math.max(...pierced.map(b => b.right))
    const refX = interiorWaypoints[0]?.x ?? start.x
    const distLeft = Math.abs(refX - (unionLeft - 2))
    const distRight = Math.abs(unionRight + 2 - refX)
    const sides: Array<'left' | 'right'> = distLeft <= distRight ? ['left', 'right'] : ['right', 'left']

    for (const side of sides) {
      for (let step = 0; step < 16; step++) {
        const bypassX = side === 'left' ? unionLeft - 2 - step * 2 : unionRight + 2 + step * 2
        const detour = simplifyRoute([
          start,
          startStub,
          { x: bypassX, y: startStub.y },
          { x: bypassX, y: endStub.y },
          endStub,
          end,
        ])
        if (
          !routePiercesObstacles(detour, obstacleBoxes) &&
          (!tracks || !tracks.hasRouteConflict(detour, junctionGroup))
        ) {
          return detour
        }
      }
    }
    return undefined
  }

  const unionTop = Math.min(...pierced.map(b => b.top))
  const unionBottom = Math.max(...pierced.map(b => b.bottom))
  const refY = interiorWaypoints[0]?.y ?? start.y
  const distTop = Math.abs(refY - (unionTop - 2))
  const distBottom = Math.abs(unionBottom + 2 - refY)
  const sides: Array<'top' | 'bottom'> = distTop <= distBottom ? ['top', 'bottom'] : ['bottom', 'top']

  for (const side of sides) {
    for (let step = 0; step < 16; step++) {
      const bypassY = side === 'top' ? unionTop - 2 - step * 2 : unionBottom + 2 + step * 2
      const detour = simplifyRoute([
        start,
        startStub,
        { x: startStub.x, y: bypassY },
        { x: endStub.x, y: bypassY },
        endStub,
        end,
      ])
      if (
        !routePiercesObstacles(detour, obstacleBoxes) &&
        (!tracks || !tracks.hasRouteConflict(detour, junctionGroup))
      ) {
        return detour
      }
    }
  }
  return undefined
}

function preservesTerminalDirections(route: GridPoint[], sourceWall: Wall, targetWall: Wall): boolean {
  if (route.length < 2) return false
  const sOut = outwardVector(sourceWall)
  const tOut = outwardVector(targetWall)
  const sDx = Math.sign(route[1].x - route[0].x)
  const sDy = Math.sign(route[1].y - route[0].y)
  if (sDx !== sOut.x || sDy !== sOut.y) return false

  const last = route[route.length - 1]
  const prev = route[route.length - 2]
  const eDx = Math.sign(last.x - prev.x)
  const eDy = Math.sign(last.y - prev.y)
  return eDx === -tOut.x && eDy === -tOut.y
}

function buildOrthogonalBetweenPorts(
  start: GridPoint,
  sourceWall: Wall,
  end: GridPoint,
  targetWall: Wall,
  startReq: number,
  endReq: number,
  interiorWaypoints: GridPoint[],
  obstacleBoxes: GridBox[] = [],
  assignedMidCoord?: number,
  tracks?: TrackRegistry,
  junctionGroup = '',
): GridPoint[] {
  const sOut = outwardVector(sourceWall)
  const tOut = outwardVector(targetWall)

  // Direct straight line check (e.g. vertical bottom->top or horizontal right->left with aligned ports)
  const isOppositeVertical =
    (sourceWall === 'bottom' && targetWall === 'top' && end.y >= start.y) ||
    (sourceWall === 'top' && targetWall === 'bottom' && end.y <= start.y)
  const isOppositeHorizontal =
    (sourceWall === 'right' && targetWall === 'left' && end.x >= start.x) ||
    (sourceWall === 'left' && targetWall === 'right' && end.x <= start.x)

  // Compute safe stub points outside each wall so endpoint markers never collide with bends
  const startStub: GridPoint = {
    x: start.x + sOut.x * startReq,
    y: start.y + sOut.y * startReq,
  }
  const endStub: GridPoint = {
    x: end.x + tOut.x * endReq,
    y: end.y + tOut.y * endReq,
  }

  let candidate: GridPoint[]
  if ((isOppositeVertical && start.x === end.x) || (isOppositeHorizontal && start.y === end.y)) {
    candidate = simplifyRoute([start, end])
  } else if (isOppositeVertical) {
    // Check if opposite walls are close enough that stub points would overshoot each other
    const dir = sourceWall === 'bottom' ? 1 : -1
    const dist = (end.y - start.y) * dir
    const midY =
      assignedMidCoord !== undefined
        ? assignedMidCoord
        : dist < startReq + endReq
        ? start.y + dir * Math.max(startReq, Math.floor(dist / 2))
        : Math.round((startStub.y + endStub.y) / 2)
    candidate = simplifyRoute([start, { x: start.x, y: midY }, { x: end.x, y: midY }, end])
  } else if (isOppositeHorizontal) {
    const dir = sourceWall === 'right' ? 1 : -1
    const dist = (end.x - start.x) * dir
    const midX =
      assignedMidCoord !== undefined
        ? assignedMidCoord
        : dist < startReq + endReq
        ? start.x + dir * Math.max(startReq, Math.floor(dist / 2))
        : Math.round((startStub.x + endStub.x) / 2)
    candidate = simplifyRoute([start, { x: midX, y: start.y }, { x: midX, y: end.y }, end])
  } else {
    // General case (L-shape or Dagre-guided waypoints with preserved stubs)
    const raw: GridPoint[] = [start, startStub, ...interiorWaypoints, endStub, end]
    candidate = simplifyRoute(manhattanize(raw))
  }

  const pierced = findPiercedObstacles(candidate, obstacleBoxes)
  if (pierced.length === 0) {
    if (tracks && tracks.hasRouteConflict(candidate, junctionGroup)) {
      if (isOppositeVertical && start.x !== end.x && candidate.length === 4) {
        const midY = candidate[1].y
        for (const dx of [-1, 1, -2, 2]) {
          const jogX = end.x + dx
          const jogged = simplifyRoute([
            start,
            { x: start.x, y: midY },
            { x: jogX, y: midY },
            { x: jogX, y: endStub.y },
            endStub,
            end,
          ])
          if (!routePiercesObstacles(jogged, obstacleBoxes) && !tracks.hasRouteConflict(jogged, junctionGroup)) {
            return jogged
          }
        }
      } else if (isOppositeHorizontal && start.y !== end.y && candidate.length === 4) {
        const midX = candidate[1].x
        for (const dy of [-1, 1, -2, 2]) {
          const jogY = end.y + dy
          const jogged = simplifyRoute([
            start,
            { x: midX, y: start.y },
            { x: midX, y: jogY },
            { x: endStub.x, y: jogY },
            endStub,
            end,
          ])
          if (!routePiercesObstacles(jogged, obstacleBoxes) && !tracks.hasRouteConflict(jogged, junctionGroup)) {
            return jogged
          }
        }
      }
    }
    return candidate
  }

  // Attempt 1: Dagre-guided interior waypoints
  if (interiorWaypoints.length > 0) {
    const dagreRoute = simplifyRoute(manhattanize([start, startStub, ...interiorWaypoints, endStub, end]))
    if (
      preservesTerminalDirections(dagreRoute, sourceWall, targetWall) &&
      !routePiercesObstacles(dagreRoute, obstacleBoxes) &&
      (!tracks || !tracks.hasRouteConflict(dagreRoute, junctionGroup))
    ) {
      return dagreRoute
    }
  }

  // Attempt 2: Deterministic side-channel bypass around colliding obstacles
  const detour = buildSideChannelDetour(
    start,
    startStub,
    endStub,
    end,
    sourceWall,
    pierced,
    interiorWaypoints,
    obstacleBoxes,
    tracks,
    junctionGroup,
  )
  return detour ?? candidate
}

function buildSelfLoopRoute(
  box: GridBox,
  startReq: number,
  endReq: number,
  direction: 'TB' | 'BT' | 'LR' | 'RL' = 'TB',
  tracks?: TrackRegistry,
  junctionGroup = '',
): GridPoint[] {
  const loopOut = Math.max(3, startReq + 1, endReq + 1)
  const rightLoop = (): GridPoint[] => {
    const exitY = box.height >= 5 ? box.top + 1 : box.centerY
    const entryY = box.height >= 5 ? box.bottom - 1 : box.bottom + 1
    if (entryY === exitY || box.height < 5) {
      const start: GridPoint = { x: box.right + 1, y: box.centerY }
      const farX = box.right + loopOut
      const farY = box.bottom + 2
      const end: GridPoint = { x: box.centerX, y: box.bottom + 1 }
      return simplifyRoute([start, { x: farX, y: start.y }, { x: farX, y: farY }, { x: end.x, y: farY }, end])
    }
    const farX = box.right + loopOut
    return simplifyRoute([
      { x: box.right + 1, y: exitY },
      { x: farX, y: exitY },
      { x: farX, y: entryY },
      { x: box.right + 1, y: entryY },
    ])
  }

  const topLoop = (): GridPoint[] => {
    const exitX = box.width >= 5 ? box.left + 1 : box.centerX
    const entryX = box.width >= 5 ? box.right - 1 : box.right + 1
    const farY = box.top - loopOut
    if (entryX === exitX || box.width < 5) {
      const start: GridPoint = { x: box.centerX, y: box.top - 1 }
      const farX = box.right + 2
      const end: GridPoint = { x: box.right + 1, y: box.centerY }
      return simplifyRoute([start, { x: start.x, y: farY }, { x: farX, y: farY }, { x: farX, y: end.y }, end])
    }
    return simplifyRoute([
      { x: exitX, y: box.top - 1 },
      { x: exitX, y: farY },
      { x: entryX, y: farY },
      { x: entryX, y: box.top - 1 },
    ])
  }

  const candidates = direction === 'LR' || direction === 'RL' ? [topLoop(), rightLoop()] : [rightLoop(), topLoop()]
  if (tracks) {
    const clean = candidates.find(r => !tracks.hasRouteConflict(r, junctionGroup))
    if (clean) return clean
  }
  return candidates[0]
}

function pointInsideBox(p: GridPoint, box: GridBox): boolean {
  return p.x >= box.left && p.x <= box.right && p.y >= box.top && p.y <= box.bottom
}

function markerOccupiedCells(route: GridPoint[], startSpan: number, endSpan: number): Set<string> {
  const occupied = new Set<string>()
  if (route.length < 2) return occupied

  if (startSpan > 0) {
    const p0 = route[0]
    const p1 = route[1]
    const ux = Math.sign(p1.x - p0.x)
    const uy = Math.sign(p1.y - p0.y)
    for (let i = 0; i < startSpan; i++) {
      occupied.add(`${p0.x + ux * i},${p0.y + uy * i}`)
    }
  }

  if (endSpan > 0) {
    const pLast = route[route.length - 1]
    const pPrev = route[route.length - 2]
    const ux = Math.sign(pPrev.x - pLast.x)
    const uy = Math.sign(pPrev.y - pLast.y)
    for (let i = 0; i < endSpan; i++) {
      occupied.add(`${pLast.x + ux * i},${pLast.y + uy * i}`)
    }
  }

  return occupied
}

function distanceToRoute(p: GridPoint, route: GridPoint[]): number {
  let best = Infinity
  for (let i = 1; i < route.length; i++) {
    const a = route[i - 1]
    const b = route[i]
    const cx = Math.max(Math.min(a.x, b.x), Math.min(p.x, Math.max(a.x, b.x)))
    const cy = Math.max(Math.min(a.y, b.y), Math.min(p.y, Math.max(a.y, b.y)))
    best = Math.min(best, Math.abs(p.x - cx) + Math.abs(p.y - cy))
  }
  return best
}

function placeEdgeLabel(
  route: GridPoint[],
  label: string,
  rawLabelPoint: GridPoint | undefined,
  startSpan: number,
  endSpan: number,
  sourceBox: GridBox,
  targetBox: GridBox,
  obstacleBoxes: GridBox[] = [],
): GridPoint {
  const labelW = stringCellWidth(label)
  const markerCells = markerOccupiedCells(route, startSpan, endSpan)

  let candidate: GridPoint =
    rawLabelPoint && route.length >= 2 && distanceToRoute(rawLabelPoint, route) <= 3
      ? { ...rawLabelPoint }
      : midpoint(route)

  // Check if candidate overlaps any marker cell, endpoint box, or obstacle box
  const collides = (p: GridPoint): boolean => {
    const left = p.x - Math.floor(labelW / 2)
    const right = left + labelW - 1
    for (let x = left; x <= right; x++) {
      if (markerCells.has(`${x},${p.y}`)) return true
      if (pointInsideBox({ x, y: p.y }, sourceBox) || pointInsideBox({ x, y: p.y }, targetBox)) return true
      if (obstacleBoxes.some(box => pointInsideBox({ x, y: p.y }, box))) return true
    }
    return false
  }

  if (collides(candidate)) {
    // Try segment midpoints (longest first), then small vertical offsets along the route
    const segMids: Array<{ point: GridPoint; len: number }> = []
    for (let i = 1; i < route.length; i++) {
      const a = route[i - 1]
      const b = route[i]
      segMids.push({
        point: { x: Math.round((a.x + b.x) / 2), y: Math.round((a.y + b.y) / 2) },
        len: Math.abs(b.x - a.x) + Math.abs(b.y - a.y),
      })
    }
    segMids.sort((a, b) => b.len - a.len)

    const fallbackCandidates: GridPoint[] = [
      ...segMids.map(s => s.point),
      { x: candidate.x, y: candidate.y - 1 },
      { x: candidate.x, y: candidate.y + 1 },
      { x: candidate.x, y: candidate.y - 2 },
      { x: candidate.x, y: candidate.y + 2 },
      { x: candidate.x + Math.ceil(labelW / 2) + 2, y: candidate.y },
      { x: candidate.x - Math.ceil(labelW / 2) - 2, y: candidate.y },
    ]
    const valid = fallbackCandidates.find(pt => !collides(pt))
    candidate = valid ?? {
      x: candidate.x + Math.ceil(labelW / 2) + 2,
      y: candidate.y,
    }
  }

  return candidate
}

function placeEndpointLabel(
  endpoint: GridPoint,
  neighbor: GridPoint,
  span: number,
  label: string,
): { point: GridPoint; align: 'left' | 'center' | 'right' } {
  const ux = Math.sign(neighbor.x - endpoint.x)
  const uy = Math.sign(neighbor.y - endpoint.y)
  const along = Math.max(1, span)
  if (uy !== 0) {
    // Vertical stub: place 1 cell to the right, past the marker span
    return {
      point: { x: endpoint.x + 2, y: endpoint.y + uy * along },
      align: 'left',
    }
  }
  // Horizontal stub: place 1 row above, shifted along the stub past the marker span
  const w = stringCellWidth(label)
  const px = endpoint.x + ux * (along + (ux > 0 ? 0 : w - 1))
  return {
    point: { x: px, y: endpoint.y - 1 },
    align: 'left',
  }
}

type PendingEndpoint = {
  edgeIdx: number
  isStart: boolean
  nodeId: string
  wall: Wall
  sortKey: number
  bundleGroup?: string
}

/**
 * Stage 4: Route all visible edges with distinct multi-edge ports, dynamic 1/2-cell stubs, and collision-safe labels.
 */
export function routeSceneEdges(unpacked: UnpackedBoxScene): RoutedGraphScene {
  const { solved, nodeBoxes, noteBoxes } = unpacked
  const { measured, graph, dummyNodeIds, directEdgeIds } = solved
  const direction = measured.scene.direction

  const visibleEdges = measured.edges.filter(
    me => me.edge.stroke !== 'invis' && nodeBoxes.has(me.edge.from) && nodeBoxes.has(me.edge.to),
  )

  // Step 1: Classify walls & collect raw Dagre label points and interior waypoints
  type EdgePrep = {
    measuredEdge: MeasuredEdge
    sourceBox: GridBox
    targetBox: GridBox
    sourceWall: Wall
    targetWall: Wall
    isSelfLoop: boolean
    rawLabelPoint?: GridPoint
    interiorWaypoints: GridPoint[]
  }

  const preps: EdgePrep[] = visibleEdges.map(me => {
    const sourceBox = nodeBoxes.get(me.edge.from)!
    const targetBox = nodeBoxes.get(me.edge.to)!
    const isSelfLoop = me.edge.from === me.edge.to
    const { sourceWall, targetWall } = chooseWalls(sourceBox, targetBox, direction)

    let rawLabelPoint: GridPoint | undefined
    const rawWaypoints: GridPoint[] = []
    const dummyId = dummyNodeIds.get(me.edge.id)
    if (dummyId) {
      const startEdge = graph.edge(me.edge.from, dummyId, `${me.edge.id}:s`) as { points?: GridPoint[] } | undefined
      const dummyNode = graph.node(dummyId) as LayoutNode | undefined
      const endEdge = graph.edge(dummyId, me.edge.to, `${me.edge.id}:e`) as { points?: GridPoint[] } | undefined
      if (startEdge?.points) rawWaypoints.push(...startEdge.points)
      if (dummyNode && typeof dummyNode.x === 'number' && typeof dummyNode.y === 'number') {
        rawLabelPoint = roundPoint({ x: dummyNode.x, y: dummyNode.y })
        rawWaypoints.push({ x: dummyNode.x, y: dummyNode.y })
      }
      if (endEdge?.points) rawWaypoints.push(...endEdge.points)
    } else if (directEdgeIds.has(me.edge.id)) {
      const dagreEdge = graph.edge(me.edge.from, me.edge.to, me.edge.id) as any
      if (dagreEdge && typeof dagreEdge.x === 'number' && typeof dagreEdge.y === 'number') {
        rawLabelPoint = roundPoint({ x: dagreEdge.x, y: dagreEdge.y })
      }
      if (Array.isArray(dagreEdge?.points) && dagreEdge.points.length > 2) {
        rawWaypoints.push(...dagreEdge.points.slice(1, -1))
      }
    }

    const interiorWaypoints = rawWaypoints
      .map(p => roundPoint(p))
      .filter(p => !pointInsideBox(p, sourceBox) && !pointInsideBox(p, targetBox))

    return {
      measuredEdge: me,
      sourceBox,
      targetBox,
      sourceWall,
      targetWall,
      isSelfLoop,
      rawLabelPoint,
      interiorWaypoints,
    }
  })

  // Step 2: Distinct multi-port wall assignment (with explicit bundleGroup coalescing)
  const wallGroups = new Map<string, PendingEndpoint[]>()
  preps.forEach((prep, idx) => {
    if (prep.isSelfLoop) return
    const sKey = `${prep.measuredEdge.edge.from}::${prep.sourceWall}`
    const tKey = `${prep.measuredEdge.edge.to}::${prep.targetWall}`
    const sSort =
      prep.sourceWall === 'top' || prep.sourceWall === 'bottom' ? prep.targetBox.centerX : prep.targetBox.centerY
    const tSort =
      prep.targetWall === 'top' || prep.targetWall === 'bottom' ? prep.sourceBox.centerX : prep.sourceBox.centerY
    const bundleGroup = prep.measuredEdge.edge.bundleGroup

    const sList = wallGroups.get(sKey) ?? []
    sList.push({
      edgeIdx: idx,
      isStart: true,
      nodeId: prep.measuredEdge.edge.from,
      wall: prep.sourceWall,
      sortKey: sSort,
      bundleGroup,
    })
    wallGroups.set(sKey, sList)

    const tList = wallGroups.get(tKey) ?? []
    tList.push({
      edgeIdx: idx,
      isStart: false,
      nodeId: prep.measuredEdge.edge.to,
      wall: prep.targetWall,
      sortKey: tSort,
      bundleGroup,
    })
    wallGroups.set(tKey, tList)
  })

  const startPorts = new Map<number, GridPoint>()
  const endPorts = new Map<number, GridPoint>()
  let expandedAnyBox = false

  for (const [, list] of wallGroups) {
    const nodeId = list[0].nodeId
    let box = nodeBoxes.get(nodeId)!
    const wall = list[0].wall
    const isHorizWall = wall === 'top' || wall === 'bottom'

    // Coalesce endpoints sharing an explicit non-empty bundleGroup on the same (nodeId, wall) into one port slot
    type PortSlot = { members: PendingEndpoint[]; sortKey: number; firstIdx: number }
    const bundleMap = new Map<string, PendingEndpoint[]>()
    const portSlots: PortSlot[] = []
    for (const ep of list) {
      if (ep.bundleGroup) {
        const arr = bundleMap.get(ep.bundleGroup) ?? []
        arr.push(ep)
        bundleMap.set(ep.bundleGroup, arr)
      } else {
        portSlots.push({ members: [ep], sortKey: ep.sortKey, firstIdx: ep.edgeIdx })
      }
    }
    for (const members of bundleMap.values()) {
      const avgSort = members.reduce((sum, m) => sum + m.sortKey, 0) / members.length
      const firstIdx = Math.min(...members.map(m => m.edgeIdx))
      portSlots.push({ members, sortKey: avgSort, firstIdx })
    }
    portSlots.sort((a, b) => a.sortKey - b.sortKey || a.firstIdx - b.firstIdx)
    const k = portSlots.length

    // Guarantee every unbundled edge on a wall gets a distinct non-corner cell with step >= 2.
    const requiredOuterSpan = k <= 1 ? 3 : 2 * k + 1
    const measuredNode = measured.nodeMap.get(nodeId)
    const isBorderless = measuredNode?.node.kind === 'box' && measuredNode.node.borderless === true
    if (!isBorderless) {
      if (isHorizWall && box.width < requiredOuterSpan) {
        const extra = requiredOuterSpan - box.width
        const growLeft = Math.floor(extra / 2)
        const left = box.left - growLeft
        const width = requiredOuterSpan
        box = {
          ...box,
          left,
          right: left + width - 1,
          width,
          centerX: left + Math.floor(width / 2),
        }
        nodeBoxes.set(nodeId, box)
        expandedAnyBox = true
      } else if (!isHorizWall && box.height < requiredOuterSpan) {
        const extra = requiredOuterSpan - box.height
        const growTop = Math.floor(extra / 2)
        const top = box.top - growTop
        const height = requiredOuterSpan
        box = {
          ...box,
          top,
          bottom: top + height - 1,
          height,
          centerY: top + Math.floor(height / 2),
        }
        nodeBoxes.set(nodeId, box)
        expandedAnyBox = true
      }
    }

    const minSlot = isBorderless ? (isHorizWall ? box.left : box.top) : isHorizWall ? box.left + 1 : box.top + 1
    const maxSlot = isBorderless ? (isHorizWall ? box.right : box.bottom) : isHorizWall ? box.right - 1 : box.bottom - 1
    const centerSlot = isHorizWall ? box.centerX : box.centerY

    const slots: number[] = []
    if (k === 1) {
      slots.push(minSlot <= maxSlot ? clamp(centerSlot, minSlot, maxSlot) : centerSlot)
    } else {
      const avail = maxSlot - minSlot
      const step = Math.max(2, Math.floor(avail / (k - 1)))
      const span = step * (k - 1)
      const startSlot = avail >= span ? minSlot + Math.floor((avail - span) / 2) : centerSlot - Math.floor(span / 2)
      for (let i = 0; i < k; i++) {
        slots.push(startSlot + i * step)
      }
    }

    portSlots.forEach((slot, i) => {
      const pt = wallPortPoint(box, wall, slots[i])
      for (const ep of slot.members) {
        if (ep.isStart) startPorts.set(ep.edgeIdx, { ...pt })
        else endPorts.set(ep.edgeIdx, { ...pt })
      }
    })
  }

  // If any child box grew to accommodate multi-edge ports, re-enclose parent groups bottom-up.
  if (expandedAnyBox) {
    expandGroupsBottomUp(measured, nodeBoxes, noteBoxes, { preserveExistingBounds: true })
  }

  // Step 2.5: Deterministic 1D interval track separation for inter-rank Z-bends
  const shiftDownstream = (axis: 'y' | 'x', threshold: number, delta: number) => {
    if (delta <= 0) return
    for (const [id, box] of nodeBoxes) {
      if (axis === 'y' && box.top > threshold) {
        nodeBoxes.set(id, { ...box, top: box.top + delta, bottom: box.bottom + delta, centerY: box.centerY + delta })
      } else if (axis === 'x' && box.left > threshold) {
        nodeBoxes.set(id, { ...box, left: box.left + delta, right: box.right + delta, centerX: box.centerX + delta })
      }
    }
    for (const [id, box] of noteBoxes) {
      if (axis === 'y' && box.top > threshold) {
        noteBoxes.set(id, { ...box, top: box.top + delta, bottom: box.bottom + delta, centerY: box.centerY + delta })
      } else if (axis === 'x' && box.left > threshold) {
        noteBoxes.set(id, { ...box, left: box.left + delta, right: box.right + delta, centerX: box.centerX + delta })
      }
    }
    for (const [idx, pt] of startPorts) {
      if (axis === 'y' && pt.y > threshold) startPorts.set(idx, { x: pt.x, y: pt.y + delta })
      else if (axis === 'x' && pt.x > threshold) startPorts.set(idx, { x: pt.x + delta, y: pt.y })
    }
    for (const [idx, pt] of endPorts) {
      if (axis === 'y' && pt.y > threshold) endPorts.set(idx, { x: pt.x, y: pt.y + delta })
      else if (axis === 'x' && pt.x > threshold) endPorts.set(idx, { x: pt.x + delta, y: pt.y })
    }
    for (const prep of preps) {
      if (prep.rawLabelPoint) {
        if (axis === 'y' && prep.rawLabelPoint.y > threshold) prep.rawLabelPoint.y += delta
        else if (axis === 'x' && prep.rawLabelPoint.x > threshold) prep.rawLabelPoint.x += delta
      }
      for (const wp of prep.interiorWaypoints) {
        if (axis === 'y' && wp.y > threshold) wp.y += delta
        else if (axis === 'x' && wp.x > threshold) wp.x += delta
      }
    }
    expandGroupsBottomUp(measured, nodeBoxes, noteBoxes, { preserveExistingBounds: true })
  }

  type ZBendItem = {
    edgeIdx: number
    axis: 'y' | 'x'
    channelStart: number
    channelEnd: number
    u: number
    v: number
    group: string
  }

  const assignedMidCoord = new Map<number, number>()
  const zBendItems: ZBendItem[] = []

  preps.forEach((prep, idx) => {
    if (prep.isSelfLoop) return
    const start = startPorts.get(idx)
    const end = endPorts.get(idx)
    if (!start || !end) return
    const { sourceWall, targetWall, measuredEdge } = prep
    const startReq = Math.max(1, measuredEdge.startSpan)
    const endReq = Math.max(1, measuredEdge.endSpan)
    const sOut = outwardVector(sourceWall)
    const tOut = outwardVector(targetWall)
    const startStub = { x: start.x + sOut.x * startReq, y: start.y + sOut.y * startReq }
    const endStub = { x: end.x + tOut.x * endReq, y: end.y + tOut.y * endReq }
    const group = measuredEdge.edge.bundleGroup ?? measuredEdge.edge.id

    const isOppositeVertical =
      (sourceWall === 'bottom' && targetWall === 'top' && end.y >= start.y) ||
      (sourceWall === 'top' && targetWall === 'bottom' && end.y <= start.y)
    const isOppositeHorizontal =
      (sourceWall === 'right' && targetWall === 'left' && end.x >= start.x) ||
      (sourceWall === 'left' && targetWall === 'right' && end.x <= start.x)

    if (isOppositeVertical && start.x !== end.x) {
      zBendItems.push({
        edgeIdx: idx,
        axis: 'y',
        channelStart: Math.min(startStub.y, endStub.y),
        channelEnd: Math.max(startStub.y, endStub.y),
        u: Math.min(start.x, end.x),
        v: Math.max(start.x, end.x),
        group,
      })
    } else if (isOppositeHorizontal && start.y !== end.y) {
      zBendItems.push({
        edgeIdx: idx,
        axis: 'x',
        channelStart: Math.min(startStub.x, endStub.x),
        channelEnd: Math.max(startStub.x, endStub.x),
        u: Math.min(start.y, end.y),
        v: Math.max(start.y, end.y),
        group,
      })
    }
  })

  for (const axis of ['y', 'x'] as const) {
    const items = zBendItems
      .filter(it => it.axis === axis)
      .sort((a, b) => a.channelStart - b.channelStart || a.channelEnd - b.channelEnd || a.edgeIdx - b.edgeIdx)
    if (items.length <= 1) continue

    type ChannelBucket = { channelStart: number; channelEnd: number; items: ZBendItem[] }
    const buckets: ChannelBucket[] = []
    for (const it of items) {
      const prev = buckets[buckets.length - 1]
      if (prev && it.channelStart <= prev.channelEnd) {
        prev.channelEnd = Math.max(prev.channelEnd, it.channelEnd)
        prev.items.push(it)
      } else {
        buckets.push({ channelStart: it.channelStart, channelEnd: it.channelEnd, items: [it] })
      }
    }

    let cumulativeShift = 0
    for (const bucket of buckets) {
      bucket.channelStart += cumulativeShift
      bucket.channelEnd += cumulativeShift
      for (const it of bucket.items) {
        it.channelStart += cumulativeShift
        it.channelEnd += cumulativeShift
      }
      if (bucket.items.length <= 1) continue

      const sorted = bucket.items.slice().sort((a, b) => a.u - b.u || a.v - b.v || a.edgeIdx - b.edgeIdx)
      const tracks: Array<Array<{ u: number; v: number; group: string }>> = []
      const itemTrack = new Map<number, number>()

      for (const it of sorted) {
        let chosen = -1
        for (let t = 0; t < tracks.length; t++) {
          const conflicts = tracks[t].some(
            other => other.group !== it.group && Math.max(other.u, it.u) <= Math.min(other.v, it.v),
          )
          if (!conflicts) {
            chosen = t
            break
          }
        }
        if (chosen === -1) {
          chosen = tracks.length
          tracks.push([])
        }
        tracks[chosen].push({ u: it.u, v: it.v, group: it.group })
        itemTrack.set(it.edgeIdx, chosen)
      }

      const trackCount = tracks.length
      if (trackCount <= 1) continue

      let avail = bucket.channelEnd - bucket.channelStart + 1
      if (trackCount > avail) {
        const delta = trackCount - avail
        shiftDownstream(axis, bucket.channelStart, delta)
        bucket.channelEnd += delta
        for (const it of bucket.items) {
          if (it.channelStart > bucket.channelStart) it.channelStart += delta
          if (it.channelEnd >= bucket.channelStart) it.channelEnd += delta
        }
        cumulativeShift += delta
        avail = trackCount
      }

      const startOffset = Math.floor((avail - trackCount) / 2)
      for (const it of sorted) {
        const t = itemTrack.get(it.edgeIdx) ?? 0
        const bucketCoord = bucket.channelStart + startOffset + t
        assignedMidCoord.set(it.edgeIdx, clamp(bucketCoord, it.channelStart, it.channelEnd))
      }
    }
  }

  const concreteNodeEntries = measured.nodes
    .filter(m => m.node.kind !== 'group')
    .map(m => ({ id: m.node.id, box: nodeBoxes.get(m.node.id) }))
    .filter((entry): entry is { id: string; box: GridBox } => Boolean(entry.box))
  const groupLabelBoxes: GridBox[] = []
  for (const m of measured.nodes) {
    if (m.node.kind !== 'group') continue
    const box = nodeBoxes.get(m.node.id)
    if (!box) continue
    if (m.node.label) {
      const w = Math.max(1, stringCellWidth(m.node.label))
      const left = box.left + 2
      const y = box.top + 1
      groupLabelBoxes.push({
        left,
        right: left + w - 1,
        top: y,
        bottom: y,
        width: w,
        height: 1,
        centerX: left + Math.floor(w / 2),
        centerY: y,
      })
    }
    if (m.node.sublabel) {
      const w = Math.max(1, stringCellWidth(m.node.sublabel))
      const left = box.left + 2
      const y = box.top + 2
      groupLabelBoxes.push({
        left,
        right: left + w - 1,
        top: y,
        bottom: y,
        width: w,
        height: 1,
        centerX: left + Math.floor(w / 2),
        centerY: y,
      })
    }
  }
  const allNoteBoxes = Array.from(noteBoxes.values())
  const trackRegistry = new TrackRegistry()
  const placedLabelBoxes: GridBox[] = []

  // Step 3: Build routes with dynamic endpoint approach preservation, track separation & place labels
  const routedEdges: RoutedEdge[] = preps.map((prep, idx) => {
    const { measuredEdge, sourceWall, targetWall, isSelfLoop, rawLabelPoint, interiorWaypoints } = prep
    const { edge, startSpan, endSpan } = measuredEdge
    // Re-read post-expansion boxes so self-loops and edge label avoidance use updated bounds.
    const sourceBox = nodeBoxes.get(edge.from) ?? prep.sourceBox
    const targetBox = nodeBoxes.get(edge.to) ?? prep.targetBox
    const startReq = Math.max(1, startSpan)
    const endReq = Math.max(1, endSpan)
    const junctionGroup = edge.bundleGroup ?? edge.id

    let route: GridPoint[]
    if (isSelfLoop) {
      route = buildSelfLoopRoute(sourceBox, startReq, endReq, direction, trackRegistry, junctionGroup)
    } else {
      const start = startPorts.get(idx) ?? wallPortPoint(sourceBox, sourceWall, sourceBox.centerX)
      const end = endPorts.get(idx) ?? wallPortPoint(targetBox, targetWall, targetBox.centerX)
      const boxesOverlap =
        sourceBox.left <= targetBox.right &&
        sourceBox.right >= targetBox.left &&
        sourceBox.top <= targetBox.bottom &&
        sourceBox.bottom >= targetBox.top
      const obstacleBoxes = [
        ...(boxesOverlap
          ? concreteNodeEntries.filter(entry => entry.id !== edge.from && entry.id !== edge.to)
          : concreteNodeEntries
        ).map(entry => entry.box),
        ...allNoteBoxes,
      ]
      route = buildOrthogonalBetweenPorts(
        start,
        sourceWall,
        end,
        targetWall,
        startReq,
        endReq,
        interiorWaypoints,
        obstacleBoxes,
        assignedMidCoord.get(idx),
        trackRegistry,
        junctionGroup,
      )
    }

    trackRegistry.recordRoute(route, junctionGroup)

    let labelPoint: GridPoint | undefined
    if (edge.label) {
      const labelObstacles = [
        ...concreteNodeEntries.map(entry => entry.box),
        ...allNoteBoxes,
        ...groupLabelBoxes,
        ...placedLabelBoxes,
      ]
      labelPoint = placeEdgeLabel(
        route,
        edge.label,
        rawLabelPoint,
        startSpan,
        endSpan,
        sourceBox,
        targetBox,
        labelObstacles,
      )
      const labelW = Math.max(1, stringCellWidth(edge.label))
      const left = labelPoint.x - Math.floor(labelW / 2) - 1
      const right = left + labelW + 1
      placedLabelBoxes.push({
        left,
        right,
        top: labelPoint.y,
        bottom: labelPoint.y,
        width: right - left + 1,
        height: 1,
        centerX: labelPoint.x,
        centerY: labelPoint.y,
      })
    }

    let startLabelPoint: GridPoint | undefined
    let startLabelAlign: 'left' | 'center' | 'right' | undefined
    if (edge.startLabel && route.length >= 2) {
      const placed = placeEndpointLabel(route[0], route[1], startSpan, edge.startLabel)
      startLabelPoint = placed.point
      startLabelAlign = placed.align
    }

    let endLabelPoint: GridPoint | undefined
    let endLabelAlign: 'left' | 'center' | 'right' | undefined
    if (edge.endLabel && route.length >= 2) {
      const placed = placeEndpointLabel(route[route.length - 1], route[route.length - 2], endSpan, edge.endLabel)
      endLabelPoint = placed.point
      endLabelAlign = placed.align
    }

    return {
      measuredEdge,
      route,
      labelPoint,
      startLabelPoint,
      startLabelAlign,
      endLabelPoint,
      endLabelAlign,
    }
  })

  // Step 4: Re-enclose common ancestor group bounds around internal edge detours
  const getAncestorChain = (nodeId: string): string[] => {
    const chain: string[] = []
    const visited = new Set<string>([nodeId])
    let cur = measured.nodeMap.get(nodeId)?.node.parentId
    while (cur && !visited.has(cur)) {
      visited.add(cur)
      chain.push(cur)
      cur = measured.nodeMap.get(cur)?.node.parentId
    }
    return chain
  }

  let grewGroupForDetour = false
  for (const re of routedEdges) {
    const fromAnc = getAncestorChain(re.measuredEdge.edge.from)
    if (fromAnc.length === 0) continue
    const toAncSet = new Set(getAncestorChain(re.measuredEdge.edge.to))
    const commonGroupId = fromAnc.find(id => toAncSet.has(id))
    if (!commonGroupId) continue
    const gBox = nodeBoxes.get(commonGroupId)
    if (!gBox) continue

    let { left, right, top, bottom } = gBox
    for (const pt of re.route) {
      left = Math.min(left, pt.x - 1)
      right = Math.max(right, pt.x + 1)
      top = Math.min(top, pt.y - 1)
      bottom = Math.max(bottom, pt.y + 1)
    }
    if (left !== gBox.left || right !== gBox.right || top !== gBox.top || bottom !== gBox.bottom) {
      const width = right - left + 1
      const height = bottom - top + 1
      nodeBoxes.set(commonGroupId, {
        left,
        right,
        top,
        bottom,
        width,
        height,
        centerX: left + Math.floor(width / 2),
        centerY: top + Math.floor(height / 2),
      })
      grewGroupForDetour = true
    }
  }
  if (grewGroupForDetour) {
    expandGroupsBottomUp(measured, nodeBoxes, noteBoxes, { preserveExistingBounds: true })
  }

  return {
    unpacked,
    routedEdges,
  }
}
