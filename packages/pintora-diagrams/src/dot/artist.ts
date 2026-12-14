import {
  Bounds,
  calculateTextDimensions,
  GraphicsIR,
  Group,
  IFont,
  last,
  makeArtist,
  makeMark,
  Mark,
  MarkAttrs,
  pick,
  Rect,
  safeAssign,
  TSize,
} from '@pintora/core'
import {
  adjustRootMarkBounds,
  ArrowType,
  calcDirection,
  drawArrowTo,
  makeEmptyGroup,
  makeTextAtPoint,
} from '../util/artist-util'
import { floorValues } from '../util/bound'
import { setDevGlobal } from '../util/env'
import type { LayoutNode } from '../util/graph'
import {
  getLayoutSolver,
  type EdgeRoutingMode,
  type GraphLayoutInput,
  type LayoutBoxSpacing,
  type LayoutDirection,
  type LayoutEdgeInput,
  type LayoutNodeInput,
  type PositionedBox,
  type PositionedEdge,
} from '../util/graph-layout'
import { buildEdgePath } from '../util/line-util'
import { TRANSFORM_GRAPH } from '../util/mark-positioner'
import { getTextDimensionsInPresicion } from '../util/text'
import { BOLD_LINE_WIDTH, DASHED_LINE_DASH, DEFAULT_LINE_WIDTH, DOTTED_LINE_DASH } from './artist/const'
import { drawNodeShape } from './artist/draw-node'
import { StyleContext } from './artist/style-context'
import { DOTConf, getConf } from './config'
import {
  DOTArrowType,
  DOTGraph,
  DotIR,
  EdgeAttrs,
  EdgeStmt,
  GraphAttrs,
  NodeAttrs,
  NodeStmt,
  Stmt,
  Subgraph,
} from './db'
import { StyleContexts } from './style-contexts'

type ParentInfo = {
  mark: Group
  id: string
  parentId?: string
  isRoot?: boolean
  styleContexts: StyleContexts
}

function normalizeDirection(dir?: string): LayoutDirection {
  if (dir === 'BT' || dir === 'LR' || dir === 'RL') return dir
  return 'TB'
}

function mapDotShape(rawShape?: string): LayoutNodeInput['shape'] {
  switch (rawShape) {
    case 'diamond':
      return 'diamond'
    case 'ellipse':
      return 'ellipse'
    case 'circle':
      return 'circle'
    case 'plaintext':
      return 'plaintext'
    default:
      return 'rect'
  }
}

function computeOrthoShapeSize(shape: LayoutNodeInput['shape'], textDims: TSize, baseW: number, baseH: number): TSize {
  if (shape === 'diamond') {
    const ry = textDims.height + 6
    const rx = (ry * textDims.width) / Math.max(1, textDims.height) / 2
    return { width: rx * 2, height: ry * 2 }
  }
  if (shape === 'ellipse') {
    const rx = textDims.width / 2 + 10
    const ry = textDims.height / 2 + 8
    return { width: rx * 2, height: ry * 2 }
  }
  if (shape === 'circle') {
    const r = textDims.width / 2 + 10
    return { width: r * 2, height: r * 2 }
  }
  return { width: baseW, height: baseH }
}

const artist = makeArtist<DotIR, DOTConf>({
  draw(ir, config, opts) {
    const conf = getConf(ir, config)
    const rootMark = makeEmptyGroup()

    const dotDraw = new DOTDraw(ir, conf, rootMark)
    const drawResult = dotDraw.draw()

    const gBounds = dotDraw.layoutBounds
    // eslint-disable-next-line prefer-const
    let { width, height } = adjustRootMarkBounds({
      rootMark,
      gBounds,
      padX: conf.diagramPadding,
      padY: conf.diagramPadding,
      containerSize: opts?.containerSize,
    })
    if (drawResult) {
      if (drawResult.labelHeight) {
        height += drawResult.labelHeight
      }
      if (drawResult.frameRect) {
        const frameAttrs = drawResult.frameRect.attrs
        safeAssign(frameAttrs, {
          width,
          height,
          x: -conf.diagramPadding,
          y: -conf.diagramPadding,
        })
      }
    }

    return {
      mark: rootMark,
      width,
      height,
    } as GraphicsIR
  },
})

