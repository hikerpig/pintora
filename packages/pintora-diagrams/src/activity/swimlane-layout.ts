import type {
  AGroup,
  Action,
  ActivityDiagramIR,
  ArrowLabel,
  Case,
  Condition,
  Fork,
  ForkBranch,
  Keyword,
  Note,
  Phase,
  Repeat,
  Step,
  Swimlane,
  Switch,
  While,
} from './db'

export type SwimlaneNodeKind = 'action' | 'decision' | 'merge' | 'keyword' | 'fork-start' | 'fork-end'

export type SwimlanePoint = {
  x: number
  y: number
}

export type SwimlaneNode = {
  id: string
  kind: SwimlaneNodeKind
  label: string
  laneIndex: number
  phaseIndex: number
  subCol: number
  row: number
  width: number
  height: number
  /** Center X after layout */
  x: number
  /** Center Y after layout */
  y: number
  /** For fork-start / fork-end bars in TB */
  barLeft?: number
  barRight?: number
  /** For fork-start / fork-end bars in LR */
  barTop?: number
  barBottom?: number
  keywordLabel?: string
  terminates?: boolean
  notes: Note[]
}

export type SwimlaneEdgeKind = 'normal' | 'branch' | 'join' | 'back' | 'bypass' | 'fork'

export type SwimlaneEdge = {
  id: string
  fromId: string
  toId: string
  label?: string
  kind: SwimlaneEdgeKind
  points: SwimlanePoint[]
  labelPoint?: SwimlanePoint
  /** For loop outer-channel routing */
  outerChannel?: {
    side: 'left' | 'right'
    nodeIds: string[]
  }
}

export type SwimlaneColumn = {
  lane: Swimlane
  index: number
  x: number
  y: number
  width: number
  height: number
  headerWidth: number
  headerHeight: number
  subColCount: number
  subColWidths: number[]
  subColCenters: number[]
}

export type SwimlaneGroupFrame = {
  id: string
  label: string
  background: string | null
  x: number
  y: number
  width: number
  height: number
  depth: number
  nodeIds: string[]
}

export type SwimlanePhaseBand = {
  phase: Phase
  index: number
  x: number
  y: number
  width: number
  height: number
  headerX: number
  headerY: number
  headerWidth: number
  headerHeight: number
}

export type SwimlaneLayoutResult = {
  direction: 'TB' | 'LR'
  columns: SwimlaneColumn[]
  phases: SwimlanePhaseBand[]
  nodes: SwimlaneNode[]
  nodeMap: Map<string, SwimlaneNode>
  edges: SwimlaneEdge[]
  groups: SwimlaneGroupFrame[]
  width: number
  height: number
  headerTop: number
  contentTop: number
}

export type SwimlaneLayoutMetrics = {
  direction?: 'TB' | 'LR'
  measureNode: (kind: SwimlaneNodeKind, label: string, keywordLabel?: string) => { width: number; height: number }
  measureHeader: (name: string) => { width: number; height: number }
  measureLabel?: (text: string) => { width: number; height: number }
  headerHeight: number
  lanePadX: number
  subColGap: number
  rowGap: number
  channelTrackStep: number
  minLaneWidth: number
  laneWidthMode: 'auto' | 'same'
  forkBarPad: number
  outerChannelOffset: number
  topPadding: number
  bottomPadding: number
  groupPadX?: number
  groupPadTop?: number
  groupPadBottom?: number
}

type BuildResult = {
  entryId?: string
  exitIds: string[]
  exitLabel?: string
  maxRow: number
  terminates: boolean
  visitedLanes: Map<number, number>
  nodeIds: string[]
}

function mergeVisited(target: Map<number, number>, source: Map<number, number>) {
  source.forEach((maxCol, laneIdx) => {
    const prev = target.get(laneIdx)
    if (prev === undefined || maxCol > prev) {
      target.set(laneIdx, maxCol)
    }
  })
}

function isTerminatingKeyword(keyword: Keyword) {
  return ['end', 'stop', 'kill', 'detach'].includes(keyword.label)
}

function actionLabel(action: Action) {
  return action.message || action.actionType || action.id
}

function snap(val: number, metrics: SwimlaneLayoutMetrics) {
  return metrics.channelTrackStep === 1 ? Math.round(val) : val
}

function dedupeOrthoPoints(pts: SwimlanePoint[]): SwimlanePoint[] {
  if (pts.length <= 2) return pts
  const deduped: SwimlanePoint[] = [pts[0]]
  for (let i = 1; i < pts.length; i++) {
    const prev = deduped[deduped.length - 1]
    const cur = pts[i]
    if (prev.x === cur.x && prev.y === cur.y) continue
    deduped.push(cur)
  }
  const simplified: SwimlanePoint[] = [deduped[0]]
  for (let i = 1; i < deduped.length - 1; i++) {
    const a = simplified[simplified.length - 1]
    const b = deduped[i]
    const c = deduped[i + 1]
    const sameX = a.x === b.x && b.x === c.x
    const sameY = a.y === b.y && b.y === c.y
    if (sameX || sameY) continue
    simplified.push(b)
  }
  simplified.push(deduped[deduped.length - 1])
  return simplified
}

function rectsOverlap(
  a: { x: number; y: number; w: number; h: number },
  b: { x: number; y: number; w: number; h: number },
) {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y
}

