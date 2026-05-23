import type { TextDiagramOp, TextDiagramPlan } from '@pintora/core'
import { DagreWrapper } from '../../util/dagre-wrapper'
import { createLayoutGraph, type LayoutGraph, type LayoutNode } from '../../util/graph'
import {
  alignedTextLeft,
  drawRoute,
  lineOp,
  manhattanize,
  midpoint,
  rectOp,
  roundPoint,
  snapRouteEndpoints,
  textOp,
  widthOf,
} from '../../util/text-diagram'
import { defaultConfig, type ClassConf } from '../config'
import { type ClassIR, type ClassRelation, type TClass } from '../db'
import {
  endpointLabelPoint,
  endEndpointSide,
  relationArrowHeads,
  relationEndpointMarker,
  relationEndpoints,
  relationStroke,
  startEndpointSide,
} from './relation-layout'
import type { ClassAsciiBoxRow, ClassAsciiLayout, ClassAsciiNodeBox, ClassAsciiPoint } from './types'

export type ClassTextPlanOptions = {
  conf?: ClassConf
}

const TITLE_ROWS = 2
const CLASS_MIN_WIDTH = 10
const CLASS_PADDING_X = 2
const ASCII_NODESEP = 2
const ASCII_RANKSEP = 2
const ASCII_EDGESEP = 2
const ASCII_VERTICAL_GAP = 2

type ClassAsciiEdgeSegment = 'start' | 'end'

type ClassAsciiDagreEdgeData = {
  relationIndex: number
  segment: ClassAsciiEdgeSegment
  relation: ClassRelation
  width?: number
  height?: number
  points?: ClassAsciiPoint[]
  labelPoint?: ClassAsciiPoint
}

type ClassAsciiLayoutDraft = Omit<ClassAsciiLayout, 'width' | 'height'>

function normalizeLayoutDirection(layoutDirection?: string) {
  return layoutDirection === 'LR' || layoutDirection === 'RL' || layoutDirection === 'BT' ? layoutDirection : 'TB'
}

function classDisplayName(classObj: TClass) {
  return classObj.label || classObj.fullName
}

function buildClassRows(classObj: TClass): ClassAsciiBoxRow[] {
  const rows: ClassAsciiBoxRow[] = []
  if (classObj.annotation) rows.push({ kind: 'text', text: `<<${classObj.annotation}>>`, align: 'center' })
  rows.push({ kind: 'text', text: classDisplayName(classObj), align: 'center' })

  const fields = classObj.members.filter(member => !member.isMethod)
  const methods = classObj.members.filter(member => member.isMethod)

  if (fields.length || methods.length) {
    rows.push({ kind: 'separator' })
    fields.forEach(member => rows.push({ kind: 'text', text: member.raw, align: 'left' }))
  }

  if (methods.length && fields.length) {
    rows.push({ kind: 'separator' })
  }
  if (methods.length) {
    methods.forEach(member => rows.push({ kind: 'text', text: member.raw, align: 'left' }))
  }

  return rows
}

function buildClassBox(classObj: TClass): ClassAsciiNodeBox {
  const rows = buildClassRows(classObj)
  const textRows = rows.filter((row): row is Extract<ClassAsciiBoxRow, { kind: 'text' }> => row.kind === 'text')
  const contentWidth = Math.max(CLASS_MIN_WIDTH - CLASS_PADDING_X * 2, ...textRows.map(row => widthOf(row.text)))
  const width = contentWidth + CLASS_PADDING_X * 2
  const height = rows.length + 2
  return {
    id: classObj.fullName,
    classObj,
    rows,
    width,
    height,
    left: 0,
    top: 0,
    right: width - 1,
    bottom: height - 1,
    centerX: Math.floor(width / 2),
    centerY: Math.floor(height / 2),
  }
}

function relationDummyId(index: number) {
  return `class-rel-dummy-${index}`
}

function setClassNodes(g: LayoutGraph, boxes: ClassAsciiNodeBox[]) {
  boxes.forEach(box => {
    g.setNode(box.id, {
      id: box.id,
      width: box.width,
      height: box.height,
    })
  })
}

