import { stringCellWidth } from '@pintora/core'
import type { TextEndpointMarker } from '@pintora/core'
import type {
  CompartmentSection,
  GraphScene,
  MeasuredEdge,
  MeasuredGraphScene,
  MeasuredNode,
  MeasuredNote,
} from './types'

export function normalizeGraphDirection(dir?: string): 'TB' | 'BT' | 'LR' | 'RL' {
  if (dir === 'LR' || dir === 'RL' || dir === 'BT' || dir === 'TB') return dir
  return 'TB'
}

export function endpointMarkerSpan(marker?: TextEndpointMarker): 0 | 1 | 2 {
  if (!marker || marker === 'none') return 0
  if (
    marker === 'triangle' ||
    marker === 'er-one' ||
    marker === 'er-one-many' ||
    marker === 'er-zero-one' ||
    marker === 'er-zero-many'
  ) {
    return 2
  }
  return 1
}

export function minWallSpan(edgeCount: number): number {
  return edgeCount <= 1 ? 3 : 2 * edgeCount + 1
}

function measureCompartments(
  sections: CompartmentSection[],
  minWidth?: number,
): { width: number; height: number; colWidths: number[]; nonEmptySections: CompartmentSection[] } {
  const nonEmptySections = sections.filter(s => s.rows.length > 0)
  const colWidths: number[] = []

  for (const section of nonEmptySections) {
    for (const row of section.rows) {
      if (row.kind === 'columns') {
        row.cells.forEach((cell, idx) => {
          const w = stringCellWidth(cell.text)
          colWidths[idx] = Math.max(colWidths[idx] ?? 0, w)
        })
      }
    }
  }

  let maxRowWidth = 1
  let totalRows = 0
  for (const section of nonEmptySections) {
    totalRows += section.rows.length
    for (const row of section.rows) {
      if (row.kind === 'single') {
        maxRowWidth = Math.max(maxRowWidth, stringCellWidth(row.text))
      } else {
        const colGap = row.colGap ?? 2
        const rowWidth =
          row.cells.reduce((sum, _cell, idx) => sum + (colWidths[idx] ?? 0), 0) +
          colGap * Math.max(0, row.cells.length - 1)
        maxRowWidth = Math.max(maxRowWidth, rowWidth)
      }
    }
  }

  const dividerCount = Math.max(0, nonEmptySections.length - 1)
  const width = Math.max(minWidth ?? 8, maxRowWidth + 4)
  const height = Math.max(3, totalRows + dividerCount + 2)

  return { width, height, colWidths, nonEmptySections }
}

/**
 * Stage 1: Measure intrinsic integer cell sizes for all nodes, compartments, groups, notes, and edges.
 */
export function measureGraphScene(scene: GraphScene): MeasuredGraphScene {
  const nodes: MeasuredNode[] = []
  const nodeMap = new Map<string, MeasuredNode>()

  for (const node of scene.nodes) {
    let measured: MeasuredNode
    if (node.kind === 'box') {
      const contentWidth = Math.max(1, ...node.lines.map(l => stringCellWidth(l)))
      if (node.borderless) {
        measured = {
          node,
          width: Math.max(node.minWidth ?? 1, contentWidth),
          height: Math.max(1, node.lines.length),
        }
      } else {
        measured = {
          node,
          width: Math.max(node.minWidth ?? 5, contentWidth + 4),
          height: Math.max(3, node.lines.length + 2),
        }
      }
    } else if (node.kind === 'compartments') {
      const { width, height, colWidths, nonEmptySections } = measureCompartments(node.sections, node.minWidth)
      measured = {
        node,
        width,
        height,
        colWidths,
        nonEmptySections,
      }
    } else {
      const headerRows = 1 + (node.sublabel ? 1 : 0)
      const labelW = stringCellWidth(node.label)
      const subW = node.sublabel ? stringCellWidth(node.sublabel) : 0
      measured = {
        node,
        width: Math.max(10, labelW + 4, subW + 4),
        height: headerRows + 2,
        headerRows,
      }
    }
    if (nodeMap.has(node.id)) {
      const existingIdx = nodes.findIndex(existing => existing.node.id === node.id)
      if (existingIdx !== -1) nodes.splice(existingIdx, 1)
    }
    nodes.push(measured)
    nodeMap.set(node.id, measured)
  }

  const notes: MeasuredNote[] = []
  const notesByTarget = new Map<string, MeasuredNote[]>()
  for (const note of scene.notes) {
    const contentWidth = Math.max(1, ...note.lines.map(l => stringCellWidth(l)))
    const measuredNote: MeasuredNote = {
      note,
      width: Math.max(5, contentWidth + 4),
      height: Math.max(3, note.lines.length + 2),
    }
    notes.push(measuredNote)
    const list = notesByTarget.get(note.targetId) ?? []
    list.push(measuredNote)
    notesByTarget.set(note.targetId, list)
  }

  const edges: MeasuredEdge[] = []
  let maxMarkerSpan = 1

  const inDegree = new Map<string, number>()
  const outDegree = new Map<string, number>()

  for (const edge of scene.edges) {
    const startSpan = endpointMarkerSpan(edge.startMarker)
    const endSpan = endpointMarkerSpan(edge.endMarker)
    const labelWidth = edge.label ? stringCellWidth(edge.label) : 0
    edges.push({ edge, startSpan, endSpan, labelWidth })

    if (edge.stroke !== 'invis') {
      maxMarkerSpan = Math.max(maxMarkerSpan, startSpan, endSpan)
      if (edge.from === edge.to) {
        outDegree.set(edge.from, (outDegree.get(edge.from) ?? 0) + 1)
        inDegree.set(edge.to, (inDegree.get(edge.to) ?? 0) + 1)
      } else {
        outDegree.set(edge.from, (outDegree.get(edge.from) ?? 0) + 1)
        inDegree.set(edge.to, (inDegree.get(edge.to) ?? 0) + 1)
      }
    }
  }

  // Multi-edge port capacity sizing: size using total incident degree so even if
  // incoming and outgoing edges land on the same wall, distinct non-corner ports fit.
  const isHorizontalFlow = scene.direction === 'LR' || scene.direction === 'RL'
  for (const m of nodes) {
    if (m.node.kind === 'group') continue
    if (m.node.kind === 'box' && m.node.borderless) continue
    const totalDeg = (inDegree.get(m.node.id) ?? 0) + (outDegree.get(m.node.id) ?? 0)
    if (totalDeg >= 2) {
      const required = minWallSpan(totalDeg)
      if (isHorizontalFlow) {
        m.height = Math.max(m.height, required)
      } else {
        m.width = Math.max(m.width, required)
      }
    }
  }

  return {
    scene,
    nodes,
    nodeMap,
    notes,
    notesByTarget,
    edges,
    maxMarkerSpan,
  }
}
