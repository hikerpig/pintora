import { logger } from '@pintora/core'
import type { IDiagramTextArtist, TextArtistOptions, TextDiagramPlan, TextEndpointMarker } from '@pintora/core'
import { compileGraphSceneToTextPlan } from '../util/graph-scene'
import type { GraphScene, GraphSceneBoxNode, GraphSceneEdge, GraphSceneNode } from '../util/graph-scene'
import { DOTConf, getConf } from './config'
import type { DOTArrowType, DOTGraph, DOTShapeType, DotIR, EdgeStyle, NodeStyle, Stmt, Subgraph } from './db'
import { StyleContexts } from './style-contexts'

const DOT_SHAPE_MAP: Record<DOTShapeType, { cornerStyle?: 'sharp' | 'round' | 'sloped'; borderless?: boolean }> = {
  box: { cornerStyle: 'sharp' },
  ellipse: { cornerStyle: 'round' },
  circle: { cornerStyle: 'round' },
  diamond: { cornerStyle: 'sloped' },
  plaintext: { borderless: true },
}

const DOT_NODE_STYLE_MAP: Record<NodeStyle, 'solid' | 'dashed'> = {
  solid: 'solid',
  bold: 'solid',
  dashed: 'dashed',
  dotted: 'dashed',
}

const DOT_EDGE_STYLE_MAP: Record<EdgeStyle, 'solid' | 'dashed' | 'invis'> = {
  solid: 'solid',
  bold: 'solid',
  dashed: 'dashed',
  dotted: 'dashed',
  invis: 'invis',
}

const DOT_ARROW_MARKER_MAP: Record<DOTArrowType, TextEndpointMarker> = {
  normal: 'arrow',
  open: 'open-arrow',
  diamond: 'diamond',
  ediamond: 'open-diamond',
  dot: 'circle',
  odot: 'circle',
  box: 'arrow',
  obox: 'open-arrow',
}

function mapLayoutDirection(dir?: string): GraphScene['direction'] {
  if (dir === 'LR' || dir === 'RL' || dir === 'BT' || dir === 'TB') return dir
  return 'TB'
}

