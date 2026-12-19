import type { Point, TSize } from '@pintora/core'
import { simplifyOrthoPoints } from '../line-util'
import type {
  GraphLayoutInput,
  LayoutEdgeInput,
  LayoutNodeInput,
  PortSide,
  PositionedBox,
  PositionedEdge,
  PositionedLabelAnchor,
} from './types'

type RectBox = {
  left: number
  top: number
  right: number
  bottom: number
}

const DEFAULT_STUB_LENGTH = 18
const DEFAULT_TRACK_GAP = 12
const DEFAULT_CORNER_RADIUS = 6
const DEFAULT_PORT_INSET = 10
const OBSTACLE_MARGIN = 8
const BEND_PENALTY = 80
const CROSS_PENALTY = 35
const OVERLAP_PENALTY = 140

export function portSideOutwardVector(side: PortSide): Point {
  switch (side) {
    case 'N':
      return { x: 0, y: -1 }
    case 'S':
      return { x: 0, y: 1 }
    case 'E':
      return { x: 1, y: 0 }
    case 'W':
      return { x: -1, y: 0 }
  }
}

export function portSideNormalRad(side: PortSide): number {
  switch (side) {
    case 'N':
      return -Math.PI / 2
    case 'S':
      return Math.PI / 2
    case 'E':
      return 0
    case 'W':
      return Math.PI
  }
}

function oppositeSide(side: PortSide): PortSide {
  switch (side) {
    case 'N':
      return 'S'
    case 'S':
      return 'N'
    case 'E':
      return 'W'
    case 'W':
      return 'E'
  }
}

function isHorizontalSide(side: PortSide): boolean {
  return side === 'E' || side === 'W'
}

function clamp(v: number, min: number, max: number): number {
  if (min > max) return (min + max) / 2
  return Math.max(min, Math.min(max, v))
}

export function makePositionedBox(id: string, left: number, top: number, width: number, height: number): PositionedBox {
  const right = left + width
  const bottom = top + height
  return {
    id,
    x: left + width / 2,
    y: top + height / 2,
    left,
    top,
    right,
    bottom,
    width,
    height,
  }
}

export function makePositionedBoxFromCenter(
  id: string,
  cx: number,
  cy: number,
  width: number,
  height: number,
): PositionedBox {
  return {
    id,
    x: cx,
    y: cy,
    left: cx - width / 2,
    top: cy - height / 2,
    right: cx + width / 2,
    bottom: cy + height / 2,
    width,
    height,
  }
}

function shiftPositionedBox(box: PositionedBox, dx: number, dy: number): PositionedBox {
  return makePositionedBox(box.id, box.left + dx, box.top + dy, box.width, box.height)
}

function isAncestorNode(nodeMap: Map<string, LayoutNodeInput>, ancestorId: string, nodeId: string): boolean {
  let curr = nodeMap.get(nodeId)?.parentId
  const seen = new Set<string>()
  while (curr !== undefined && !seen.has(curr)) {
    if (curr === ancestorId) return true
    seen.add(curr)
    curr = nodeMap.get(curr)?.parentId
  }
  return false
}

export function expandPositionedGroupsBottomUp(
  nodes: LayoutNodeInput[],
  nodeMap: Map<string, LayoutNodeInput>,
  nodeBoxes: Map<string, PositionedBox>,
  noteBoxes: Map<string, PositionedBox>,
  notesByTarget: Map<string, string[]>,
  opts?: { preserveExistingBounds?: boolean },
): void {
  const depthOf = (id: string): number => {
    let d = 0
    let curr = nodeMap.get(id)?.parentId
    const seen = new Set<string>()
    while (curr !== undefined && !seen.has(curr)) {
      d++
      seen.add(curr)
      curr = nodeMap.get(curr)?.parentId
    }
    return d
  }

  const groups = nodes
    .filter(n => n.kind === 'group' && !n.isStructuralRoot)
    .sort((a, b) => depthOf(b.id) - depthOf(a.id))

  for (const gm of groups) {
    const directChildren = nodes.filter(c => c.parentId === gm.id)
    if (directChildren.length === 0) continue

    let minL = Infinity
    let minT = Infinity
    let maxR = -Infinity
    let maxB = -Infinity

    for (const child of directChildren) {
      const cb = nodeBoxes.get(child.id)
      if (cb) {
        const extraW = child.outerWidth ? Math.max(0, (child.outerWidth - cb.width) / 2) : 0
        minL = Math.min(minL, cb.left - extraW)
        minT = Math.min(minT, cb.top)
        maxR = Math.max(maxR, cb.right + extraW)
        maxB = Math.max(maxB, cb.bottom)
      }
      const noteIds = notesByTarget.get(child.id) ?? []
      for (const nid of noteIds) {
        const nb = noteBoxes.get(nid)
        if (nb) {
          minL = Math.min(minL, nb.left)
          minT = Math.min(minT, nb.top)
          maxR = Math.max(maxR, nb.right)
          maxB = Math.max(maxB, nb.bottom)
        }
      }
    }

    if (!Number.isFinite(minL)) continue

    const pad = gm.padding ?? {
      top: Math.max(28, (gm.headerHeight ?? 18) + 12),
      right: 16,
      bottom: 16,
      left: 16,
    }

    let left = minL - pad.left
    let top = minT - pad.top
    let right = maxR + pad.right
    let bottom = maxB + pad.bottom

    if (opts?.preserveExistingBounds) {
      const existing = nodeBoxes.get(gm.id)
      if (existing) {
        left = Math.min(left, existing.left)
        top = Math.min(top, existing.top)
        right = Math.max(right, existing.right)
        bottom = Math.max(bottom, existing.bottom)
      }
    }

    const minW = Math.max(gm.minWidth ?? 0, gm.width)
    const rawW = right - left
    if (rawW < minW) {
      const grow = (minW - rawW) / 2
      left -= grow
      right += grow
    }
    const rawH = bottom - top
    if (rawH < gm.height) {
      bottom = top + gm.height
    }

    nodeBoxes.set(gm.id, makePositionedBox(gm.id, left, top, right - left, bottom - top))
  }
}

export function choosePortSides(
  edge: LayoutEdgeInput,
  sourceBox: PositionedBox,
  targetBox: PositionedBox,
  direction: GraphLayoutInput['direction'],
  nodeMap: Map<string, LayoutNodeInput>,
): { sourceSide: PortSide; targetSide: PortSide } {
  const explicitSource = edge.sourcePort?.side && edge.sourcePort.side !== 'AUTO' ? edge.sourcePort.side : undefined
  const explicitTarget = edge.targetPort?.side && edge.targetPort.side !== 'AUTO' ? edge.targetPort.side : undefined

  if (edge.from === edge.to) {
    const defaultTarget: PortSide = sourceBox.height >= 48 ? 'E' : 'S'
    return {
      sourceSide: explicitSource ?? 'E',
      targetSide: explicitTarget ?? defaultTarget,
    }
  }

  const isHorizontal = direction === 'LR' || direction === 'RL'

  // Ancestor <-> Descendant: pick perpendicular walls so route exits cleanly without 180-degree foldback
  if (isAncestorNode(nodeMap, edge.from, edge.to)) {
    return {
      sourceSide: explicitSource ?? (isHorizontal ? 'W' : 'N'),
      targetSide: explicitTarget ?? (isHorizontal ? 'S' : 'E'),
    }
  }
  if (isAncestorNode(nodeMap, edge.to, edge.from)) {
    return {
      sourceSide: explicitSource ?? (isHorizontal ? 'S' : 'E'),
      targetSide: explicitTarget ?? (isHorizontal ? 'W' : 'N'),
    }
  }

  const targetBelow = targetBox.top >= sourceBox.bottom - 0.5
  const targetAbove = targetBox.bottom <= sourceBox.top + 0.5
  const targetRight = targetBox.left >= sourceBox.right - 0.5
  const targetLeft = targetBox.right <= sourceBox.left + 0.5

  let autoSource: PortSide
  let autoTarget: PortSide

  if (isHorizontal) {
    if (targetRight) {
      autoSource = 'E'
      autoTarget = 'W'
    } else if (targetLeft) {
      autoSource = 'W'
      autoTarget = 'E'
    } else if (targetBelow) {
      autoSource = 'S'
      autoTarget = 'N'
    } else if (targetAbove) {
      autoSource = 'N'
      autoTarget = 'S'
    } else {
      const dx = targetBox.x - sourceBox.x
      const dy = targetBox.y - sourceBox.y
      if (Math.abs(dx) >= Math.abs(dy)) {
        autoSource = dx >= 0 ? 'E' : 'W'
        autoTarget = dx >= 0 ? 'W' : 'E'
      } else {
        autoSource = dy >= 0 ? 'S' : 'N'
        autoTarget = dy >= 0 ? 'N' : 'S'
      }
    }
  } else {
    if (targetBelow) {
      autoSource = 'S'
      autoTarget = 'N'
    } else if (targetAbove) {
      autoSource = 'N'
      autoTarget = 'S'
    } else if (targetRight) {
      autoSource = 'E'
      autoTarget = 'W'
    } else if (targetLeft) {
      autoSource = 'W'
      autoTarget = 'E'
    } else {
      const dx = targetBox.x - sourceBox.x
      const dy = targetBox.y - sourceBox.y
      if (Math.abs(dy) >= Math.abs(dx)) {
        autoSource = dy >= 0 ? 'S' : 'N'
        autoTarget = dy >= 0 ? 'N' : 'S'
      } else {
        autoSource = dx >= 0 ? 'E' : 'W'
        autoTarget = dx >= 0 ? 'W' : 'E'
      }
    }
  }

  return {
    sourceSide: explicitSource ?? autoSource,
    targetSide: explicitTarget ?? autoTarget,
  }
}

