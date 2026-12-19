import { PathCommand, Point } from '@pintora/core'
import { line as d3Line, curveBasis, CurveFactory } from 'd3-shape'
import type { EdgeType } from './config'

export type OrthoPathOptions = {
  cornerRadius?: number
  startClearance?: number
  endClearance?: number
}

export function getPointsCurvePath(points: Point[], factory: CurveFactory = curveBasis) {
  const pathString = d3Line().curve(factory)(points.map(o => [o.x, o.y]))
  return pathString
}

export function getPointsLinearPath(points: Point[]): PathCommand[] {
  if (points.length === 0) return []
  const [startPoint, ...restPoints] = points
  return [
    ['M', startPoint.x, startPoint.y],
    ...restPoints.map(point => {
      return ['L', point.x, point.y] as PathCommand
    }),
  ]
}

/**
 * Remove consecutive duplicate points and collinear intermediate waypoints.
 */
export function simplifyOrthoPoints(points: Point[], eps = 0.25): Point[] {
  if (points.length <= 1) return points.map(p => ({ x: p.x, y: p.y }))

  const deduped: Point[] = [{ x: points[0].x, y: points[0].y }]
  for (let i = 1; i < points.length; i++) {
    const prev = deduped[deduped.length - 1]
    if (Math.abs(points[i].x - prev.x) > eps || Math.abs(points[i].y - prev.y) > eps) {
      deduped.push({ x: points[i].x, y: points[i].y })
    }
  }
  if (deduped.length <= 2) return deduped

  const out: Point[] = [deduped[0]]
  for (let i = 1; i < deduped.length - 1; i++) {
    const prev = out[out.length - 1]
    const curr = deduped[i]
    const next = deduped[i + 1]
    const sameX = Math.abs(prev.x - curr.x) <= eps && Math.abs(curr.x - next.x) <= eps
    const sameY = Math.abs(prev.y - curr.y) <= eps && Math.abs(curr.y - next.y) <= eps
    if (!sameX && !sameY) {
      out.push(curr)
    } else if (out.length >= 2) {
      // If collapsing a 180-degree spike left `curr` skipped and `next` equals `prev`, dedupe on next step
      if (Math.abs(prev.x - next.x) <= eps && Math.abs(prev.y - next.y) <= eps) {
        continue
      }
    }
  }
  const lastPt = deduped[deduped.length - 1]
  const tail = out[out.length - 1]
  if (Math.abs(lastPt.x - tail.x) > eps || Math.abs(lastPt.y - tail.y) > eps) {
    out.push(lastPt)
  } else if (out.length === 1) {
    out.push(lastPt)
  }
  return out
}

/**
 * Build an orthogonal SVG PathCommand list with quadratic Bezier (`Q`) corner fillets.
 * Clamps fillet radius against `startClearance`, `endClearance`, and half of interior segment lengths
 * so adjacent fillets never overlap and fillets never bend inside endpoint markers.
 */
export function getPointsOrthoPath(points: Point[], opts?: OrthoPathOptions): PathCommand[] {
  const pts = simplifyOrthoPoints(points)
  if (pts.length === 0) return []
  if (pts.length === 1) return [['M', pts[0].x, pts[0].y]]

  const cornerRadius = opts?.cornerRadius ?? 6
  const startClearance = Math.max(0, opts?.startClearance ?? 0)
  const endClearance = Math.max(0, opts?.endClearance ?? 0)

  if (cornerRadius <= 0 || pts.length === 2) {
    return getPointsLinearPath(pts)
  }

  const n = pts.length
  const cmds: PathCommand[] = [['M', pts[0].x, pts[0].y]]

  for (let i = 1; i <= n - 2; i++) {
    const prev = pts[i - 1]
    const curr = pts[i]
    const next = pts[i + 1]

    const inDx = curr.x - prev.x
    const inDy = curr.y - prev.y
    const outDx = next.x - curr.x
    const outDy = next.y - curr.y

    const distIn = Math.hypot(inDx, inDy)
    const distOut = Math.hypot(outDx, outDy)

    if (distIn <= 1e-6 || distOut <= 1e-6) {
      cmds.push(['L', curr.x, curr.y])
      continue
    }

    // For terminal segments (i === 1 or i === n - 2), reserve full startClearance / endClearance
    // near the endpoint port, while interior segments share length 50/50 between their two bends.
    const maxInRadius = i === 1 ? Math.max(0, distIn - startClearance) : distIn / 2
    const maxOutRadius = i === n - 2 ? Math.max(0, distOut - endClearance) : distOut / 2
    const r = Math.max(0, Math.min(cornerRadius, maxInRadius, maxOutRadius))

    if (r <= 0.5) {
      cmds.push(['L', curr.x, curr.y])
      continue
    }

    const uxIn = inDx / distIn
    const uyIn = inDy / distIn
    const uxOut = outDx / distOut
    const uyOut = outDy / distOut

    const entryX = curr.x - uxIn * r
    const entryY = curr.y - uyIn * r
    const exitX = curr.x + uxOut * r
    const exitY = curr.y + uyOut * r

    cmds.push(['L', entryX, entryY])
    cmds.push(['Q', curr.x, curr.y, exitX, exitY])
  }

  const endPt = pts[n - 1]
  cmds.push(['L', endPt.x, endPt.y])
  return cmds
}

export function buildEdgePath(points: Point[], edgeType: EdgeType, opts?: OrthoPathOptions): string | PathCommand[] {
  if (edgeType === 'curved') {
    return getPointsCurvePath(points)
  }
  if (edgeType === 'ortho') {
    return getPointsOrthoPath(points, opts)
  }
  return getPointsLinearPath(points)
}

export function getMedianPoint(points: Point[]) {
  const len = points.length
  const index = Math.floor(len / 2)
  return { index, point: points[index] }
}
