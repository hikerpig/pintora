import { HarnessFinding } from './findings'
import { SvgBox, SvgMetricSnapshot, SvgOrthoEdgePath, SvgOrthoMetrics, SvgPoint } from './svg-metrics'

const MIN_TEXT_TO_EDGE = 4

const EDGE_CLEARANCE_RULES: Record<string, { id: string; message: string }> = {
  er: {
    id: 'entity-border-clearance',
    message: 'text is too close to the diagram edge for an ER case',
  },
  sequence: {
    id: 'edge-overflow',
    message: 'label is pushed too close to the viewBox edge',
  },
}

function pointNearBox(pt: SvgPoint, box: SvgBox, tol = 5): boolean {
  return pt.x >= box.left - tol && pt.x <= box.right + tol && pt.y >= box.top - tol && pt.y <= box.bottom + tol
}

function segmentPiercesBoxInterior(a: SvgPoint, b: SvgPoint, box: SvgBox, inset = 2): boolean {
  const left = box.left + inset
  const right = box.right - inset
  const top = box.top + inset
  const bottom = box.bottom - inset
  if (right <= left || bottom <= top) return false

  const minX = Math.min(a.x, b.x)
  const maxX = Math.max(a.x, b.x)
  const minY = Math.min(a.y, b.y)
  const maxY = Math.max(a.y, b.y)
  return maxX > left && minX < right && maxY > top && minY < bottom
}

function edgesShareBundledEndpoint(e1: SvgOrthoEdgePath, e2: SvgOrthoEdgePath, tol = 1.5): boolean {
  return (
    Math.hypot(e1.start.x - e2.start.x, e1.start.y - e2.start.y) <= tol ||
    Math.hypot(e1.end.x - e2.end.x, e1.end.y - e2.end.y) <= tol ||
    Math.hypot(e1.start.x - e2.end.x, e1.start.y - e2.end.y) <= tol ||
    Math.hypot(e1.end.x - e2.start.x, e1.end.y - e2.start.y) <= tol
  )
}

