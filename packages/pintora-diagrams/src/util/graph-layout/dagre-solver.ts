import type { Bounds, Point } from '@pintora/core'
import dagre from '@pintora/dagre'
import { createLayoutGraph, getGraphSplinesOption, type LayoutNode } from '../graph'
import {
  expandPositionedGroupsBottomUp,
  makePositionedBox,
  makePositionedBoxFromCenter,
  portSideNormalRad,
  routeManhattanEdges,
} from './manhattan-router'
import { registerLayoutSolver } from './registry'
import type {
  GraphLayoutInput,
  GraphLayoutOutput,
  GraphLayoutSolver,
  LayoutAttachedNoteInput,
  LayoutEdgeInput,
  LayoutNodeInput,
  PortSide,
  PositionedBox,
  PositionedEdge,
} from './types'

type NoteEnvelope = {
  padLeft: number
  padRight: number
  padTop: number
  padBottom: number
  envWidth: number
  envHeight: number
  leftNotes: LayoutAttachedNoteInput[]
  rightNotes: LayoutAttachedNoteInput[]
  topNotes: LayoutAttachedNoteInput[]
  bottomNotes: LayoutAttachedNoteInput[]
}

function computeContinuousNoteEnvelope(node: LayoutNodeInput, attached: LayoutAttachedNoteInput[]): NoteEnvelope {
  const leftNotes = attached.filter(n => n.placement === 'left')
  const rightNotes = attached.filter(n => n.placement === 'right')
  const topNotes = attached.filter(n => n.placement === 'top')
  const bottomNotes = attached.filter(n => n.placement === 'bottom')

  const padLeft = leftNotes.length ? Math.max(...leftNotes.map(n => n.width + n.margin)) : 0
  const padRight = rightNotes.length ? Math.max(...rightNotes.map(n => n.width + n.margin)) : 0
  const padTop = topNotes.length ? topNotes.reduce((sum, n) => sum + n.height + n.margin, 0) : 0
  const padBottom = bottomNotes.length ? bottomNotes.reduce((sum, n) => sum + n.height + n.margin, 0) : 0

  const topBottomMaxW = Math.max(0, ...topNotes.map(n => n.width), ...bottomNotes.map(n => n.width))
  const leftTotalH = leftNotes.length
    ? leftNotes.reduce((sum, n) => sum + n.height, 0) + leftNotes.slice(1).reduce((sum, n) => sum + n.margin, 0)
    : 0
  const rightTotalH = rightNotes.length
    ? rightNotes.reduce((sum, n) => sum + n.height, 0) + rightNotes.slice(1).reduce((sum, n) => sum + n.margin, 0)
    : 0

  const envWidth = Math.max(node.width + padLeft + padRight, topBottomMaxW)
  const envHeight = Math.max(node.height + padTop + padBottom, leftTotalH, rightTotalH)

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
  while (curr !== undefined && !seen.has(curr)) {
    if (curr === childId) return true
    seen.add(curr)
    curr = parentOf.get(curr)
  }
  return false
}

function isAncestor(nodeMap: Map<string, LayoutNodeInput>, ancestorId: string, nodeId: string): boolean {
  let curr = nodeMap.get(nodeId)?.parentId
  const seen = new Set<string>()
  while (curr !== undefined && !seen.has(curr)) {
    if (curr === ancestorId) return true
    seen.add(curr)
    curr = nodeMap.get(curr)?.parentId
  }
  return false
}

function inferPolylineSide(from: Point, to: Point): PortSide {
  const dx = to.x - from.x
  const dy = to.y - from.y
  if (Math.abs(dx) >= Math.abs(dy)) {
    return dx >= 0 ? 'E' : 'W'
  }
  return dy >= 0 ? 'S' : 'N'
}

export class DagreGraphLayoutSolver implements GraphLayoutSolver {
  readonly name = 'dagre'