function nudgeEdgeLabels(opts: {
  edges: SwimlaneEdge[]
  nodes: SwimlaneNode[]
  headerRects: Array<{ x: number; y: number; w: number; h: number }>
  metrics: SwimlaneLayoutMetrics
  maxWidth: number
  maxHeight: number
}) {
  const { edges, nodes, headerRects, metrics, maxWidth, maxHeight } = opts
  const isCell = metrics.channelTrackStep === 1
  const pad = isCell ? 0 : 3
  const defaultMeasure = (text: string) =>
    isCell ? { width: text.length, height: 1 } : { width: Math.max(16, text.length * 7 + 6), height: 16 }
  const measureLabel = metrics.measureLabel || defaultMeasure

  const staticObstacles: Array<{ x: number; y: number; w: number; h: number }> = [
    ...headerRects,
    ...nodes
      .filter(n => n.kind !== 'fork-start' && n.kind !== 'fork-end')
      .map(n => ({
        x: n.x - n.width / 2 - pad,
        y: n.y - n.height / 2 - pad,
        w: n.width + pad * 2,
        h: n.height + pad * 2,
      })),
  ]

  const placedLabels: Array<{ x: number; y: number; w: number; h: number }> = []
  const labelRectAt = (cx: number, cy: number, w: number, h: number) => ({
    x: cx - w / 2,
    y: cy - h / 2,
    w,
    h,
  })

  const collides = (rect: { x: number; y: number; w: number; h: number }) => {
    if (rect.x < 0 || rect.y < 0 || rect.x + rect.w > maxWidth + (isCell ? 8 : 40)) {
      return true
    }
    return staticObstacles.some(o => rectsOverlap(rect, o)) || placedLabels.some(o => rectsOverlap(rect, o))
  }

  // Deterministic order: top-to-bottom, left-to-right by initial anchor
  const labeledEdges = edges
    .filter(e => Boolean(e.label && e.labelPoint))
    .slice()
    .sort((a, b) => a.labelPoint!.y - b.labelPoint!.y || a.labelPoint!.x - b.labelPoint!.x)

  labeledEdges.forEach(edge => {
    const label = edge.label!
    const anchor = edge.labelPoint!
    const dims = measureLabel(label)
    const w = dims.width + (isCell ? 1 : 4)
    const h = dims.height + (isCell ? 0 : 2)
    const stepY = isCell ? 1 : Math.max(metrics.channelTrackStep, h + 2)
    const stepX = isCell ? Math.max(2, Math.ceil(w / 2) + 1) : Math.max(metrics.channelTrackStep * 2, w / 2 + 4)

    const candidates: SwimlanePoint[] = [
      { x: snap(anchor.x, metrics), y: snap(anchor.y, metrics) },
      { x: snap(anchor.x, metrics), y: snap(anchor.y - stepY, metrics) },
      { x: snap(anchor.x, metrics), y: snap(anchor.y + stepY, metrics) },
      { x: snap(anchor.x + stepX, metrics), y: snap(anchor.y, metrics) },
      { x: snap(anchor.x - stepX, metrics), y: snap(anchor.y, metrics) },
      { x: snap(anchor.x + stepX, metrics), y: snap(anchor.y - stepY, metrics) },
      { x: snap(anchor.x - stepX, metrics), y: snap(anchor.y - stepY, metrics) },
      { x: snap(anchor.x + stepX, metrics), y: snap(anchor.y + stepY, metrics) },
      { x: snap(anchor.x - stepX, metrics), y: snap(anchor.y + stepY, metrics) },
      { x: snap(anchor.x, metrics), y: snap(anchor.y - stepY * 2, metrics) },
      { x: snap(anchor.x, metrics), y: snap(anchor.y + stepY * 2, metrics) },
      { x: snap(anchor.x + stepX * 2, metrics), y: snap(anchor.y, metrics) },
      { x: snap(anchor.x - stepX * 2, metrics), y: snap(anchor.y, metrics) },
    ]

    let chosen = candidates[0]
    for (const c of candidates) {
      if (c.y - h / 2 < 0 || c.y + h / 2 > maxHeight + (isCell ? 4 : 24)) continue
      const rect = labelRectAt(c.x, c.y, w, h)
      if (!collides(rect)) {
        chosen = c
        break
      }
    }

    edge.labelPoint = chosen
    placedLabels.push(labelRectAt(chosen.x, chosen.y, w, h))
  })
}

