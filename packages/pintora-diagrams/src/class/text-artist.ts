import type { IDiagramTextArtist, TextArtistOptions, TextDiagramPlan, TextEndpointMarker } from '@pintora/core'
import { compileGraphSceneToTextPlan } from '../util/graph-scene'
import type {
  CompartmentSection,
  GraphScene,
  GraphSceneEdge,
  GraphSceneNode,
  GraphSceneNote,
} from '../util/graph-scene'
import { ClassConf, getConf } from './config'
import { ClassIR, Note, Relation } from './db'
import { getClassRelationEndpoints } from './layout/relation'

const CLASS_RELATION_END_MARKER: Record<Relation, TextEndpointMarker> = {
  [Relation.INHERITANCE]: 'triangle',
  [Relation.COMPOSITION]: 'diamond',
  [Relation.AGGREGATION]: 'open-diamond',
  [Relation.ASSOCIATION]: 'arrow',
  [Relation.LINK]: 'none',
}

function mapNotePlacement(placement: string): GraphSceneNote['placement'] {
  switch (placement) {
    case 'LEFT_OF':
      return 'left'
    case 'RIGHT_OF':
      return 'right'
    case 'TOP_OF':
      return 'top'
    case 'BOTTOM_OF':
      return 'bottom'
    default:
      return 'right'
  }
}

function mapLayoutDirection(dir?: string): GraphScene['direction'] {
  if (dir === 'LR' || dir === 'RL' || dir === 'BT' || dir === 'TB') return dir
  return 'TB'
}

export function classIRToGraphScene(ir: ClassIR, conf: ClassConf): GraphScene {
  const nodes: GraphSceneNode[] = []
  const namespaceGroupIds = new Set<string>()

  for (const cls of Object.values(ir.classes)) {
    let parentId: string | undefined
    if (cls.namespace) {
      const nsGroupId = `ns:${cls.namespace}`
      if (!namespaceGroupIds.has(nsGroupId)) {
        namespaceGroupIds.add(nsGroupId)
        nodes.push({
          kind: 'group',
          id: nsGroupId,
          label: cls.namespace,
          stroke: 'dashed',
        })
      }
      parentId = nsGroupId
    }

    const headerRows: CompartmentSection['rows'] = []
    if (cls.annotation) {
      headerRows.push({ kind: 'single', text: `<<${cls.annotation}>>`, align: 'center' })
    }
    headerRows.push({ kind: 'single', text: cls.label || cls.name, align: 'center' })

    const fields = cls.members.filter(m => !m.isMethod)
    const methods = cls.members.filter(m => m.isMethod)

    const sections: CompartmentSection[] = [{ rows: headerRows }]
    if (fields.length > 0) {
      sections.push({
        rows: fields.map(f => ({ kind: 'single', text: f.raw, align: 'left' })),
      })
    }
    if (methods.length > 0) {
      sections.push({
        rows: methods.map(m => ({ kind: 'single', text: m.raw, align: 'left' })),
      })
    }

    nodes.push({
      kind: 'compartments',
      id: cls.fullName,
      parentId,
      sections,
    })
  }

  const notes: GraphSceneNote[] = ir.notes
    .filter((note: Note) => Boolean(note.target && ir.classes[note.target]))
    .map((note: Note, idx: number) => ({
      id: note.id || `note-${idx}`,
      targetId: note.target!,
      placement: mapNotePlacement(note.placement),
      lines: note.text.split('\n').map(l => l.trimEnd()),
    }))

  const edges: GraphSceneEdge[] = ir.relations.map((rel, idx) => {
    const endpoints = getClassRelationEndpoints(rel)
    const endMarker = CLASS_RELATION_END_MARKER[rel.relation]
    return {
      id: `class-rel-${idx}`,
      from: endpoints.sourceId,
      to: endpoints.targetId,
      stroke: rel.dashed ? 'dashed' : 'solid',
      endMarker: endMarker === 'none' ? undefined : endMarker,
      label: rel.label,
      startLabel: endpoints.startLabel,
      endLabel: endpoints.endLabel,
      splitWithDummy: true,
    }
  })

  return {
    title: ir.title,
    direction: mapLayoutDirection(conf.layoutDirection),
    nodes,
    notes,
    edges,
  }
}

export const classTextArtist: IDiagramTextArtist<ClassIR, ClassConf> = {
  drawText(ir: ClassIR, config?: ClassConf, opts?: TextArtistOptions): TextDiagramPlan {
    const conf = getConf(ir, config)
    const scene = classIRToGraphScene(ir, conf)
    return compileGraphSceneToTextPlan(scene, opts)
  },
}

export default classTextArtist