type PreparedSubgraph = {
  id: string
  parentId?: string
  markParent: Group
  graphAttrs: GraphAttrs
  graphContext: StyleContext
  fontConfig: IFont
  graphLabel?: string
  minWidth: number
  paddingTop: number
}

type PreparedDotNode = {
  id: string
  parentId?: string
  markParent: Group
  nodeAttrs: NodeAttrs
  nodeStyleContext: StyleContext
  fontConfig: IFont
  label: string
  textDims: TSize
  baseWidth: number
  baseHeight: number
  layoutWidth: number
  layoutHeight: number
  shape: LayoutNodeInput['shape']
  rawShape?: string
  margin?: Partial<LayoutBoxSpacing>
}

type PreparedDotEdge = {
  id: string
  from: string
  to: string
  edgeGroup: Group
  attrs: EdgeAttrs
  edgeStyleContext: StyleContext
  graphFill?: string
  isInvisible: boolean
  labelSize?: TSize
}

class DOTDraw {
  drawnNodeIds = new Set<string>()
  edgeNodeIds = new Set<string>()
  layoutBounds: Bounds = { left: 0, right: 0, top: 0, bottom: 0, width: 0, height: 0 }

  private subgraphs = new Map<string, Subgraph>()
  private preparedSubgraphs: PreparedSubgraph[] = []
  private preparedNodes = new Map<string, PreparedDotNode>()
  private nodeOrder: string[] = []
  private preparedEdges: PreparedDotEdge[] = []
  private edgeSeq = 0

  constructor(
    public ir: DotIR,
    public conf: DOTConf,
    public rootMark: Group,
  ) {
    setDevGlobal('dotDraw', this)
  }

  draw() {
    const irGraph = this.ir.graph
    if (!irGraph) return

    const isOrtho = this.conf.edgeType === 'ortho'
    const isDirected = irGraph.type === 'digraph'

    const rootParentInfo: ParentInfo = {
      id: irGraph.id,
      mark: this.rootMark,
      isRoot: true,
      styleContexts: new StyleContexts(),
    }

    this.updateSubgraphMap()
    this.collectGraphAlike(irGraph, rootParentInfo, isOrtho)

    for (const edgeNodeId of this.edgeNodeIds) {
      if (!this.drawnNodeIds.has(edgeNodeId)) {
        this.collectNode(edgeNodeId, {}, rootParentInfo, isOrtho)
      }
    }

    // Build pure GraphLayoutInput
    const layoutNodes: LayoutNodeInput[] = [
      {
        id: irGraph.id,
        kind: 'group',
        width: 0,
        height: 0,
        isStructuralRoot: true,
      },
    ]

    for (const sub of this.preparedSubgraphs) {
      layoutNodes.push({
        id: sub.id,
        kind: 'group',
        parentId: sub.parentId,
        width: sub.minWidth,
        height: sub.paddingTop + 16,
        minWidth: sub.minWidth || undefined,
        headerHeight: sub.paddingTop || 14,
        padding: isOrtho
          ? {
              top: Math.max(20, sub.paddingTop + 12),
              right: 16,
              bottom: 16,
              left: 16,
            }
          : sub.paddingTop
          ? { top: sub.paddingTop, right: 0, bottom: 0, left: 0 }
          : undefined,
      })
    }

    for (const nodeId of this.nodeOrder) {
      const pn = this.preparedNodes.get(nodeId)
      if (!pn) continue
      layoutNodes.push({
        id: pn.id,
        kind: 'node',
        parentId: pn.parentId,
        width: pn.layoutWidth,
        height: pn.layoutHeight,
        shape: pn.shape,
        margin: pn.margin,
      })
    }

    const layoutEdges: LayoutEdgeInput[] = this.preparedEdges.map(pe => ({
      id: pe.id,
      from: pe.from,
      to: pe.to,
      invisible: pe.isInvisible,
      labelSize: pe.labelSize,
      startStubLength: 12,
      endStubLength: isDirected ? 18 : 12,
    }))

    const layoutInput: GraphLayoutInput = {
      direction: normalizeDirection(this.conf.layoutDirection),
      edgeRouting: this.conf.edgeType as EdgeRoutingMode,
      nodesep: this.conf.nodesep,
      edgesep: this.conf.edgesep,
      ranksep: this.conf.ranksep,
      orthoCornerRadius: this.conf.orthoCornerRadius,
      polylineGroupProxy: 'none',
      nodes: layoutNodes,
      edges: layoutEdges,
    }

    const layout = getLayoutSolver('dagre').solve(layoutInput)
    this.layoutBounds = layout.bounds

    // Emit subgraphs, nodes, edges, and outmost frame
    for (const sub of this.preparedSubgraphs) {
      const box = layout.nodes.get(sub.id)
      if (box) {
        this.emitSubgraph(sub, box)
      }
    }

    for (const nodeId of this.nodeOrder) {
      const pn = this.preparedNodes.get(nodeId)
      const box = layout.nodes.get(nodeId)
      if (pn && box) {
        this.emitNode(pn, box)
      }
    }

    for (const pe of this.preparedEdges) {
      if (pe.isInvisible) continue
      const edge = layout.edges.get(pe.id)
      if (edge) {
        this.emitEdge(pe, edge, isDirected, isOrtho)
      }
    }

    return this.drawOutmostFrame(rootParentInfo)
  }