function usableWallInterval(
  box: PositionedBox,
  shape: LayoutNodeInput['shape'],
  side: PortSide,
  cornerInset: number,
): [number, number] {
  if (shape === 'diamond') {
    return isHorizontalSide(side) ? [box.y, box.y] : [box.x, box.x]
  }
  const isCurved = shape === 'ellipse' || shape === 'circle'
  if (isHorizontalSide(side)) {
    const inset = isCurved
      ? Math.max(Math.min(cornerInset, box.height * 0.3), box.height * 0.2)
      : Math.min(cornerInset, box.height * 0.25)
    return [box.top + inset, box.bottom - inset]
  } else {
    const inset = isCurved
      ? Math.max(Math.min(cornerInset, box.width * 0.3), box.width * 0.2)
      : Math.min(cornerInset, box.width * 0.25)
    return [box.left + inset, box.right - inset]
  }
}

function projectPortToShapePerimeter(
  box: PositionedBox,
  shape: LayoutNodeInput['shape'],
  side: PortSide,
  slotCoord: number,
): Point {
  if (shape === 'diamond') {
    switch (side) {
      case 'N':
        return { x: box.x, y: box.top }
      case 'S':
        return { x: box.x, y: box.bottom }
      case 'E':
        return { x: box.right, y: box.y }
      case 'W':
        return { x: box.left, y: box.y }
    }
  }

  if (shape === 'ellipse' || shape === 'circle') {
    const rx = Math.max(1, box.width / 2)
    const ry = Math.max(1, box.height / 2)
    if (side === 'N' || side === 'S') {
      const dx = clamp(slotCoord - box.x, -rx * 0.92, rx * 0.92)
      const dy = ry * Math.sqrt(Math.max(0, 1 - (dx * dx) / (rx * rx)))
      return { x: box.x + dx, y: side === 'N' ? box.y - dy : box.y + dy }
    } else {
      const dy = clamp(slotCoord - box.y, -ry * 0.92, ry * 0.92)
      const dx = rx * Math.sqrt(Math.max(0, 1 - (dy * dy) / (ry * ry)))
      return { x: side === 'W' ? box.x - dx : box.x + dx, y: box.y + dy }
    }
  }

  switch (side) {
    case 'N':
      return { x: slotCoord, y: box.top }
    case 'S':
      return { x: slotCoord, y: box.bottom }
    case 'E':
      return { x: box.right, y: slotCoord }
    case 'W':
      return { x: box.left, y: slotCoord }
  }
}

type EndpointAttachment = {
  edgeIndex: number
  edge: LayoutEdgeInput
  end: 'source' | 'target'
  nodeId: string
  otherNodeId: string
  side: PortSide
  offset?: number
  bundleKey: string
}

type RoutedWorkItem = {
  edgeIndex: number
  edge: LayoutEdgeInput
  sourceSide: PortSide
  targetSide: PortSide
  startPort: Point
  endPort: Point
  rawStartStub: number
  rawEndStub: number
  startStubDist: number
  endStubDist: number
  points: Point[]
}

function inflateRect(box: RectBox, margin: number): RectBox {
  return {
    left: box.left - margin,
    top: box.top - margin,
    right: box.right + margin,
    bottom: box.bottom + margin,
  }
}

/**
 * Checks whether orthogonal axis-aligned segment [a, b] intersects the strict interior of `rect`.
 */
function orthoSegmentHitsRectInterior(a: Point, b: Point, rect: RectBox, eps = 0.25): boolean {
  const minX = Math.min(a.x, b.x)
  const maxX = Math.max(a.x, b.x)
  const minY = Math.min(a.y, b.y)
  const maxY = Math.max(a.y, b.y)
  return maxX > rect.left + eps && minX < rect.right - eps && maxY > rect.top + eps && minY < rect.bottom - eps
}

type PlacedOrthoSeg = {
  a: Point
  b: Point
  bundleGroup: string
}

function countSegmentPenalties(
  a: Point,
  b: Point,
  bundleGroup: string,
  placed: PlacedOrthoSeg[],
): { crossings: number; overlaps: number } {
  let crossings = 0
  let overlaps = 0
  const isHoriz = Math.abs(a.y - b.y) <= 0.5
  const minX = Math.min(a.x, b.x)
  const maxX = Math.max(a.x, b.x)
  const minY = Math.min(a.y, b.y)
  const maxY = Math.max(a.y, b.y)

  for (const seg of placed) {
    if (bundleGroup && seg.bundleGroup === bundleGroup) continue
    const segHoriz = Math.abs(seg.a.y - seg.b.y) <= 0.5
    const sMinX = Math.min(seg.a.x, seg.b.x)
    const sMaxX = Math.max(seg.a.x, seg.b.x)
    const sMinY = Math.min(seg.a.y, seg.b.y)
    const sMaxY = Math.max(seg.a.y, seg.b.y)

    if (isHoriz && segHoriz) {
      if (Math.abs(a.y - seg.a.y) <= 2 && Math.min(maxX, sMaxX) - Math.max(minX, sMinX) > 1) {
        overlaps++
      }
    } else if (!isHoriz && !segHoriz) {
      if (Math.abs(a.x - seg.a.x) <= 2 && Math.min(maxY, sMaxY) - Math.max(minY, sMinY) > 1) {
        overlaps++
      }
    } else if (isHoriz && !segHoriz) {
      if (seg.a.x > minX + 0.5 && seg.a.x < maxX - 0.5 && a.y > sMinY + 0.5 && a.y < sMaxY - 0.5) {
        crossings++
      }
    } else {
      if (a.x > sMinX + 0.5 && a.x < sMaxX - 0.5 && seg.a.y > minY + 0.5 && seg.a.y < maxY - 0.5) {
        crossings++
      }
    }
  }
  return { crossings, overlaps }
}

function candidateClearsObstacles(
  pts: Point[],
  sourceId: string,
  targetId: string,
  obstacles: Array<{ id: string; inflated: RectBox; raw: RectBox }>,
): boolean {
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i]
    const b = pts[i + 1]
    const isFirst = i === 0
    const isLast = i === pts.length - 2
    for (const obs of obstacles) {
      if (isFirst && obs.id === sourceId) continue
      if (isLast && obs.id === targetId) continue
      const rect = (isFirst || isLast) && (obs.id === sourceId || obs.id === targetId) ? obs.raw : obs.inflated
      if (orthoSegmentHitsRectInterior(a, b, rect)) {
        return false
      }
    }
  }
  return true
}

function buildUniqueSortedCoords(values: number[], pinned: number[]): number[] {
  const pinnedSorted = Array.from(new Set(pinned.map(v => Number(v.toFixed(3))))).sort((a, b) => a - b)
  const merged = pinnedSorted.slice()

  const sorted = values
    .filter(v => Number.isFinite(v))
    .slice()
    .sort((a, b) => a - b)

  for (const v of sorted) {
    let nearExisting = false
    for (let i = 0; i < merged.length; i++) {
      if (Math.abs(merged[i] - v) <= 0.5) {
        nearExisting = true
        break
      }
    }
    if (!nearExisting) {
      merged.push(Number(v.toFixed(3)))
    }
  }

  merged.sort((a, b) => a - b)
  return merged
}

function findCoordIndex(coords: number[], target: number): number {
  let bestIdx = 0
  let bestDist = Infinity
  for (let i = 0; i < coords.length; i++) {
    const d = Math.abs(coords[i] - target)
    if (d < bestDist) {
      bestDist = d
      bestIdx = i
    }
  }
  return bestIdx
}

type HeapNode = {
  f: number
  g: number
  stateKey: number
  ix: number
  iy: number
  dir: number
}

class MinHeap {
  private data: HeapNode[] = []

  get size(): number {
    return this.data.length
  }

  push(node: HeapNode): void {
    const data = this.data
    data.push(node)
    let i = data.length - 1
    while (i > 0) {
      const p = (i - 1) >> 1
      if (data[p].f <= data[i].f) break
      const tmp = data[p]
      data[p] = data[i]
      data[i] = tmp
      i = p
    }
  }

  pop(): HeapNode | undefined {
    const data = this.data
    if (data.length === 0) return undefined
    const top = data[0]
    const last = data.pop()!
    if (data.length > 0) {
      data[0] = last
      let i = 0
      const n = data.length
      while (true) {
        const l = i * 2 + 1
        const r = l + 1
        let smallest = i
        if (l < n && data[l].f < data[smallest].f) smallest = l
        if (r < n && data[r].f < data[smallest].f) smallest = r
        if (smallest === i) break
        const tmp = data[i]
        data[i] = data[smallest]
        data[smallest] = tmp
        i = smallest
      }
    }
    return top
  }
}