function setRelationEdges(g: LayoutGraph, relations: ClassRelation[]) {
  relations.forEach((relation, index) => {
    const endpoints = relationEndpoints(relation)
    const dummyId = relationDummyId(index)
    const edgeLabelWidth = Math.max(widthOf(endpoints.startLabel || ''), widthOf(endpoints.endLabel || ''), 1)

    g.setNode(dummyId, {
      id: dummyId,
      width: Math.max(1, widthOf(relation.label || '')),
      height: 1,
      isDummy: true,
    })

    g.setEdge(
      endpoints.sourceId,
      dummyId,
      {
        relationIndex: index,
        segment: 'start',
        relation,
        width: edgeLabelWidth,
        height: 1,
      } satisfies ClassAsciiDagreEdgeData,
      `class-rel-${index}-start`,
    )

    g.setEdge(
      dummyId,
      endpoints.targetId,
      {
        relationIndex: index,
        segment: 'end',
        relation,
        width: edgeLabelWidth,
        height: 1,
      } satisfies ClassAsciiDagreEdgeData,
      `class-rel-${index}-end`,
    )
  })
}

function placeClassBox(box: ClassAsciiNodeBox, node: LayoutNode | undefined): ClassAsciiNodeBox {
  if (!node) return box
  const width = Math.max(1, Math.round(node.width || box.width))
  const height = Math.max(1, Math.round(node.height || box.height))
  const left = Math.round(node.x - width / 2)
  const top = Math.round(node.y - height / 2)
  return {
    ...box,
    width,
    height,
    left,
    top,
    right: left + width - 1,
    bottom: top + height - 1,
    centerX: left + Math.floor(width / 2),
    centerY: top + Math.floor(height / 2),
  }
}

function edgePoints(edge?: ClassAsciiDagreEdgeData) {
  return (edge?.points || []).map(point => roundPoint(point))
}

function collectRelationSegments(g: LayoutGraph) {
  const segments = new Map<number, Partial<Record<ClassAsciiEdgeSegment, ClassAsciiDagreEdgeData>>>()
  g.edges().forEach(edgeObj => {
    const edge = g.edge(edgeObj) as ClassAsciiDagreEdgeData | undefined
    if (!edge || typeof edge.relationIndex !== 'number') return
    const entry = segments.get(edge.relationIndex) || {}
    entry[edge.segment] = edge
    segments.set(edge.relationIndex, entry)
  })
  return segments
}

function directRoute(source?: ClassAsciiNodeBox, target?: ClassAsciiNodeBox): ClassAsciiPoint[] {
  if (!source || !target)
    return [
      { x: 0, y: 0 },
      { x: 1, y: 0 },
    ]
  return [
    { x: source.centerX, y: source.centerY },
    { x: target.centerX, y: target.centerY },
  ]
}

function simplifyRoute(route: ClassAsciiPoint[]): ClassAsciiPoint[] {
  const deduped = route.filter((point, index) => {
    const previous = route[index - 1]
    return !previous || previous.x !== point.x || previous.y !== point.y
  })

  if (deduped.length <= 2) return deduped

  const simplified: ClassAsciiPoint[] = [deduped[0]]
  for (let i = 1; i < deduped.length - 1; i++) {
    const previous = simplified[simplified.length - 1]
    const current = deduped[i]
    const next = deduped[i + 1]
    const collinear =
      (previous.x === current.x && current.x === next.x) || (previous.y === current.y && current.y === next.y)
    if (!collinear) simplified.push(current)
  }
  simplified.push(deduped[deduped.length - 1])

  return simplified
}

function targetApproachPoint(target: ClassAsciiNodeBox, end: ClassAsciiPoint): ClassAsciiPoint | undefined {
  if (end.y === target.top - 1) return { x: end.x, y: end.y - 1 }
  if (end.y === target.bottom + 1) return { x: end.x, y: end.y + 1 }
  if (end.x === target.left - 1) return { x: end.x - 1, y: end.y }
  if (end.x === target.right + 1) return { x: end.x + 1, y: end.y }
}

