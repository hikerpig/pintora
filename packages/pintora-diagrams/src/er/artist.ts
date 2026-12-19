import {
  getPointAt,
  Group,
  IFont,
  Mark,
  mat3,
  Point,
  Rect,
  safeAssign,
  Text,
  type DiagramArtistOptions,
  type GraphicsIR,
} from '@pintora/core'
import {
  adjustRootMarkBounds,
  calcDirection,
  DiagramTitleMaker,
  getBaseText,
  makeEmptyGroup,
  makeLabelBg,
  makeMark,
  makeTriangle,
} from '../util/artist-util'
import { BaseArtist } from '../util/base-artist'
import { calcBound, updateBoundsByPoints } from '../util/bound'
import type { EnhancedConf } from '../util/config'
import { getFontConfig } from '../util/font-config'
import {
  getLayoutSolver,
  type EdgeRoutingMode,
  type GraphLayoutInput,
  type LayoutDirection,
  type LayoutEdgeInput,
  type LayoutNodeInput,
  type PositionedEdge,
} from '../util/graph-layout'
import { buildEdgePath } from '../util/line-util'
import { makeBounds, positionGroupContents, tryExpandBounds } from '../util/mark-positioner'
import { toFixed } from '../util/number'
import { getTextDimensionsInPresicion } from '../util/text'
import { CELL_ORDER, CellName, drawMarkerTo, TableBuilder, TableCell, TableRow } from './artist-util'
import { ErConf, getConf } from './config'
import { Cardinality, Entity, ErDiagramIR, Identification, Relationship } from './db'

function normalizeDirection(dir?: string): LayoutDirection {
  if (dir === 'BT' || dir === 'LR' || dir === 'RL') return dir
  return 'TB'
}

function getCardinalityStubLength(card: Cardinality): number {
  switch (card) {
    case Cardinality.ZERO_OR_ONE:
    case Cardinality.ZERO_OR_MORE:
      return 36
    case Cardinality.ONE_OR_MORE:
      return 28
    case Cardinality.ONLY_ONE:
    default:
      return 20
  }
}

function getEdgeName(rel: Relationship): string {
  return (rel.entityA + rel.roleA + rel.entityB).replace(/\s/g, '')
}

type PreparedEntity = {
  id: string
  width: number
  height: number
  group: Group
  rectMark: Rect
  textMark: Text
  attributeGroup?: Group
}

type PreparedInheritance = {
  sup: string
  sub: string
  nodeId: string
  supEdgeId: string
  subEdgeId: string
  triangleBaseLength: number
  labelDims: { width: number; height: number }
  labelMark: Text
}

class ErDiagramDraw {
  private relCnt = 0

  constructor(
    private readonly ir: ErDiagramIR,
    private readonly conf: EnhancedConf<ErConf>,
  ) {}