const DIRS: Array<{ side: PortSide; dx: number; dy: number; opp: number }> = [
  { side: 'N', dx: 0, dy: -1, opp: 1 },
  { side: 'S', dx: 0, dy: 1, opp: 0 },
  { side: 'E', dx: 1, dy: 0, opp: 3 },
  { side: 'W', dx: -1, dy: 0, opp: 2 },
]

function sideToDirIdx(side: PortSide): number {
  switch (side) {
    case 'N':
      return 0
    case 'S':
      return 1
    case 'E':
      return 2
    case 'W':
      return 3
  }
}

function runHananAStar(params: {
  startStub: Point
  endStub: Point
  sourceSide: PortSide
  targetSide: PortSide
  bundleGroup: string
  allBoxes: PositionedBox[]
  obstacleRects: RectBox[]
  placedSegments: PlacedOrthoSeg[]
  margin: number
}): Point[] | null {
  const { startStub, endStub, sourceSide, targetSide, bundleGroup, allBoxes, obstacleRects, placedSegments, margin } =
    params

  const rawXs: number[] = [startStub.x, endStub.x]
  const rawYs: number[] = [startStub.y, endStub.y]

  let minLeft = Math.min(startStub.x, endStub.x)
  let maxRight = Math.max(startStub.x, endStub.x)
  let minTop = Math.min(startStub.y, endStub.y)
  let maxBottom = Math.max(startStub.y, endStub.y)

  const sortedLefts: number[] = []
  const sortedRights: number[] = []
  const sortedTops: number[] = []
  const sortedBottoms: number[] = []

  for (const b of allBoxes) {
    minLeft = Math.min(minLeft, b.left)
    maxRight = Math.max(maxRight, b.right)
    minTop = Math.min(minTop, b.top)
    maxBottom = Math.max(maxBottom, b.bottom)

    rawXs.push(b.left - margin - 4, b.right + margin + 4, b.left - margin - 20, b.right + margin + 20)
    rawYs.push(b.top - margin - 4, b.bottom + margin + 4, b.top - margin - 20, b.bottom + margin + 20)

    sortedLefts.push(b.left)
    sortedRights.push(b.right)
    sortedTops.push(b.top)
    sortedBottoms.push(b.bottom)
  }

  sortedLefts.sort((a, b) => a - b)
  sortedRights.sort((a, b) => a - b)
  sortedTops.sort((a, b) => a - b)
  sortedBottoms.sort((a, b) => a - b)

  for (const r of sortedRights) {
    for (const l of sortedLefts) {
      if (l > r + 4) {
        rawXs.push((r + l) / 2)
        break
      }
    }
  }
  for (const bt of sortedBottoms) {
    for (const tp of sortedTops) {
      if (tp > bt + 4) {
        rawYs.push((bt + tp) / 2)
        break
      }
    }
  }

  rawXs.push(minLeft - 24, maxRight + 24, minLeft - 48, maxRight + 48)
  rawYs.push(minTop - 24, maxBottom + 24, minTop - 48, maxBottom + 48)

  const xs = buildUniqueSortedCoords(rawXs, [startStub.x, endStub.x])
  const ys = buildUniqueSortedCoords(rawYs, [startStub.y, endStub.y])

  const ixStart = findCoordIndex(xs, startStub.x)
  const iyStart = findCoordIndex(ys, startStub.y)
  const ixGoal = findCoordIndex(xs, endStub.x)
  const iyGoal = findCoordIndex(ys, endStub.y)

  const W = xs.length
  const H = ys.length
  const numStates = W * H * 4
  const bestG = new Float64Array(numStates)
  bestG.fill(Infinity)
  const parentState = new Int32Array(numStates)
  parentState.fill(-1)

  const encode = (ix: number, iy: number, dir: number) => (iy * W + ix) * 4 + dir

  const initDir = sideToDirIdx(sourceSide)
  const desiredEndDir = sideToDirIdx(oppositeSide(targetSide))
  const forbiddenEndDir = sideToDirIdx(targetSide)

  const goalX = xs[ixGoal]
  const goalY = ys[iyGoal]

  const heuristic = (ix: number, iy: number, dir: number): number => {
    const dx = Math.abs(xs[ix] - goalX)
    const dy = Math.abs(ys[iy] - goalY)
    const misaligned = (dx > 0.5 && dy > 0.5) || dir !== desiredEndDir
    return dx + dy + (misaligned ? BEND_PENALTY : 0)
  }

  const heap = new MinHeap()
  const startState = encode(ixStart, iyStart, initDir)
  bestG[startState] = 0
  heap.push({
    f: heuristic(ixStart, iyStart, initDir),
    g: 0,
    stateKey: startState,
    ix: ixStart,
    iy: iyStart,
    dir: initDir,
  })

  let bestGoalKey = -1
  let bestGoalCost = Infinity

  while (heap.size > 0) {
    const curr = heap.pop()!
    if (curr.g > bestG[curr.stateKey]) continue
    if (curr.f >= bestGoalCost) break

    if (curr.ix === ixGoal && curr.iy === iyGoal) {
      if (curr.dir === forbiddenEndDir && !(ixStart === ixGoal && iyStart === iyGoal)) {
        continue
      }
      const exitTurnPenalty = curr.dir === desiredEndDir ? 0 : BEND_PENALTY
      const totalCost = curr.g + exitTurnPenalty
      if (totalCost < bestGoalCost) {
        bestGoalCost = totalCost
        bestGoalKey = curr.stateKey
      }
      continue
    }

    const p1 = { x: xs[curr.ix], y: ys[curr.iy] }

    for (let nd = 0; nd < 4; nd++) {
      if (nd === DIRS[curr.dir].opp) continue
      const nix = curr.ix + DIRS[nd].dx
      const niy = curr.iy + DIRS[nd].dy
      if (nix < 0 || nix >= W || niy < 0 || niy >= H) continue

      const p2 = { x: xs[nix], y: ys[niy] }
      let blocked = false
      for (let oi = 0; oi < obstacleRects.length; oi++) {
        if (orthoSegmentHitsRectInterior(p1, p2, obstacleRects[oi])) {
          blocked = true
          break
        }
      }
      if (blocked) continue

      const segLen = Math.abs(p2.x - p1.x) + Math.abs(p2.y - p1.y)
      const turnCost = nd === curr.dir ? 0 : BEND_PENALTY
      const { crossings, overlaps } = countSegmentPenalties(p1, p2, bundleGroup, placedSegments)
      const ng = curr.g + segLen + turnCost + crossings * CROSS_PENALTY + overlaps * OVERLAP_PENALTY
      const nKey = encode(nix, niy, nd)
      if (ng < bestG[nKey]) {
        bestG[nKey] = ng
        parentState[nKey] = curr.stateKey
        heap.push({
          f: ng + heuristic(nix, niy, nd),
          g: ng,
          stateKey: nKey,
          ix: nix,
          iy: niy,
          dir: nd,
        })
      }
    }
  }

  if (bestGoalKey === -1) return null

  const path: Point[] = []
  let k = bestGoalKey
  while (k !== -1) {
    const cell = Math.floor(k / 4)
    const ix = cell % W
    const iy = Math.floor(cell / W)
    path.push({ x: xs[ix], y: ys[iy] })
    k = parentState[k]
  }
  path.reverse()
  return path
}

type MovableSegment = {
  workIdx: number
  segIdx: number
  minSpan: number
  maxSpan: number
  coord: number
  corridorMin: number
  corridorMax: number
  reqMinMargin: number
  reqMaxMargin: number
  avgStemTarget: number
  labelThickness: number
  bundleGroup: string
}

