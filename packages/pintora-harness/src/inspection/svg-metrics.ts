export type SvgPoint = { x: number; y: number }

export type SvgBox = {
  id: string
  left: number
  top: number
  right: number
  bottom: number
}

export type SvgLineSegment = {
  a: SvgPoint
  b: SvgPoint
}

export type SvgOrthoEdgePath = {
  index: number
  start: SvgPoint
  end: SvgPoint
  lineSegments: SvgLineSegment[]
  hasCubicOrArcCurve: boolean
}

export type SvgOrthoMetrics = {
  nodeBoxes: SvgBox[]
  edgePaths: SvgOrthoEdgePath[]
}

export type SvgMetricSnapshot = {
  viewBox: { x: number; y: number; width: number; height: number } | null
  rootChildCount: number
  textNodes: Array<{ text: string; x: number; y: number }>
  elementCounts: Record<string, number>
  minTextToEdge: number | null
  worldMinTextToEdge?: number | null
  ortho?: SvgOrthoMetrics
}

type Mat2D = [number, number, number, number, number, number]

const IDENTITY_MAT: Mat2D = [1, 0, 0, 1, 0, 0]

function multiplyMat(m1: Mat2D, m2: Mat2D): Mat2D {
  return [
    m1[0] * m2[0] + m1[2] * m2[1],
    m1[1] * m2[0] + m1[3] * m2[1],
    m1[0] * m2[2] + m1[2] * m2[3],
    m1[1] * m2[2] + m1[3] * m2[3],
    m1[0] * m2[4] + m1[2] * m2[5] + m1[4],
    m1[1] * m2[4] + m1[3] * m2[5] + m1[5],
  ]
}

function applyMat(m: Mat2D, p: SvgPoint): SvgPoint {
  return {
    x: m[0] * p.x + m[2] * p.y + m[4],
    y: m[1] * p.x + m[3] * p.y + m[5],
  }
}

function parseTransformAttr(raw: string | null): Mat2D {
  if (!raw) return IDENTITY_MAT
  let current: Mat2D = IDENTITY_MAT
  const fnRe = /(matrix|translate|scale)\s*\(([^)]+)\)/gi
  let match: RegExpExecArray | null
  while ((match = fnRe.exec(raw)) !== null) {
    const kind = match[1].toLowerCase()
    const nums = match[2]
      .trim()
      .split(/[\s,]+/)
      .map(s => Number.parseFloat(s))
      .filter(n => Number.isFinite(n))
    if (kind === 'matrix' && nums.length === 6) {
      current = multiplyMat(current, [nums[0], nums[1], nums[2], nums[3], nums[4], nums[5]])
    } else if (kind === 'translate' && nums.length >= 1) {
      current = multiplyMat(current, [1, 0, 0, 1, nums[0], nums[1] ?? 0])
    } else if (kind === 'scale' && nums.length >= 1) {
      const sx = nums[0]
      const sy = nums[1] ?? sx
      current = multiplyMat(current, [sx, 0, 0, sy, 0, 0])
    }
  }
  return current
}

function getWorldTransform(el: Element, root: Element): Mat2D {
  const chain: Mat2D[] = []
  let curr: Element | null = el
  while (curr && curr !== root) {
    const t = curr.getAttribute('transform')
    if (t) chain.push(parseTransformAttr(t))
    curr = curr.parentElement
  }
  let m: Mat2D = IDENTITY_MAT
  for (let i = chain.length - 1; i >= 0; i--) {
    m = multiplyMat(m, chain[i])
  }
  return m
}

function readNumericAttr(node: Element, name: string) {
  const raw = node.getAttribute(name)
  if (raw == null) return null
  const value = Number.parseFloat(raw)
  return Number.isFinite(value) ? value : null
}

function countElements(root: Element, tagNames: string[]) {
  return Object.fromEntries(tagNames.map(tagName => [tagName, root.querySelectorAll(tagName).length]))
}

function parseViewBox(root: Element) {
  const raw = root.getAttribute('viewBox')
  if (raw) {
    const parts = raw
      .trim()
      .split(/[\s,]+/)
      .map(part => Number.parseFloat(part))
    if (parts.length === 4 && parts.every(part => Number.isFinite(part))) {
      const [x, y, width, height] = parts
      return { x, y, width, height }
    }
  }

  const width = readNumericAttr(root, 'width')
  const height = readNumericAttr(root, 'height')
  if (width == null || height == null) return null
  return { x: 0, y: 0, width, height }
}

type ParsedSvgPath = {
  closed: boolean
  points: SvgPoint[]
  lineSegments: SvgLineSegment[]
  hasCubicOrArcCurve: boolean
}