function preserveTargetApproach(route: ClassAsciiPoint[], target?: ClassAsciiNodeBox): ClassAsciiPoint[] {
  if (!target || route.length < 2) return route

  const end = route[route.length - 1]
  const previous = route[route.length - 2]
  const approach = targetApproachPoint(target, end)
  if (!approach) return route

  const alreadyApproachesTargetSide =
    (approach.x === end.x && previous.x === end.x) || (approach.y === end.y && previous.y === end.y)
  if (alreadyApproachesTargetSide) return route

  const prefix = route.slice(0, -1)
  const lastPrefixPoint = prefix[prefix.length - 1]
  const reroutedTail: ClassAsciiPoint[] = []
  if (lastPrefixPoint.x !== approach.x && lastPrefixPoint.y !== approach.y) {
    reroutedTail.push({ x: lastPrefixPoint.x, y: approach.y })
  }
  reroutedTail.push(approach, end)

  return simplifyRoute([...prefix, ...reroutedTail])
}

function buildRelationshipEdges(g: LayoutGraph, relations: ClassRelation[], boxesById: Map<string, ClassAsciiNodeBox>) {
  const segments = collectRelationSegments(g)
  return relations.map((relation, index) => {
    const endpoints = relationEndpoints(relation)
    const source = boxesById.get(endpoints.sourceId)
    const target = boxesById.get(endpoints.targetId)
    const segmentPair = segments.get(index) || {}
    const rawPoints = [...edgePoints(segmentPair.start), ...edgePoints(segmentPair.end)]
    const baseRoute = rawPoints.length >= 2 ? rawPoints : directRoute(source, target)
    const route = preserveTargetApproach(simplifyRoute(snapRouteEndpoints(manhattanize(baseRoute), source, target)), target)
    const dummyNode = g.node(relationDummyId(index)) as LayoutNode | undefined
    const labelPoint = dummyNode ? roundPoint({ x: dummyNode.x, y: dummyNode.y }) : midpoint(route)

    return {
      sourceId: endpoints.sourceId,
      targetId: endpoints.targetId,
      relation: relation.relation,
      dashed: relation.dashed,
      label: relation.label,
      startLabel: endpoints.startLabel,
      endLabel: endpoints.endLabel,
      route,
      labelPoint,
    }
  })
}

function markNodeRows(rows: Set<number>, node: ClassAsciiNodeBox) {
  for (let y = node.top; y <= node.bottom; y++) rows.add(y)
}

function buildYMapper(nodes: ClassAsciiNodeBox[], relationships: ClassAsciiLayout['relationships']) {
  const importantRows = new Set<number>()
  nodes.forEach(node => markNodeRows(importantRows, node))
  relationships.forEach(edge => {
    importantRows.add(edge.labelPoint.y)
    edge.route.forEach(point => importantRows.add(point.y))
  })

  const sortedRows = Array.from(importantRows).sort((a, b) => a - b)
  const rowMap = new Map<number, number>()
  let cursor = sortedRows[0] || 0

  sortedRows.forEach((row, index) => {
    if (index === 0) {
      rowMap.set(row, cursor)
      return
    }

    const previous = sortedRows[index - 1]
    const gap = row - previous
    cursor += gap > 1 ? Math.min(gap, ASCII_VERTICAL_GAP) : gap
    rowMap.set(row, cursor)
  })

  return function mapY(y: number) {
    const mapped = rowMap.get(y)
    if (mapped !== undefined) return mapped

    let previous = sortedRows[0] || 0
    for (const row of sortedRows) {
      if (row > y) break
      previous = row
    }
    return (rowMap.get(previous) || 0) + Math.min(Math.max(0, y - previous), ASCII_VERTICAL_GAP)
  }
}