export function layoutActivitySwimlanes(
  ir: ActivityDiagramIR,
  inputMetrics: SwimlaneLayoutMetrics,
): SwimlaneLayoutResult {
  const direction = inputMetrics.direction || 'TB'
  const isLR = direction === 'LR'
  const metrics: SwimlaneLayoutMetrics = isLR
    ? {
        ...inputMetrics,
        direction: 'TB',
        measureNode(kind, label, kw) {
          const d = inputMetrics.measureNode(kind, label, kw)
          return { width: d.height, height: d.width }
        },
        measureHeader(name) {
          const d = inputMetrics.measureHeader(name)
          return { width: d.height, height: d.width }
        },
        headerHeight: Math.max(
          inputMetrics.headerHeight,
          ...ir.swimlanes.map(l => inputMetrics.measureHeader(l.name).width + inputMetrics.lanePadX * 2),
        ),
        minLaneWidth: inputMetrics.channelTrackStep === 1 ? 7 : 72,
      }
    : inputMetrics
  const lanes = ir.swimlanes.length > 0 ? ir.swimlanes : [{ id: 'lane-0', name: '' }]
  const rawPhases = ir.phases || []
  const hasPhases = rawPhases.length > 0
  const laneIndexById = new Map<string, number>()
  lanes.forEach((lane, idx) => laneIndexById.set(lane.id, idx))
  const phaseIndexById = new Map<string, number>()
  rawPhases.forEach((phase, idx) => phaseIndexById.set(phase.id, idx))

  const notesByTarget = new Map<string, Note[]>()
  ir.notes.forEach(note => {
    if (!note.target) return
    const list = notesByTarget.get(note.target) || []
    list.push(note)
    notesByTarget.set(note.target, list)
  })

  const arrowLabelByTarget = new Map<string, ArrowLabel>()
  ir.arrowLabels.forEach(label => {
    if (label.target) arrowLabelByTarget.set(label.target, label)
  })

  const nodes: SwimlaneNode[] = []
  const nodeMap = new Map<string, SwimlaneNode>()
  const edges: SwimlaneEdge[] = []
  const pendingGroups: Array<{
    id: string
    label: string
    background: string | null
    depth: number
    nodeIds: string[]
  }> = []
  let edgeCounter = 0

  const resolveLaneIndex = (laneId?: string) => {
    if (laneId && laneIndexById.has(laneId)) return laneIndexById.get(laneId)!
    return 0
  }

  const resolvePhaseIndex = (phaseId?: string) => {
    if (phaseId && phaseIndexById.has(phaseId)) return phaseIndexById.get(phaseId)!
    return 0
  }

  const addNode = (opts: {
    id: string
    kind: SwimlaneNodeKind
    label: string
    laneIndex: number
    phaseIndex: number
    subCol: number
    row: number
    keywordLabel?: string
    terminates?: boolean
    notes?: Note[]
  }): SwimlaneNode => {
    const size = metrics.measureNode(opts.kind, opts.label, opts.keywordLabel)
    const node: SwimlaneNode = {
      id: opts.id,
      kind: opts.kind,
      label: opts.label,
      laneIndex: opts.laneIndex,
      phaseIndex: opts.phaseIndex,
      subCol: opts.subCol,
      row: opts.row,
      width: size.width,
      height: size.height,
      x: 0,
      y: 0,
      keywordLabel: opts.keywordLabel,
      terminates: opts.terminates,
      notes: opts.notes || notesByTarget.get(opts.id) || [],
    }
    nodes.push(node)
    nodeMap.set(node.id, node)
    return node
  }

  const addEdge = (
    fromId: string,
    toId: string,
    kind: SwimlaneEdgeKind,
    label?: string,
    outerChannel?: SwimlaneEdge['outerChannel'],
  ) => {
    edges.push({
      id: `edge-${edgeCounter++}`,
      fromId,
      toId,
      kind,
      ...(label ? { label } : {}),
      points: [],
      ...(outerChannel ? { outerChannel } : {}),
    })
  }

  const getSubCol = (laneOffsets: Map<number, number>, laneIdx: number) => laneOffsets.get(laneIdx) || 0

  const recordLaneVisit = (visited: Map<number, number>, laneIdx: number, subCol: number) => {
    const prev = visited.get(laneIdx)
    if (prev === undefined || subCol > prev) {
      visited.set(laneIdx, subCol)
    }
  }

  const buildSequence = (
    steps: Step[],
    startRow: number,
    laneOffsets: Map<number, number>,
    groupDepth = 0,
  ): BuildResult => {
    let row = startRow
    let entryId: string | undefined
    let prevExitIds: string[] = []
    let prevLabel = ''
    let prevTerminates = false
    let maxRow = startRow - 1
    const visited = new Map<number, number>()
    const nodeIds: string[] = []

    steps.forEach(step => {
      const stepRes = buildStep(step, row, laneOffsets, groupDepth)
      if (!stepRes.entryId) return
      if (!entryId) entryId = stepRes.entryId

      if (prevExitIds.length && !prevTerminates) {
        prevExitIds.forEach(exId => {
          addEdge(exId, stepRes.entryId!, 'normal', prevLabel)
        })
      }

      const stepId = (step.value as { id?: string }).id
      const arrowLabel = stepId ? arrowLabelByTarget.get(stepId) : undefined
      prevLabel = arrowLabel?.text || stepRes.exitLabel || ''
      prevExitIds = stepRes.exitIds
      prevTerminates = stepRes.terminates
      maxRow = Math.max(maxRow, stepRes.maxRow)
      row = stepRes.maxRow + 1
      mergeVisited(visited, stepRes.visitedLanes)
      nodeIds.push(...stepRes.nodeIds)
    })

    return {
      entryId,
      exitIds: prevTerminates ? [] : prevExitIds,
      maxRow: Math.max(startRow, maxRow),
      terminates: prevTerminates,
      visitedLanes: visited,
      nodeIds,
    }
  }

  const buildParallelBranches = (
    branches: Array<{ label: string; children: Step[]; branchLaneId?: string }>,
    branchStartRow: number,
    parentOffsets: Map<number, number>,
    groupDepth = 0,
  ) => {
    const currentOffsets = new Map(parentOffsets)
    const visited = new Map<number, number>()
    const branchResults: Array<{ label: string; res: BuildResult }> = []
    let maxBranchRow = branchStartRow - 1
    const allNodeIds: string[] = []

    branches.forEach(branch => {
      const res = buildSequence(branch.children, branchStartRow, currentOffsets, groupDepth)
      branchResults.push({ label: branch.label, res })
      maxBranchRow = Math.max(maxBranchRow, res.maxRow)
      mergeVisited(visited, res.visitedLanes)
      allNodeIds.push(...res.nodeIds)

      // Advance subCol offset for every lane visited by this branch so sibling
      // branches sharing the same lane sit side-by-side without overlapping.
      res.visitedLanes.forEach((maxSubColUsed, laneIdx) => {
        currentOffsets.set(laneIdx, maxSubColUsed + 1)
      })
    })

    return {
      branchResults,
      maxBranchRow,
      visited,
      allNodeIds,
    }
  }

  const buildStep = (step: Step, row: number, laneOffsets: Map<number, number>, groupDepth = 0): BuildResult => {
    const laneIdx = resolveLaneIndex(step.laneId)
    const phaseIdx = resolvePhaseIndex(step.phaseId)
    const subCol = getSubCol(laneOffsets, laneIdx)
    const visited = new Map<number, number>()
    const nodeIds: string[] = []

    switch (step.type) {
      case 'action': {
        const action = step.value as Action
        const node = addNode({
          id: action.id,
          kind: 'action',
          label: actionLabel(action),
          laneIndex: laneIdx,
          phaseIndex: phaseIdx,
          subCol,
          row,
        })
        recordLaneVisit(visited, laneIdx, subCol)
        return {
          entryId: node.id,
          exitIds: [node.id],
          maxRow: row,
          terminates: false,
          visitedLanes: visited,
          nodeIds: [node.id],
        }
      }
      case 'keyword': {
        const kw = step.value as Keyword
        const terminates = isTerminatingKeyword(kw)
        const node = addNode({
          id: kw.id,
          kind: 'keyword',
          label: kw.label,
          keywordLabel: kw.label,
          laneIndex: laneIdx,
          phaseIndex: phaseIdx,
          subCol,
          row,
          terminates,
        })
        recordLaneVisit(visited, laneIdx, subCol)
        return {
          entryId: node.id,
          exitIds: terminates ? [] : [node.id],
          maxRow: row,
          terminates,
          visitedLanes: visited,
          nodeIds: [node.id],
        }
      }
      case 'condition': {
        const cond = step.value as Condition
        const head = addNode({
          id: cond.id,
          kind: 'decision',
          label: cond.message,
          laneIndex: laneIdx,
          phaseIndex: phaseIdx,
          subCol,
          row,
        })
        recordLaneVisit(visited, laneIdx, subCol)
        nodeIds.push(head.id)

        const rawBranches: Array<{ label: string; children: Step[] }> = [
          { label: cond.then.label || 'yes', children: cond.then.children },
        ]
        if (cond.else) {
          rawBranches.push({ label: cond.else.label || 'no', children: cond.else.children })
        }

        const {
          branchResults,
          maxBranchRow,
          visited: branchVisited,
          allNodeIds,
        } = buildParallelBranches(rawBranches, row + 1, laneOffsets, groupDepth)
        mergeVisited(visited, branchVisited)
        nodeIds.push(...allNodeIds)

        const mergeRow = Math.max(row + 1, maxBranchRow + 1)
        const mergeId = `${cond.id}-end`
        const merge = addNode({
          id: mergeId,
          kind: 'merge',
          label: '',
          laneIndex: laneIdx,
          phaseIndex: phaseIdx,
          subCol,
          row: mergeRow,
        })
        nodeIds.push(merge.id)

        branchResults.forEach(({ label, res }) => {
          if (res.entryId) {
            addEdge(head.id, res.entryId, 'branch', label)
            if (!res.terminates) {
              res.exitIds.forEach(exId => addEdge(exId, merge.id, 'join'))
            }
          } else {
            addEdge(head.id, merge.id, 'bypass', label)
          }
        })

        const allTerminate = branchResults.length > 0 && branchResults.every(b => b.res.entryId && b.res.terminates)
        return {
          entryId: head.id,
          exitIds: allTerminate ? [] : [merge.id],
          maxRow: mergeRow,
          terminates: allTerminate,
          visitedLanes: visited,
          nodeIds,
        }
      }
      case 'switch': {
        const sw = step.value as Switch
        const head = addNode({
          id: sw.id,
          kind: 'decision',
          label: sw.message || 'switch',
          laneIndex: laneIdx,
          phaseIndex: phaseIdx,
          subCol,
          row,
        })
        recordLaneVisit(visited, laneIdx, subCol)
        nodeIds.push(head.id)

        const rawBranches = sw.children.map((caseStep: Step<Case>) => ({
          label: caseStep.value.confirmLabel || '',
          children: caseStep.value.children,
        }))

        const {
          branchResults,
          maxBranchRow,
          visited: branchVisited,
          allNodeIds,
        } = buildParallelBranches(rawBranches, row + 1, laneOffsets, groupDepth)
        mergeVisited(visited, branchVisited)
        nodeIds.push(...allNodeIds)

        const mergeRow = Math.max(row + 1, maxBranchRow + 1)
        const merge = addNode({
          id: `${sw.id}-end`,
          kind: 'merge',
          label: '',
          laneIndex: laneIdx,
          phaseIndex: phaseIdx,
          subCol,
          row: mergeRow,
        })
        nodeIds.push(merge.id)

        branchResults.forEach(({ label, res }) => {
          if (res.entryId) {
            addEdge(head.id, res.entryId, 'branch', label)
            if (!res.terminates) {
              res.exitIds.forEach(exId => addEdge(exId, merge.id, 'join'))
            }
          } else {
            addEdge(head.id, merge.id, 'bypass', label)
          }
        })

        const allTerminate = branchResults.length > 0 && branchResults.every(b => b.res.entryId && b.res.terminates)
        return {
          entryId: head.id,
          exitIds: allTerminate ? [] : [merge.id],
          maxRow: mergeRow,
          terminates: allTerminate,
          visitedLanes: visited,
          nodeIds,
        }
      }
      case 'fork': {
        const fork = step.value as Fork
        const startBar = addNode({
          id: fork.id,
          kind: 'fork-start',
          label: '',
          laneIndex: laneIdx,
          phaseIndex: phaseIdx,
          subCol,
          row,
        })
        recordLaneVisit(visited, laneIdx, subCol)
        nodeIds.push(startBar.id)

        const rawBranches = fork.branches.map((branchStep: Step<ForkBranch>) => ({
          label: '',
          children: branchStep.value.children,
        }))

        const {
          branchResults,
          maxBranchRow,
          visited: branchVisited,
          allNodeIds,
        } = buildParallelBranches(rawBranches, row + 1, laneOffsets, groupDepth)
        mergeVisited(visited, branchVisited)
        nodeIds.push(...allNodeIds)

        const endRow = Math.max(row + 1, maxBranchRow + 1)
        const endNode = addNode({
          id: `${fork.id}-end`,
          kind: fork.shouldMerge ? 'merge' : 'fork-end',
          label: '',
          laneIndex: laneIdx,
          phaseIndex: phaseIdx,
          subCol,
          row: endRow,
        })
        nodeIds.push(endNode.id)

        // Track fork branch entry/exit ids for bar span computation
        ;(startBar as any)._branchNodeIds = allNodeIds
        ;(endNode as any)._branchNodeIds = allNodeIds

        branchResults.forEach(({ res }) => {
          if (res.entryId) {
            addEdge(startBar.id, res.entryId, 'fork')
            if (!res.terminates) {
              res.exitIds.forEach(exId => addEdge(exId, endNode.id, fork.shouldMerge ? 'join' : 'fork'))
            }
          }
        })

        const allTerminate = branchResults.length > 0 && branchResults.every(b => b.res.entryId && b.res.terminates)
        return {
          entryId: startBar.id,
          exitIds: allTerminate ? [] : [endNode.id],
          maxRow: endRow,
          terminates: allTerminate,
          visitedLanes: visited,
          nodeIds,
        }
      }
      case 'while': {
        const wh = step.value as While
        const head = addNode({
          id: wh.id,
          kind: 'decision',
          label: wh.message,
          laneIndex: laneIdx,
          phaseIndex: phaseIdx,
          subCol,
          row,
        })
        recordLaneVisit(visited, laneIdx, subCol)
        nodeIds.push(head.id)

        const bodyRes = buildSequence(wh.children, row + 1, laneOffsets, groupDepth)
        mergeVisited(visited, bodyRes.visitedLanes)
        nodeIds.push(...bodyRes.nodeIds)

        const endRow = (bodyRes.entryId ? bodyRes.maxRow : row) + 1
        const endMerge = addNode({
          id: `${wh.id}-end`,
          kind: 'merge',
          label: '',
          laneIndex: laneIdx,
          phaseIndex: phaseIdx,
          subCol,
          row: endRow,
        })
        nodeIds.push(endMerge.id)

        if (bodyRes.entryId) {
          addEdge(head.id, bodyRes.entryId, 'branch', wh.confirmLabel || 'yes')
          if (!bodyRes.terminates) {
            bodyRes.exitIds.forEach(exId =>
              addEdge(exId, head.id, 'back', '', { side: 'right', nodeIds: [head.id, ...bodyRes.nodeIds] }),
            )
          }
        }
        addEdge(head.id, endMerge.id, 'bypass', wh.denyLabel || '', {
          side: 'left',
          nodeIds: [head.id, endMerge.id, ...bodyRes.nodeIds],
        })

        return {
          entryId: head.id,
          exitIds: [endMerge.id],
          maxRow: endRow,
          terminates: false,
          visitedLanes: visited,
          nodeIds,
        }
      }
      case 'repeat': {
        const rep = step.value as Repeat
        const startNode = addNode({
          id: rep.id,
          kind: rep.firstAction ? 'action' : 'merge',
          label: rep.firstAction ? actionLabel(rep.firstAction) : '',
          laneIndex: laneIdx,
          phaseIndex: phaseIdx,
          subCol,
          row,
        })
        recordLaneVisit(visited, laneIdx, subCol)
        nodeIds.push(startNode.id)

        const bodyRes = buildSequence(rep.children, row + 1, laneOffsets, groupDepth)
        mergeVisited(visited, bodyRes.visitedLanes)
        nodeIds.push(...bodyRes.nodeIds)

        const endRow = (bodyRes.entryId ? bodyRes.maxRow : row) + 1
        const decision = addNode({
          id: `${rep.id}-end`,
          kind: 'decision',
          label: rep.message,
          laneIndex: laneIdx,
          phaseIndex: phaseIdx,
          subCol,
          row: endRow,
        })
        nodeIds.push(decision.id)

        if (bodyRes.entryId) {
          addEdge(startNode.id, bodyRes.entryId, 'normal')
          if (!bodyRes.terminates) {
            bodyRes.exitIds.forEach(exId => addEdge(exId, decision.id, 'normal'))
          }
        } else {
          addEdge(startNode.id, decision.id, 'normal')
        }

        addEdge(decision.id, startNode.id, 'back', rep.confirmLabel || '', {
          side: 'left',
          nodeIds: [startNode.id, decision.id, ...bodyRes.nodeIds],
        })

        return {
          entryId: startNode.id,
          exitIds: [decision.id],
          exitLabel: rep.denyLabel || '',
          maxRow: endRow,
          terminates: false,
          visitedLanes: visited,
          nodeIds,
        }
      }
      case 'group': {
        const g = step.value as AGroup
        const res = buildSequence(g.children, row, laneOffsets, groupDepth + 1)
        if (res.nodeIds.length > 0) {
          pendingGroups.push({
            id: g.id,
            label: g.label || g.name,
            background: g.background,
            depth: groupDepth,
            nodeIds: [...res.nodeIds],
          })
        }
        return res
      }
      case 'case': {
        const c = step.value as Case
        return buildSequence(c.children, row, laneOffsets, groupDepth)
      }
      case 'forkBranch': {
        const fb = step.value as ForkBranch
        return buildSequence(fb.children, row, laneOffsets, groupDepth)
      }
      default:
        return {
          exitIds: [],
          maxRow: row - 1,
          terminates: false,
          visitedLanes: visited,
          nodeIds,
        }
    }
  }

  buildSequence(ir.steps, 0, new Map())

  // 2. X-Axis Fixed Tracks
  const laneSubColCounts = lanes.map(() => 1)
  nodes.forEach(node => {
    if (node.kind === 'fork-start' || node.kind === 'fork-end') return
    if (node.subCol + 1 > laneSubColCounts[node.laneIndex]) {
      laneSubColCounts[node.laneIndex] = node.subCol + 1
    }
  })

  const columns: SwimlaneColumn[] = lanes.map((lane, index) => {
    const subColCount = laneSubColCounts[index]
    const subColWidths = new Array(subColCount).fill(0)
    nodes.forEach(node => {
      if (node.laneIndex !== index) return
      if (node.kind === 'fork-start' || node.kind === 'fork-end') return
      if (node.width > subColWidths[node.subCol]) {
        subColWidths[node.subCol] = node.width
      }
    })
    const contentWidth = subColWidths.reduce((sum, w) => sum + w, 0) + Math.max(0, subColCount - 1) * metrics.subColGap
    const headerDims = metrics.measureHeader(lane.name)
    const width = Math.max(
      headerDims.width + metrics.lanePadX * 2,
      contentWidth + metrics.lanePadX * 2,
      metrics.minLaneWidth,
    )
    return {
      lane,
      index,
      x: 0,
      y: 0,
      width,
      height: 0,
      headerWidth: width,
      headerHeight: Math.max(metrics.headerHeight, headerDims.height),
      subColCount,
      subColWidths,
      subColCenters: [],
    }
  })

  if (metrics.laneWidthMode === 'same' && columns.length > 0) {
    const maxW = Math.max(...columns.map(c => c.width))
    columns.forEach(c => {
      c.width = maxW
    })
  }

  // Reserve outer left/right gutter if any loop uses outer-channel edges, plus phase header gutter when phases exist
  const isCell = metrics.channelTrackStep === 1
  const phaseGutterWidth = hasPhases
    ? snap(
        Math.max(...rawPhases.map(p => metrics.measureHeader(p.name).width + metrics.lanePadX * 2), isCell ? 12 : 100),
        metrics,
      )
    : 0
  const hasLeftOuter = edges.some(e => e.outerChannel?.side === 'left')
  const hasRightOuter = edges.some(e => e.outerChannel?.side === 'right')
  const leftMargin = phaseGutterWidth + (hasLeftOuter ? metrics.outerChannelOffset : 0)
  const rightMargin = hasRightOuter ? metrics.outerChannelOffset : 0

  let cursorX = leftMargin
  const maxHeaderHeight = columns.length ? Math.max(...columns.map(c => c.headerHeight)) : metrics.headerHeight
  columns.forEach(col => {
    col.x = snap(cursorX, metrics)
    col.headerHeight = maxHeaderHeight
    const contentWidth =
      col.subColWidths.reduce((sum, w) => sum + w, 0) + Math.max(0, col.subColCount - 1) * metrics.subColGap
    let scX = col.x + (col.width - contentWidth) / 2
    col.subColCenters = col.subColWidths.map(w => {
      const center = snap(scX + w / 2, metrics)
      scX += w + metrics.subColGap
      return center
    })
    cursorX += col.width
  })

  const totalWidth = snap(cursorX + rightMargin, metrics)

  // Assign node X centers
  nodes.forEach(node => {
    const col = columns[node.laneIndex]
    if (!col) return
    node.x = col.subColCenters[node.subCol] ?? snap(col.x + col.width / 2, metrics)
  })

  // Compute fork bar spans across branch centers
  nodes.forEach(node => {
    if (node.kind !== 'fork-start' && node.kind !== 'fork-end') return
    const branchNodeIds: string[] = (node as any)._branchNodeIds || []
    const xs = branchNodeIds
      .map(id => nodeMap.get(id))
      .filter((n): n is SwimlaneNode => Boolean(n))
      .map(n => n.x)
    if (xs.length > 0) {
      const minX = Math.min(...xs)
      const maxX = Math.max(...xs)
      node.barLeft = snap(minX - metrics.forkBarPad, metrics)
      node.barRight = snap(maxX + metrics.forkBarPad, metrics)
      node.width = Math.max(node.width, node.barRight - node.barLeft)
      node.x = snap((node.barLeft + node.barRight) / 2, metrics)
    } else {
      node.barLeft = snap(node.x - node.width / 2, metrics)
      node.barRight = snap(node.x + node.width / 2, metrics)
    }
  })

  // Partition rows contiguously into phase bands when phases are declared
  // (MUST run before channel track grouping so channelRow reflects final remapped rows!)
  const phaseRowRange: Array<{ startRow: number; endRow: number }> = []
  if (hasPhases) {
    // Keep forward control-flow nodes at or after the latest phase reached by their incoming edges
    // so edges never flow backward across phase boundaries and pierce intermediate boxes.
    let changed = true
    let guard = 0
    while (changed && guard < 20) {
      changed = false
      guard += 1
      edges.forEach(edge => {
        if (edge.kind === 'back') return
        const from = nodeMap.get(edge.fromId)
        const to = nodeMap.get(edge.toId)
        if (!from || !to) return
        if (from.phaseIndex > to.phaseIndex) {
          to.phaseIndex = from.phaseIndex
          changed = true
        }
      })
    }

    let nextRow = 0
    rawPhases.forEach((_phase, pIdx) => {
      const pNodes = nodes.filter(n => n.phaseIndex === pIdx)
      if (pNodes.length === 0) {
        phaseRowRange.push({ startRow: -1, endRow: -1 })
        return
      }
      const uniqueRows = Array.from(new Set(pNodes.map(n => n.row))).sort((a, b) => a - b)
      const remap = new Map<number, number>()
      const startRow = nextRow
      uniqueRows.forEach((oldRow, idx) => {
        remap.set(oldRow, startRow + idx)
      })
      pNodes.forEach(n => {
        n.row = remap.get(n.row)!
      })
      const endRow = startRow + uniqueRows.length - 1
      phaseRowRange.push({ startRow, endRow })
      nextRow = endRow + 1
    })
  }

  // 3. Channel track grouping (for downward cross-column edges using final remapped rows)
  const channelEdges = new Map<number, SwimlaneEdge[]>()
  edges.forEach(edge => {
    if (edge.outerChannel) return
    const from = nodeMap.get(edge.fromId)
    const to = nodeMap.get(edge.toId)
    if (!from || !to) return
    if (to.row <= from.row) return
    if (from.kind === 'fork-start' || to.kind === 'fork-end') return
    if (from.x === to.x) return
    const channelRow = edge.kind === 'branch' ? from.row : to.row - 1
    const list = channelEdges.get(channelRow) || []
    list.push(edge)
    channelEdges.set(channelRow, list)
  })

  const edgeTrackMap = new Map<string, { channelRow: number; track: number; count: number }>()
  channelEdges.forEach((list, channelRow) => {
    list.sort((a, b) => {
      const fa = nodeMap.get(a.fromId)!
      const ta = nodeMap.get(a.toId)!
      const fb = nodeMap.get(b.fromId)!
      const tb = nodeMap.get(b.toId)!
      return Math.min(fa.x, ta.x) - Math.min(fb.x, tb.x) || Math.abs(fa.x - ta.x) - Math.abs(fb.x - tb.x)
    })
    list.forEach((edge, idx) => {
      edgeTrackMap.set(edge.id, { channelRow, track: idx, count: list.length })
    })
  })

  // 4. Y-Axis Monotonic Rows
  const maxRow = nodes.length ? Math.max(...nodes.map(n => n.row)) : 0
  const rowHeights = new Array(maxRow + 1).fill(0)
  nodes.forEach(node => {
    if (node.height > rowHeights[node.row]) {
      rowHeights[node.row] = node.height
    }
  })

  const groupPadX = metrics.groupPadX ?? (metrics.channelTrackStep === 1 ? 2 : 14)
  const groupPadTop = metrics.groupPadTop ?? (metrics.channelTrackStep === 1 ? 2 : 24)
  const groupPadBottom = metrics.groupPadBottom ?? (metrics.channelTrackStep === 1 ? 1 : 14)

  const headerTop = metrics.topPadding
  const contentTop = headerTop + maxHeaderHeight + metrics.rowGap + (pendingGroups.length > 0 ? groupPadTop : 0)
  const extraGapAfterRow = new Map<number, number>()
  pendingGroups.forEach(pg => {
    const rows = pg.nodeIds.map(id => nodeMap.get(id)?.row).filter((r): r is number => r !== undefined)
    if (!rows.length) return
    const minR = Math.min(...rows)
    const maxR = Math.max(...rows)
    if (minR > 0) {
      extraGapAfterRow.set(minR - 1, Math.max(extraGapAfterRow.get(minR - 1) || 0, groupPadTop))
    }
    extraGapAfterRow.set(maxR, Math.max(extraGapAfterRow.get(maxR) || 0, groupPadBottom))
  })
  // Extra breathing room between consecutive phase bands
  if (hasPhases) {
    const phaseGapExtra = isCell ? 2 : 28
    phaseRowRange.forEach((range, idx) => {
      if (range.endRow >= 0 && idx < phaseRowRange.length - 1) {
        extraGapAfterRow.set(range.endRow, Math.max(extraGapAfterRow.get(range.endRow) || 0, phaseGapExtra))
      }
    })
  }
  const rowTops: number[] = []
  const rowBottoms: number[] = []
  let cursorY = contentTop
  for (let r = 0; r <= maxRow; r++) {
    rowTops[r] = snap(cursorY, metrics)
    rowBottoms[r] = snap(cursorY + rowHeights[r], metrics)
    const trackCount = channelEdges.get(r)?.length || 0
    const baseGap = Math.max(metrics.rowGap, (trackCount + 1) * metrics.channelTrackStep + metrics.channelTrackStep)
    const gap = baseGap + (extraGapAfterRow.get(r) || 0)
    cursorY = rowBottoms[r] + gap
  }

  nodes.forEach(node => {
    const rTop = rowTops[node.row]
    const rH = rowHeights[node.row]
    node.y = snap(rTop + rH / 2, metrics)
  })

  const totalHeight = snap((nodes.length ? rowBottoms[maxRow] : contentTop) + metrics.bottomPadding, metrics)

  // 5. Route Orthogonal Edges
  const nodeTop = (n: SwimlaneNode) => snap(n.y - n.height / 2, metrics)
  const nodeBottom = (n: SwimlaneNode) => snap(n.y + n.height / 2, metrics)
  const nodeLeft = (n: SwimlaneNode) => snap(n.x - n.width / 2, metrics)
  const nodeRight = (n: SwimlaneNode) => snap(n.x + n.width / 2, metrics)

  edges.forEach(edge => {
    const from = nodeMap.get(edge.fromId)
    const to = nodeMap.get(edge.toId)
    if (!from || !to) return

    if (edge.outerChannel) {
      const involved = edge.outerChannel.nodeIds.map(id => nodeMap.get(id)).filter((n): n is SwimlaneNode => Boolean(n))
      const isLeft = edge.outerChannel.side === 'left'
      const extremeX = isLeft ? Math.min(...involved.map(nodeLeft)) : Math.max(...involved.map(nodeRight))
      const channelX = snap(
        isLeft ? extremeX - metrics.outerChannelOffset * 0.6 : extremeX + metrics.outerChannelOffset * 0.6,
        metrics,
      )
      if (edge.kind === 'back') {
        const startX = isLeft ? nodeLeft(from) : nodeRight(from)
        const startY = from.y
        const targetX = isLeft ? nodeLeft(to) : nodeRight(to)
        const targetY = to.y
        edge.points = dedupeOrthoPoints([
          { x: startX, y: startY },
          { x: channelX, y: startY },
          { x: channelX, y: targetY },
          { x: targetX, y: targetY },
        ])
        edge.labelPoint = {
          x: channelX,
          y: snap((startY + targetY) / 2, metrics),
        }
      } else {
        // bypass edge around while body
        const startX = nodeLeft(from)
        const startY = from.y
        const targetX = nodeLeft(to)
        const targetY = to.y
        edge.points = dedupeOrthoPoints([
          { x: startX, y: startY },
          { x: channelX, y: startY },
          { x: channelX, y: targetY },
          { x: targetX, y: targetY },
        ])
        edge.labelPoint = {
          x: channelX,
          y: snap((startY + targetY) / 2, metrics),
        }
      }
      return
    }

    if (from.kind === 'fork-start') {
      edge.points = dedupeOrthoPoints([
        { x: to.x, y: nodeBottom(from) },
        { x: to.x, y: nodeTop(to) },
      ])
      return
    }

    if (to.kind === 'fork-end') {
      edge.points = dedupeOrthoPoints([
        { x: from.x, y: nodeBottom(from) },
        { x: from.x, y: nodeTop(to) },
      ])
      return
    }

    if (from.x === to.x) {
      edge.points = dedupeOrthoPoints([
        { x: from.x, y: nodeBottom(from) },
        { x: to.x, y: nodeTop(to) },
      ])
      if (edge.label) {
        edge.labelPoint = {
          x: from.x,
          y: snap((nodeBottom(from) + nodeTop(to)) / 2, metrics),
        }
      }
      return
    }

    const trackInfo = edgeTrackMap.get(edge.id)
    const chRow = trackInfo ? trackInfo.channelRow : to.row - 1
    const gapTop = rowBottoms[chRow] ?? nodeBottom(from)
    const gapBottom = rowTops[chRow + 1] ?? nodeTop(to)
    const track = trackInfo?.track ?? 0
    const count = trackInfo?.count ?? 1
    const channelY = snap(gapTop + ((track + 1) / (count + 1)) * (gapBottom - gapTop), metrics)

    edge.points = dedupeOrthoPoints([
      { x: from.x, y: nodeBottom(from) },
      { x: from.x, y: channelY },
      { x: to.x, y: channelY },
      { x: to.x, y: nodeTop(to) },
    ])

    if (edge.label) {
      edge.labelPoint = {
        x: snap(to.x, metrics),
        y: snap((channelY + nodeTop(to)) / 2, metrics),
      }
    }
  })

  // 6. Compute group/partition frames enclosing member nodes across lanes
  const groups: SwimlaneGroupFrame[] = pendingGroups
    .sort((a, b) => a.depth - b.depth)
    .map(pg => {
      const memberNodes = pg.nodeIds.map(id => nodeMap.get(id)).filter((n): n is SwimlaneNode => Boolean(n))
      if (!memberNodes.length) return null
      const minX = Math.min(...memberNodes.map(nodeLeft))
      const maxX = Math.max(...memberNodes.map(nodeRight))
      const minY = Math.min(...memberNodes.map(nodeTop))
      const maxY = Math.max(...memberNodes.map(nodeBottom))
      const frameX = snap(minX - groupPadX, metrics)
      const minAllowedY = headerTop + maxHeaderHeight + (metrics.channelTrackStep === 1 ? 0 : 4)
      const frameY = snap(Math.max(minAllowedY, minY - groupPadTop), metrics)
      const frameRight = snap(maxX + groupPadX, metrics)
      const frameBottom = snap(maxY + groupPadBottom, metrics)
      return {
        id: pg.id,
        label: pg.label,
        background: pg.background,
        x: frameX,
        y: frameY,
        width: Math.max(0, frameRight - frameX),
        height: Math.max(0, frameBottom - frameY),
        depth: pg.depth,
        nodeIds: pg.nodeIds,
      }
    })
    .filter((g): g is SwimlaneGroupFrame => Boolean(g))

  const finalWidth = snap(
    Math.max(totalWidth, ...groups.map(g => g.x + g.width + (metrics.channelTrackStep === 1 ? 1 : 8))),
    metrics,
  )
  const finalHeight = snap(Math.max(totalHeight, ...groups.map(g => g.y + g.height + metrics.bottomPadding)), metrics)

  // Compute phase bands spanning all columns in canonical TB space
  const phaseBandPad = isCell ? 1 : 14
  const phaseBands: SwimlanePhaseBand[] = hasPhases
    ? rawPhases
        .map((phase, index) => {
          const range = phaseRowRange[index]
          if (!range || range.startRow < 0) return null
          const groupsStartingHere = groups.filter(g => {
            const gRows = g.nodeIds.map(id => nodeMap.get(id)?.row).filter((r): r is number => r !== undefined)
            return gRows.length > 0 && Math.min(...gRows) === range.startRow
          })
          const minGroupTop = groupsStartingHere.length
            ? Math.min(...groupsStartingHere.map(g => g.y)) - (isCell ? 0 : 8)
            : Infinity
          const bandTop = snap(
            index === 0 ? headerTop + maxHeaderHeight : Math.min(rowTops[range.startRow] - phaseBandPad, minGroupTop),
            metrics,
          )
          const bandBottom = snap(
            range.endRow === maxRow ? finalHeight : rowBottoms[range.endRow] + phaseBandPad,
            metrics,
          )
          const bandHeight = Math.max(isCell ? 3 : 28, bandBottom - bandTop)
          return {
            phase,
            index,
            x: 0,
            y: bandTop,
            width: finalWidth,
            height: bandHeight,
            headerX: 0,
            headerY: bandTop,
            headerWidth: phaseGutterWidth,
            headerHeight: bandHeight,
          }
        })
        .filter((p): p is SwimlanePhaseBand => Boolean(p))
    : []

  // 7. Transpose canonical TB coordinates to screen-space LR when requested
  if (isLR) {
    const outWidth = finalHeight
    const outHeight = finalWidth
    const outHeaderTop = headerTop
    const outContentTop = contentTop
    columns.forEach(col => {
      const oldX = col.x
      const oldW = col.width
      const oldHeaderH = col.headerHeight
      col.x = outHeaderTop
      col.y = oldX
      col.width = outWidth - outHeaderTop
      col.height = oldW
      col.headerWidth = oldHeaderH
      col.headerHeight = oldW
    })
    phaseBands.forEach(pb => {
      const oldX = pb.x
      const oldY = pb.y
      const oldW = pb.width
      const oldH = pb.height
      const oldHX = pb.headerX
      const oldHY = pb.headerY
      const oldHW = pb.headerWidth
      const oldHH = pb.headerHeight
      pb.x = oldY
      pb.y = oldX
      pb.width = oldH
      pb.height = oldW
      pb.headerX = oldHY
      pb.headerY = oldHX
      pb.headerWidth = oldHH
      pb.headerHeight = oldHW
    })
    nodes.forEach(n => {
      const oldX = n.x
      const oldY = n.y
      const oldW = n.width
      const oldH = n.height
      n.x = oldY
      n.y = oldX
      n.width = oldH
      n.height = oldW
      if (n.barLeft !== undefined && n.barRight !== undefined) {
        n.barTop = n.barLeft
        n.barBottom = n.barRight
        n.barLeft = undefined
        n.barRight = undefined
      }
    })
    edges.forEach(e => {
      e.points = e.points.map(p => ({ x: p.y, y: p.x }))
      if (e.labelPoint) {
        e.labelPoint = { x: e.labelPoint.y, y: e.labelPoint.x }
      }
    })
    groups.forEach(g => {
      const oldX = g.x
      const oldY = g.y
      const oldW = g.width
      const oldH = g.height
      g.x = oldY
      g.y = oldX
      g.width = oldH
      g.height = oldW
    })

    const lrHeaderRects = [
      ...columns.map(col => ({
        x: col.x,
        y: col.y,
        w: col.headerWidth,
        h: col.headerHeight,
      })),
      ...phaseBands.map(pb => ({
        x: pb.headerX,
        y: pb.headerY,
        w: pb.headerWidth,
        h: pb.headerHeight,
      })),
    ]
    nudgeEdgeLabels({
      edges,
      nodes,
      headerRects: lrHeaderRects,
      metrics: inputMetrics,
      maxWidth: outWidth,
      maxHeight: outHeight,
    })

    return {
      direction: 'LR',
      columns,
      phases: phaseBands,
      nodes,
      nodeMap,
      edges,
      groups,
      width: outWidth,
      height: outHeight,
      headerTop: outHeaderTop,
      contentTop: outContentTop,
    }
  }

  columns.forEach(col => {
    col.y = headerTop
    col.height = finalHeight - headerTop
    col.headerWidth = col.width
  })

  // 7. Deterministic edge-label nudging to avoid headers, node boxes, and other labels
  const headerRects = [
    ...columns.map(col => ({
      x: col.x,
      y: headerTop,
      w: col.width,
      h: col.headerHeight,
    })),
    ...phaseBands.map(pb => ({
      x: pb.headerX,
      y: pb.headerY,
      w: pb.headerWidth,
      h: pb.headerHeight,
    })),
  ]
  nudgeEdgeLabels({
    edges,
    nodes,
    headerRects,
    metrics: inputMetrics,
    maxWidth: finalWidth,
    maxHeight: finalHeight,
  })

  return {
    direction: 'TB',
    columns,
    phases: phaseBands,
    nodes,
    nodeMap,
    edges,
    groups,
    width: finalWidth,
    height: finalHeight,
    headerTop,
    contentTop,
  }
}