  draw(opts?: DiagramArtistOptions): GraphicsIR {
    const { ir, conf } = this
    const isOrtho = conf.edgeType === 'ortho'
    const rootMark: Group = {
      type: 'group',
      attrs: {},
      children: [],
    }

    const layoutNodes: LayoutNodeInput[] = []
    const layoutEdges: LayoutEdgeInput[] = []

    // Stage A: Measure entities, relationships, and inheritances into pure GraphLayoutInput
    const preparedEntities = this.prepareEntities(rootMark, layoutNodes)
    const relFontConfig = getFontConfig(conf, { fontWeight: 400 })

    ir.relationships.forEach((rel, idx) => {
      if (!ir.entities[rel.entityA] || !ir.entities[rel.entityB]) return
      const labelDims = rel.roleA ? getTextDimensionsInPresicion(rel.roleA, relFontConfig) : undefined
      const paddedLabelSize = labelDims
        ? {
            width: labelDims.width + conf.fontSize / 2,
            height: labelDims.height + conf.fontSize / 2,
          }
        : undefined

      layoutEdges.push({
        id: `er-rel-${idx}`,
        from: rel.entityA,
        to: rel.entityB,
        startStubLength: getCardinalityStubLength(rel.relSpec.cardB),
        endStubLength: getCardinalityStubLength(rel.relSpec.cardA),
        labelSize: paddedLabelSize,
      })
    })

    const preparedInheritances = this.prepareInheritances(layoutNodes, layoutEdges, isOrtho)

    // Stage B: Solve pure-data layout
    const layoutInput: GraphLayoutInput = {
      direction: normalizeDirection(conf.layoutDirection),
      edgeRouting: conf.edgeType as EdgeRoutingMode,
      nodesep: 80,
      edgesep: conf.edgesep,
      ranksep: conf.ranksep,
      orthoCornerRadius: conf.orthoCornerRadius,
      nodes: layoutNodes,
      edges: layoutEdges,
    }
    const layout = getLayoutSolver('dagre').solve(layoutInput)

    // Stage C: Position entity marks & emit inheritance and relationship marks
    for (const ent of preparedEntities) {
      const box = layout.nodes.get(ent.id)
      if (!box) continue
      const cx = isOrtho ? box.x : Math.floor(box.x)
      const cy = isOrtho ? box.y : Math.floor(box.y)
      ;[ent.rectMark, ent.textMark].forEach(mark => {
        safeAssign(mark.attrs, {
          x: cx - ent.rectMark.attrs.width / 2,
          y: cy - ent.rectMark.attrs.height / 2,
        })
      })
      if (ent.attributeGroup) {
        positionGroupContents(ent.attributeGroup, {
          x: toFixed(cx - ent.width / 2),
          y: toFixed(cy - ent.height / 2),
          width: box.width,
          height: box.height,
        })
      }
    }

    const inheritanceBounds = this.emitInheritances(rootMark, preparedInheritances, layout, isOrtho)

    const relationsGroup: Group = {
      type: 'group',
      children: [],
      class: 'er__relations',
    }
    const relationshipsBounds = makeBounds()
    ir.relationships.forEach((rel, idx) => {
      const edge = layout.edges.get(`er-rel-${idx}`)
      if (!edge) return
      const { bounds: relBounds } = this.emitRelationship(relationsGroup, rel, edge, isOrtho)
      tryExpandBounds(relationshipsBounds, relBounds)
    })
    rootMark.children.unshift(relationsGroup)

    const bounds = { ...layout.bounds }
    tryExpandBounds(bounds, relationshipsBounds)
    tryExpandBounds(bounds, inheritanceBounds)

    const pad = conf.diagramPadding
    const titleFont: IFont = getFontConfig(conf)
    const titleMaker = new DiagramTitleMaker({
      title: ir.title,
      titleFont,
      theme: conf.themeConfig.themeVariables,
      className: 'er__title',
    })
    const titleResult = titleMaker.appendTitleMark(rootMark)

    const { width, height } = adjustRootMarkBounds({
      rootMark,
      gBounds: bounds,
      padX: pad,
      padY: pad,
      useMaxWidth: conf.useMaxWidth,
      containerSize: opts?.containerSize,
      ...titleResult,
    })

    return {
      mark: rootMark,
      width,
      height,
    }
  }

  private prepareEntities(rootMark: Group, layoutNodes: LayoutNodeInput[]): PreparedEntity[] {
    const { ir, conf } = this
    const prepared: PreparedEntity[] = []

    for (const id of Object.keys(ir.entities)) {
      const entity = ir.entities[id]
      const itemId = entity.itemId
      const group = makeMark('group', { id }, { children: [], class: 'er__entity', itemId })

      const fontConfig = getFontConfig(conf, { fontWeight: 'bold' })
      const textMark = makeMark(
        'text',
        {
          ...getBaseText(),
          ...getTextDimensionsInPresicion(id, fontConfig),
          text: id,
          id: itemId,
          textAlign: 'center',
          textBaseline: 'middle',
          fill: conf.textColor,
          ...fontConfig,
        },
        { class: 'er__entity-label' },
      )

      const rectMark = makeMark(
        'rect',
        {
          ...getBaseText(),
          fill: conf.fill,
          stroke: conf.stroke,
          x: 0,
          y: 0,
          radius: conf.borderRadius,
        },
        { class: 'er__entity-box' },
      )
      group.children.push(rectMark, textMark)

      const {
        width: entityWidth,
        height: entityHeight,
        attributeGroup,
      } = this.drawAttributes(group, textMark, entity.attributes)

      safeAssign(rectMark.attrs, {
        width: entityWidth,
        height: entityHeight,
      })

      layoutNodes.push({
        id,
        kind: 'node',
        width: entityWidth,
        height: entityHeight,
      })

      rootMark.children.push(group)
      prepared.push({
        id,
        width: entityWidth,
        height: entityHeight,
        group,
        rectMark,
        textMark,
        attributeGroup,
      })
    }

    return prepared
  }

