import dagre from '@pintora/dagre'
import { createLayoutGraph, type LayoutNode } from '../graph'
import type {
  GridBox,
  MeasuredEdge,
  MeasuredGraphScene,
  MeasuredNode,
  MeasuredNote,
  NoteEnvelope,
  SolvedEnvelopeGraph,
  UnpackedBoxScene,
} from './types'

export type SolveLayoutOptions = {
  noteGap: number
  nodesep: number
  edgesep: number
  ranksep: number
}

function makeGridBox(left: number, top: number, width: number, height: number): GridBox {
  const right = left + width - 1
  const bottom = top + height - 1
  return {
    left,
    top,
    right,
    bottom,
    width,
    height,
    centerX: left + Math.floor(width / 2),
    centerY: top + Math.floor(height / 2),
  }
}

function computeNoteEnvelope(m: MeasuredNode, attached: MeasuredNote[], noteGap: number): NoteEnvelope {
  const leftNotes = attached.filter(n => n.note.placement === 'left')
  const rightNotes = attached.filter(n => n.note.placement === 'right')
  const topNotes = attached.filter(n => n.note.placement === 'top')
  const bottomNotes = attached.filter(n => n.note.placement === 'bottom')

  const padLeft = leftNotes.length ? Math.max(...leftNotes.map(n => n.width)) + noteGap : 0
  const padRight = rightNotes.length ? Math.max(...rightNotes.map(n => n.width)) + noteGap : 0
  const padTop = topNotes.length ? topNotes.reduce((sum, n) => sum + n.height, 0) + noteGap * topNotes.length : 0
  const padBottom = bottomNotes.length
    ? bottomNotes.reduce((sum, n) => sum + n.height, 0) + noteGap * bottomNotes.length
    : 0

  const topBottomMaxNoteWidth = Math.max(0, ...topNotes.map(n => n.width), ...bottomNotes.map(n => n.width))
  const leftTotalHeight = leftNotes.length
    ? leftNotes.reduce((sum, n) => sum + n.height, 0) + Math.max(0, leftNotes.length - 1)
    : 0
  const rightTotalHeight = rightNotes.length
    ? rightNotes.reduce((sum, n) => sum + n.height, 0) + Math.max(0, rightNotes.length - 1)
    : 0

  const envWidth = Math.max(m.width + padLeft + padRight, topBottomMaxNoteWidth)
  const envHeight = Math.max(m.height + padTop + padBottom, leftTotalHeight, rightTotalHeight)

  return {
    padLeft,
    padRight,
    padTop,
    padBottom,
    envWidth,
    envHeight,
    leftNotes,
    rightNotes,
    topNotes,
    bottomNotes,
  }
}

function wouldCreateParentCycle(parentOf: Map<string, string>, childId: string, parentId: string): boolean {
  if (childId === parentId) return true
  let curr: string | undefined = parentId
  const seen = new Set<string>()
  while (curr && !seen.has(curr)) {
    if (curr === childId) return true
    seen.add(curr)
    curr = parentOf.get(curr)
  }
  return false
}

function isAncestor(nodeMap: Map<string, MeasuredNode>, ancestorId: string, nodeId: string): boolean {
  let curr = nodeMap.get(nodeId)?.node.parentId
  const visited = new Set<string>()
  while (curr && !visited.has(curr)) {
    if (curr === ancestorId) return true
    visited.add(curr)
    curr = nodeMap.get(curr)?.node.parentId
  }
  return false
}

/**
 * Stage 2: Build compound Dagre graph with Note envelopes and group proxy edges, then run Dagre.
 */