  protected updateSubgraphMap() {
    const irGraph = this.ir.graph!
    this.subgraphs = new Map<string, Subgraph>()
    const dfs = (stmt: Stmt) => {
      if (stmt.type === 'subgraph') {
        this.subgraphs.set(stmt.id, stmt)
        for (const child of stmt.children) {
          dfs(child)
        }
      }
    }
    for (const child of irGraph.children) {
      dfs(child)
    }
  }

  protected collectGraphAlike(irGraph: Subgraph | DOTGraph, parentInfo: ParentInfo, isOrtho: boolean) {
    if (irGraph.attrs) {
      parentInfo.styleContexts.update(irGraph.attrs)
    }

    const graphContext = parentInfo.styleContexts.graph
    const fontConfig = this.getFontConfig(graphContext)
    const graphAttrs = irGraph.attrs?.graph || {}
    const graphLabel = graphAttrs.label

    if (!parentInfo.isRoot) {
      let minWidth = 0
      let paddingTop = 0
      if (graphLabel) {
        const dims = calculateTextDimensions(graphLabel, fontConfig)
        minWidth = dims.width + fontConfig.fontSize
        paddingTop = dims.height
      }
      this.preparedSubgraphs.push({
        id: irGraph.id,
        parentId: parentInfo.parentId,
        markParent: parentInfo.mark,
        graphAttrs,
        graphContext,
        fontConfig,
        graphLabel,
        minWidth,
        paddingTop,
      })
    }

    irGraph.children.forEach(child => {
      switch (child.type) {
        case 'node_stmt': {
          this.collectNodeStmt(child, parentInfo, isOrtho)
          break
        }
        case 'edge_stmt': {
          this.collectEdgeStmt(child, parentInfo)
          break
        }
        case 'subgraph': {
          const childGroup = makeEmptyGroup()
          parentInfo.mark.children.push(childGroup)
          const newParentInfo: ParentInfo = {
            id: child.id,
            mark: childGroup,
            styleContexts: parentInfo.styleContexts.spawn(),
            parentId: irGraph.id,
          }
          this.collectGraphAlike(child, newParentInfo, isOrtho)
          break
        }
      }
    })
  }

  protected collectNodeStmt(stmt: NodeStmt, parentInfo: ParentInfo, isOrtho: boolean) {
    const { nodeId } = stmt
    this.collectNode(nodeId.id, stmt.attrs, parentInfo, isOrtho)
    this.drawnNodeIds.add(nodeId.id)
  }