  private drawAttributes(group: Group, entityText: Text, attributes: Entity['attributes']) {
    const { conf } = this
    const attribPaddingY = conf.entityPaddingY / 2
    const attribPaddingX = conf.entityPaddingX / 2
    const attrFontSize = conf.fontSize * 0.85
    const labelBBox = { width: Math.ceil(entityText.attrs.width), height: Math.ceil(entityText.attrs.height) }
    let cumulativeHeight = labelBBox.height + attribPaddingY * 2
    let attrNum = 1

    const attributeGroup = makeEmptyGroup()
    group.children.push(attributeGroup)

    const tableBuilder = new TableBuilder()

    attributes.forEach(item => {
      const attrPrefix = `${entityText.attrs.id}-attr-${attrNum}`
      const fontConfig = getFontConfig(conf, { fontSize: attrFontSize })

      const makeLabelTextMark = (name: CellName, text: string) => {
        return makeMark(
          'text',
          {
            ...getTextDimensionsInPresicion(text, fontConfig),
            ...getBaseText(),
            id: `${attrPrefix}-${name}`,
            text,
            textAlign: 'left',
            textBaseline: 'middle',
            ...fontConfig,
          },
          { class: 'er__entity-label' },
        )
      }

      let keyCell: TableCell | undefined
      if (item.attributeKey) {
        keyCell = TableCell.fromMark(makeLabelTextMark('key', item.attributeKey), 'key')
      }

      const typeCell = TableCell.fromMark(makeLabelTextMark('type', item.attributeType), 'type')
      const nameCell = TableCell.fromMark(makeLabelTextMark('name', item.attributeName), 'name')

      let commentCell: TableCell | undefined
      if (item.comment) {
        commentCell = TableCell.fromMark(makeLabelTextMark('name', item.comment), 'comment')
      }

      const row = new TableRow()
      row.addCells([typeCell, nameCell, keyCell!, commentCell!])

      const cellUnitHeights = row.map(v => v.mark?.attrs.height || 0)
      cumulativeHeight += Math.max(...cellUnitHeights) + attribPaddingY * 2
      attrNum += 1

      tableBuilder.addRow(row)
    })

    const columnMaxWidths: Record<CellName, number> = {
      key: 0,
      type: 0,
      name: 0,
      comment: 0,
    }

    tableBuilder.rows.forEach(row => {
      row.map(cell => {
        columnMaxWidths[cell.name] = Math.floor(Math.max(columnMaxWidths[cell.name], cell.width))
      })
    })

    const cellOffsets: Record<CellName, number> = {
      key: 0,
      type: 0,
      name: 0,
      comment: 0,
    }
    let cumulativeOffsetX = 0
    ;(Object.keys(cellOffsets) as CellName[])
      .sort((a, b) => CELL_ORDER[a] - CELL_ORDER[b])
      .forEach(k => {
        cellOffsets[k] = cumulativeOffsetX
        if (columnMaxWidths[k]) {
          cumulativeOffsetX += Math.floor(columnMaxWidths[k] + 2 * attribPaddingX)
        }
      })

    const bBox = {
      width: Math.ceil(Math.max(conf.minEntityWidth, cumulativeOffsetX, labelBBox.width + attribPaddingX * 2)),
      height:
        attributes.length > 0
          ? cumulativeHeight
          : Math.max(conf.minEntityHeight, labelBBox.height + conf.entityPaddingY * 2),
    }

    if (attributes.length > 0) {
      entityText.matrix = mat3.fromTranslation(mat3.create(), [bBox.width / 2, attribPaddingY + labelBBox.height / 2])

      let heightOffset = toFixed(labelBBox.height + attribPaddingY * 2)
      const attributeFill = conf.attributeFill

      const makeAttribLabelRect = (attrs: Partial<Rect['attrs']>) =>
        makeMark('rect', {
          fill: attributeFill,
          stroke: conf.stroke,
          ...attrs,
        })

      const cellOrderKeys = Object.keys(CELL_ORDER) as CellName[]

      tableBuilder.rows.forEach(row => {
        const rowSegs: Text[] = row.map(v => v.mark)
        const rowTextHeight = rowSegs.reduce((out, mark) => Math.max(out, mark.attrs.height), 0)
        const rowHeight = toFixed(rowTextHeight + attribPaddingY * 2)
        const alignY = toFixed(heightOffset + attribPaddingY + rowTextHeight / 2)

        const rowGroup = makeEmptyGroup()
        attributeGroup.children.push(rowGroup)

        let lastColumnRect: Rect | undefined
        let rectWidthSum = 0
        cellOrderKeys.forEach(name => {
          if (!columnMaxWidths[name]) return
          const cell = row.getCell(name)
          const offsetX = cellOffsets[name]
          const rect = makeAttribLabelRect({
            x: offsetX,
            y: heightOffset,
            width: columnMaxWidths[name] + attribPaddingX * 2,
            height: rowHeight,
          })
          rowGroup.children.push(rect)
          rectWidthSum += rect.attrs.width
          lastColumnRect = rect
          if (cell) {
            rowGroup.children.push(cell.mark)
            cell.mark.matrix = mat3.fromTranslation(mat3.create(), [offsetX + attribPaddingX, alignY])
          }
        })

        if (lastColumnRect) {
          lastColumnRect.attrs.width += Math.max(0, bBox.width - rectWidthSum)
        }

        const nodeUnitHeights = row.map(v => v?.mark.attrs.height || 0)
        heightOffset += toFixed(Math.max(...nodeUnitHeights) + attribPaddingY * 2)
      })
    } else {
      bBox.height = Math.max(conf.minEntityHeight, cumulativeHeight)
      entityText.matrix = mat3.fromTranslation(mat3.create(), [bBox.width / 2, bBox.height / 2])
    }

    return {
      ...bBox,
      attributeGroup,
    }
  }