export function solveEnvelopeDagre(measured: MeasuredGraphScene, opts: SolveLayoutOptions): SolvedEnvelopeGraph {
  const { scene, nodes: rawNodes, nodeMap: rawNodeMap, notesByTarget, edges } = measured
  const { noteGap, nodesep, edgesep, ranksep } = opts

  const g = createLayoutGraph({ multigraph: true, directed: true, compound: true })
  g.setGraph({
    rankdir: scene.direction,
    ranksep,
    nodesep,
    edgesep,
  })
  g.setDefaultEdgeLabel(() => ({}))

  const envelopes = new Map<string, NoteEnvelope>()
  const childrenMap = new Map<string, string[]>()
  const acceptedParent = new Map<string, string>()
  const nodeMap = new Map(rawNodeMap)
  let droppedParent = false

  for (const m of nodeMap.values()) {
    if (
      m.node.parentId &&
      nodeMap.has(m.node.parentId) &&
      !wouldCreateParentCycle(acceptedParent, m.node.id, m.node.parentId)
    ) {
      acceptedParent.set(m.node.id, m.node.parentId)
      const list = childrenMap.get(m.node.parentId) ?? []
      list.push(m.node.id)
      childrenMap.set(m.node.parentId, list)
    } else if (m.node.parentId !== undefined) {
      nodeMap.set(m.node.id, { ...m, node: { ...m.node, parentId: undefined } })
      droppedParent = true
    }
  }

  const sanitizedMeasured: MeasuredGraphScene = droppedParent
    ? {
        ...measured,
        nodes: rawNodes.map(m => nodeMap.get(m.node.id) ?? m),
        nodeMap,
      }
    : measured
  const { nodes } = sanitizedMeasured

  for (const m of nodes) {
    const attached = notesByTarget.get(m.node.id) ?? []
    const env = computeNoteEnvelope(m, attached, noteGap)
    envelopes.set(m.node.id, env)

    if (m.node.kind === 'group') {
      const headerRows = m.headerRows ?? 1
      g.setNode(m.node.id, {
        width: env.envWidth,
        height: env.envHeight,
        minwidth: m.width,
        margint: headerRows + 1,
        marginb: 1,
        marginl: 2,
        marginr: 2,
      })
    } else {
      g.setNode(m.node.id, {
        width: env.envWidth,
        height: env.envHeight,
      })
    }
  }

  for (const [childId, parentId] of acceptedParent.entries()) {
    g.setParent(childId, parentId)
  }

  function firstLeafDescendant(groupId: string, visited = new Set<string>()): string | undefined {
    if (visited.has(groupId)) return undefined
    visited.add(groupId)
    const kids = childrenMap.get(groupId) ?? []
    for (const kid of kids) {
      const km = nodeMap.get(kid)
      if (!km) continue
      if (km.node.kind !== 'group') return kid
      const leaf = firstLeafDescendant(kid, visited)
      if (leaf) return leaf
    }
    return undefined
  }

  const deferredEdges: MeasuredEdge[] = []
  const deferredGroupEdges: MeasuredEdge[] = []
  const dummyNodeIds = new Map<string, string>()
  const directEdgeIds = new Set<string>()

  for (const me of edges) {
    const { edge, startSpan, endSpan, labelWidth } = me
    if (edge.stroke === 'invis') continue
    if (!nodeMap.has(edge.from) || !nodeMap.has(edge.to)) continue

    // Self-edge: deferred to Stage 4 for clean orthogonal loop
    if (edge.from === edge.to) {
      deferredEdges.push(me)
      continue
    }

    // Case A: Ancestor <-> Descendant
    if (isAncestor(nodeMap, edge.from, edge.to) || isAncestor(nodeMap, edge.to, edge.from)) {
      const descId = isAncestor(nodeMap, edge.from, edge.to) ? edge.to : edge.from
      const descNode = g.node(descId)
      if (descNode) {
        descNode.margint = (descNode.margint ?? 0) + 2
        descNode.marginb = (descNode.marginb ?? 0) + 2
      }
      deferredEdges.push(me)
      continue
    }

    const fromM = nodeMap.get(edge.from)!
    const toM = nodeMap.get(edge.to)!
    const fromIsNonEmptyGroup = fromM.node.kind === 'group' && (childrenMap.get(edge.from)?.length ?? 0) > 0
    const toIsNonEmptyGroup = toM.node.kind === 'group' && (childrenMap.get(edge.to)?.length ?? 0) > 0

    // Case B: Endpoint is a non-empty group
    if (fromIsNonEmptyGroup || toIsNonEmptyGroup) {
      const proxyFrom = fromIsNonEmptyGroup ? firstLeafDescendant(edge.from) : edge.from
      const proxyTo = toIsNonEmptyGroup ? firstLeafDescendant(edge.to) : edge.to
      if (
        proxyFrom &&
        proxyTo &&
        proxyFrom !== proxyTo &&
        !isAncestor(nodeMap, proxyFrom, proxyTo) &&
        !isAncestor(nodeMap, proxyTo, proxyFrom)
      ) {
        g.setEdge(proxyFrom, proxyTo, { minlen: 1, isRankingProxy: true }, `proxy:${edge.id}`)
      }
      deferredGroupEdges.push(me)
      continue
    }

    // Case C: Standard Node <-> Node edge
    const requiredSpan =
      startSpan + endSpan + (edge.label ? 1 : 0) + (edge.startLabel ? 1 : 0) + (edge.endLabel ? 1 : 0) + 1

    if (edge.splitWithDummy) {
      const dummyId = `dummy:${edge.id}`
      dummyNodeIds.set(edge.id, dummyId)
      g.setNode(dummyId, {
        width: Math.max(1, labelWidth),
        height: 1,
        isDummy: true,
      })
      const startMinlen = Math.max(1, Math.ceil((startSpan + (edge.startLabel ? 1 : 0)) / Math.max(1, ranksep)))
      const endMinlen = Math.max(1, Math.ceil((endSpan + (edge.endLabel ? 1 : 0)) / Math.max(1, ranksep)))
      g.setEdge(edge.from, dummyId, { minlen: startMinlen }, `${edge.id}:s`)
      g.setEdge(dummyId, edge.to, { minlen: endMinlen }, `${edge.id}:e`)
    } else {
      directEdgeIds.add(edge.id)
      const minlen = Math.max(1, Math.ceil(requiredSpan / Math.max(1, ranksep)))
      // Cap edge label width passed to Dagre so very long labels do not inflate column spacing,
      // and center labelpos so labels stay near the route rather than drifting outside group boxes.
      const layoutLabelWidth = Math.max(1, Math.min(labelWidth, 12))
      g.setEdge(
        edge.from,
        edge.to,
        {
          width: layoutLabelWidth,
          height: edge.label ? 1 : 0,
          labelpos: 'c',
          minlen,
        },
        edge.id,
      )
    }
  }

  if (nodes.length > 0) {
    dagre.layout(g as any)
  }

  return {
    measured: sanitizedMeasured,
    graph: g,
    envelopes,
    noteGap,
    deferredEdges,
    deferredGroupEdges,
    dummyNodeIds,
    directEdgeIds,
  }
}

