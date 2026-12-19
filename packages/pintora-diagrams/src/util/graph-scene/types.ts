import type { TextDiagramStroke, TextEndpointMarker } from '@pintora/core'
import type { LayoutGraph } from '../graph'

export type CompartmentCell = {
  text: string
  align?: 'left' | 'center' | 'right'
}

export type CompartmentRow =
  | { kind: 'single'; text: string; align?: 'left' | 'center' | 'right' }
  | { kind: 'columns'; cells: CompartmentCell[]; colGap?: number }

export type CompartmentSection = {
  rows: CompartmentRow[]
}

export type GraphSceneBoxNode = {
  kind: 'box'
  id: string
  parentId?: string
  lines: string[]
  stroke?: TextDiagramStroke
  cornerStyle?: 'sharp' | 'round' | 'sloped'
  borderless?: boolean
  minWidth?: number
}

export type GraphSceneCompartmentsNode = {
  kind: 'compartments'
  id: string
  parentId?: string
  sections: CompartmentSection[]
  minWidth?: number
}

export type GraphSceneGroupNode = {
  kind: 'group'
  id: string
  parentId?: string
  label: string
  sublabel?: string
  stroke?: TextDiagramStroke
}

export type GraphSceneNode = GraphSceneBoxNode | GraphSceneCompartmentsNode | GraphSceneGroupNode

export type GraphSceneNote = {
  id: string
  targetId: string
  placement: 'left' | 'right' | 'top' | 'bottom'
  lines: string[]
}

export type GraphSceneEdge = {
  id: string
  from: string
  to: string
  stroke: TextDiagramStroke | 'invis'
  startMarker?: TextEndpointMarker
  endMarker?: TextEndpointMarker
  label?: string
  startLabel?: string
  endLabel?: string
  splitWithDummy?: boolean
  bundleGroup?: string
}

export type GraphScene = {
  title?: string
  direction: 'TB' | 'BT' | 'LR' | 'RL'
  nodes: GraphSceneNode[]
  notes: GraphSceneNote[]
  edges: GraphSceneEdge[]
}

export type GridPoint = { x: number; y: number }

export type GridBox = {
  left: number
  top: number
  right: number
  bottom: number
  width: number
  height: number
  centerX: number
  centerY: number
}

export type MeasuredNode = {
  node: GraphSceneNode
  width: number
  height: number
  headerRows?: number
  colWidths?: number[]
  nonEmptySections?: CompartmentSection[]
}

export type MeasuredNote = {
  note: GraphSceneNote
  width: number
  height: number
}

export type MeasuredEdge = {
  edge: GraphSceneEdge
  startSpan: 0 | 1 | 2
  endSpan: 0 | 1 | 2
  labelWidth: number
}

export type MeasuredGraphScene = {
  scene: GraphScene
  nodes: MeasuredNode[]
  nodeMap: Map<string, MeasuredNode>
  notes: MeasuredNote[]
  notesByTarget: Map<string, MeasuredNote[]>
  edges: MeasuredEdge[]
  maxMarkerSpan: number
}

export type NoteEnvelope = {
  padLeft: number
  padRight: number
  padTop: number
  padBottom: number
  envWidth: number
  envHeight: number
  leftNotes: MeasuredNote[]
  rightNotes: MeasuredNote[]
  topNotes: MeasuredNote[]
  bottomNotes: MeasuredNote[]
}

export type SolvedEnvelopeGraph = {
  measured: MeasuredGraphScene
  graph: LayoutGraph
  envelopes: Map<string, NoteEnvelope>
  noteGap: number
  deferredEdges: MeasuredEdge[]
  deferredGroupEdges: MeasuredEdge[]
  dummyNodeIds: Map<string, string>
  directEdgeIds: Set<string>
}

export type UnpackedBoxScene = {
  solved: SolvedEnvelopeGraph
  nodeBoxes: Map<string, GridBox>
  noteBoxes: Map<string, GridBox>
}

export type RoutedEdge = {
  measuredEdge: MeasuredEdge
  route: GridPoint[]
  labelPoint?: GridPoint
  startLabelPoint?: GridPoint
  startLabelAlign?: 'left' | 'center' | 'right'
  endLabelPoint?: GridPoint
  endLabelAlign?: 'left' | 'center' | 'right'
}

export type RoutedGraphScene = {
  unpacked: UnpackedBoxScene
  routedEdges: RoutedEdge[]
}

export type CompactedGraphScene = {
  scene: GraphScene
  measured: MeasuredGraphScene
  nodeBoxes: Map<string, GridBox>
  noteBoxes: Map<string, GridBox>
  routedEdges: RoutedEdge[]
}