  protected collectNode(name: string, nodeAttrs: NodeAttrs = {}, parentInfo: ParentInfo, isOrtho: boolean) {
    if (this.subgraphs.has(name)) return

    const label = nodeAttrs.label || name
    const nodeStyleContext = parentInfo.styleContexts.node
    const fontConfig = this.getFontConfig(nodeStyleContext)
    const textDims = getTextDimensionsInPresicion(label, fontConfig)
    const baseWidth = textDims.width + this.conf.nodePadding * 2
    const baseHeight = textDims.height + this.conf.nodePadding * 2
    const rawShape = nodeAttrs.shape || (nodeStyleContext.getValue('shape') as string | undefined)
    const shape = mapDotShape(rawShape)
    const orthoSize = isOrtho
      ? computeOrthoShapeSize(shape, textDims, Math.floor(baseWidth), Math.floor(baseHeight))
      : { width: baseWidth, height: baseHeight }

    const rawMargins = nodeLayoutAttrMapper(nodeAttrs, nodeStyleContext)
    const margin: Partial<LayoutBoxSpacing> = {}
    if (rawMargins.margint !== undefined) margin.top = Number(rawMargins.margint)
    if (rawMargins.marginb !== undefined) margin.bottom = Number(rawMargins.marginb)
    if (rawMargins.marginl !== undefined) margin.left = Number(rawMargins.marginl)
    if (rawMargins.marginr !== undefined) margin.right = Number(rawMargins.marginr)

    if (!this.preparedNodes.has(name)) {
      this.nodeOrder.push(name)
    }

    this.preparedNodes.set(name, {
      id: name,
      parentId: parentInfo.id,
      markParent: parentInfo.mark,
      nodeAttrs,
      nodeStyleContext,
      fontConfig,
      label,
      textDims,
      baseWidth,
      baseHeight,
      layoutWidth: orthoSize.width,
      layoutHeight: orthoSize.height,
      shape,
      rawShape,
      margin: Object.keys(margin).length > 0 ? margin : undefined,
    })
  }

  protected collectEdgeStmt(stmt: EdgeStmt, parentInfo: ParentInfo) {
    const { edge_list, attrs = {} } = stmt
    const tuples = zipTuple(edge_list.slice(0, edge_list.length - 1), edge_list.slice(1))
    const edgeGroup = makeEmptyGroup()
    const graphAttrs = graphAttrMapper({}, parentInfo.styleContexts.graph)
    parentInfo.mark.children.push(edgeGroup)

    const edgeStyleContext = parentInfo.styleContexts.edge
    const edgeStyle = attrs.style || edgeStyleContext.getValue('style')
    const isInvisible = edgeStyle === 'invis'
    const fontConfig = this.getFontConfig(edgeStyleContext)
    const labelSize = attrs.label ? calculateTextDimensions(attrs.label, fontConfig) : undefined

    tuples.forEach(([v1, v2]) => {
      this.edgeNodeIds.add(v1.id)
      this.edgeNodeIds.add(v2.id)
      const edgeId = `dot-edge-${++this.edgeSeq}`
      this.preparedEdges.push({
        id: edgeId,
        from: v1.id,
        to: v2.id,
        edgeGroup,
        attrs,
        edgeStyleContext,
        graphFill: graphAttrs.fill,
        isInvisible,
        labelSize,
      })
    })
  }

  private emitSubgraph(sub: PreparedSubgraph, box: PositionedBox) {
    const data = { x: box.x, y: box.y, width: box.width, height: box.height } as LayoutNode
    const rectGeometry = floorValues(TRANSFORM_GRAPH.graphNodeToRectStart(data))
    const graphStyle = graphAttrMapper(sub.graphAttrs, sub.graphContext)
    const subGraphRect = makeMark('rect', {
      ...rectGeometry,
      stroke: this.conf.nodeBorderColor,
      ...graphStyle,
    })
    sub.markParent.children.unshift(subGraphRect)

    if (sub.graphLabel) {
      const labelPoint = { x: box.x, y: box.y - box.height / 2 }
      const labelMark = makeTextAtPoint(sub.graphLabel, labelPoint, {
        textBaseline: 'hanging',
        ...sub.fontConfig,
        fill: this.conf.labelTextColor,
        ...graphLabelAttrMapper(sub.graphAttrs, sub.graphContext),
      })
      sub.markParent.children.push(labelMark)
    }
  }