function collectMovableSegments(
  axis: 'horizontal' | 'vertical',
  workItems: RoutedWorkItem[],
  obstacleBoxes: PositionedBox[],
  cornerRadius: number,
): MovableSegment[] {
  const segments: MovableSegment[] = []

  for (let wi = 0; wi < workItems.length; wi++) {
    const item = workItems[wi]
    if (item.edge.from === item.edge.to) continue
    const pts = item.points
    if (pts.length < 4) continue

    for (let si = 1; si <= pts.length - 3; si++) {
      const a = pts[si]
      const b = pts[si + 1]
      const isHoriz = Math.abs(a.y - b.y) <= 0.5 && Math.abs(a.x - b.x) > 0.5
      const isVert = Math.abs(a.x - b.x) <= 0.5 && Math.abs(a.y - b.y) > 0.5

      if (axis === 'horizontal' && !isHoriz) continue
      if (axis === 'vertical' && !isVert) continue

      const minSpan = axis === 'horizontal' ? Math.min(a.x, b.x) : Math.min(a.y, b.y)
      const maxSpan = axis === 'horizontal' ? Math.max(a.x, b.x) : Math.max(a.y, b.y)
      const coord = axis === 'horizontal' ? a.y : a.x

      let corridorMin = -Infinity
      let corridorMax = Infinity

      for (const box of obstacleBoxes) {
        if (axis === 'horizontal') {
          if (box.right >= minSpan - 2 && box.left <= maxSpan + 2) {
            if (box.bottom <= coord + 0.5) corridorMin = Math.max(corridorMin, box.bottom)
            if (box.top >= coord - 0.5) corridorMax = Math.min(corridorMax, box.top)
          }
        } else {
          if (box.bottom >= minSpan - 2 && box.top <= maxSpan + 2) {
            if (box.right <= coord + 0.5) corridorMin = Math.max(corridorMin, box.right)
            if (box.left >= coord - 0.5) corridorMax = Math.min(corridorMax, box.left)
          }
        }
      }

      let reqMinMargin = OBSTACLE_MARGIN
      let reqMaxMargin = OBSTACLE_MARGIN

      const prevPt = pts[si - 1]
      const nextPt = pts[si + 2]

      if (si === 1) {
        const stubReq = item.rawStartStub + cornerRadius
        if (axis === 'horizontal') {
          if (item.sourceSide === 'S') reqMinMargin = Math.max(reqMinMargin, stubReq + (prevPt.y - corridorMin))
          if (item.sourceSide === 'N' && Number.isFinite(corridorMax)) {
            reqMaxMargin = Math.max(reqMaxMargin, stubReq + (corridorMax - prevPt.y))
          }
        } else {
          if (item.sourceSide === 'E') reqMinMargin = Math.max(reqMinMargin, stubReq + (prevPt.x - corridorMin))
          if (item.sourceSide === 'W' && Number.isFinite(corridorMax)) {
            reqMaxMargin = Math.max(reqMaxMargin, stubReq + (corridorMax - prevPt.x))
          }
        }
      }

      if (si === pts.length - 3) {
        const stubReq = item.rawEndStub + cornerRadius
        if (axis === 'horizontal') {
          if (item.targetSide === 'S') reqMinMargin = Math.max(reqMinMargin, stubReq + (nextPt.y - corridorMin))
          if (item.targetSide === 'N' && Number.isFinite(corridorMax)) {
            reqMaxMargin = Math.max(reqMaxMargin, stubReq + (corridorMax - nextPt.y))
          }
        } else {
          if (item.targetSide === 'E') reqMinMargin = Math.max(reqMinMargin, stubReq + (nextPt.x - corridorMin))
          if (item.targetSide === 'W' && Number.isFinite(corridorMax)) {
            reqMaxMargin = Math.max(reqMaxMargin, stubReq + (corridorMax - nextPt.x))
          }
        }
      }

      const avgStemTarget = axis === 'horizontal' ? (prevPt.y + nextPt.y) / 2 : (prevPt.x + nextPt.x) / 2
      const labelSize = item.edge.labelSize
      const segLen = maxSpan - minSpan
      const fitsLabel = labelSize && (axis === 'horizontal' ? segLen >= labelSize.width : segLen >= labelSize.height)
      const labelThickness = fitsLabel ? (axis === 'horizontal' ? labelSize!.height : labelSize!.width) : 0

      segments.push({
        workIdx: wi,
        segIdx: si,
        minSpan,
        maxSpan,
        coord,
        corridorMin,
        corridorMax,
        reqMinMargin: Number.isFinite(reqMinMargin) ? reqMinMargin : OBSTACLE_MARGIN,
        reqMaxMargin: Number.isFinite(reqMaxMargin) ? reqMaxMargin : OBSTACLE_MARGIN,
        avgStemTarget,
        labelThickness,
        bundleGroup: item.edge.bundleGroup ?? '',
      })
    }
  }

  return segments
}