function compactVerticalGaps(layout: ClassAsciiLayoutDraft): ClassAsciiLayoutDraft {
  const mapY = buildYMapper(layout.nodes, layout.relationships)
  const nodes = layout.nodes.map(node => {
    const top = mapY(node.top)
    const bottom = mapY(node.bottom)
    return {
      ...node,
      top,
      bottom,
      height: bottom - top + 1,
      centerY: mapY(node.centerY),
    }
  })
  const relationships = layout.relationships.map(edge => ({
    ...edge,
    route: edge.route.map(point => ({ ...point, y: mapY(point.y) })),
    labelPoint: { ...edge.labelPoint, y: mapY(edge.labelPoint.y) },
  }))

  return { ...layout, nodes, relationships }
}

function textBounds(
  points: ClassAsciiPoint[],
  x: number,
  y: number,
  text: string,
  align?: 'left' | 'center' | 'right',
) {
  const left = alignedTextLeft(x, text, align)
  points.push({ x: left, y }, { x: left + widthOf(text), y })
}

function collectRelationshipTextBounds(points: ClassAsciiPoint[], edge: ClassAsciiLayout['relationships'][number]) {
  if (edge.label) textBounds(points, edge.labelPoint.x, edge.labelPoint.y, edge.label, 'center')
  if (edge.route.length < 2) return

  const start = edge.route[0]
  const end = edge.route[edge.route.length - 1]
  const marker = relationEndpointMarker(edge)

  if (edge.startLabel) {
    const side = startEndpointSide(start, edge.route[1])
    const point = endpointLabelPoint(start, edge.startLabel, side)
    textBounds(points, point.x, point.y, edge.startLabel)
  }

  if (edge.endLabel) {
    const side = endEndpointSide(end, edge.route[edge.route.length - 2])
    const point = endpointLabelPoint(end, edge.endLabel, side, Boolean(marker))
    textBounds(points, point.x, point.y, edge.endLabel)
  }
}

function collectBounds(layout: ClassAsciiLayoutDraft) {
  const points: ClassAsciiPoint[] = []
  layout.nodes.forEach(node => {
    points.push({ x: node.left, y: node.top }, { x: node.right, y: node.bottom })
  })
  layout.relationships.forEach(edge => {
    points.push(...edge.route, edge.labelPoint)
    collectRelationshipTextBounds(points, edge)
  })
  if (layout.title) textBounds(points, 0, 0, layout.title)

  return {
    minX: Math.min(0, ...points.map(point => point.x)),
    minY: Math.min(0, ...points.map(point => point.y)),
    maxX: Math.max(0, ...points.map(point => point.x)),
    maxY: Math.max(0, ...points.map(point => point.y)),
  }
}

function shiftPoint(point: ClassAsciiPoint, dx: number, dy: number): ClassAsciiPoint {
  return { x: point.x + dx, y: point.y + dy }
}

function shiftNode(node: ClassAsciiNodeBox, dx: number, dy: number): ClassAsciiNodeBox {
  return {
    ...node,
    left: node.left + dx,
    top: node.top + dy,
    right: node.right + dx,
    bottom: node.bottom + dy,
    centerX: node.centerX + dx,
    centerY: node.centerY + dy,
  }
}

function normalizeLayout(layout: ClassAsciiLayoutDraft): ClassAsciiLayout {
  const titleOffset = layout.title ? TITLE_ROWS : 0
  const bounds = collectBounds(layout)
  const dx = -bounds.minX
  const dy = -bounds.minY + titleOffset
  const nodes = layout.nodes.map(node => shiftNode(node, dx, dy))
  const relationships = layout.relationships.map(edge => ({
    ...edge,
    route: edge.route.map(point => shiftPoint(point, dx, dy)),
    labelPoint: shiftPoint(edge.labelPoint, dx, dy),
  }))
  const shifted = { ...layout, nodes, relationships }
  const shiftedBounds = collectBounds(shifted)

  return {
    ...shifted,
    width: Math.max(1, shiftedBounds.maxX + 1, widthOf(layout.title || '')),
    height: Math.max(1, shiftedBounds.maxY + 1),
  }
}