  private emitNode(pn: PreparedDotNode, box: PositionedBox) {
    const edgeStyle = pn.nodeAttrs.style || pn.nodeStyleContext.getValue('style')
    let lineDash: number[] | null = null
    let lineWidth = DEFAULT_LINE_WIDTH
    if (edgeStyle === 'dashed') {
      lineDash = DASHED_LINE_DASH.slice()
    } else if (edgeStyle === 'dotted') {
      lineDash = DOTTED_LINE_DASH.slice()
    } else if (edgeStyle === 'bold') {
      lineWidth = BOLD_LINE_WIDTH
    }

    const data = {
      x: box.x,
      y: box.y,
      width: pn.baseWidth,
      height: pn.baseHeight,
    } as LayoutNode

    const nodeShapeResult = drawNodeShape({
      data,
      shape: pn.rawShape || '',
      textDims: pn.textDims,
      markAttrs: {
        stroke: this.conf.nodeBorderColor,
        radius: this.conf.nodeBorderRadius,
        lineDash,
        lineWidth,
        ...nodeAttrsToStyle(pn.nodeAttrs, pn.nodeStyleContext),
      },
    })

    const textMark = makeMark('text', {
      text: pn.label,
      x: box.x,
      y: box.y,
      fill: this.conf.labelTextColor,
      ...pn.fontConfig,
      ...nodeAttrsToLabelStyle(pn.nodeAttrs, pn.nodeStyleContext),
      textAlign: 'center',
      textBaseline: 'middle',
    })
    pn.markParent.children.push(nodeShapeResult.containerNode, textMark)
  }

  private emitEdge(pe: PreparedDotEdge, edge: PositionedEdge, isDirected: boolean, isOrtho: boolean) {
    if (edge.points.length < 2) return
    const { conf } = this
    const edgeStyle = pe.attrs.style || pe.edgeStyleContext.getValue('style')
    const endClearance = isDirected ? 18 : 12
    const path = buildEdgePath(edge.points, conf.edgeType, {
      cornerRadius: conf.orthoCornerRadius,
      startClearance: 12,
      endClearance,
    })
    const pathAttrs = edgeAttrsToStyle(pe.attrs, pe.edgeStyleContext)

    let lineDash: number[] | null = null
    let lineWidth = DEFAULT_LINE_WIDTH
    if (edgeStyle === 'dashed') {
      lineDash = DASHED_LINE_DASH.slice()
    } else if (edgeStyle === 'dotted') {
      lineDash = DOTTED_LINE_DASH.slice()
    } else if (edgeStyle === 'bold') {
      lineWidth = BOLD_LINE_WIDTH
    }

    const pathMark = makeMark('path', {
      path,
      stroke: conf.edgeColor,
      lineDash,
      lineWidth,
      ...pathAttrs,
    })
    pe.edgeGroup.children.push(pathMark)

    if (isDirected) {
      const lastPoint = last(edge.points)!
      const arrowDirection = isOrtho
        ? edge.targetNormalRad + Math.PI
        : calcDirection(edge.points[edge.points.length - 2], lastPoint)
      const arrowHeadType: DOTArrowType =
        pe.attrs.arrowhead || (pe.edgeStyleContext.getValue('arrowhead') as DOTArrowType) || 'normal'
      const arrowMark = drawArrowTo(lastPoint, 8, arrowDirection, {
        type: ARROW_TYPE_MAP[arrowHeadType] || 'triangle',
        color: pathAttrs.stroke || conf.edgeColor,
        bgColor: pe.graphFill || conf.backgroundColor,
      })
      pe.edgeGroup.children.push(arrowMark)
    }

    const anchorPoint = edge.labelCenter || edge.points[1] || edge.points[0]
    if (pe.attrs.label && anchorPoint) {
      const textColor = pe.attrs.fontcolor || conf.labelTextColor
      const labelMark = makeMark(
        'text',
        {
          text: pe.attrs.label,
          id: [pe.from, pe.to].join('-'),
          textAlign: 'center',
          textBaseline: 'middle',
          ...anchorPoint,
          fill: textColor,
          ...this.getFontConfig(pe.edgeStyleContext),
        },
        { class: 'activity__edge-label' },
      )
      pe.edgeGroup.children.push(labelMark)
    }
  }

