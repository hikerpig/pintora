import type { IDiagramTextArtist, TextArtistOptions, TextDiagramPlan, TextEndpointMarker } from '@pintora/core'
import { compileGraphSceneToTextPlan } from '../util/graph-scene'
import type {
  CompartmentCell,
  CompartmentSection,
  GraphScene,
  GraphSceneEdge,
  GraphSceneNode,
} from '../util/graph-scene'
import { ErConf, getConf } from './config'
import { Cardinality, ErDiagramIR, Identification } from './db'

const ER_CARDINALITY_MARKER: Record<Cardinality, TextEndpointMarker> = {
  [Cardinality.ONLY_ONE]: 'er-one',
  [Cardinality.ZERO_OR_ONE]: 'er-zero-one',
  [Cardinality.ONE_OR_MORE]: 'er-many',
  [Cardinality.MORE]: 'er-many',
  [Cardinality.ZERO_OR_MORE]: 'er-zero-many',
}

const ER_IDENTIFICATION_STROKE: Record<Identification, 'solid' | 'dashed'> = {
  [Identification.IDENTIFYING]: 'solid',
  [Identification.NON_IDENTIFYING]: 'dashed',
}

function mapLayoutDirection(dir?: string): GraphScene['direction'] {
  if (dir === 'LR' || dir === 'RL' || dir === 'BT' || dir === 'TB') return dir
  return 'TB'
}

export function erIRToGraphScene(ir: ErDiagramIR, conf: ErConf): GraphScene {
  const nodes: GraphSceneNode[] = []

  for (const entity of Object.values(ir.entities)) {
    const sections: CompartmentSection[] = [
      {
        rows: [{ kind: 'single', text: entity.name, align: 'center' }],
      },
    ]

    if (entity.attributes.length > 0) {
      const hasKey = entity.attributes.some(a => Boolean(a.attributeKey))
      const hasComment = entity.attributes.some(a => Boolean(a.comment))
      sections.push({
        rows: entity.attributes.map(attr => {
          const cells: CompartmentCell[] = [
            { text: attr.attributeType || '', align: 'left' },
            { text: attr.attributeName || '', align: 'left' },
          ]
          if (hasKey) {
            cells.push({ text: attr.attributeKey || '', align: 'left' })
          }
          if (hasComment) {
            cells.push({ text: attr.comment || '', align: 'left' })
          }
          return { kind: 'columns', cells, colGap: 2 }
        }),
      })
    }

    nodes.push({
      kind: 'compartments',
      id: entity.name,
      sections,
    })
  }

  const edges: GraphSceneEdge[] = []

  ir.relationships.forEach((rel, idx) => {
    edges.push({
      id: `er-rel-${idx}`,
      from: rel.entityA,
      to: rel.entityB,
      stroke: ER_IDENTIFICATION_STROKE[rel.relSpec.relType],
      startMarker: ER_CARDINALITY_MARKER[rel.relSpec.cardB],
      endMarker: ER_CARDINALITY_MARKER[rel.relSpec.cardA],
      label: rel.roleA || undefined,
    })
  })

  ir.inheritances.forEach((inh, idx) => {
    edges.push({
      id: `er-inh-${idx}`,
      from: inh.sub,
      to: inh.sup,
      stroke: 'solid',
      endMarker: 'triangle',
      label: 'ISA',
      splitWithDummy: true,
    })
  })

  return {
    title: ir.title,
    direction: mapLayoutDirection(conf.layoutDirection),
    nodes,
    notes: [],
    edges,
  }
}

export const erTextArtist: IDiagramTextArtist<ErDiagramIR, ErConf> = {
  drawText(ir: ErDiagramIR, config?: ErConf, opts?: TextArtistOptions): TextDiagramPlan {
    const conf = getConf(ir, config)
    const scene = erIRToGraphScene(ir, conf)
    return compileGraphSceneToTextPlan(scene, opts)
  },
}

export default erTextArtist