export function dotIRToGraphScene(ir: DotIR, conf: DOTConf): GraphScene {
  const irGraph: DOTGraph | undefined = ir.graph
  if (!irGraph) {
    return {
      title: ir.title,
      direction: mapLayoutDirection(conf.layoutDirection),
      nodes: [],
      notes: [],
      edges: [],
    }
  }

  const isDirected = irGraph.type === 'digraph'
  const nodes: GraphSceneNode[] = []
  const nodeMap = new Map<string, GraphSceneNode>()
  const edges: GraphSceneEdge[] = []
  let subgraphCounter = 0
  let edgeCounter = 0

  const ensureNode = (
    id: string,
    parentId: string | undefined,
    styleContexts: StyleContexts,
    explicitAttrs?: { label?: string; shape?: DOTShapeType; style?: NodeStyle },
  ) => {
    const existing = nodeMap.get(id)
    const label = explicitAttrs?.label ?? styleContexts.node.getValue('label') ?? id
    const shape = explicitAttrs?.shape ?? styleContexts.node.getValue('shape')
    const style = explicitAttrs?.style ?? styleContexts.node.getValue('style')
    let shapeStyle: { cornerStyle?: 'sharp' | 'round' | 'sloped'; borderless?: boolean }
    if (shape) {
      if (shape in DOT_SHAPE_MAP) {
        shapeStyle = DOT_SHAPE_MAP[shape]
      } else {
        logger.warn(`[pintora] dot text renderer: unsupported shape "${shape}", falling back to box`)
        shapeStyle = { cornerStyle: 'sharp' }
      }
    } else {
      shapeStyle = { cornerStyle: 'sharp' }
    }
    const stroke = style && style in DOT_NODE_STYLE_MAP ? DOT_NODE_STYLE_MAP[style] : 'solid'

    if (existing) {
      if (existing.kind === 'box') {
        if (explicitAttrs?.label !== undefined) {
          existing.lines = String(explicitAttrs.label)
            .split('\\n')
            .flatMap(s => s.split('\n'))
        }
        if (explicitAttrs?.shape !== undefined && explicitAttrs.shape in DOT_SHAPE_MAP) {
          const s = DOT_SHAPE_MAP[explicitAttrs.shape]
          existing.cornerStyle = s.cornerStyle
          existing.borderless = s.borderless
        }
        if (explicitAttrs?.style !== undefined && explicitAttrs.style in DOT_NODE_STYLE_MAP) {
          existing.stroke = DOT_NODE_STYLE_MAP[explicitAttrs.style]
        }
      }
      return
    }

    const boxNode: GraphSceneBoxNode = {
      kind: 'box',
      id,
      parentId,
      lines: String(label)
        .split('\\n')
        .flatMap(s => s.split('\n')),
      stroke,
      cornerStyle: shapeStyle.cornerStyle,
      borderless: shapeStyle.borderless,
    }
    nodeMap.set(id, boxNode)
    nodes.push(boxNode)
  }

  const walkSubgraph = (sub: Subgraph, parentId: string | undefined, parentContexts: StyleContexts): string => {
    const id = sub.id || `subgraph_${++subgraphCounter}`
    const subContexts = parentContexts.spawn()
    if (sub.attrs) subContexts.update(sub.attrs)

    const label = sub.attrs?.graph?.label ?? sub.id ?? ''
    if (!nodeMap.has(id)) {
      const groupNode: GraphSceneNode = {
        kind: 'group',
        id,
        parentId,
        label: String(label),
        stroke: 'solid',
      }
      nodeMap.set(id, groupNode)
      nodes.push(groupNode)
    }

    walkChildren(sub.children, id, subContexts)
    return id
  }

  const walkChildren = (children: Stmt[], parentId: string | undefined, styleContexts: StyleContexts) => {
    for (const child of children) {
      if (child.type === 'node_stmt') {
        ensureNode(child.nodeId.id, parentId, styleContexts, child.attrs)
      } else if (child.type === 'subgraph') {
        walkSubgraph(child, parentId, styleContexts)
      } else if (child.type === 'edge_stmt') {
        const edgeStyleAttr = child.attrs?.style ?? styleContexts.edge.getValue('style')
        const stroke =
          edgeStyleAttr && edgeStyleAttr in DOT_EDGE_STYLE_MAP ? DOT_EDGE_STYLE_MAP[edgeStyleAttr] : 'solid'
        const arrowheadAttr = child.attrs?.arrowhead ?? styleContexts.edge.getValue('arrowhead')
        const endMarker: TextEndpointMarker | undefined = isDirected
          ? arrowheadAttr && arrowheadAttr in DOT_ARROW_MARKER_MAP
            ? DOT_ARROW_MARKER_MAP[arrowheadAttr]
            : 'arrow'
          : undefined
        const label = child.attrs?.label ?? styleContexts.edge.getValue('label')

        const endpointIds: string[] = []
        for (const item of child.edge_list) {
          if (item.type === 'node_id') {
            ensureNode(item.id, parentId, styleContexts)
            endpointIds.push(item.id)
          } else if (item.type === 'subgraph') {
            const subId = walkSubgraph(item, parentId, styleContexts)
            endpointIds.push(subId)
          }
        }

        for (let i = 0; i < endpointIds.length - 1; i++) {
          edges.push({
            id: `dot-edge-${++edgeCounter}`,
            from: endpointIds[i],
            to: endpointIds[i + 1],
            stroke,
            endMarker,
            label: label !== undefined ? String(label) : undefined,
          })
        }
      }
    }
  }

  const rootContexts = new StyleContexts()
  if (irGraph.attrs) rootContexts.update(irGraph.attrs)

  walkChildren(irGraph.children, undefined, rootContexts)

  const title = ir.title || irGraph.attrs?.graph?.label

  return {
    title: title ? String(title) : undefined,
    direction: mapLayoutDirection(conf.layoutDirection),
    nodes,
    notes: [],
    edges,
  }
}

export const dotTextArtist: IDiagramTextArtist<DotIR, DOTConf> = {
  drawText(ir: DotIR, config?: DOTConf, opts?: TextArtistOptions): TextDiagramPlan {
    const conf = getConf(ir, config)
    const scene = dotIRToGraphScene(ir, conf)
    return compileGraphSceneToTextPlan(scene, opts)
  },
}

export default dotTextArtist