  protected drawOutmostFrame(parentInfo: ParentInfo) {
    const irGraph = this.ir.graph
    if (!irGraph?.attrs?.graph) return
    const graphAttrs = irGraph.attrs.graph
    const conf = this.conf
    const bounds = this.layoutBounds
    let frameRect: Rect | undefined
    const graphContext = parentInfo.styleContexts.graph
    if (graphAttrs.bgcolor) {
      const graphStyle = graphAttrMapper(graphAttrs, graphContext)
      frameRect = makeMark(
        'rect',
        {
          ...pick(bounds, ['width', 'height']),
          ...graphStyle,
          stroke: 'transparent',
        },
        { class: 'dot__frame-bg' },
      )
      parentInfo.mark.children.unshift(frameRect)
    }

    const label = graphAttrs.label
    let labelHeight = 0
    if (label) {
      const fontConfig = this.getFontConfig(graphContext)
      const labelPoint = { x: bounds.left + bounds.width / 2, y: bounds.bottom }
      labelHeight = calculateTextDimensions(label, fontConfig).height
      const labelMark = makeTextAtPoint(label, labelPoint, {
        textBaseline: 'hanging',
        ...fontConfig,
        fill: conf.labelTextColor,
        ...graphLabelAttrMapper(graphAttrs, graphContext),
      })
      parentInfo.mark.children.push(labelMark)
    }

    return {
      labelHeight,
      frameRect,
    }
  }

  protected getFontConfig(styleContext?: StyleContext) {
    const fontsizeStr = styleContext?.getValue('fontsize') as unknown as string
    return {
      fontSize: (fontsizeStr && parseFloat(fontsizeStr)) || this.conf.fontSize,
      fontFamily: styleContext?.getValue('fontname') || this.conf.fontFamily,
      fontWeight: this.conf.fontWeight,
    } as IFont
  }
}

function zipTuple<T1, T2>(arr1: T1[], arr2: T2[]) {
  const output: Array<[T1, T2]> = []
  for (let i = 0; i < arr1.length; i++) {
    if (i < arr2.length) {
      output.push([arr1[i], arr2[i]])
    }
  }
  return output
}

function makeAttrMapper<RawAttrs, ResultAttrs = MarkAttrs>(mapping: Record<string, keyof ResultAttrs>) {
  return (input: RawAttrs, styleContext: StyleContext | null) => {
    const attrs: Mark['attrs'] = {}
    for (const [nodeKey, attrKey] of Object.entries(mapping)) {
      const v = input[nodeKey] || styleContext?.getValue(nodeKey)
      if (v) {
        attrs[attrKey as any] = v
      }
    }
    return attrs
  }
}

const NODE_ATTR_MAP = {
  color: 'stroke',
  bgcolor: 'fill',
}
const nodeAttrMapper = makeAttrMapper<NodeAttrs>(NODE_ATTR_MAP)
function nodeAttrsToStyle(nodeAttrs: NodeAttrs, styleContext: StyleContext): Mark['attrs'] {
  return nodeAttrMapper(nodeAttrs, styleContext)
}

const NODE_LABEL_ATTR_MAP = {
  fontcolor: 'fill',
}
const nodeLabelAttrMapper = makeAttrMapper<NodeAttrs>(NODE_LABEL_ATTR_MAP)
function nodeAttrsToLabelStyle(nodeAttrs: NodeAttrs, styleContext: StyleContext): Mark['attrs'] {
  return nodeLabelAttrMapper(nodeAttrs, styleContext)
}

const nodeLayoutAttrMapper = makeAttrMapper<NodeAttrs>({
  margint: 'margint',
  marginb: 'marginb',
  marginl: 'marginl',
  marginr: 'marginr',
})

const EDGE_ATTR_MAP = {
  color: 'stroke',
}
const edgeAttrMapper = makeAttrMapper<EdgeAttrs>(EDGE_ATTR_MAP)
function edgeAttrsToStyle(edgeAttrs: EdgeAttrs, styleContext: StyleContext): Mark['attrs'] {
  return edgeAttrMapper(edgeAttrs, styleContext)
}

const GRAPH_ATTR_MAP: Partial<Record<keyof GraphAttrs, keyof MarkAttrs>> = {
  color: 'stroke',
  bgcolor: 'fill',
}
const graphAttrMapper = makeAttrMapper<GraphAttrs>(GRAPH_ATTR_MAP)

const graphLabelAttrMapper = makeAttrMapper<GraphAttrs>({
  ...NODE_LABEL_ATTR_MAP,
})

const ARROW_TYPE_MAP: Record<DOTArrowType, ArrowType> = {
  normal: 'triangle',
  box: 'box',
  obox: 'obox',
  dot: 'dot',
  odot: 'odot',
  open: 'default',
  diamond: 'diamond',
  ediamond: 'ediamond',
}

export default artist
