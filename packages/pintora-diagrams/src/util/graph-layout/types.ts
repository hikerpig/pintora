import type { Bounds, Point, TSize } from '@pintora/core'

export type LayoutDirection = 'TB' | 'BT' | 'LR' | 'RL'
export type EdgeRoutingMode = 'polyline' | 'curved' | 'ortho'
export type PortSide = 'N' | 'S' | 'E' | 'W'

export type LayoutPortSpec = {
  id?: string
  side?: PortSide | 'AUTO'
  /** Optional fixed offset along the wall from top/left (unlocks future ER row ports) */
  offset?: number
}

export type LayoutBoxSpacing = {
  top: number
  right: number
  bottom: number
  left: number
}

export type LayoutNodeInput = {
  id: string
  kind: 'node' | 'group'
  parentId?: string
  width: number
  height: number
  padding?: LayoutBoxSpacing
  margin?: Partial<LayoutBoxSpacing>
  minWidth?: number
  outerWidth?: number
  outerHeight?: number
  /** Optional header anchor Y-offset from group top (used for child-parent polyline anchor & group padding) */
  headerHeight?: number
  /** True for structural wrapper containers (e.g. DOT root graph) that have no visible box */
  isStructuralRoot?: boolean
  shape?: 'rect' | 'diamond' | 'ellipse' | 'circle' | 'plaintext'
}

export type LayoutAttachedNoteInput = {
  id: string
  targetId: string
  placement: 'left' | 'right' | 'top' | 'bottom'
  width: number
  height: number
  margin: number
}

export type LayoutEdgeInput = {
  id: string
  from: string
  to: string
  sourcePort?: LayoutPortSpec
  targetPort?: LayoutPortSpec
  startStubLength?: number
  endStubLength?: number
  labelSize?: TSize
  startLabelSize?: TSize
  endLabelSize?: TSize
  bundleGroup?: string
  /** Used only when edgeRouting !== 'ortho' to preserve legacy 2-segment dummy polyline behavior */
  polylineSplitWithDummy?: boolean
  /** Optional padding added to dummy node in polylineSplitWithDummy mode */
  dummyLabelPadding?: TSize
  labelpos?: 'l' | 'r' | 'c'
  weight?: number
  invisible?: boolean
  minlen?: number
}

export type GraphLayoutInput = {
  direction: LayoutDirection
  edgeRouting: EdgeRoutingMode
  nodesep: number
  edgesep: number
  ranksep: number
  orthoTrackGap?: number
  orthoCornerRadius?: number
  portCornerInset?: number
  /** Passes avoid_label_on_border to Dagre in polyline/curved mode */
  avoidLabelOnBorder?: boolean
  /** Preserves Dagre's built-in rankdir default when diagram config omits layoutDirection (e.g. component polyline) */
  useDefaultRankdir?: boolean
  /** Controls non-ortho group ranking proxy strategy ('first-child' for component, 'none' for dot) */
  polylineGroupProxy?: 'first-child' | 'none'
  nodes: LayoutNodeInput[]
  notes?: LayoutAttachedNoteInput[]
  edges: LayoutEdgeInput[]
}

export type PositionedBox = {
  id: string
  x: number
  y: number
  left: number
  top: number
  right: number
  bottom: number
  width: number
  height: number
}

export type PositionedLabelAnchor = {
  point: Point
  textAlign: 'left' | 'center' | 'right'
  textBaseline: 'top' | 'middle' | 'bottom'
}

export type PositionedEdge = {
  id: string
  points: Point[]
  /** Present only when polylineSplitWithDummy is active in non-ortho mode */
  dummySegments?: { startPoints: Point[]; endPoints: Point[]; dummyCenter: Point }
  sourceSide: PortSide
  targetSide: PortSide
  /** Outward wall normal angle in radians (N: -π/2, S: π/2, E: 0, W: π) */
  sourceNormalRad: number
  targetNormalRad: number
  labelCenter?: Point
  startLabelAnchor?: PositionedLabelAnchor
  endLabelAnchor?: PositionedLabelAnchor
}

export type GraphLayoutOutput = {
  bounds: Bounds
  nodes: Map<string, PositionedBox>
  notes: Map<string, PositionedBox>
  edges: Map<string, PositionedEdge>
}

export interface GraphLayoutSolver {
  readonly name: string
  solve(input: GraphLayoutInput): GraphLayoutOutput
}