function nudgeAxisCorridors(
  axis: 'horizontal' | 'vertical',
  workItems: RoutedWorkItem[],
  nodes: LayoutNodeInput[],
  nodeBoxes: Map<string, PositionedBox>,
  noteBoxes: Map<string, PositionedBox>,
  trackGap: number,
  cornerRadius: number,
): void {
  const concreteBoxes = (): PositionedBox[] => {
    const out: PositionedBox[] = []
    for (const n of nodes) {
      if (n.kind === 'node') {
        const b = nodeBoxes.get(n.id)
        if (b) out.push(b)
      }
    }
    for (const b of noteBoxes.values()) {
      out.push(b)
    }
    return out
  }

  const initialSegments = collectMovableSegments(axis, workItems, concreteBoxes(), cornerRadius)
  if (initialSegments.length === 0) return

  // Cluster segments into corridors when their 1D intervals overlap and their corridor [min, max] ranges overlap
  const visited = new Uint8Array(initialSegments.length)
  type Cluster = { indices: number[]; bandMin: number; bandMax: number }
  const clusters: Cluster[] = []

  for (let i = 0; i < initialSegments.length; i++) {
    if (visited[i]) continue
    visited[i] = 1
    const s0 = initialSegments[i]
    const cluster: Cluster = {
      indices: [i],
      bandMin: s0.corridorMin,
      bandMax: s0.corridorMax,
    }

    let added = true
    while (added) {
      added = false
      for (let j = 0; j < initialSegments.length; j++) {
        if (visited[j]) continue
        const sj = initialSegments[j]
        const nextBandMin = Math.max(cluster.bandMin, sj.corridorMin)
        const nextBandMax = Math.min(cluster.bandMax, sj.corridorMax)
        if (nextBandMin >= nextBandMax - 1) continue

        // Require both unbounded/bounded compatibility and span overlap with at least one member
        if (Number.isFinite(cluster.bandMin) !== Number.isFinite(sj.corridorMin)) continue
        if (Number.isFinite(cluster.bandMax) !== Number.isFinite(sj.corridorMax)) continue

        let overlapsMember = false
        for (const mi of cluster.indices) {
          const sm = initialSegments[mi]
          if (Math.min(sm.maxSpan, sj.maxSpan) >= Math.max(sm.minSpan, sj.minSpan) - 1) {
            overlapsMember = true
            break
          }
        }
        if (overlapsMember) {
          visited[j] = 1
          cluster.indices.push(j)
          cluster.bandMin = nextBandMin
          cluster.bandMax = nextBandMax
          added = true
        }
      }
    }
    clusters.push(cluster)
  }

  // Sort clusters upstream-to-downstream so downstream coordinate shifts stay monotonic
  clusters.sort((a, b) => {
    const ka = Number.isFinite(a.bandMax) ? a.bandMax : a.bandMin
    const kb = Number.isFinite(b.bandMax) ? b.bandMax : b.bandMin
    return ka - kb
  })

  let cumulativeShift = 0
  const shiftHistory: Array<{ threshold: number; delta: number }> = []

  const applyPreviousShifts = (val: number): number => {
    if (!Number.isFinite(val)) return val
    let out = val
    for (const sh of shiftHistory) {
      if (out >= sh.threshold - 0.5) out += sh.delta
    }
    return out
  }

  for (const cluster of clusters) {
    const segs = cluster.indices.map(idx => initialSegments[idx])

    // Greedy 1D interval coloring (coalescing matching non-empty bundleGroup)
    const sortedSegs = segs.slice().sort((a, b) => a.minSpan - b.minSpan || a.maxSpan - b.maxSpan)
    type Track = {
      items: MovableSegment[]
      avgStem: number
      maxThickness: number
    }
    const tracks: Track[] = []

    for (const seg of sortedSegs) {
      let placedTrack: Track | undefined
      for (const tr of tracks) {
        const conflict = tr.items.some(
          existing =>
            !(seg.bundleGroup && existing.bundleGroup === seg.bundleGroup) &&
            Math.min(existing.maxSpan, seg.maxSpan) > Math.max(existing.minSpan, seg.minSpan) - 4,
        )
        if (!conflict) {
          placedTrack = tr
          break
        }
      }
      if (!placedTrack) {
        placedTrack = { items: [], avgStem: 0, maxThickness: 0 }
        tracks.push(placedTrack)
      }
      placedTrack.items.push(seg)
      placedTrack.maxThickness = Math.max(placedTrack.maxThickness, seg.labelThickness)
    }

    for (const tr of tracks) {
      tr.avgStem = tr.items.reduce((acc, s) => acc + applyPreviousShifts(s.avgStemTarget), 0) / tr.items.length
    }

    // Order tracks by average stem direction to minimize vertical/horizontal stem crossings
    tracks.sort((a, b) => a.avgStem - b.avgStem)

    const T = tracks.length
    if (T <= 1 && cumulativeShift === 0) {
      // Single track that already fits inside its corridor only needs margin clamping if tight
      const bandMin = applyPreviousShifts(cluster.bandMin)
      const bandMax = applyPreviousShifts(cluster.bandMax)
      if (Number.isFinite(bandMin) && Number.isFinite(bandMax)) {
        const minM = Math.max(...segs.map(s => s.reqMinMargin))
        const maxM = Math.max(...segs.map(s => s.reqMaxMargin))
        const needed = minM + maxM
        if (needed <= bandMax - bandMin + 0.5) {
          const targetCoord = clamp(
            workItems[segs[0].workIdx].points[segs[0].segIdx][axis === 'horizontal' ? 'y' : 'x'],
            bandMin + minM,
            bandMax - maxM,
          )
          for (const seg of segs) {
            const pts = workItems[seg.workIdx].points
            if (axis === 'horizontal') {
              pts[seg.segIdx].y = targetCoord
              pts[seg.segIdx + 1].y = targetCoord
            } else {
              pts[seg.segIdx].x = targetCoord
              pts[seg.segIdx + 1].x = targetCoord
            }
          }
          continue
        }
      } else {
        continue
      }
    }

    const pitches = tracks.map(tr => Math.max(trackGap, tr.maxThickness > 0 ? tr.maxThickness + 8 : trackGap))
    let totalInterTrackSpan = 0
    for (let t = 0; t < T - 1; t++) {
      totalInterTrackSpan += (pitches[t] + pitches[t + 1]) / 2
    }

    const minMargin = Math.max(...segs.map(s => s.reqMinMargin))
    const maxMargin = Math.max(...segs.map(s => s.reqMaxMargin))

    const bandMin = applyPreviousShifts(cluster.bandMin)
    let bandMax = applyPreviousShifts(cluster.bandMax)

    if (Number.isFinite(bandMin) && Number.isFinite(bandMax)) {
      const reqWidth = minMargin + totalInterTrackSpan + maxMargin
      const availWidth = bandMax - bandMin
      if (reqWidth > availWidth + 0.5) {
        const delta = reqWidth - availWidth
        const threshold = bandMax
        // Shift all concrete nodes, groups, notes, and route waypoints downstream of `threshold`
        for (const [id, box] of nodeBoxes.entries()) {
          if (axis === 'horizontal' && box.top >= threshold - 0.5) {
            nodeBoxes.set(id, shiftPositionedBox(box, 0, delta))
          } else if (axis === 'vertical' && box.left >= threshold - 0.5) {
            nodeBoxes.set(id, shiftPositionedBox(box, delta, 0))
          }
        }
        for (const [id, box] of noteBoxes.entries()) {
          if (axis === 'horizontal' && box.top >= threshold - 0.5) {
            noteBoxes.set(id, shiftPositionedBox(box, 0, delta))
          } else if (axis === 'vertical' && box.left >= threshold - 0.5) {
            noteBoxes.set(id, shiftPositionedBox(box, delta, 0))
          }
        }
        for (const item of workItems) {
          for (const pt of item.points) {
            if (axis === 'horizontal' && pt.y >= threshold - 0.5) {
              pt.y += delta
            } else if (axis === 'vertical' && pt.x >= threshold - 0.5) {
              pt.x += delta
            }
          }
          if (axis === 'horizontal') {
            if (item.startPort.y >= threshold - 0.5) item.startPort.y += delta
            if (item.endPort.y >= threshold - 0.5) item.endPort.y += delta
          } else {
            if (item.startPort.x >= threshold - 0.5) item.startPort.x += delta
            if (item.endPort.x >= threshold - 0.5) item.endPort.x += delta
          }
        }
        shiftHistory.push({ threshold, delta })
        cumulativeShift += delta
        bandMax += delta
      }

      const slack = Math.max(0, bandMax - bandMin - (minMargin + totalInterTrackSpan + maxMargin))
      let cursor = bandMin + minMargin + slack / 2
      for (let t = 0; t < T; t++) {
        const trackCoord = cursor
        for (const seg of tracks[t].items) {
          const pts = workItems[seg.workIdx].points
          if (axis === 'horizontal') {
            pts[seg.segIdx].y = trackCoord
            pts[seg.segIdx + 1].y = trackCoord
          } else {
            pts[seg.segIdx].x = trackCoord
            pts[seg.segIdx + 1].x = trackCoord
          }
        }
        if (t < T - 1) {
          cursor += (pitches[t] + pitches[t + 1]) / 2
        }
      }
    } else if (!Number.isFinite(bandMin) && Number.isFinite(bandMax)) {
      // Unbounded top/left outer corridor: stack outward from bandMax - maxMargin
      let cursor = bandMax - maxMargin
      for (let t = T - 1; t >= 0; t--) {
        const trackCoord = cursor
        for (const seg of tracks[t].items) {
          const pts = workItems[seg.workIdx].points
          if (axis === 'horizontal') {
            pts[seg.segIdx].y = trackCoord
            pts[seg.segIdx + 1].y = trackCoord
          } else {
            pts[seg.segIdx].x = trackCoord
            pts[seg.segIdx + 1].x = trackCoord
          }
        }
        if (t > 0) {
          cursor -= (pitches[t] + pitches[t - 1]) / 2
        }
      }
    } else if (Number.isFinite(bandMin) && !Number.isFinite(bandMax)) {
      // Unbounded bottom/right outer corridor: stack outward from bandMin + minMargin
      let cursor = bandMin + minMargin
      for (let t = 0; t < T; t++) {
        const trackCoord = cursor
        for (const seg of tracks[t].items) {
          const pts = workItems[seg.workIdx].points
          if (axis === 'horizontal') {
            pts[seg.segIdx].y = trackCoord
            pts[seg.segIdx + 1].y = trackCoord
          } else {
            pts[seg.segIdx].x = trackCoord
            pts[seg.segIdx + 1].x = trackCoord
          }
        }
        if (t < T - 1) {
          cursor += (pitches[t] + pitches[t + 1]) / 2
        }
      }
    }
  }
}

function rectsOverlap(a: RectBox, b: RectBox, pad = 2): boolean {
  return a.left < b.right + pad && a.right + pad > b.left && a.top < b.bottom + pad && a.bottom + pad > b.top
}

function anchorRect(anchor: PositionedLabelAnchor, size: TSize): RectBox {
  let left = anchor.point.x
  if (anchor.textAlign === 'center') left -= size.width / 2
  else if (anchor.textAlign === 'right') left -= size.width

  let top = anchor.point.y
  if (anchor.textBaseline === 'middle') top -= size.height / 2
  else if (anchor.textBaseline === 'bottom') top -= size.height

  return {
    left,
    top,
    right: left + size.width,
    bottom: top + size.height,
  }
}

function computeEndpointLabelAnchor(
  port: Point,
  side: PortSide,
  rawStubLength: number,
  size: TSize,
  placedRects: RectBox[],
): PositionedLabelAnchor {
  const offset = Math.max(10, rawStubLength * 0.55)
  const candidates: PositionedLabelAnchor[] = []

  switch (side) {
    case 'S':
      candidates.push(
        { point: { x: port.x + 6, y: port.y + offset }, textAlign: 'left', textBaseline: 'top' },
        { point: { x: port.x - 6, y: port.y + offset }, textAlign: 'right', textBaseline: 'top' },
      )
      break
    case 'N':
      candidates.push(
        { point: { x: port.x + 6, y: port.y - offset }, textAlign: 'left', textBaseline: 'bottom' },
        { point: { x: port.x - 6, y: port.y - offset }, textAlign: 'right', textBaseline: 'bottom' },
      )
      break
    case 'E':
      candidates.push(
        { point: { x: port.x + offset, y: port.y - 6 }, textAlign: 'left', textBaseline: 'bottom' },
        { point: { x: port.x + offset, y: port.y + 6 }, textAlign: 'left', textBaseline: 'top' },
      )
      break
    case 'W':
      candidates.push(
        { point: { x: port.x - offset, y: port.y - 6 }, textAlign: 'right', textBaseline: 'bottom' },
        { point: { x: port.x - offset, y: port.y + 6 }, textAlign: 'right', textBaseline: 'top' },
      )
      break
  }

  for (const cand of candidates) {
    const r = anchorRect(cand, size)
    if (!placedRects.some(existing => rectsOverlap(r, existing, 2))) {
      placedRects.push(r)
      return cand
    }
  }

  const fallback = candidates[0]
  placedRects.push(anchorRect(fallback, size))
  return fallback
}