export function parseSvgPathData(d: string, mat: Mat2D = IDENTITY_MAT): ParsedSvgPath {
  const tokenRe = /[MmLlHhVvQqCcAaZz]|[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g
  const tokens = d.match(tokenRe) ?? []

  let closed = false
  let hasCubicOrArcCurve = false
  const points: SvgPoint[] = []
  const lineSegments: SvgLineSegment[] = []

  let cx = 0
  let cy = 0
  let startX = 0
  let startY = 0
  let idx = 0
  let cmd = ''

  const isCmd = (t: string) => /^[A-Za-z]$/.test(t)
  const nextNum = () => Number.parseFloat(tokens[idx++])

  while (idx < tokens.length) {
    if (isCmd(tokens[idx])) {
      cmd = tokens[idx++]
    } else if (!cmd) {
      break
    }

    switch (cmd) {
      case 'M':
      case 'm': {
        const rx = nextNum()
        const ry = nextNum()
        cx = cmd === 'm' ? cx + rx : rx
        cy = cmd === 'm' ? cy + ry : ry
        startX = cx
        startY = cy
        points.push(applyMat(mat, { x: cx, y: cy }))
        // Subsequent coordinate pairs after M/m are implicit L/l
        cmd = cmd === 'M' ? 'L' : 'l'
        break
      }
      case 'L':
      case 'l': {
        const rx = nextNum()
        const ry = nextNum()
        const nx = cmd === 'l' ? cx + rx : rx
        const ny = cmd === 'l' ? cy + ry : ry
        const p1 = applyMat(mat, { x: cx, y: cy })
        const p2 = applyMat(mat, { x: nx, y: ny })
        lineSegments.push({ a: p1, b: p2 })
        points.push(p2)
        cx = nx
        cy = ny
        break
      }
      case 'H':
      case 'h': {
        const rx = nextNum()
        const nx = cmd === 'h' ? cx + rx : rx
        const p1 = applyMat(mat, { x: cx, y: cy })
        const p2 = applyMat(mat, { x: nx, y: cy })
        lineSegments.push({ a: p1, b: p2 })
        points.push(p2)
        cx = nx
        break
      }
      case 'V':
      case 'v': {
        const ry = nextNum()
        const ny = cmd === 'v' ? cy + ry : ry
        const p1 = applyMat(mat, { x: cx, y: cy })
        const p2 = applyMat(mat, { x: cx, y: ny })
        lineSegments.push({ a: p1, b: p2 })
        points.push(p2)
        cy = ny
        break
      }
      case 'Q':
      case 'q': {
        const rcx = nextNum()
        const rcy = nextNum()
        const rx = nextNum()
        const ry = nextNum()
        const ctrlX = cmd === 'q' ? cx + rcx : rcx
        const ctrlY = cmd === 'q' ? cy + rcy : rcy
        const nx = cmd === 'q' ? cx + rx : rx
        const ny = cmd === 'q' ? cy + ry : ry
        points.push(applyMat(mat, { x: ctrlX, y: ctrlY }), applyMat(mat, { x: nx, y: ny }))
        cx = nx
        cy = ny
        break
      }
      case 'C':
      case 'c': {
        hasCubicOrArcCurve = true
        nextNum()
        nextNum()
        nextNum()
        nextNum()
        const rx = nextNum()
        const ry = nextNum()
        cx = cmd === 'c' ? cx + rx : rx
        cy = cmd === 'c' ? cy + ry : ry
        points.push(applyMat(mat, { x: cx, y: cy }))
        break
      }
      case 'A':
      case 'a': {
        hasCubicOrArcCurve = true
        nextNum()
        nextNum()
        nextNum()
        nextNum()
        nextNum()
        const rx = nextNum()
        const ry = nextNum()
        cx = cmd === 'a' ? cx + rx : rx
        cy = cmd === 'a' ? cy + ry : ry
        points.push(applyMat(mat, { x: cx, y: cy }))
        break
      }
      case 'Z':
      case 'z': {
        closed = true
        if (Math.hypot(cx - startX, cy - startY) > 0.5) {
          lineSegments.push({
            a: applyMat(mat, { x: cx, y: cy }),
            b: applyMat(mat, { x: startX, y: startY }),
          })
        }
        cx = startX
        cy = startY
        cmd = ''
        break
      }
      default: {
        idx++
        break
      }
    }
  }

  return { closed, points, lineSegments, hasCubicOrArcCurve }
}

function hasAncestorClass(el: Element, root: Element, names: string[]): boolean {
  let curr: Element | null = el
  while (curr && curr !== root) {
    const cls = curr.getAttribute('class') || ''
    if (cls) {
      const tokens = cls.split(/\s+/)
      if (names.some(n => tokens.includes(n))) return true
    }
    curr = curr.parentElement
  }
  return false
}

function pointsToBox(id: string, pts: SvgPoint[]): SvgBox | null {
  if (pts.length === 0) return null
  let left = Infinity
  let top = Infinity
  let right = -Infinity
  let bottom = -Infinity
  for (const p of pts) {
    if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) continue
    left = Math.min(left, p.x)
    top = Math.min(top, p.y)
    right = Math.max(right, p.x)
    bottom = Math.max(bottom, p.y)
  }
  if (!Number.isFinite(left) || right - left < 4 || bottom - top < 4) return null
  return { id, left, top, right, bottom }
}