function buildClassAsciiLayout(ir: ClassIR, options: ClassTextPlanOptions = {}): ClassAsciiLayout {
  const conf = options.conf || defaultConfig
  const boxes = Object.values(ir.classes).map(buildClassBox)
  const g = createLayoutGraph({
    multigraph: true,
    directed: true,
    compound: false,
  })
    .setGraph({
      rankdir: normalizeLayoutDirection(conf.layoutDirection),
      nodesep: ASCII_NODESEP,
      ranksep: ASCII_RANKSEP,
      edgesep: ASCII_EDGESEP,
      splines: 'ortho',
      avoid_label_on_border: true,
    })
    .setDefaultEdgeLabel(() => ({}))

  setClassNodes(g, boxes)
  setRelationEdges(g, ir.relations)

  new DagreWrapper(g).doLayout()

  const nodes = boxes
    .map(box => placeClassBox(box, g.node(box.id) as LayoutNode | undefined))
    .sort((a, b) => a.top - b.top || a.left - b.left)
  const boxesById = new Map(nodes.map(node => [node.id, node]))
  const relationships = buildRelationshipEdges(g, ir.relations, boxesById)

  return normalizeLayout(
    compactVerticalGaps({
      title: ir.title,
      nodes,
      relationships,
    }),
  )
}

function pushClass(ops: TextDiagramOp[], node: ClassAsciiNodeBox) {
  ops.push(rectOp(node.left, node.top, node.width, node.height))
  node.rows.forEach((row, index) => {
    const y = node.top + 1 + index
    if (row.kind === 'separator') {
      ops.push(lineOp({ x: node.left, y }, { x: node.right, y }))
    } else if (row.align === 'center') {
      ops.push(textOp(node.centerX, y, row.text, 'center'))
    } else {
      ops.push(textOp(node.left + CLASS_PADDING_X, y, row.text))
    }
  })
}

function pushEndpointLabels(ops: TextDiagramOp[], edge: ClassAsciiLayout['relationships'][number], marker: string) {
  if (edge.route.length < 2) return
  const start = edge.route[0]
  const end = edge.route[edge.route.length - 1]

  if (edge.startLabel) {
    const side = startEndpointSide(start, edge.route[1])
    const point = endpointLabelPoint(start, edge.startLabel, side)
    ops.push(textOp(point.x, point.y, edge.startLabel))
  }

  if (edge.endLabel) {
    const side = endEndpointSide(end, edge.route[edge.route.length - 2])
    const point = endpointLabelPoint(end, edge.endLabel, side, Boolean(marker))
    ops.push(textOp(point.x, point.y, edge.endLabel))
  }
}

function pushRelationship(ops: TextDiagramOp[], edge: ClassAsciiLayout['relationships'][number]) {
  ops.push(...drawRoute(edge.route, { stroke: relationStroke(edge), ...relationArrowHeads(edge) }))
  if (edge.label) ops.push(textOp(edge.labelPoint.x, edge.labelPoint.y, edge.label, 'center'))

  const marker = relationEndpointMarker(edge)
  if (marker && edge.route.length) {
    const end = edge.route[edge.route.length - 1]
    ops.push(textOp(end.x, end.y, marker))
  }

  pushEndpointLabels(ops, edge, marker)
}

function classLayoutToTextDiagramPlan(layout: ClassAsciiLayout): TextDiagramPlan {
  const ops: TextDiagramOp[] = []
  if (layout.title) ops.push(textOp(Math.floor(layout.width / 2), 0, layout.title, 'center'))
  layout.relationships.forEach(edge => pushRelationship(ops, edge))
  layout.nodes.forEach(node => pushClass(ops, node))
  return {
    width: layout.width,
    height: layout.height,
    ops,
  }
}

export function toClassTextDiagramPlan(ir: ClassIR, options: ClassTextPlanOptions = {}): TextDiagramPlan {
  return classLayoutToTextDiagramPlan(buildClassAsciiLayout(ir, options))
}
