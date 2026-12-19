import type { IDiagramTextArtist, TextArtistOptions, TextDiagramPlan } from '@pintora/core'
import { compileGraphSceneToTextPlan } from '../util/graph-scene'
import type { GraphScene, GraphSceneEdge, GraphSceneNode } from '../util/graph-scene'
import { ComponentConf, getConf } from './config'
import { ComponentDiagramIR, LineType } from './db'

const COMPONENT_LINE_STYLE: Record<LineType, { stroke: 'solid' | 'dashed'; hasArrow: boolean }> = {
  [LineType.SOLID_ARROW]: { stroke: 'solid', hasArrow: true },
  [LineType.DOTTED_ARROW]: { stroke: 'dashed', hasArrow: true },
  [LineType.STRAIGHT]: { stroke: 'solid', hasArrow: false },
  [LineType.DOTTED]: { stroke: 'dashed', hasArrow: false },
}

export function componentIRToGraphScene(ir: ComponentDiagramIR, conf: ComponentConf): GraphScene {
  const parentMap = new Map<string, string>()
  for (const grp of Object.values(ir.groups)) {
    for (const child of grp.children) {
      if ('name' in child) {
        parentMap.set(child.name, grp.name)
      }
    }
  }

  const nodes: GraphSceneNode[] = []

  // Keep node insertion order aligned with SVG artist (components -> interfaces -> groups)
  // so Dagre resolves same-rank ordering consistently across SVG and text outputs.
  for (const comp of Object.values(ir.components)) {
    const label = comp.label || comp.name
    nodes.push({
      kind: 'box',
      id: comp.name,
      parentId: parentMap.get(comp.name) ?? comp.parent,
      lines: label.split('\n'),
    })
  }

  for (const interf of Object.values(ir.interfaces)) {
    const label = interf.label || interf.name
    nodes.push({
      kind: 'box',
      id: interf.name,
      parentId: parentMap.get(interf.name) ?? interf.parent,
      lines: [`() ${label}`],
      borderless: true,
    })
  }

  for (const group of Object.values(ir.groups)) {
    const label = group.label || group.name
    const sublabel = !conf.hideGroupType && group.groupType ? `[${group.groupType}]` : undefined
    nodes.push({
      kind: 'group',
      id: group.name,
      parentId: parentMap.get(group.name) ?? group.parent,
      label,
      sublabel,
      stroke: 'dashed',
    })
  }

  const edges: GraphSceneEdge[] = ir.relationships.map((rel, idx) => {
    const style = COMPONENT_LINE_STYLE[rel.line.lineType]
    const isReversed = Boolean(rel.line.isReversed)
    return {
      id: `comp-rel-${idx}`,
      from: rel.from.name,
      to: rel.to.name,
      stroke: style.stroke,
      startMarker: style.hasArrow && isReversed ? 'arrow' : undefined,
      endMarker: style.hasArrow && !isReversed ? 'arrow' : undefined,
      label: rel.message || undefined,
    }
  })

  return {
    title: ir.title,
    direction: 'TB',
    nodes,
    notes: [],
    edges,
  }
}

export const componentTextArtist: IDiagramTextArtist<ComponentDiagramIR, ComponentConf> = {
  drawText(ir: ComponentDiagramIR, config?: ComponentConf, opts?: TextArtistOptions): TextDiagramPlan {
    const conf = getConf(ir, config)
    const scene = componentIRToGraphScene(ir, conf)
    return compileGraphSceneToTextPlan(scene, opts)
  },
}

export default componentTextArtist
