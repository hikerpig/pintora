import {
  Bounds,
  calculateTextDimensions,
  compact,
  getPointAt,
  GraphicsIR,
  Group,
  GSymbol,
  IFont,
  Point,
  Rect,
  safeAssign,
  symbolRegistry,
  Text,
  TSize,
  type DiagramArtistOptions,
} from '@pintora/core'
import {
  adjustRootMarkBounds,
  calcDirection,
  DiagramTitleMaker,
  drawArrowTo,
  makeLabelBg,
  makeMark,
} from '../util/artist-util'
import { BaseArtist } from '../util/base-artist'
import { updateBoundsByPoints } from '../util/bound'
import type { EnhancedConf } from '../util/config'
import { getFontConfig } from '../util/font-config'
import {
  getLayoutSolver,
  type EdgeRoutingMode,
  type GraphLayoutInput,
  type LayoutBoxSpacing,
  type LayoutEdgeInput,
  type LayoutNodeInput,
  type PositionedBox,
  type PositionedEdge,
} from '../util/graph-layout'
import { buildEdgePath } from '../util/line-util'
import { makeBounds, tryExpandBounds } from '../util/mark-positioner'
import { ComponentConf, getConf } from './config'
import { CGroup, Component, ComponentDiagramIR, Interface, LineType, Relationship } from './db'

/** Extra vertical space in a group that has no children, between its label and its type text */
const EMPTY_GROUP_PADDING = 10

type PreparedComponentNode = {
  id: string
  width: number
  height: number
  rectMark: Rect
  textMark: Text
}

type PreparedInterfaceNode = {
  id: string
  labelHeight: number
  circleMark: ReturnType<typeof makeMark>
  textMark: Text
}

type PreparedGroupNode = {
  id: string
  cGroup: CGroup
  groupMark: Group
  bgMark?: Rect | GSymbol
  labelMark: Text
  typeMark?: Text
  labelTextDims: TSize
  typeTextDims: TSize
}

type PreparedRelationship = {
  id: string
  relationship: Relationship
  lineMark: ReturnType<typeof makeMark>
  relationGroupMark: Group
  relText?: Text
  relTextBg?: Rect
  labelDims?: TSize
  shouldDrawArrow: boolean
}

class ComponentDiagramDraw {
  private readonly fontConfig: IFont

  constructor(
    private readonly ir: ComponentDiagramIR,
    private readonly conf: EnhancedConf<ComponentConf>,
  ) {
    this.fontConfig = getFontConfig(conf)
  }