function isFullViewportBackdrop(box: SvgBox, viewBox: { x: number; y: number; width: number; height: number } | null) {
  if (!viewBox) return false
  return (
    Math.abs(box.left - viewBox.x) <= 2 &&
    Math.abs(box.top - viewBox.y) <= 2 &&
    Math.abs(box.right - box.left - viewBox.width) <= 2 &&
    Math.abs(box.bottom - box.top - viewBox.height) <= 2
  )
}

const EXCLUDED_CONTAINER_CLASSES = [
  'label-bg',
  'er-marker',
  'class__namespace',
  'class__namespace-rect',
  'class__section-bg',
  'component__group-rect',
  'dot__frame-bg',
]

const NON_EDGE_ANCESTOR_CLASSES = [
  'er-marker',
  'label-bg',
  'er__entity',
  'class__entity',
  'class__note',
  'class__namespace',
  'component__component',
  'component__interface',
]

function buildOrthoMetrics(
  root: Element,
  viewBox: { x: number; y: number; width: number; height: number } | null,
): SvgOrthoMetrics {
  const candidateBoxes: SvgBox[] = []
  const edgePaths: SvgOrthoEdgePath[] = []
  let boxSeq = 0
  let edgeSeq = 0

  // 1. Collect explicit <rect>, <ellipse>, <circle> obstacles
  for (const rectEl of Array.from(root.querySelectorAll('rect'))) {
    if (hasAncestorClass(rectEl, root, EXCLUDED_CONTAINER_CLASSES)) continue
    const x = readNumericAttr(rectEl, 'x') ?? 0
    const y = readNumericAttr(rectEl, 'y') ?? 0
    const w = readNumericAttr(rectEl, 'width')
    const h = readNumericAttr(rectEl, 'height')
    if (!w || !h || w < 4 || h < 4) continue
    const mat = getWorldTransform(rectEl, root)
    const p1 = applyMat(mat, { x, y })
    const p2 = applyMat(mat, { x: x + w, y: y + h })
    const box = pointsToBox(`rect-${++boxSeq}`, [p1, p2])
    if (box && !isFullViewportBackdrop(box, viewBox)) {
      candidateBoxes.push(box)
    }
  }

  for (const ellEl of Array.from(root.querySelectorAll('ellipse'))) {
    if (hasAncestorClass(ellEl, root, EXCLUDED_CONTAINER_CLASSES)) continue
    const cx = readNumericAttr(ellEl, 'cx') ?? 0
    const cy = readNumericAttr(ellEl, 'cy') ?? 0
    const rx = readNumericAttr(ellEl, 'rx')
    const ry = readNumericAttr(ellEl, 'ry')
    if (!rx || !ry) continue
    const mat = getWorldTransform(ellEl, root)
    const box = pointsToBox(`ellipse-${++boxSeq}`, [
      applyMat(mat, { x: cx - rx, y: cy - ry }),
      applyMat(mat, { x: cx + rx, y: cy + ry }),
    ])
    if (box) candidateBoxes.push(box)
  }

  for (const cirEl of Array.from(root.querySelectorAll('circle'))) {
    if (hasAncestorClass(cirEl, root, EXCLUDED_CONTAINER_CLASSES)) continue
    const cx = readNumericAttr(cirEl, 'cx') ?? 0
    const cy = readNumericAttr(cirEl, 'cy') ?? 0
    const r = readNumericAttr(cirEl, 'r')
    if (!r || r < 4) continue
    const mat = getWorldTransform(cirEl, root)
    const box = pointsToBox(`circle-${++boxSeq}`, [
      applyMat(mat, { x: cx - r, y: cy - r }),
      applyMat(mat, { x: cx + r, y: cy + r }),
    ])
    if (box) candidateBoxes.push(box)
  }

  // 2. Inspect <path> elements: classify closed node shapes vs open orthogonal edge connectors
  const capturedClassEntities = new Set<Element>()

  for (const pathEl of Array.from(root.querySelectorAll('path'))) {
    const d = pathEl.getAttribute('d')
    if (!d) continue
    const ownClass = pathEl.getAttribute('class') || ''
    const ownTokens = ownClass.split(/\s+/).filter(Boolean)
    const hasOwnTransform = Boolean(pathEl.getAttribute('transform'))
    const mat = getWorldTransform(pathEl, root)
    const parsed = parseSvgPathData(d, mat)

    const isExplicitEdge =
      ownTokens.includes('class__rel-line') || ownTokens.includes('component__rel-line') || ownTokens.includes('edge')

    if (parsed.closed) {
      if (hasOwnTransform) continue
      if (hasAncestorClass(pathEl, root, EXCLUDED_CONTAINER_CLASSES)) continue

      // Inside er__entity, only the outer er__entity-box is the node obstacle (skip inner table cell rects)
      if (hasAncestorClass(pathEl, root, ['er__entity']) && !ownTokens.includes('er__entity-box')) {
        continue
      }
      // Inside class__entity, only the first outer rect path is the entity box
      const classEntityParent = pathEl.parentElement
      if (classEntityParent && (classEntityParent.getAttribute('class') || '').split(/\s+/).includes('class__entity')) {
        if (capturedClassEntities.has(classEntityParent)) continue
        capturedClassEntities.add(classEntityParent)
      }

      const box = pointsToBox(`path-box-${++boxSeq}`, parsed.points)
      if (box && !isFullViewportBackdrop(box, viewBox)) {
        candidateBoxes.push(box)
      }
      continue
    }

    // Open path: check if it is an edge connector
    const fillAttr = (pathEl.getAttribute('fill') || '').trim().toLowerCase()
    const isUnfilled = !fillAttr || fillAttr === 'none' || fillAttr === 'transparent'
    if (!isExplicitEdge) {
      if (!isUnfilled) continue
      if (hasOwnTransform) continue
      if (hasAncestorClass(pathEl, root, NON_EDGE_ANCESTOR_CLASSES)) continue
    }

    if (parsed.points.length >= 2 && (parsed.lineSegments.length >= 1 || parsed.hasCubicOrArcCurve)) {
      edgePaths.push({
        index: edgeSeq++,
        start: parsed.points[0],
        end: parsed.points[parsed.points.length - 1],
        lineSegments: parsed.lineSegments,
        hasCubicOrArcCurve: parsed.hasCubicOrArcCurve,
      })
    }
  }

  // Filter out compound subgraph/package container boxes that strictly enclose smaller concrete node boxes
  const nodeBoxes = candidateBoxes.filter((outer, i) => {
    const enclosesChild = candidateBoxes.some(
      (inner, j) =>
        i !== j &&
        inner.left >= outer.left + 1 &&
        inner.right <= outer.right - 1 &&
        inner.top >= outer.top + 1 &&
        inner.bottom <= outer.bottom - 1,
    )
    return !enclosesChild
  })

  return {
    nodeBoxes,
    edgePaths,
  }
}