/**
 * Expand group boxes bottom-up (post-order by depth descending) to enclose all direct children and their attached Notes.
 */
export function expandGroupsBottomUp(
  measured: MeasuredGraphScene,
  nodeBoxes: Map<string, GridBox>,
  noteBoxes: Map<string, GridBox>,
  opts?: { preserveExistingBounds?: boolean },
): void {
  const { nodes, nodeMap, notesByTarget } = measured

  const depthOf = (id: string): number => {
    let d = 0
    let curr = nodeMap.get(id)?.node.parentId
    const seen = new Set<string>()
    while (curr && !seen.has(curr)) {
      d++
      seen.add(curr)
      curr = nodeMap.get(curr)?.node.parentId
    }
    return d
  }

  const groupNodes = nodes.filter(m => m.node.kind === 'group').sort((a, b) => depthOf(b.node.id) - depthOf(a.node.id))

  for (const gm of groupNodes) {
    const directChildren = nodes.filter(c => c.node.parentId === gm.node.id && c.node.id !== gm.node.id)
    if (directChildren.length === 0) continue

    let minL = Infinity
    let minT = Infinity
    let maxR = -Infinity
    let maxB = -Infinity

    for (const child of directChildren) {
      const cBox = nodeBoxes.get(child.node.id)
      if (cBox) {
        minL = Math.min(minL, cBox.left)
        minT = Math.min(minT, cBox.top)
        maxR = Math.max(maxR, cBox.right)
        maxB = Math.max(maxB, cBox.bottom)
      }
      const childNotes = notesByTarget.get(child.node.id) ?? []
      for (const cn of childNotes) {
        const nb = noteBoxes.get(cn.note.id)
        if (nb) {
          minL = Math.min(minL, nb.left)
          minT = Math.min(minT, nb.top)
          maxR = Math.max(maxR, nb.right)
          maxB = Math.max(maxB, nb.bottom)
        }
      }
    }

    if (minL !== Infinity) {
      const headerRows = gm.headerRows ?? 1
      const padLeft = 2
      const padRight = 2
      const padTop = headerRows + 2
      const padBottom = 2

      let left = minL - padLeft
      let top = minT - padTop
      let right = maxR + padRight
      let bottom = maxB + padBottom

      if (opts?.preserveExistingBounds) {
        const existing = nodeBoxes.get(gm.node.id)
        if (existing) {
          left = Math.min(left, existing.left)
          top = Math.min(top, existing.top)
          right = Math.max(right, existing.right)
          bottom = Math.max(bottom, existing.bottom)
        }
      }

      const width = Math.max(gm.width, right - left + 1)
      const height = Math.max(gm.height, bottom - top + 1)
      nodeBoxes.set(gm.node.id, makeGridBox(left, top, width, height))
    }
  }
}