  solve(input: GraphLayoutInput): GraphLayoutOutput {
    const isOrtho = input.edgeRouting === 'ortho'
    const nodeMap = new Map<string, LayoutNodeInput>()
    const childrenMap = new Map<string, string[]>()

    for (const n of input.nodes) {
      nodeMap.set(n.id, n)
    }
    const acceptedParent = new Map<string, string>()
    for (const n of nodeMap.values()) {
      if (
        n.parentId !== undefined &&
        nodeMap.has(n.parentId) &&
        !wouldCreateParentCycle(acceptedParent, n.id, n.parentId)
      ) {
        acceptedParent.set(n.id, n.parentId)
        const list = childrenMap.get(n.parentId) ?? []
        list.push(n.id)
        childrenMap.set(n.parentId, list)
      } else if (n.parentId !== undefined) {
        nodeMap.set(n.id, { ...n, parentId: undefined })
      }
    }
    const sanitizedNodes = Array.from(nodeMap.values())

    const notes = (input.notes ?? []).filter(nt => nodeMap.has(nt.targetId))
    const notesByTargetInput = new Map<string, LayoutAttachedNoteInput[]>()
    const notesByTargetIds = new Map<string, string[]>()
    for (const nt of notes) {
      const list = notesByTargetInput.get(nt.targetId) ?? []
      list.push(nt)
      notesByTargetInput.set(nt.targetId, list)

      const ids = notesByTargetIds.get(nt.targetId) ?? []
      ids.push(nt.id)
      notesByTargetIds.set(nt.targetId, ids)
    }

    const hasCompound = input.nodes.some(n => n.kind === 'group' || n.parentId !== undefined)
    const g = createLayoutGraph({
      multigraph: true,
      directed: true,
      compound: hasCompound,
    })

    // In ortho mode, guarantee ranksep and nodesep give enough clearance for marker-safe stubs & corner fillets
    let effectiveRanksep = input.ranksep
    let effectiveNodesep = input.nodesep
    if (isOrtho && input.edges.length > 0) {
      const cornerRadius = input.orthoCornerRadius ?? 6
      const trackGap = input.orthoTrackGap ?? 12
      let maxStubSum = 0
      for (const e of input.edges) {
        if (e.invisible) continue
        const s = (e.startStubLength ?? 18) + (e.endStubLength ?? 18)
        if (s > maxStubSum) maxStubSum = s
      }
      effectiveRanksep = Math.max(input.ranksep, maxStubSum + cornerRadius * 2 + trackGap)
      effectiveNodesep = Math.max(input.nodesep, 36)
    }

    const graphOpts: Record<string, unknown> = {
      nodesep: effectiveNodesep,
      edgesep: input.edgesep,
      ranksep: effectiveRanksep,
      splines: isOrtho ? 'polyline' : getGraphSplinesOption(input.edgeRouting),
    }
    if (!input.useDefaultRankdir || isOrtho) {
      graphOpts.rankdir = input.direction
    }
    if (input.avoidLabelOnBorder) {
      graphOpts.avoid_label_on_border = true
    }

    g.setGraph(graphOpts as any)
    g.setDefaultEdgeLabel(() => ({}))

    const envelopes = new Map<string, NoteEnvelope>()

    for (const n of input.nodes) {
      if (n.isStructuralRoot) {
        g.setNode(n.id, {})
        continue
      }

      const attached = notesByTargetInput.get(n.id) ?? []
      const env = computeContinuousNoteEnvelope(n, attached)
      envelopes.set(n.id, env)

      if (n.kind === 'group') {
        const hasKids = (childrenMap.get(n.id)?.length ?? 0) > 0
        const nodeOpts: Record<string, unknown> = {}
        if (!hasKids) {
          nodeOpts.width = isOrtho ? env.envWidth : n.width
          nodeOpts.height = isOrtho ? env.envHeight : n.height
        } else if (isOrtho) {
          const pad = n.padding
          nodeOpts.marginl = Math.max(n.margin?.left ?? 0, pad?.left ?? 12)
          nodeOpts.marginr = Math.max(n.margin?.right ?? 0, pad?.right ?? 12)
        } else {
          if (n.padding?.top) nodeOpts.paddingt = n.padding.top
          if (n.padding?.bottom) nodeOpts.paddingb = n.padding.bottom
        }
        if (n.minWidth !== undefined) nodeOpts.minwidth = n.minWidth
        if (n.margin?.top !== undefined) nodeOpts.margint = n.margin.top
        if (n.margin?.bottom !== undefined) nodeOpts.marginb = n.margin.bottom
        if (n.margin?.left !== undefined && nodeOpts.marginl === undefined) nodeOpts.marginl = n.margin.left
        if (n.margin?.right !== undefined && nodeOpts.marginr === undefined) nodeOpts.marginr = n.margin.right
        g.setNode(n.id, nodeOpts as any)
      } else {
        const nodeOpts: Record<string, unknown> = {
          width: isOrtho ? env.envWidth : n.width,
          height: isOrtho ? env.envHeight : n.height,
        }
        if (n.margin?.top !== undefined) nodeOpts.margint = n.margin.top
        if (n.margin?.bottom !== undefined) nodeOpts.marginb = n.margin.bottom
        if (n.margin?.left !== undefined) nodeOpts.marginl = n.margin.left
        if (n.margin?.right !== undefined) nodeOpts.marginr = n.margin.right
        if (n.outerWidth !== undefined) nodeOpts.outerWidth = n.outerWidth
        if (n.outerHeight !== undefined) nodeOpts.outerHeight = n.outerHeight

        // In non-ortho mode, keep host node centered on its true width/height so Dagre's
        // assignNodeIntersects hits the host box rather than an enlarged NoteEnvelope
        if (!isOrtho && attached.length > 0) {
          for (const nt of attached) {
            if (nt.placement === 'left') {
              nodeOpts.marginl = nt.width
              if ((nodeOpts.height as number) < nt.height) nodeOpts.height = nt.height
            } else if (nt.placement === 'right') {
              nodeOpts.marginr = nt.width
              if ((nodeOpts.height as number) < nt.height) nodeOpts.height = nt.height
            } else if (nt.placement === 'top') {
              nodeOpts.margint = nt.height
              if ((nodeOpts.width as number) < nt.width) nodeOpts.width = nt.width
            } else if (nt.placement === 'bottom') {
              nodeOpts.marginb = nt.height
              if ((nodeOpts.width as number) < nt.width) nodeOpts.width = nt.width
            }
          }
        }
        g.setNode(n.id, nodeOpts as any)
      }
    }

    if (hasCompound) {
      for (const [childId, parentId] of acceptedParent.entries()) {
        g.setParent(childId, parentId)
      }
    }

    const firstLeafDescendant = (groupId: string, visited = new Set<string>()): string | undefined => {
      if (visited.has(groupId)) return undefined
      visited.add(groupId)
      const kids = childrenMap.get(groupId) ?? []
      for (const kid of kids) {
        const kn = nodeMap.get(kid)
        if (!kn) continue
        if (kn.kind !== 'group') return kid
        const leaf = firstLeafDescendant(kid, visited)
        if (leaf) return leaf
      }
      return undefined
    }

    const skippedPolylineHierarchyEdges: LayoutEdgeInput[] = []
    const skippedPolylineCompoundSelfEdgeIds = new Set<string>()
    const dummySplitMap = new Map<string, { dummyId: string; startName: string; endName: string }>()

    for (const edge of input.edges) {
      if (!nodeMap.has(edge.from) || !nodeMap.has(edge.to)) continue

      // Compound self-edge (non-empty group -> itself) crashes Dagre in polyline mode; defer it for manual loop routing
      if (!isOrtho && hasCompound && edge.from === edge.to && (childrenMap.get(edge.from)?.length ?? 0) > 0) {
        skippedPolylineHierarchyEdges.push(edge)
        skippedPolylineCompoundSelfEdgeIds.add(edge.id)
        continue
      }

      // Ancestor <-> Descendant edges cannot be inserted directly into Dagre compound graph without cycles
      const fromAncOfTo = hasCompound && isAncestor(nodeMap, edge.from, edge.to)
      const toAncOfFrom = hasCompound && isAncestor(nodeMap, edge.to, edge.from)
      if (fromAncOfTo || toAncOfFrom) {
        const descId = toAncOfFrom ? edge.from : edge.to
        const descNode = g.node(descId)
        if (descNode) {
          descNode.margint = Math.min((descNode.margint || 0) + 20, 40)
        }
        if (!isOrtho) {
          skippedPolylineHierarchyEdges.push(edge)
        }
        continue
      }

      if (isOrtho) {
        if (edge.from === edge.to) continue
        const fromNode = nodeMap.get(edge.from)!
        const toNode = nodeMap.get(edge.to)!
        const fromIsGroup = fromNode.kind === 'group' && (childrenMap.get(edge.from)?.length ?? 0) > 0
        const toIsGroup = toNode.kind === 'group' && (childrenMap.get(edge.to)?.length ?? 0) > 0

        if (fromIsGroup || toIsGroup) {
          const proxyFrom = fromIsGroup ? firstLeafDescendant(edge.from) : edge.from
          const proxyTo = toIsGroup ? firstLeafDescendant(edge.to) : edge.to
          if (
            proxyFrom &&
            proxyTo &&
            proxyFrom !== proxyTo &&
            !isAncestor(nodeMap, proxyFrom, proxyTo) &&
            !isAncestor(nodeMap, proxyTo, proxyFrom)
          ) {
            g.setEdge(proxyFrom, proxyTo, { minlen: edge.minlen ?? 1 }, `proxy:${edge.id}`)
          }
          continue
        }

        const edgeOpts: Record<string, unknown> = {
          minlen: edge.minlen ?? 1,
        }
        if (edge.weight !== undefined) edgeOpts.weight = edge.weight
        if (edge.labelSize) {
          edgeOpts.width = edge.labelSize.width
        }
        g.setEdge(edge.from, edge.to, edgeOpts, edge.id)
      } else {
        // Non-ortho (polyline / curved): preserve legacy dummy split & group proxy rules
        if (edge.polylineSplitWithDummy) {
          const dummyId = `dummy:${edge.id}`
          const startName = `${edge.id}:start`
          const endName = `${edge.id}:end`
          const pad = edge.dummyLabelPadding ?? { width: 10, height: 4 }
          g.setNode(dummyId, {
            width: edge.labelSize ? edge.labelSize.width + pad.width : 1,
            height: edge.labelSize ? edge.labelSize.height + pad.height : 1,
            isDummy: true,
          })

          const edgeSpaceWidth = Math.max(
            edge.startLabelSize?.width ?? 0,
            edge.endLabelSize?.width ?? 0,
            edge.labelSize?.width ?? 0,
          )
          const startMinlen = edge.startLabelSize
            ? 1 + Math.ceil(edge.startLabelSize.height / Math.max(1, input.ranksep))
            : 1
          const endMinlen = edge.endLabelSize ? 1 + Math.ceil(edge.endLabelSize.height / Math.max(1, input.ranksep)) : 1

          g.setEdge(edge.from, dummyId, { minlen: startMinlen, width: edgeSpaceWidth }, startName)
          g.setEdge(dummyId, edge.to, { minlen: endMinlen, width: edgeSpaceWidth }, endName)
          dummySplitMap.set(edge.id, { dummyId, startName, endName })
        } else {
          const edgeOpts: Record<string, unknown> = {}
          if (edge.minlen !== undefined) edgeOpts.minlen = edge.minlen
          if (edge.weight !== undefined) edgeOpts.weight = edge.weight
          if (edge.labelpos !== undefined) edgeOpts.labelpos = edge.labelpos
          g.setEdge(edge.from, edge.to, edgeOpts, edge.id)

          if (input.polylineGroupProxy === 'first-child' && edge.from !== edge.to) {
            const fromNode = nodeMap.get(edge.from)!
            const toNode = nodeMap.get(edge.to)!
            const toKids = childrenMap.get(edge.to) ?? []
            const fromKids = childrenMap.get(edge.from) ?? []
            if (toNode.kind === 'group' && toKids.length > 0) {
              const firstChild = toKids[0]
              if (firstChild !== edge.from && !isAncestor(nodeMap, edge.to, edge.from)) {
                g.setEdge(edge.from, firstChild, {}, `proxy:${edge.id}`)
              }
            } else if (fromNode.kind === 'group' && fromKids.length > 0) {
              const firstChild = fromKids[0]
              if (firstChild !== edge.to && !isAncestor(nodeMap, edge.from, edge.to)) {
                g.setEdge(firstChild, edge.to, {}, `proxy:${edge.id}`)
              }
            }
          }
        }
      }
    }

    if (!isOrtho) {
      for (const nt of notes) {
        g.setNode(nt.id, {
          width: nt.width,
          height: nt.height,
        })
      }
    }

    if (input.nodes.length > 0) {
      dagre.layout(g)
    }

    // Unpack positioned boxes for nodes, compound groups, and attached notes
    const nodeBoxes = new Map<string, PositionedBox>()
    const noteBoxes = new Map<string, PositionedBox>()

    for (const n of input.nodes) {
      const v = g.node(n.id) as LayoutNode | undefined
      if (n.isStructuralRoot) {
        if (v && Number.isFinite(v.x) && Number.isFinite(v.y)) {
          const w = v.width || 0
          const h = v.height || 0
          nodeBoxes.set(n.id, makePositionedBox(n.id, v.x - w / 2, v.y - h / 2, w, h))
        }
        continue
      }

      const vx = typeof v?.x === 'number' && Number.isFinite(v.x) ? v.x : 0
      const vy = typeof v?.y === 'number' && Number.isFinite(v.y) ? v.y : 0

      if (n.kind === 'group' && (childrenMap.get(n.id)?.length ?? 0) > 0) {
        const gw = Math.max(n.minWidth ?? 0, v?.width ?? n.width)
        const gh = Math.max(n.height, v?.height ?? n.height)
        nodeBoxes.set(n.id, makePositionedBoxFromCenter(n.id, vx, vy, gw, gh))
        continue
      }

      if (!isOrtho) {
        const dWidth = v?.width ?? n.width
        const dHeight = v?.height ?? n.height
        const hostBox = makePositionedBoxFromCenter(n.id, vx, vy, n.width, n.height)
        nodeBoxes.set(n.id, hostBox)

        const attached = notesByTargetInput.get(n.id) ?? []
        const targetStartX = vx - dWidth / 2
        const targetStartY = vy - dHeight / 2
        for (const nt of attached) {
          let nx = targetStartX
          let ny = targetStartY
          if (nt.placement === 'left') {
            nx = targetStartX - nt.width - nt.margin
          } else if (nt.placement === 'right') {
            nx = vx + dWidth / 2 + nt.margin
          } else if (nt.placement === 'top') {
            ny = targetStartY - nt.height - nt.margin
          } else if (nt.placement === 'bottom') {
            ny = targetStartY + dHeight + nt.margin
          }
          noteBoxes.set(nt.id, makePositionedBox(nt.id, nx, ny, nt.width, nt.height))
        }
        continue
      }

      const env = envelopes.get(n.id)!
      const envLeft = vx - env.envWidth / 2
      const envTop = vy - env.envHeight / 2

      const hostLeft = envLeft + env.padLeft
      const hostTop = envTop + env.padTop
      const hostBox = makePositionedBox(n.id, hostLeft, hostTop, n.width, n.height)
      nodeBoxes.set(n.id, hostBox)

      if (env.leftNotes.length > 0) {
        const totalH =
          env.leftNotes.reduce((sum, nt) => sum + nt.height, 0) +
          env.leftNotes.slice(1).reduce((sum, nt) => sum + nt.margin, 0)
        let curY = hostBox.y - totalH / 2
        for (const nt of env.leftNotes) {
          const nLeft = hostBox.left - nt.margin - nt.width
          noteBoxes.set(nt.id, makePositionedBox(nt.id, nLeft, curY, nt.width, nt.height))
          curY += nt.height + nt.margin
        }
      }

      if (env.rightNotes.length > 0) {
        const totalH =
          env.rightNotes.reduce((sum, nt) => sum + nt.height, 0) +
          env.rightNotes.slice(1).reduce((sum, nt) => sum + nt.margin, 0)
        let curY = hostBox.y - totalH / 2
        for (const nt of env.rightNotes) {
          const nLeft = hostBox.right + nt.margin
          noteBoxes.set(nt.id, makePositionedBox(nt.id, nLeft, curY, nt.width, nt.height))
          curY += nt.height + nt.margin
        }
      }

      if (env.topNotes.length > 0) {
        let curBottom = hostBox.top - env.topNotes[env.topNotes.length - 1].margin
        for (let i = env.topNotes.length - 1; i >= 0; i--) {
          const nt = env.topNotes[i]
          const nTop = curBottom - nt.height
          const nLeft = hostBox.x - nt.width / 2
          noteBoxes.set(nt.id, makePositionedBox(nt.id, nLeft, nTop, nt.width, nt.height))
          if (i > 0) {
            curBottom = nTop - env.topNotes[i - 1].margin
          }
        }
      }

      if (env.bottomNotes.length > 0) {
        let curTop = hostBox.bottom + env.bottomNotes[0].margin
        for (const nt of env.bottomNotes) {
          const nLeft = hostBox.x - nt.width / 2
          noteBoxes.set(nt.id, makePositionedBox(nt.id, nLeft, curTop, nt.width, nt.height))
          curTop += nt.height + nt.margin
        }
      }
    }

    const hasExplicitGroupPadding = input.nodes.some(
      n => n.kind === 'group' && n.padding && (n.padding.left > 0 || n.padding.right > 0),
    )
    if (isOrtho || hasExplicitGroupPadding) {
      expandPositionedGroupsBottomUp(sanitizedNodes, nodeMap, nodeBoxes, noteBoxes, notesByTargetIds, {
        preserveExistingBounds: !isOrtho && !hasExplicitGroupPadding,
      })
    }

    // Edge routing branch
    let positionedEdges: Map<string, PositionedEdge>
    if (isOrtho) {
      positionedEdges = routeManhattanEdges({
        input,
        nodeMap,
        nodeBoxes,
        noteBoxes,
        notesByTarget: notesByTargetIds,
      })
    } else {
      positionedEdges = new Map<string, PositionedEdge>()
      for (const edge of input.edges) {
        if (edge.invisible) continue
        const splitInfo = dummySplitMap.get(edge.id)
        if (splitInfo) {
          const sEdge = g.edge(edge.from, splitInfo.dummyId, splitInfo.startName)
          const eEdge = g.edge(splitInfo.dummyId, edge.to, splitInfo.endName)
          const dNode = g.node(splitInfo.dummyId) as LayoutNode | undefined
          if (!sEdge || !eEdge) continue
          const startPoints: Point[] = (sEdge.points ?? []).map((p: Point) => ({ x: p.x, y: p.y }))
          const endPoints: Point[] = (eEdge.points ?? []).map((p: Point) => ({ x: p.x, y: p.y }))
          const combined = [...startPoints, ...endPoints.slice(1)]
          const dummyCenter = { x: dNode?.x ?? 0, y: dNode?.y ?? 0 }
          const sourceSide =
            startPoints.length >= 2 ? inferPolylineSide(startPoints[0], startPoints[1]) : ('S' as PortSide)
          const targetSide =
            endPoints.length >= 2
              ? inferPolylineSide(endPoints[endPoints.length - 1], endPoints[endPoints.length - 2])
              : ('N' as PortSide)

          positionedEdges.set(edge.id, {
            id: edge.id,
            points: combined,
            dummySegments: { startPoints, endPoints, dummyCenter },
            sourceSide,
            targetSide,
            sourceNormalRad: portSideNormalRad(sourceSide),
            targetNormalRad: portSideNormalRad(targetSide),
            labelCenter: dummyCenter,
          })
          continue
        }

        const dEdge = g.edge(edge.from, edge.to, edge.id)
        if (dEdge && Array.isArray(dEdge.points)) {
          const pts: Point[] = dEdge.points.map((p: Point) => ({ x: p.x, y: p.y }))
          const sourceSide = pts.length >= 2 ? inferPolylineSide(pts[0], pts[1]) : ('S' as PortSide)
          const targetSide =
            pts.length >= 2 ? inferPolylineSide(pts[pts.length - 1], pts[pts.length - 2]) : ('N' as PortSide)
          positionedEdges.set(edge.id, {
            id: edge.id,
            points: pts,
            sourceSide,
            targetSide,
            sourceNormalRad: portSideNormalRad(sourceSide),
            targetNormalRad: portSideNormalRad(targetSide),
            labelCenter: dEdge.labelPoint ? { x: dEdge.labelPoint.x, y: dEdge.labelPoint.y } : undefined,
          })
        }
      }

      for (const edge of skippedPolylineHierarchyEdges) {
        if (edge.invisible) continue
        const fromBox = nodeBoxes.get(edge.from)
        const toBox = nodeBoxes.get(edge.to)
        const fromInput = nodeMap.get(edge.from)
        const toInput = nodeMap.get(edge.to)
        if (!fromBox || !toBox || !fromInput || !toInput) continue

        if (edge.from === edge.to) {
          const offsetY = Math.min(16, Math.max(6, fromBox.height * 0.2))
          const loopX = fromBox.right + 28
          const startPoint: Point = { x: fromBox.right, y: fromBox.y - offsetY }
          const endPoint: Point = { x: fromBox.right, y: fromBox.y + offsetY }
          const pts: Point[] = [startPoint, { x: loopX, y: startPoint.y }, { x: loopX, y: endPoint.y }, endPoint]
          positionedEdges.set(edge.id, {
            id: edge.id,
            points: pts,
            sourceSide: 'E',
            targetSide: 'E',
            sourceNormalRad: portSideNormalRad('E'),
            targetNormalRad: portSideNormalRad('E'),
          })
          continue
        }

        let startPoint: Point
        let endPoint: Point
        if (toInput.kind === 'group') {
          const titleOffset = toInput.headerHeight ?? edge.labelSize?.height ?? 15
          startPoint = { x: fromBox.x, y: fromBox.top }
          endPoint = { x: toBox.x, y: toBox.top + titleOffset }
        } else if (fromInput.kind === 'group') {
          const titleOffset = fromInput.headerHeight ?? edge.labelSize?.height ?? 15
          startPoint = { x: fromBox.x, y: fromBox.top + titleOffset }
          endPoint = { x: toBox.x, y: toBox.top }
        } else {
          startPoint = { x: fromBox.x, y: fromBox.y }
          endPoint = { x: toBox.x, y: toBox.y }
        }
        const pts = [startPoint, endPoint]
        const sourceSide = inferPolylineSide(startPoint, endPoint)
        const targetSide = inferPolylineSide(endPoint, startPoint)
        positionedEdges.set(edge.id, {
          id: edge.id,
          points: pts,
          sourceSide,
          targetSide,
          sourceNormalRad: portSideNormalRad(sourceSide),
          targetNormalRad: portSideNormalRad(targetSide),
        })
      }
    }

    const bounds = this.computeBounds(
      input,
      nodeMap,
      nodeBoxes,
      noteBoxes,
      positionedEdges,
      g,
      isOrtho,
      skippedPolylineCompoundSelfEdgeIds,
    )

    return {
      bounds,
      nodes: nodeBoxes,
      notes: noteBoxes,
      edges: positionedEdges,
    }
  }