  draw(opts?: DiagramArtistOptions): GraphicsIR {
    const { ir, conf, fontConfig } = this
    const isOrtho = conf.edgeType === 'ortho'

    const rootMark: Group = {
      type: 'group',
      attrs: {},
      children: [],
    }

    const parentMap = new Map<string, string>()
    for (const grp of Object.values(ir.groups)) {
      for (const child of grp.children) {
        if ('name' in child) {
          parentMap.set(child.name, grp.name)
        }
      }
    }

    const layoutNodes: LayoutNodeInput[] = []
    const layoutEdges: LayoutEdgeInput[] = []

    const preparedComponents: PreparedComponentNode[] = []
    for (const component of Object.values(ir.components)) {
      const prepared = this.prepareComponent(rootMark, component, parentMap.get(component.name), layoutNodes)
      preparedComponents.push(prepared)
    }

    const preparedInterfaces: PreparedInterfaceNode[] = []
    for (const interf of Object.values(ir.interfaces)) {
      const prepared = this.prepareInterface(rootMark, interf, parentMap.get(interf.name), layoutNodes)
      preparedInterfaces.push(prepared)
    }

    const preparedGroups: PreparedGroupNode[] = []
    for (const cGroup of Object.values(ir.groups)) {
      const prepared = this.prepareGroup(rootMark, cGroup, parentMap.get(cGroup.name), isOrtho, layoutNodes)
      preparedGroups.push(prepared)
    }

    const preparedRelationships: PreparedRelationship[] = []
    ir.relationships.forEach((rel, idx) => {
      const edgeId = `comp-rel-${idx}`
      const prep = this.prepareRelationship(rootMark, edgeId, rel, layoutEdges)
      preparedRelationships.push(prep)
    })

    const layoutInput: GraphLayoutInput = {
      direction: 'TB',
      edgeRouting: conf.edgeType as EdgeRoutingMode,
      nodesep: 20,
      edgesep: conf.edgesep,
      ranksep: conf.ranksep,
      orthoCornerRadius: conf.orthoCornerRadius,
      avoidLabelOnBorder: true,
      useDefaultRankdir: !isOrtho,
      polylineGroupProxy: 'first-child',
      nodes: layoutNodes,
      edges: layoutEdges,
    }

    const layout = getLayoutSolver('dagre').solve(layoutInput)
    const extraBounds = makeBounds()

    for (const comp of preparedComponents) {
      const box = layout.nodes.get(comp.id)
      if (!box) continue
      safeAssign(comp.rectMark.attrs, {
        x: box.x - comp.width / 2,
        y: box.y - comp.height / 2,
      })
      safeAssign(comp.textMark.attrs, { x: box.x, y: box.y })
    }

    for (const interf of preparedInterfaces) {
      const box = layout.nodes.get(interf.id)
      if (!box) continue
      safeAssign(interf.circleMark.attrs, {
        x: box.x,
        y: box.y - interf.labelHeight / 2 + 2,
      })
      safeAssign(interf.textMark.attrs, {
        x: box.x,
        y: box.y + 2,
      })
    }

    for (const grp of preparedGroups) {
      const box = layout.nodes.get(grp.id)
      if (!box) continue
      this.emitGroup(grp, box, isOrtho, extraBounds)
    }

    for (const rel of preparedRelationships) {
      const edge = layout.edges.get(rel.id)
      if (!edge) continue
      this.emitRelationship(rel, edge, isOrtho, extraBounds)
    }

    const gBounds = tryExpandBounds({ ...layout.bounds }, extraBounds)
    const pad = conf.diagramPadding

    const titleMaker = new DiagramTitleMaker({
      title: ir.title,
      titleFont: fontConfig,
      theme: conf.themeConfig.themeVariables,
      className: 'component__title',
    })
    const titleResult = titleMaker.appendTitleMark(rootMark)

    const { width, height } = adjustRootMarkBounds({
      rootMark,
      gBounds,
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

  private prepareComponent(
    parentMark: Group,
    component: Component,
    parentId: string | undefined,
    layoutNodes: LayoutNodeInput[],
  ): PreparedComponentNode {
    const { conf, fontConfig } = this
    const id = component.name
    const itemId = component.itemId
    const label = component.label || component.name
    const dims = calculateTextDimensions(label || '', fontConfig)
    const compWidth = Math.round(dims.width + conf.componentPadding * 2)
    const compHeight = Math.round(dims.height + conf.componentPadding * 2)

    const rectMark = makeMark(
      'rect',
      {
        width: compWidth,
        height: compHeight,
        fill: conf.componentBackground,
        stroke: conf.componentBorderColor,
        lineWidth: conf.lineWidth,
        radius: 4,
      },
      { class: 'component__component-rect' },
    )
    const textMark = makeMark('text', {
      text: label,
      fill: conf.textColor,
      textAlign: 'center',
      textBaseline: 'middle',
      ...fontConfig,
    })
    const group = makeMark(
      'group',
      {},
      {
        children: [rectMark, textMark],
        class: 'component__component',
        itemId,
      },
    )
    parentMark.children.push(group)

    layoutNodes.push({
      id,
      kind: 'node',
      parentId,
      width: compWidth,
      height: compHeight,
    })

    return {
      id,
      width: compWidth,
      height: compHeight,
      rectMark,
      textMark,
    }
  }

  private prepareInterface(
    parentMark: Group,
    interf: Interface,
    parentId: string | undefined,
    layoutNodes: LayoutNodeInput[],
  ): PreparedInterfaceNode {
    const { conf, fontConfig } = this
    const id = interf.name
    const itemId = interf.itemId
    const label = interf.label || interf.name
    const labelDims = calculateTextDimensions(label, fontConfig)
    const interfaceSize = conf.interfaceSize

    const circleMark = makeMark(
      'circle',
      {
        x: 0,
        y: 0,
        r: interfaceSize / 2,
        fill: conf.componentBackground,
        stroke: conf.componentBorderColor,
        lineWidth: conf.lineWidth,
      },
      { class: 'component__interface-circle', itemId },
    )
    const textMark = makeMark('text', {
      text: label,
      fill: conf.textColor,
      textAlign: 'center',
      textBaseline: 'top',
      ...fontConfig,
    })
    const group = makeMark(
      'group',
      {},
      {
        children: [circleMark, textMark],
        class: 'component__interface',
        itemId,
      },
    )
    parentMark.children.push(group)

    const outerWidth = Math.max(interfaceSize, labelDims.width)
    const nodeHeight = interfaceSize + labelDims.height
    const marginH = labelDims.width > interfaceSize ? (labelDims.width - interfaceSize) / 2 : undefined

    layoutNodes.push({
      id,
      kind: 'node',
      parentId,
      width: interfaceSize,
      height: nodeHeight,
      outerWidth,
      margin: marginH !== undefined ? { left: marginH, right: marginH } : undefined,
    })

    return {
      id,
      labelHeight: labelDims.height,
      circleMark,
      textMark,
    }
  }

  private prepareGroup(
    parentMark: Group,
    cGroup: CGroup,
    parentId: string | undefined,
    isOrtho: boolean,
    layoutNodes: LayoutNodeInput[],
  ): PreparedGroupNode {
    const { conf, fontConfig } = this
    const groupId = cGroup.name
    const itemId = cGroup.itemId
    const groupType = cGroup.groupType

    let bgMark: Rect | GSymbol | undefined
    const symbolDef = symbolRegistry.get(groupType)
    if (!symbolDef) {
      bgMark = makeMark(
        'rect',
        {
          fill: conf.groupBackground,
          stroke: conf.groupBorderColor,
          lineWidth: conf.groupBorderWidth,
          radius: 2,
        },
        { class: 'component__group-rect' },
      )
    }

    const groupLabel = cGroup.label || cGroup.name
    const labelMark = makeMark(
      'text',
      {
        text: groupLabel,
        fill: conf.textColor,
        textAlign: 'center',
        ...fontConfig,
        fontWeight: 'bold',
      },
      { class: 'component__group-label' },
    )

    let typeMark: Text | undefined
    const typeText = `[${cGroup.groupType}]`
    if (!conf.hideGroupType) {
      typeMark = makeMark(
        'text',
        {
          text: typeText,
          fill: conf.textColor,
          ...fontConfig,
          textBaseline: 'hanging',
        },
        { class: 'component__type' },
      )
    }

    const labelTextDims = calculateTextDimensions(groupLabel, {
      ...fontConfig,
      fontWeight: labelMark.attrs.fontWeight,
    })
    const typeTextDims = typeMark ? calculateTextDimensions(typeText, fontConfig) : { width: 0, height: 0 }

    const margin: Partial<LayoutBoxSpacing> = {}
    if (symbolDef?.symbolMargin) {
      const sm = symbolDef.symbolMargin
      if (typeof sm.left === 'number') margin.left = sm.left
      if (typeof sm.right === 'number') margin.right = sm.right
      if (typeof sm.top === 'number') margin.top = sm.top
      if (typeof sm.bottom === 'number') margin.bottom = sm.bottom
    }

    const groupMinWidth = labelTextDims.width + 10
    const groupMark = makeMark(
      'group',
      {},
      {
        children: compact([labelMark, typeMark]),
        itemId,
      },
    )
    parentMark.children.unshift(groupMark)

    const hasChildNode = cGroup.children.some(child => 'name' in child)
    const width = hasChildNode ? 0 : Math.max(groupMinWidth, typeTextDims.width + 4)
    const height = hasChildNode ? 0 : labelTextDims.height + 5 + typeTextDims.height + 2 + EMPTY_GROUP_PADDING
    const titleAnchorYOffset = labelTextDims.height + 5

    const padding: LayoutBoxSpacing | undefined = isOrtho
      ? {
          top: Math.max(margin.top ?? 0, titleAnchorYOffset + 12),
          right: Math.max(margin.right ?? 0, 16),
          bottom: Math.max(margin.bottom ?? 0, typeTextDims.height + 14),
          left: Math.max(margin.left ?? 0, 16),
        }
      : undefined

    layoutNodes.push({
      id: groupId,
      kind: 'group',
      parentId,
      width,
      height,
      minWidth: groupMinWidth,
      headerHeight: titleAnchorYOffset,
      margin: Object.keys(margin).length > 0 ? margin : undefined,
      padding,
    })

    return {
      id: groupId,
      cGroup,
      groupMark,
      bgMark,
      labelMark,
      typeMark,
      labelTextDims,
      typeTextDims,
    }
  }

  private emitGroup(grp: PreparedGroupNode, box: PositionedBox, isOrtho: boolean, extraBounds: Bounds) {
    const { conf } = this
    const { x, y, width, height } = box
    const containerWidth = Math.max(width, grp.labelTextDims.width + 10)

    if (grp.bgMark && grp.bgMark.type === 'rect') {
      safeAssign(grp.bgMark.attrs, {
        x: x - containerWidth / 2,
        y: y - height / 2,
        width: containerWidth,
        height,
      })
      grp.groupMark.children.unshift(grp.bgMark)
    } else {
      const contentArea = {
        x,
        y,
        width: Math.max(width, containerWidth),
        height,
      }
      const sym = symbolRegistry.create(grp.cGroup.groupType, {
        mode: 'container',
        contentArea,
        attrs: {
          fill: conf.groupBackground,
          stroke: conf.groupBorderColor,
          lineWidth: conf.groupBorderWidth,
        },
      })
      if (sym) {
        grp.groupMark.children.unshift(sym)
        const symW = sym.symbolBounds.width
        const symH = sym.symbolBounds.height
        tryExpandBounds(extraBounds, {
          left: isOrtho ? Math.min(0, x - symW / 2) : 0,
          right: x + symW / 2,
          top: isOrtho ? Math.min(0, y - symH / 2) : 0,
          bottom: y + symH / 2,
          width: symW,
          height: symH,
        })
      }
    }

    const titleAnchorYOffset = grp.labelTextDims.height + 5
    safeAssign(grp.labelMark.attrs, {
      x,
      y: y - height / 2 + titleAnchorYOffset,
    })

    if (grp.typeMark) {
      safeAssign(grp.typeMark.attrs, {
        x: x - containerWidth / 2 + 2,
        y: y + height / 2 - 2 - grp.typeTextDims.height,
      })
    }
  }

  private prepareRelationship(
    parentMark: Group,
    edgeId: string,
    r: Relationship,
    layoutEdges: LayoutEdgeInput[],
  ): PreparedRelationship {
    const { conf, fontConfig } = this
    const lineMark = makeMark(
      'path',
      {
        path: [],
        stroke: conf.relationLineColor,
        lineCap: 'round',
      },
      { class: 'component__rel-line' },
    )
    if ([LineType.DOTTED_ARROW, LineType.DOTTED].includes(r.line.lineType)) {
      lineMark.attrs.lineDash = [4, 4]
    }

    let relText: Text | undefined
    let relTextBg: Rect | undefined
    let labelDims: TSize | undefined
    if (r.message) {
      labelDims = calculateTextDimensions(r.message, fontConfig)
      relText = makeMark(
        'text',
        {
          text: r.message,
          fill: conf.textColor,
          textAlign: 'center',
          textBaseline: 'middle',
          ...fontConfig,
        },
        { class: 'component__rel-text' },
      )
      relTextBg = makeLabelBg(labelDims, { x: 0, y: 0 }, { fill: conf.labelBackground })
    }

    const shouldDrawArrow = r.line.lineType !== LineType.STRAIGHT
    const relationGroupMark = makeMark(
      'group',
      {},
      {
        children: [lineMark, relTextBg, relText].filter(Boolean) as Group['children'],
      },
    )
    parentMark.children.push(relationGroupMark)

    layoutEdges.push({
      id: edgeId,
      from: r.from.name,
      to: r.to.name,
      labelSize: labelDims,
      labelpos: 'r',
      startStubLength: 12,
      endStubLength: shouldDrawArrow ? 18 : 12,
    })

    return {
      id: edgeId,
      relationship: r,
      lineMark,
      relationGroupMark,
      relText,
      relTextBg,
      labelDims,
      shouldDrawArrow,
    }
  }

  private emitRelationship(prep: PreparedRelationship, edge: PositionedEdge, isOrtho: boolean, extraBounds: Bounds) {
    const { conf } = this
    const { points } = edge
    if (points.length < 2) return

    const endClearance = prep.shouldDrawArrow ? 18 : 12
    prep.lineMark.attrs.path = buildEdgePath(points, conf.edgeType, {
      cornerRadius: conf.orthoCornerRadius,
      startClearance: 12,
      endClearance,
    })

    if (isOrtho) {
      updateBoundsByPoints(extraBounds, points)
    }

    if (prep.relText && prep.relTextBg && prep.labelDims) {
      const anchorPoint: Point = isOrtho && edge.labelCenter ? edge.labelCenter : getPointAt(points, 0.4, true)
      safeAssign(prep.relText.attrs, { x: anchorPoint.x, y: anchorPoint.y })
      safeAssign(prep.relTextBg.attrs, {
        x: anchorPoint.x - prep.labelDims.width / 2,
        y: anchorPoint.y - prep.labelDims.height / 2,
      })
      const bgAttrs = prep.relTextBg.attrs
      tryExpandBounds(extraBounds, {
        left: bgAttrs.x,
        right: bgAttrs.x + bgAttrs.width,
        top: bgAttrs.y,
        bottom: bgAttrs.y + bgAttrs.height,
        width: bgAttrs.width,
        height: bgAttrs.height,
      })
    }

    if (prep.shouldDrawArrow) {
      const lastPoint = points[points.length - 1]
      const arrowRad = isOrtho ? edge.targetNormalRad + Math.PI : calcDirection(points[points.length - 2], lastPoint)
      const arrowMark = drawArrowTo(lastPoint, 8, arrowRad, {
        color: conf.relationLineColor,
      })
      prep.relationGroupMark.children.push(arrowMark)
    }
  }
}

class ComponentArtist extends BaseArtist<ComponentDiagramIR, ComponentConf> {
  customDraw(ir: ComponentDiagramIR, config?: ComponentConf, opts?: DiagramArtistOptions): GraphicsIR {
    const conf = getConf(ir, config)
    return new ComponentDiagramDraw(ir, conf).draw(opts)
  }
}

const componentArtist = new ComponentArtist()

export default componentArtist