export function inspectSvgOrthoRules(ortho: SvgOrthoMetrics): HarnessFinding[] {
  const findings: HarnessFinding[] = []

  // 1. svg-ortho-non-orthogonal-segment (error)
  for (const edge of ortho.edgePaths) {
    if (edge.hasCubicOrArcCurve) {
      findings.push({
        id: 'svg-ortho-non-orthogonal-segment',
        severity: 'error',
        message: `edge #${edge.index} contains non-orthogonal cubic/arc curve command`,
        ownerHint: 'manhattan-router',
      })
      continue
    }
    for (const seg of edge.lineSegments) {
      const dx = Math.abs(seg.b.x - seg.a.x)
      const dy = Math.abs(seg.b.y - seg.a.y)
      if (Math.hypot(dx, dy) <= 0.5) continue
      if (dx > 0.5 && dy > 0.5) {
        findings.push({
          id: 'svg-ortho-non-orthogonal-segment',
          severity: 'error',
          message: `edge #${edge.index} segment (${seg.a.x.toFixed(1)},${seg.a.y.toFixed(1)})->(${seg.b.x.toFixed(
            1,
          )},${seg.b.y.toFixed(1)}) is diagonal (dx=${dx.toFixed(1)}, dy=${dy.toFixed(1)})`,
          ownerHint: 'manhattan-router',
        })
        break
      }
    }
  }

  // 2. svg-ortho-edge-pierces-node (error)
  for (const edge of ortho.edgePaths) {
    for (const box of ortho.nodeBoxes) {
      if (pointNearBox(edge.start, box) || pointNearBox(edge.end, box)) {
        continue
      }
      const pierces = edge.lineSegments.some(seg => segmentPiercesBoxInterior(seg.a, seg.b, box, 2))
      if (pierces) {
        findings.push({
          id: 'svg-ortho-edge-pierces-node',
          severity: 'error',
          message: `edge #${edge.index} pierces non-endpoint node box ${box.id} [${box.left.toFixed(
            1,
          )},${box.top.toFixed(1)}..${box.right.toFixed(1)},${box.bottom.toFixed(1)}]`,
          ownerHint: 'manhattan-router',
        })
        break
      }
    }
  }

  // 3. svg-ortho-collinear-overlap (warning)
  for (let i = 0; i < ortho.edgePaths.length; i++) {
    const e1 = ortho.edgePaths[i]
    for (let j = i + 1; j < ortho.edgePaths.length; j++) {
      const e2 = ortho.edgePaths[j]
      if (edgesShareBundledEndpoint(e1, e2)) continue

      let overlapped = false
      for (const s1 of e1.lineSegments) {
        if (overlapped) break
        const s1Horiz = Math.abs(s1.a.y - s1.b.y) <= 0.5 && Math.abs(s1.a.x - s1.b.x) > 1
        const s1Vert = Math.abs(s1.a.x - s1.b.x) <= 0.5 && Math.abs(s1.a.y - s1.b.y) > 1
        if (!s1Horiz && !s1Vert) continue

        for (const s2 of e2.lineSegments) {
          const s2Horiz = Math.abs(s2.a.y - s2.b.y) <= 0.5 && Math.abs(s2.a.x - s2.b.x) > 1
          const s2Vert = Math.abs(s2.a.x - s2.b.x) <= 0.5 && Math.abs(s2.a.y - s2.b.y) > 1

          if (s1Horiz && s2Horiz && Math.abs(s1.a.y - s2.a.y) <= 2) {
            const span =
              Math.min(Math.max(s1.a.x, s1.b.x), Math.max(s2.a.x, s2.b.x)) -
              Math.max(Math.min(s1.a.x, s1.b.x), Math.min(s2.a.x, s2.b.x))
            if (span > 10) {
              findings.push({
                id: 'svg-ortho-collinear-overlap',
                severity: 'warning',
                message: `edges #${e1.index} and #${e2.index} overlap horizontally near y=${s1.a.y.toFixed(
                  1,
                )} over ${span.toFixed(1)}px`,
                ownerHint: 'manhattan-router',
              })
              overlapped = true
              break
            }
          } else if (s1Vert && s2Vert && Math.abs(s1.a.x - s2.a.x) <= 2) {
            const span =
              Math.min(Math.max(s1.a.y, s1.b.y), Math.max(s2.a.y, s2.b.y)) -
              Math.max(Math.min(s1.a.y, s1.b.y), Math.min(s2.a.y, s2.b.y))
            if (span > 10) {
              findings.push({
                id: 'svg-ortho-collinear-overlap',
                severity: 'warning',
                message: `edges #${e1.index} and #${e2.index} overlap vertically near x=${s1.a.x.toFixed(
                  1,
                )} over ${span.toFixed(1)}px`,
                ownerHint: 'manhattan-router',
              })
              overlapped = true
              break
            }
          }
        }
      }
    }
  }

  return findings
}

export function runHarnessRules(
  diagramType: string | null | undefined,
  metrics: SvgMetricSnapshot,
  opts?: { ortho?: boolean },
): HarnessFinding[] {
  const findings: HarnessFinding[] = []
  const rule = diagramType ? EDGE_CLEARANCE_RULES[diagramType] : undefined
  const isOrtho = Boolean(opts?.ortho || metrics.ortho)
  const clearanceVal = isOrtho ? metrics.worldMinTextToEdge ?? metrics.minTextToEdge : metrics.minTextToEdge

  if (rule && clearanceVal !== null && clearanceVal < MIN_TEXT_TO_EDGE) {
    findings.push({ id: rule.id, severity: 'warning', message: rule.message })
  }

  if (metrics.ortho) {
    findings.push(...inspectSvgOrthoRules(metrics.ortho))
  }

  return findings
}