function computeCenterLabelPoint(
  pts: Point[],
  labelSize: TSize | undefined,
  rawStartStub: number,
  rawEndStub: number,
  obstacles: RectBox[],
  placedRects: RectBox[],
): Point | undefined {
  if (pts.length === 0) return undefined
  if (pts.length === 1) return { x: pts[0].x, y: pts[0].y }

  const size = labelSize ?? { width: 0, height: 0 }

  type SegCandidate = {
    a: Point
    b: Point
    isHoriz: boolean
    usableLen: number
    score: number
  }

  const buildSegCandidates = (startIdx: number, endIdx: number): SegCandidate[] => {
    const list: SegCandidate[] = []
    for (let i = startIdx; i <= endIdx; i++) {
      let a = pts[i]
      let b = pts[i + 1]
      const dx = b.x - a.x
      const dy = b.y - a.y
      const totalLen = Math.hypot(dx, dy)
      if (totalLen < 1) continue

      const ux = dx / totalLen
      const uy = dy / totalLen
      const trimStart = i === 0 ? Math.min(rawStartStub, totalLen * 0.45) : 0
      const trimEnd = i === pts.length - 2 ? Math.min(rawEndStub, totalLen * 0.45) : 0
      const usableLen = Math.max(0, totalLen - trimStart - trimEnd)
      a = { x: a.x + ux * trimStart, y: a.y + uy * trimStart }
      b = { x: b.x - ux * trimEnd, y: b.y - uy * trimEnd }

      const isHoriz = Math.abs(dy) <= 0.5
      const fitsHoriz = isHoriz && size.width > 0 && usableLen >= size.width + 8
      const score = usableLen * (isHoriz ? 1.25 : 1) + (fitsHoriz ? 1000 : 0)
      list.push({ a, b, isHoriz, usableLen, score })
    }
    return list.sort((x, y) => y.score - x.score)
  }

  const interior = pts.length >= 4 ? buildSegCandidates(1, pts.length - 3) : []
  const allSegs = buildSegCandidates(0, pts.length - 2)
  const ordered = interior.length > 0 && interior[0].usableLen >= 8 ? [...interior, ...allSegs] : allSegs
  if (ordered.length === 0) {
    return { x: (pts[0].x + pts[pts.length - 1].x) / 2, y: (pts[0].y + pts[pts.length - 1].y) / 2 }
  }

  if (size.width <= 0 || size.height <= 0) {
    const best = ordered[0]
    return { x: (best.a.x + best.b.x) / 2, y: (best.a.y + best.b.y) / 2 }
  }

  const ts = [0.5, 0.35, 0.65, 0.25, 0.75]
  const perpOffsets = [0, -(size.height / 2 + 6), size.height / 2 + 6]

  for (const seg of ordered) {
    for (const perp of perpOffsets) {
      for (const t of ts) {
        const cx = seg.a.x + (seg.b.x - seg.a.x) * t + (seg.isHoriz ? 0 : perp)
        const cy = seg.a.y + (seg.b.y - seg.a.y) * t + (seg.isHoriz ? perp : 0)
        const rect: RectBox = {
          left: cx - size.width / 2,
          top: cy - size.height / 2,
          right: cx + size.width / 2,
          bottom: cy + size.height / 2,
        }
        const hitsLabel = placedRects.some(r => rectsOverlap(rect, r, 3))
        if (hitsLabel) continue
        const hitsObs = obstacles.some(o => rectsOverlap(rect, o, 0))
        if (hitsObs) continue
        placedRects.push(rect)
        return { x: cx, y: cy }
      }
    }
  }

  const fallbackSeg = ordered[0]
  const fx = (fallbackSeg.a.x + fallbackSeg.b.x) / 2
  const fy = (fallbackSeg.a.y + fallbackSeg.b.y) / 2
  placedRects.push({
    left: fx - size.width / 2,
    top: fy - size.height / 2,
    right: fx + size.width / 2,
    bottom: fy + size.height / 2,
  })
  return { x: fx, y: fy }
}

/**
 * Continuous Manhattan orthogonal edge router:
 * 1. 4-wall port selection + crossing-minimized port slots + straight-line snap + diamond/ellipse projection
 * 2. Marker-safe perpendicular exit/entry stubs
 * 3. Fast 0/1/2-bend candidates + sparse Hanan visibility-grid A* obstacle avoidance
 * 4. 1D interval graph coloring track nudging + dynamic downstream coordinate expansion
 * 5. Collision-aware center & endpoint multiplicity label placement
 */