  private computeBounds(
    input: GraphLayoutInput,
    nodeMap: Map<string, LayoutNodeInput>,
    nodeBoxes: Map<string, PositionedBox>,
    noteBoxes: Map<string, PositionedBox>,
    edges: Map<string, PositionedEdge>,
    g: ReturnType<typeof createLayoutGraph>,
    isOrtho: boolean,
    skippedSelfEdgeIds?: Set<string>,
  ): Bounds {
    let left = 0
    let top = 0
    let right = 0
    let bottom = 0

    if (!isOrtho) {
      // Match getGraphBounds() behavior for 100% polyline/curved snapshot compatibility
      g.nodes().forEach(k => {
        if (noteBoxes.has(k)) return
        const dNode = g.node(k) as LayoutNode | undefined
        if (!dNode) return
        const inputNode = nodeMap.get(k)
        const box = nodeBoxes.get(k)
        const x = box ? box.x : dNode.x
        const y = box ? box.y : dNode.y
        const width = inputNode?.outerWidth || box?.width || dNode.outerWidth || dNode.width || 0
        const height = inputNode?.outerHeight || box?.height || dNode.outerHeight || dNode.height || 0

        left = Math.min(x, left)
        right = Math.max(x + width / 2, right)
        top = Math.min(y, top)
        bottom = Math.max(y + height / 2, bottom)
      })
      for (const nb of noteBoxes.values()) {
        left = Math.min(left, nb.left)
        top = Math.min(top, nb.top)
        right = Math.max(right, nb.right)
        bottom = Math.max(bottom, nb.bottom)
      }
      if (skippedSelfEdgeIds && skippedSelfEdgeIds.size > 0) {
        for (const edgeId of skippedSelfEdgeIds) {
          const edge = edges.get(edgeId)
          if (!edge) continue
          for (const pt of edge.points) {
            left = Math.min(left, pt.x)
            top = Math.min(top, pt.y)
            right = Math.max(right, pt.x)
            bottom = Math.max(bottom, pt.y)
          }
        }
      }
      return {
        left,
        right,
        top,
        bottom,
        width: right - left,
        height: bottom - top,
      }
    }

    left = Infinity
    top = Infinity
    right = -Infinity
    bottom = -Infinity
    for (const [id, box] of nodeBoxes.entries()) {
      const inputNode = nodeMap.get(id)
      if (inputNode?.isStructuralRoot) continue
      const w = Math.max(box.width, inputNode?.outerWidth ?? 0)
      const h = Math.max(box.height, inputNode?.outerHeight ?? 0)
      left = Math.min(left, box.x - w / 2)
      right = Math.max(right, box.x + w / 2)
      top = Math.min(top, box.y - h / 2)
      bottom = Math.max(bottom, box.y + h / 2)
    }

    for (const nb of noteBoxes.values()) {
      left = Math.min(left, nb.left)
      right = Math.max(right, nb.right)
      top = Math.min(top, nb.top)
      bottom = Math.max(bottom, nb.bottom)
    }

    for (const edge of edges.values()) {
      for (const pt of edge.points) {
        left = Math.min(left, pt.x)
        right = Math.max(right, pt.x)
        top = Math.min(top, pt.y)
        bottom = Math.max(bottom, pt.y)
      }
    }

    if (!Number.isFinite(left)) {
      return { left: 0, right: 0, top: 0, bottom: 0, width: 0, height: 0 }
    }

    return {
      left,
      right,
      top,
      bottom,
      width: right - left,
      height: bottom - top,
    }
  }
}

export const defaultDagreLayoutSolver = new DagreGraphLayoutSolver()
registerLayoutSolver('dagre', defaultDagreLayoutSolver)