export function buildSvgMetrics(root: Element, opts?: { ortho?: boolean }): SvgMetricSnapshot {
  const viewBox = parseViewBox(root)
  const rootChildCount = root.childElementCount
  const rawTextElements = Array.from(root.querySelectorAll('text'))

  const textNodes = rawTextElements
    .map(node => {
      const x = readNumericAttr(node, 'x')
      const y = readNumericAttr(node, 'y')
      if (x == null || y == null) return null
      return {
        text: node.textContent?.trim() || '',
        x,
        y,
      }
    })
    .filter((item): item is { text: string; x: number; y: number } => Boolean(item))

  const worldTextPoints = rawTextElements
    .map(node => {
      const x = readNumericAttr(node, 'x')
      const y = readNumericAttr(node, 'y')
      if (x == null || y == null) return null
      const text = node.textContent?.trim() || ''
      if (!text) return null
      const mat = getWorldTransform(node, root)
      return applyMat(mat, { x, y })
    })
    .filter((item): item is SvgPoint => Boolean(item))

  const minTextToEdge =
    viewBox && textNodes.length > 0
      ? Math.min(
          ...textNodes.flatMap(node => [
            node.x - viewBox.x,
            node.y - viewBox.y,
            viewBox.x + viewBox.width - node.x,
            viewBox.y + viewBox.height - node.y,
          ]),
        )
      : null

  const worldMinTextToEdge =
    viewBox && worldTextPoints.length > 0
      ? Math.min(
          ...worldTextPoints.flatMap(pt => [
            pt.x - viewBox.x,
            pt.y - viewBox.y,
            viewBox.x + viewBox.width - pt.x,
            viewBox.y + viewBox.height - pt.y,
          ]),
        )
      : null

  return {
    viewBox,
    rootChildCount,
    textNodes,
    elementCounts: countElements(root, ['text', 'rect', 'line', 'path', 'polygon']),
    minTextToEdge,
    worldMinTextToEdge,
    ortho: opts?.ortho ? buildOrthoMetrics(root, viewBox) : undefined,
  }
}