  private prepareInheritances(
    layoutNodes: LayoutNodeInput[],
    layoutEdges: LayoutEdgeInput[],
    isOrtho: boolean,
  ): PreparedInheritance[] {
    const { ir, conf } = this
    const fontConfig = getFontConfig(conf)
    const prepared: PreparedInheritance[] = []

    ir.inheritances.forEach((inh, idx) => {
      const LABEL_TEXT = 'ISA'
      const labelDims = getTextDimensionsInPresicion(LABEL_TEXT, fontConfig)
      const labelMark = makeMark(
        'text',
        {
          text: LABEL_TEXT,
          textAlign: 'center',
          textBaseline: 'middle',
          fill: conf.textColor,
          ...fontConfig,
        },
        { class: 'er__relationship-label' },
      )

      const nodeId = `inherit-${inh.sup}-${inh.sub}`
      const triangleBaseLength = Math.max(labelDims.width, labelDims.height) * 1.8
      const width = triangleBaseLength
      const height = isOrtho ? triangleBaseLength : Math.ceil(triangleBaseLength * Math.sin(Math.PI / 3)) + 5

      layoutNodes.push({
        id: nodeId,
        kind: 'node',
        width,
        height,
      })

      const supEdgeId = `er-inh-sup-${idx}`
      const subEdgeId = `er-inh-sub-${idx}`
      layoutEdges.push({
        id: supEdgeId,
        from: nodeId,
        to: inh.sup,
        startStubLength: 16,
        endStubLength: 16,
        bundleGroup: isOrtho ? `er-isa:${inh.sup}` : undefined,
      })
      layoutEdges.push({
        id: subEdgeId,
        from: inh.sub,
        to: nodeId,
        startStubLength: 16,
        endStubLength: 16,
      })

      prepared.push({
        sup: inh.sup,
        sub: inh.sub,
        nodeId,
        supEdgeId,
        subEdgeId,
        triangleBaseLength,
        labelDims,
        labelMark,
      })
    })

    return prepared
  }

  private emitInheritances(
    rootMark: Group,
    inheritances: PreparedInheritance[],
    layout: ReturnType<ReturnType<typeof getLayoutSolver>['solve']>,
    isOrtho: boolean,
  ) {
    const { conf } = this
    const inheritanceGroup = makeEmptyGroup()
    rootMark.children.push(inheritanceGroup)
    const bounds = makeBounds()

    const triangles: Mark[] = []
    const labels: Mark[] = []
    const linePaths: Mark[] = []

    for (const inh of inheritances) {
      labels.push(inh.labelMark)
      const nodeBox = layout.nodes.get(inh.nodeId)
      const supEdge = layout.edges.get(inh.supEdgeId)
      const subEdge = layout.edges.get(inh.subEdgeId)
      if (!nodeBox) continue

      const center: Point = {
        x: toFixed(nodeBox.x),
        y: toFixed(nodeBox.y),
      }

      if (supEdge && supEdge.points.length >= 2) {
        updateBoundsByPoints(bounds, supEdge.points)
        const supLine = makeMark('path', {
          path: buildEdgePath(supEdge.points, conf.edgeType, {
            cornerRadius: conf.orthoCornerRadius,
            startClearance: 14,
            endClearance: 14,
          }),
          stroke: conf.edgeColor,
          lineJoin: 'round',
        })
        linePaths.push(supLine)

        const rad = isOrtho ? supEdge.sourceNormalRad : calcDirection(supEdge.points[0], supEdge.points[1])
        const { mark: triangle } = makeTriangle(center, inh.triangleBaseLength, rad + Math.PI / 2, {
          stroke: conf.edgeColor,
          fill: conf.attributeFill,
          lineJoin: 'round',
        })
        triangles.unshift(triangle)

        const labelOffsetX = (-inh.labelDims.width * Math.cos(rad)) / 4
        const labelOffsetY = -inh.labelDims.height * Math.sin(rad)
        safeAssign(inh.labelMark.attrs, {
          x: center.x + labelOffsetX,
          y: center.y + labelOffsetY,
        })
      }

      if (subEdge && subEdge.points.length >= 2) {
        updateBoundsByPoints(bounds, subEdge.points)
        const subLine = makeMark('path', {
          path: buildEdgePath(subEdge.points, conf.edgeType, {
            cornerRadius: conf.orthoCornerRadius,
            startClearance: 14,
            endClearance: 14,
          }),
          stroke: conf.edgeColor,
          lineJoin: 'round',
        })
        linePaths.push(subLine)
      }
    }

    inheritanceGroup.children.push(...triangles, ...labels, ...linePaths)
    return bounds
  }