export function routeManhattanEdges(params: {
  input: GraphLayoutInput
  nodeMap: Map<string, LayoutNodeInput>
  nodeBoxes: Map<string, PositionedBox>
  noteBoxes: Map<string, PositionedBox>
  notesByTarget: Map<string, string[]>
}): Map<string, PositionedEdge> {
  const { input, nodeMap, nodeBoxes, noteBoxes, notesByTarget } = params
  const cornerRadius = input.orthoCornerRadius ?? DEFAULT_CORNER_RADIUS
  const trackGap = input.orthoTrackGap ?? DEFAULT_TRACK_GAP
  const portInset = input.portCornerInset ?? DEFAULT_PORT_INSET

  const visibleEdges = input.edges.filter(e => !e.invisible && nodeBoxes.has(e.from) && nodeBoxes.has(e.to))
  const edgeSides = new Map<number, { sourceSide: PortSide; targetSide: PortSide }>()
  const attachmentsByWall = new Map<string, EndpointAttachment[]>()

  const pushAttachment = (att: EndpointAttachment) => {
    const key = `${att.nodeId}::${att.side}`
    const list = attachmentsByWall.get(key) ?? []
    list.push(att)
    attachmentsByWall.set(key, list)
  }

  visibleEdges.forEach((edge, idx) => {
    const sBox = nodeBoxes.get(edge.from)!
    const tBox = nodeBoxes.get(edge.to)!
    const sides = choosePortSides(edge, sBox, tBox, input.direction, nodeMap)
    edgeSides.set(idx, sides)

    const isSelfSameWall = edge.from === edge.to && sides.sourceSide === sides.targetSide
    pushAttachment({
      edgeIndex: idx,
      edge,
      end: 'source',
      nodeId: edge.from,
      otherNodeId: edge.to,
      side: sides.sourceSide,
      offset: edge.sourcePort?.offset,
      bundleKey: isSelfSameWall
        ? `__self_src_${edge.id}`
        : edge.bundleGroup
        ? `bundle:${edge.bundleGroup}`
        : `edge:${idx}:src`,
    })
    pushAttachment({
      edgeIndex: idx,
      edge,
      end: 'target',
      nodeId: edge.to,
      otherNodeId: edge.from,
      side: sides.targetSide,
      offset: edge.targetPort?.offset,
      bundleKey: isSelfSameWall
        ? `__self_tgt_${edge.id}`
        : edge.bundleGroup
        ? `bundle:${edge.bundleGroup}`
        : `edge:${idx}:tgt`,
    })
  })

  // Allocate evenly distributed slot coordinates per (nodeId, side)
  const slotCountByWall = new Map<string, number>()
  const assignedSlotCoord = new Map<string, number>()

  for (const [wallKey, atts] of attachmentsByWall.entries()) {
    const [nodeId, sideStr] = wallKey.split('::')
    const side = sideStr as PortSide
    const box = nodeBoxes.get(nodeId)!
    const shape = nodeMap.get(nodeId)?.shape

    type SlotGroup = {
      bundleKey: string
      atts: EndpointAttachment[]
      sortAngle: number
      minEdgeIdx: number
      fixedOffset?: number
    }
    const groupMap = new Map<string, SlotGroup>()

    for (const att of atts) {
      let g = groupMap.get(att.bundleKey)
      if (!g) {
        g = {
          bundleKey: att.bundleKey,
          atts: [],
          sortAngle: 0,
          minEdgeIdx: att.edgeIndex,
          fixedOffset: att.offset,
        }
        groupMap.set(att.bundleKey, g)
      }
      g.atts.push(att)
      g.minEdgeIdx = Math.min(g.minEdgeIdx, att.edgeIndex)
      if (att.offset !== undefined) g.fixedOffset = att.offset
    }

    const groups = Array.from(groupMap.values())
    slotCountByWall.set(wallKey, groups.length)

    const normal = portSideOutwardVector(side)
    for (const g of groups) {
      if (g.bundleKey.startsWith('__self_src_')) {
        g.sortAngle = -Math.PI
        continue
      }
      if (g.bundleKey.startsWith('__self_tgt_')) {
        g.sortAngle = Math.PI
        continue
      }
      let sumAngle = 0
      for (const att of g.atts) {
        const other = nodeBoxes.get(att.otherNodeId)!
        if (isHorizontalSide(side)) {
          const wallX = side === 'E' ? box.right : box.left
          const dx = (other.x - wallX) * normal.x
          const dy = other.y - box.y
          sumAngle += Math.atan2(dy, Math.max(1, dx))
        } else {
          const wallY = side === 'S' ? box.bottom : box.top
          const dy = (other.y - wallY) * normal.y
          const dx = other.x - box.x
          sumAngle += Math.atan2(dx, Math.max(1, dy))
        }
      }
      g.sortAngle = sumAngle / g.atts.length
    }

    groups.sort((a, b) => a.sortAngle - b.sortAngle || a.minEdgeIdx - b.minEdgeIdx)

    const [uMin, uMax] = usableWallInterval(box, shape, side, portInset)
    const wallOrigin = isHorizontalSide(side) ? box.top : box.left
    const K = groups.length

    groups.forEach((g, slotIdx) => {
      const coord =
        g.fixedOffset !== undefined
          ? clamp(wallOrigin + g.fixedOffset, uMin, uMax)
          : uMin + ((slotIdx + 1) / (K + 1)) * (uMax - uMin)
      for (const att of g.atts) {
        assignedSlotCoord.set(`${att.edgeIndex}:${att.end}`, coord)
      }
    })
  }

  // Single-edge straight-line optimization when opposite facing walls overlap
  visibleEdges.forEach((edge, idx) => {
    if (edge.from === edge.to) return
    if (edge.sourcePort?.offset !== undefined || edge.targetPort?.offset !== undefined) return
    const { sourceSide, targetSide } = edgeSides.get(idx)!
    if (sourceSide !== oppositeSide(targetSide)) return

    const sWallKey = `${edge.from}::${sourceSide}`
    const tWallKey = `${edge.to}::${targetSide}`
    if (slotCountByWall.get(sWallKey) !== 1 || slotCountByWall.get(tWallKey) !== 1) return

    const sBox = nodeBoxes.get(edge.from)!
    const tBox = nodeBoxes.get(edge.to)!
    const sShape = nodeMap.get(edge.from)?.shape
    const tShape = nodeMap.get(edge.to)?.shape

    // Only align when target lies strictly in the outward normal direction of source
    const properlyFacing =
      (sourceSide === 'S' && tBox.top > sBox.bottom) ||
      (sourceSide === 'N' && sBox.top > tBox.bottom) ||
      (sourceSide === 'E' && tBox.left > sBox.right) ||
      (sourceSide === 'W' && sBox.left > tBox.right)
    if (!properlyFacing) return

    const [sMin, sMax] = usableWallInterval(sBox, sShape, sourceSide, portInset)
    const [tMin, tMax] = usableWallInterval(tBox, tShape, targetSide, portInset)
    const oMin = Math.max(sMin, tMin)
    const oMax = Math.min(sMax, tMax)
    if (oMin <= oMax) {
      const mid = (oMin + oMax) / 2
      assignedSlotCoord.set(`${idx}:source`, mid)
      assignedSlotCoord.set(`${idx}:target`, mid)
    }
  })

  // Prevent compound group ports from colliding collinearly with a descendant node's port exiting the same side
  visibleEdges.forEach((edge, idx) => {
    const sides = edgeSides.get(idx)!
    for (const end of ['source', 'target'] as const) {
      const nodeId = end === 'source' ? edge.from : edge.to
      const otherId = end === 'source' ? edge.to : edge.from
      const side = end === 'source' ? sides.sourceSide : sides.targetSide
      const nodeInput = nodeMap.get(nodeId)
      if (!nodeInput || nodeInput.kind !== 'group') continue

      const key = `${idx}:${end}`
      const currCoord = assignedSlotCoord.get(key)
      if (currCoord === undefined) continue

      const descendantCoords: number[] = []
      visibleEdges.forEach((otherEdge, otherIdx) => {
        if (otherIdx === idx) return
        const oSides = edgeSides.get(otherIdx)!
        if (oSides.sourceSide === side && isAncestorNode(nodeMap, nodeId, otherEdge.from)) {
          const c = assignedSlotCoord.get(`${otherIdx}:source`)
          if (c !== undefined) descendantCoords.push(c)
        }
        if (oSides.targetSide === side && isAncestorNode(nodeMap, nodeId, otherEdge.to)) {
          const c = assignedSlotCoord.get(`${otherIdx}:target`)
          if (c !== undefined) descendantCoords.push(c)
        }
      })

      if (descendantCoords.some(dc => Math.abs(dc - currCoord) < trackGap - 0.5)) {
        const gBox = nodeBoxes.get(nodeId)!
        const oBox = nodeBoxes.get(otherId)!
        const [uMin, uMax] = usableWallInterval(gBox, nodeInput.shape, side, portInset)
        const preferPositive = isHorizontalSide(side) ? oBox.y >= currCoord : oBox.x >= currCoord
        const dirs = preferPositive ? [1, -1] : [-1, 1]
        for (const dir of dirs) {
          const cand = clamp(currCoord + dir * trackGap, uMin, uMax)
          if (descendantCoords.every(dc => Math.abs(dc - cand) >= trackGap - 1)) {
            assignedSlotCoord.set(key, cand)
            break
          }
        }
      }
    }
  })

  const isUnrelatedGroup = (groupId: string, sourceId: string, targetId: string) =>
    groupId !== sourceId &&
    groupId !== targetId &&
    !isAncestorNode(nodeMap, groupId, sourceId) &&
    !isAncestorNode(nodeMap, groupId, targetId)

  // Build obstacle list (concrete nodes + notes + unrelated non-structural groups per edge)
  const buildObstacleEntries = (margin: number, sourceId: string, targetId: string) => {
    const list: Array<{ id: string; inflated: RectBox; raw: RectBox }> = []
    for (const n of input.nodes) {
      if (n.kind === 'node') {
        const b = nodeBoxes.get(n.id)
        if (b) list.push({ id: n.id, inflated: inflateRect(b, margin), raw: inflateRect(b, 1) })
      } else if (n.kind === 'group' && !n.isStructuralRoot && isUnrelatedGroup(n.id, sourceId, targetId)) {
        const b = nodeBoxes.get(n.id)
        if (b) list.push({ id: n.id, inflated: inflateRect(b, margin), raw: inflateRect(b, 1) })
      }
    }
    for (const [nid, nb] of noteBoxes.entries()) {
      list.push({ id: `note:${nid}`, inflated: inflateRect(nb, margin), raw: inflateRect(nb, 1) })
    }
    return list
  }

  const allBoxesForGrid: PositionedBox[] = [
    ...Array.from(nodeBoxes.values()).filter(b => !nodeMap.get(b.id)?.isStructuralRoot),
    ...Array.from(noteBoxes.values()),
  ]

  const placedSegments: PlacedOrthoSeg[] = []
  const workItems: RoutedWorkItem[] = []

  const recordPlacedRoute = (pts: Point[], bundleGroup: string) => {
    for (let i = 0; i < pts.length - 1; i++) {
      placedSegments.push({ a: pts[i], b: pts[i + 1], bundleGroup })
    }
  }

  visibleEdges.forEach((edge, idx) => {
    const { sourceSide, targetSide } = edgeSides.get(idx)!
    const sBox = nodeBoxes.get(edge.from)!
    const obstacles = buildObstacleEntries(OBSTACLE_MARGIN, edge.from, edge.to)
    const tightObstacles = buildObstacleEntries(2, edge.from, edge.to)
    const tBox = nodeBoxes.get(edge.to)!
    const sShape = nodeMap.get(edge.from)?.shape
    const tShape = nodeMap.get(edge.to)?.shape

    const sCoord = assignedSlotCoord.get(`${idx}:source`)!
    const tCoord = assignedSlotCoord.get(`${idx}:target`)!
    const startPort = projectPortToShapePerimeter(sBox, sShape, sourceSide, sCoord)
    const endPort = projectPortToShapePerimeter(tBox, tShape, targetSide, tCoord)

    const rawStartStub = edge.startStubLength ?? DEFAULT_STUB_LENGTH
    const rawEndStub = edge.endStubLength ?? DEFAULT_STUB_LENGTH
    const startStubDist = rawStartStub + cornerRadius
    const endStubDist = rawEndStub + cornerRadius
    const bundleGroup = edge.bundleGroup ?? ''

    const nSrc = portSideOutwardVector(sourceSide)
    const nTgt = portSideOutwardVector(targetSide)

    // 1. Self-loop
    if (edge.from === edge.to) {
      let loopPts: Point[]
      if (sourceSide === 'E' && targetSide === 'E') {
        let loopX = Math.max(startPort.x + startStubDist, endPort.x + endStubDist, sBox.right + 28)
        loopPts = [startPort, { x: loopX, y: startPort.y }, { x: loopX, y: endPort.y }, endPort]
        let guard = 0
        while (!candidateClearsObstacles(loopPts, edge.from, edge.to, obstacles) && guard < 10) {
          loopX += trackGap
          loopPts = [startPort, { x: loopX, y: startPort.y }, { x: loopX, y: endPort.y }, endPort]
          guard++
        }
      } else {
        const loopX = Math.max(startPort.x + startStubDist, sBox.right + 28)
        const loopY = Math.max(endPort.y + endStubDist, sBox.bottom + 28)
        loopPts = [startPort, { x: loopX, y: startPort.y }, { x: loopX, y: loopY }, { x: endPort.x, y: loopY }, endPort]
      }
      const simplified = simplifyOrthoPoints(loopPts)
      recordPlacedRoute(simplified, bundleGroup)
      workItems.push({
        edgeIndex: idx,
        edge,
        sourceSide,
        targetSide,
        startPort,
        endPort,
        rawStartStub,
        rawEndStub,
        startStubDist,
        endStubDist,
        points: simplified,
      })
      return
    }

    let acceptedPoints: Point[] | null = null

    // 2. Fast Candidate A: 0-bend collinear straight line
    if (sourceSide === oppositeSide(targetSide)) {
      const isVert = !isHorizontalSide(sourceSide)
      const aligned = isVert ? Math.abs(startPort.x - endPort.x) <= 0.5 : Math.abs(startPort.y - endPort.y) <= 0.5
      const forwardSpan = (endPort.x - startPort.x) * nSrc.x + (endPort.y - startPort.y) * nSrc.y
      if (aligned && forwardSpan >= rawStartStub + rawEndStub) {
        const cand = [startPort, isVert ? { x: startPort.x, y: endPort.y } : { x: endPort.x, y: startPort.y }]
        const { overlaps } = countSegmentPenalties(cand[0], cand[1], bundleGroup, placedSegments)
        if (overlaps === 0 && candidateClearsObstacles(cand, edge.from, edge.to, obstacles)) {
          acceptedPoints = cand
        }
      }
    }

    // 3. Fast Candidate B: 1-bend perpendicular L-route
    if (!acceptedPoints && isHorizontalSide(sourceSide) !== isHorizontalSide(targetSide)) {
      const corner: Point = isHorizontalSide(sourceSide)
        ? { x: endPort.x, y: startPort.y }
        : { x: startPort.x, y: endPort.y }
      const dStart = (corner.x - startPort.x) * nSrc.x + (corner.y - startPort.y) * nSrc.y
      const dEnd = (corner.x - endPort.x) * nTgt.x + (corner.y - endPort.y) * nTgt.y
      if (dStart >= startStubDist && dEnd >= endStubDist) {
        const cand = [startPort, corner, endPort]
        const p1 = countSegmentPenalties(cand[0], cand[1], bundleGroup, placedSegments)
        const p2 = countSegmentPenalties(cand[1], cand[2], bundleGroup, placedSegments)
        if (p1.overlaps === 0 && p2.overlaps === 0 && candidateClearsObstacles(cand, edge.from, edge.to, obstacles)) {
          acceptedPoints = cand
        }
      }
    }

    // 4. Fast Candidate C: 2-bend opposite-wall Z-route or same-wall U-route
    if (!acceptedPoints && sourceSide === oppositeSide(targetSide)) {
      if (!isHorizontalSide(sourceSide)) {
        const span = (endPort.y - startPort.y) * nSrc.y
        if (span >= startStubDist + endStubDist) {
          const sStubY = startPort.y + nSrc.y * startStubDist
          const eStubY = endPort.y + nTgt.y * endStubDist
          const midY = (sStubY + eStubY) / 2
          const cand = [startPort, { x: startPort.x, y: midY }, { x: endPort.x, y: midY }, endPort]
          if (candidateClearsObstacles(cand, edge.from, edge.to, obstacles)) {
            acceptedPoints = cand
          }
        }
      } else {
        const span = (endPort.x - startPort.x) * nSrc.x
        if (span >= startStubDist + endStubDist) {
          const sStubX = startPort.x + nSrc.x * startStubDist
          const eStubX = endPort.x + nTgt.x * endStubDist
          const midX = (sStubX + eStubX) / 2
          const cand = [startPort, { x: midX, y: startPort.y }, { x: midX, y: endPort.y }, endPort]
          if (candidateClearsObstacles(cand, edge.from, edge.to, obstacles)) {
            acceptedPoints = cand
          }
        }
      }
    }

    if (!acceptedPoints && sourceSide === targetSide) {
      if (!isHorizontalSide(sourceSide)) {
        const sStubY = startPort.y + nSrc.y * startStubDist
        const eStubY = endPort.y + nTgt.y * endStubDist
        const turnY = sourceSide === 'S' ? Math.max(sStubY, eStubY) : Math.min(sStubY, eStubY)
        const cand = [startPort, { x: startPort.x, y: turnY }, { x: endPort.x, y: turnY }, endPort]
        if (candidateClearsObstacles(cand, edge.from, edge.to, obstacles)) {
          acceptedPoints = cand
        }
      } else {
        const sStubX = startPort.x + nSrc.x * startStubDist
        const eStubX = endPort.x + nTgt.x * endStubDist
        const turnX = sourceSide === 'E' ? Math.max(sStubX, eStubX) : Math.min(sStubX, eStubX)
        const cand = [startPort, { x: turnX, y: startPort.y }, { x: turnX, y: endPort.y }, endPort]
        if (candidateClearsObstacles(cand, edge.from, edge.to, obstacles)) {
          acceptedPoints = cand
        }
      }
    }

    // 5. Sparse Hanan Visibility-Grid A* fallback
    if (!acceptedPoints) {
      const computeSafeStub = (port: Point, normal: Point, prefDist: number, minDist: number, ownId: string): Point => {
        const pref = { x: port.x + normal.x * prefDist, y: port.y + normal.y * prefDist }
        const hitsNonOwn = tightObstacles.some(
          o => o.id !== ownId && orthoSegmentHitsRectInterior(port, pref, o.inflated),
        )
        if (!hitsNonOwn) return pref
        return { x: port.x + normal.x * minDist, y: port.y + normal.y * minDist }
      }

      const startStub = computeSafeStub(startPort, nSrc, startStubDist, rawStartStub, edge.from)
      const endStub = computeSafeStub(endPort, nTgt, endStubDist, rawEndStub, edge.to)

      let astarMid = runHananAStar({
        startStub,
        endStub,
        sourceSide,
        targetSide,
        bundleGroup,
        allBoxes: allBoxesForGrid,
        obstacleRects: obstacles.map(o => (o.id === edge.from || o.id === edge.to ? o.raw : o.inflated)),
        placedSegments,
        margin: OBSTACLE_MARGIN,
      })

      if (!astarMid) {
        astarMid = runHananAStar({
          startStub,
          endStub,
          sourceSide,
          targetSide,
          bundleGroup,
          allBoxes: allBoxesForGrid,
          obstacleRects: tightObstacles.map(o => o.raw),
          placedSegments,
          margin: 2,
        })
      }

      if (astarMid) {
        acceptedPoints = [startPort, ...astarMid, endPort]
      } else {
        // Guaranteed orthogonal fallback (never emits a diagonal segment)
        acceptedPoints =
          !isHorizontalSide(sourceSide) && !isHorizontalSide(targetSide)
            ? [
                startPort,
                startStub,
                { x: Math.max(sBox.right, tBox.right) + 32, y: startStub.y },
                { x: Math.max(sBox.right, tBox.right) + 32, y: endStub.y },
                endStub,
                endPort,
              ]
            : [startPort, startStub, { x: endStub.x, y: startStub.y }, endStub, endPort]
      }
    }

    const simplified = simplifyOrthoPoints(acceptedPoints)
    recordPlacedRoute(simplified, bundleGroup)
    workItems.push({
      edgeIndex: idx,
      edge,
      sourceSide,
      targetSide,
      startPort: { ...startPort },
      endPort: { ...endPort },
      rawStartStub,
      rawEndStub,
      startStubDist,
      endStubDist,
      points: simplified,
    })
  })

  // Stage 3.4: 1D Interval Track Nudging & Dynamic Gap Expansion
  nudgeAxisCorridors('horizontal', workItems, input.nodes, nodeBoxes, noteBoxes, trackGap, cornerRadius)
  nudgeAxisCorridors('vertical', workItems, input.nodes, nodeBoxes, noteBoxes, trackGap, cornerRadius)

  for (const item of workItems) {
    item.points = simplifyOrthoPoints(item.points)
  }

  // Re-enclose compound groups bottom-up in case downstream track shifts moved child boxes
  expandPositionedGroupsBottomUp(input.nodes, nodeMap, nodeBoxes, noteBoxes, notesByTarget)

  // Stage 3.5: Collision-Aware Center & Endpoint Label Placement
  const placedLabelRects: RectBox[] = []
  const finalObstacles: RectBox[] = []
  for (const n of input.nodes) {
    if (n.kind === 'node') {
      const b = nodeBoxes.get(n.id)
      if (b) finalObstacles.push(b)
    } else if (n.kind === 'group' && !n.isStructuralRoot) {
      const b = nodeBoxes.get(n.id)
      if (b) {
        // Protect group header label strip (and folder tab lip above top edge) from edge label collisions
        const headerH = Math.max(20, (n.headerHeight ?? 18) + 4)
        finalObstacles.push({
          left: b.left,
          right: b.right,
          top: b.top - 10,
          bottom: Math.min(b.bottom, b.top + headerH),
        })
      }
    }
  }
  for (const nb of noteBoxes.values()) {
    finalObstacles.push(nb)
  }

  const outEdges = new Map<string, PositionedEdge>()

  for (const item of workItems) {
    const { edge, sourceSide, targetSide, points, rawStartStub, rawEndStub } = item
    const actualStartPort = points[0]
    const actualEndPort = points[points.length - 1]

    const startLabelAnchor = edge.startLabelSize
      ? computeEndpointLabelAnchor(actualStartPort, sourceSide, rawStartStub, edge.startLabelSize, placedLabelRects)
      : undefined
    const endLabelAnchor = edge.endLabelSize
      ? computeEndpointLabelAnchor(actualEndPort, targetSide, rawEndStub, edge.endLabelSize, placedLabelRects)
      : undefined

    const labelCenter = computeCenterLabelPoint(
      points,
      edge.labelSize,
      rawStartStub,
      rawEndStub,
      finalObstacles,
      placedLabelRects,
    )

    outEdges.set(edge.id, {
      id: edge.id,
      points,
      sourceSide,
      targetSide,
      sourceNormalRad: portSideNormalRad(sourceSide),
      targetNormalRad: portSideNormalRad(targetSide),
      labelCenter,
      startLabelAnchor,
      endLabelAnchor,
    })
  }

  return outEdges
}