/**
 * Stage 3: Unpack Dagre envelopes into concrete GridBox coordinates for nodes, groups, and Notes.
 */
export function unpackEnvelopes(solved: SolvedEnvelopeGraph): UnpackedBoxScene {
  const { measured, graph, envelopes, noteGap } = solved
  const { nodes } = measured

  const nodeBoxes = new Map<string, GridBox>()
  const noteBoxes = new Map<string, GridBox>()

  // 1. Extract concrete host boxes and attached Note boxes
  for (const m of nodes) {
    const v = graph.node(m.node.id) as LayoutNode | undefined
    const env = envelopes.get(m.node.id)!
    const vx = typeof v?.x === 'number' && !isNaN(v.x) ? v.x : 0
    const vy = typeof v?.y === 'number' && !isNaN(v.y) ? v.y : 0

    const envLeft = Math.round(vx - env.envWidth / 2)
    const envTop = Math.round(vy - env.envHeight / 2)

    const hostLeft = envLeft + env.padLeft
    const hostTop = envTop + env.padTop
    const hostBox = makeGridBox(hostLeft, hostTop, m.width, m.height)
    nodeBoxes.set(m.node.id, hostBox)

    // Left notes (stacked vertically centered on host)
    if (env.leftNotes.length > 0) {
      const totalH = env.leftNotes.reduce((sum, n) => sum + n.height, 0) + Math.max(0, env.leftNotes.length - 1)
      let curY = hostBox.centerY - Math.floor(totalH / 2)
      for (const n of env.leftNotes) {
        const nLeft = hostBox.left - noteGap - n.width
        noteBoxes.set(n.note.id, makeGridBox(nLeft, curY, n.width, n.height))
        curY += n.height + 1
      }
    }

    // Right notes (stacked vertically centered on host)
    if (env.rightNotes.length > 0) {
      const totalH = env.rightNotes.reduce((sum, n) => sum + n.height, 0) + Math.max(0, env.rightNotes.length - 1)
      let curY = hostBox.centerY - Math.floor(totalH / 2)
      for (const n of env.rightNotes) {
        const nLeft = hostBox.right + noteGap + 1
        noteBoxes.set(n.note.id, makeGridBox(nLeft, curY, n.width, n.height))
        curY += n.height + 1
      }
    }

    // Top notes (stacked upward from host.top - noteGap)
    if (env.topNotes.length > 0) {
      let curBottom = hostBox.top - noteGap - 1
      for (let i = env.topNotes.length - 1; i >= 0; i--) {
        const n = env.topNotes[i]
        const nTop = curBottom - n.height + 1
        const nLeft = hostBox.centerX - Math.floor(n.width / 2)
        noteBoxes.set(n.note.id, makeGridBox(nLeft, nTop, n.width, n.height))
        curBottom = nTop - noteGap - 1
      }
    }

    // Bottom notes (stacked downward from host.bottom + noteGap)
    if (env.bottomNotes.length > 0) {
      let curTop = hostBox.bottom + noteGap + 1
      for (const n of env.bottomNotes) {
        const nLeft = hostBox.centerX - Math.floor(n.width / 2)
        noteBoxes.set(n.note.id, makeGridBox(nLeft, curTop, n.width, n.height))
        curTop += n.height + noteGap
      }
    }
  }

  // 2. Expand group boxes bottom-up (post-order by depth descending)
  expandGroupsBottomUp(measured, nodeBoxes, noteBoxes)

  return {
    solved,
    nodeBoxes,
    noteBoxes,
  }
}