  private emitRelationship(group: Group, rel: Relationship, edge: PositionedEdge, isOrtho: boolean) {
    const { conf } = this
    this.relCnt++

    const bounds = makeBounds()
    if (edge.points.length < 2) return { bounds }

    const [startPoint, ...restPoints] = edge.points
    const secondPoint = restPoints[0]
    const lastPoint = restPoints[restPoints.length - 1]
    const secondLastPoint = edge.points[edge.points.length - 2]
    updateBoundsByPoints(bounds, edge.points)

    const startStub = getCardinalityStubLength(rel.relSpec.cardB)
    const endStub = getCardinalityStubLength(rel.relSpec.cardA)

    const pathCommands = buildEdgePath(edge.points, conf.edgeType, {
      cornerRadius: conf.orthoCornerRadius,
      startClearance: startStub,
      endClearance: endStub,
    })

    const itemId = rel.itemId
    const linePath = makeMark(
      'path',
      {
        path: pathCommands,
        stroke: conf.edgeColor,
        lineJoin: 'round',
      },
      { itemId },
    )

    if (rel.relSpec.relType === Identification.NON_IDENTIFYING) {
      linePath.attrs.lineDash = [4, 4]
    }

    const edgeName = getEdgeName(rel)
    const endMarkerDirection = isOrtho ? edge.targetNormalRad : calcDirection(lastPoint, secondLastPoint)
    const endMarker = drawMarkerTo(lastPoint, rel.relSpec.cardA, endMarkerDirection, {
      stroke: conf.stroke,
      id: `${edgeName}-end`,
    })

    const startMarkerDirection = isOrtho ? edge.sourceNormalRad : calcDirection(startPoint, secondPoint)
    const startMarker = drawMarkerTo(startPoint, rel.relSpec.cardB, startMarkerDirection, {
      stroke: conf.stroke,
      id: `${edgeName}-start`,
    })

    const labelPoint = edge.labelCenter || getPointAt(edge.points, 0.4, true)
    const labelX = labelPoint.x
    const labelY = labelPoint.y

    const labelId = 'rel' + this.relCnt
    const fontConfig = getFontConfig(conf, { fontWeight: 400 })

    const labelMark = makeMark(
      'text',
      {
        text: rel.roleA,
        id: labelId,
        textAlign: 'center',
        textBaseline: 'middle',
        x: labelX,
        y: labelY,
        fill: conf.textColor,
        ...fontConfig,
      },
      { itemId, class: 'er__relationship-label' },
    )

    const labelDims = getTextDimensionsInPresicion(rel.roleA, fontConfig)
    labelDims.width += conf.fontSize / 2
    labelDims.height += conf.fontSize / 2
    const labelBg = makeLabelBg(labelDims, { x: labelX, y: labelY }, { id: `#${labelId}`, fill: conf.labelBackground })

    const labelBgBound = calcBound([labelBg])
    tryExpandBounds(bounds, labelBgBound)

    const insertingMarks = [linePath, labelBg, labelMark, startMarker, endMarker].filter(Boolean) as Mark[]
    group.children.push(...insertingMarks)

    return { bounds }
  }
}

class ErArtist extends BaseArtist<ErDiagramIR, ErConf> {
  customDraw(ir: ErDiagramIR, config?: ErConf, opts?: DiagramArtistOptions): GraphicsIR {
    const conf = getConf(ir, config)
    return new ErDiagramDraw(ir, conf).draw(opts)
  }
}

const erArtist = new ErArtist()

export default erArtist
