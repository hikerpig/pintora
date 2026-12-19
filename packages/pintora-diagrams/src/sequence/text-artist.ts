import { stringCellWidth, wrapTextByCellWidth } from '@pintora/core'
import type { IDiagramTextArtist, TextArtistOptions, TextDiagramOp, TextDiagramPlan } from '@pintora/core'
import { getConf, type SequenceConf } from './config'
import type { SequenceDiagramIR } from './db'
import { buildSequenceSemanticModel, type SequenceBlockModel, type SequenceSemanticModel } from './semantic-model'

type SpacingParams = {
  actorPad: number
  baseHeaderGap: number
  nestingStep: number
}

function splitLines(text: string): string[] {
  return (text || '').split('\n').map(l => l.trimEnd())
}

function maxLineWidth(text: string): number {
  const lines = splitLines(text)
  return Math.max(0, ...lines.map(l => stringCellWidth(l)))
}

function formatMessageText(text: string, sequenceNumber?: number): string {
  if (sequenceNumber !== undefined) {
    return text ? `${sequenceNumber}. ${text}` : `${sequenceNumber}.`
  }
  return text
}

function solveSequencePlan(model: SequenceSemanticModel, spacing: SpacingParams): TextDiagramPlan {
  const { participants, participantBoxes, events, blocks, activations } = model
  const N = participants.length

  if (N === 0) {
    if (model.title) {
      const tw = Math.max(1, stringCellWidth(model.title))
      return {
        width: tw,
        height: 1,
        ops: [
          {
            type: 'text',
            x: Math.floor(tw / 2),
            y: 0,
            text: model.title,
            align: 'center',
            layer: 'overlay',
            role: 'title',
          },
        ],
      }
    }
    return { width: 1, height: 1, ops: [] }
  }

  const orderById = new Map<string, number>()
  participants.forEach(p => orderById.set(p.id, p.order))

  // 1. Actor header box dimensions
  const actorLines = participants.map(p => {
    const labelLines = splitLines(p.label)
    return p.classifier ? [`<<${p.classifier}>>`, ...labelLines] : labelLines
  })
  const actorHeaderHeight = Math.max(3, ...actorLines.map(ls => ls.length + 2))
  const actorWidths = participants.map((_p, i) =>
    Math.max(10, Math.max(1, ...actorLines[i].map(l => stringCellWidth(l))) + spacing.actorPad),
  )
  const halfLeft = actorWidths.map(w => Math.floor(w / 2))
  const halfRight = actorWidths.map((w, i) => w - 1 - halfLeft[i])

  // 2. Pairwise minimum span constraints D[i][j] for i < j
  const D: number[][] = Array.from({ length: N }, () => Array(N).fill(0))
  const enforce = (i: number, j: number, dist: number) => {
    if (i < 0 || j >= N || i >= j) return
    if (dist > D[i][j]) D[i][j] = dist
  }

  // Adjacent actor headers & participantBox gaps
  for (let i = 0; i < N - 1; i++) {
    let gap = halfRight[i] + halfLeft[i + 1] + spacing.baseHeaderGap
    if (participants[i].boxId !== participants[i + 1].boxId) {
      gap += 4
    }
    enforce(i, i + 1, gap)
  }

  // Track rightmost extent past last actor and leftmost extent before first actor
  let extraLeftMargin = 0
  let extraRightExtent = 0

  for (const b of participantBoxes) {
    if (b.startOrder === 0) {
      extraLeftMargin = Math.max(extraLeftMargin, 2)
    }
    if (b.endOrder === N - 1) {
      extraRightExtent = Math.max(extraRightExtent, 2)
    }
  }

  // Track max self-message extent per actor
  const maxSelfExtent = Array<number>(N).fill(0)

  for (const ev of events) {
    if (ev.kind === 'message') {
      const fromIdx = orderById.get(ev.fromActorId)
      const toIdx = orderById.get(ev.toActorId)
      if (fromIdx === undefined || toIdx === undefined) continue
      const formatted = formatMessageText(ev.text, ev.sequenceNumber)
      const labelW = maxLineWidth(formatted)

      if (ev.isSelf) {
        const selfExtent = Math.max(8, labelW + 4)
        maxSelfExtent[fromIdx] = Math.max(maxSelfExtent[fromIdx], selfExtent)
        if (fromIdx + 1 < N) {
          enforce(fromIdx, fromIdx + 1, selfExtent + halfLeft[fromIdx + 1] + 2)
        } else {
          extraRightExtent = Math.max(extraRightExtent, selfExtent)
        }
      } else {
        const i = Math.min(fromIdx, toIdx)
        const j = Math.max(fromIdx, toIdx)
        enforce(i, j, Math.max(6, labelW + 4))
      }
    } else if (ev.kind === 'note') {
      const noteW = Math.max(8, maxLineWidth(ev.text) + 4)
      const orders = ev.actorIds.map(id => orderById.get(id)).filter((o): o is number => o !== undefined)
      if (orders.length === 0) continue

      if (ev.placement === 'right') {
        const i = orders[0]
        if (i + 1 < N) {
          enforce(i, i + 1, noteW + 4)
        } else {
          extraRightExtent = Math.max(extraRightExtent, noteW + 2)
        }
      } else if (ev.placement === 'left') {
        const j = orders[0]
        if (j > 0) {
          enforce(j - 1, j, noteW + 4)
        } else {
          extraLeftMargin = Math.max(extraLeftMargin, noteW + 2 - halfLeft[0])
        }
      } else {
        // over
        const i = Math.min(...orders)
        const j = Math.max(...orders)
        if (i === j) {
          const noteHalfL = Math.floor(noteW / 2)
          const noteHalfR = noteW - 1 - noteHalfL
          if (i === 0) {
            extraLeftMargin = Math.max(extraLeftMargin, Math.max(0, noteHalfL - halfLeft[0]))
          } else {
            enforce(i - 1, i, halfRight[i - 1] + noteHalfL + 2)
          }
          if (i === N - 1) {
            extraRightExtent = Math.max(extraRightExtent, Math.max(0, noteHalfR - halfRight[N - 1]))
          } else {
            enforce(i, i + 1, noteHalfR + halfLeft[i + 1] + 2)
          }
        } else {
          enforce(i, j, Math.max(0, noteW - halfLeft[i] - halfRight[j]))
        }
      }
    }
  }

  // Control block header width & nesting padding constraints
  for (const b of blocks) {
    const [minO, maxO] = b.involvedActorOrders
    const pad = (b.nestingPadLevel + 1) * spacing.nestingStep
    if (minO === 0) {
      extraLeftMargin = Math.max(extraLeftMargin, pad + 2)
    }
    if (maxO === N - 1) {
      extraRightExtent = Math.max(extraRightExtent, pad + 2)
    }
    const headerText = `${b.kind} ${b.label}`.trim()
    const sectionMaxW = Math.max(0, ...b.sections.map(s => stringCellWidth(s.label)))
    const reqInnerW = Math.max(stringCellWidth(headerText), sectionMaxW) + 6
    if (minO < maxO) {
      enforce(minO, maxO, Math.max(0, reqInnerW - halfLeft[minO] - halfRight[maxO] - pad * 2))
    } else if (minO === N - 1) {
      const curSpan = halfLeft[minO] + halfRight[minO] + pad * 2 + 1
      if (reqInnerW > curSpan) {
        extraRightExtent = Math.max(extraRightExtent, reqInnerW - curSpan + pad + 2)
      }
    }
  }

  // 3. Forward-pass longest-path solution for lifeline centers C[0..N-1]
  const C: number[] = Array(N).fill(0)
  C[0] = halfLeft[0] + extraLeftMargin
  for (let j = 1; j < N; j++) {
    let best = C[j - 1] + 4
    for (let i = 0; i < j; i++) {
      best = Math.max(best, C[i] + D[i][j])
    }
    C[j] = best
  }

  // Compute block horizontal bounds
  const blockLeftMap = new Map<string, number>()
  const blockRightMap = new Map<string, number>()
  for (const b of blocks) {
    const [minO, maxO] = b.involvedActorOrders
    const pad = (b.nestingPadLevel + 1) * spacing.nestingStep
    const left = Math.max(0, C[minO] - halfLeft[minO] - pad)
    const rightBase = C[maxO] + Math.max(halfRight[maxO], maxSelfExtent[maxO]) + pad
    const headerText = `${b.kind} ${b.label}`.trim()
    const sectionMaxW = Math.max(0, ...b.sections.map(s => stringCellWidth(s.label)))
    const minRight = left + Math.max(stringCellWidth(headerText), sectionMaxW) + 5
    blockLeftMap.set(b.id, left)
    blockRightMap.set(b.id, Math.max(rightBase, minRight))
  }

  let canvasWidth = C[N - 1] + Math.max(halfRight[N - 1], extraRightExtent) + 1
  for (const right of blockRightMap.values()) {
    canvasWidth = Math.max(canvasWidth, right + 1)
  }
  for (const ev of events) {
    if (ev.kind === 'divider') {
      canvasWidth = Math.max(canvasWidth, stringCellWidth(ev.text) + 10)
    }
  }
  if (model.title) {
    canvasWidth = Math.max(canvasWidth, stringCellWidth(model.title) + 2)
  }

  // 4. Vertical row cursor allocation
  const ops: TextDiagramOp[] = []
  let cursorY = 0

  if (model.title) {
    ops.push({
      type: 'text',
      x: Math.floor(canvasWidth / 2),
      y: 0,
      text: model.title,
      align: 'center',
      layer: 'overlay',
      role: 'title',
    })
    cursorY = 2
  }

  const pBoxTopY = cursorY
  if (participantBoxes.length > 0) {
    cursorY += 2
  }

  const actorHeaderTopY = cursorY
  const actorHeaderBottomY = actorHeaderTopY + actorHeaderHeight - 1
  const lifelineStartY = actorHeaderBottomY + 1
  cursorY = lifelineStartY + 1

  const blocksStartingAt = new Map<number, SequenceBlockModel[]>()
  const blocksEndingAt = new Map<number, SequenceBlockModel[]>()
  const sectionsStartingAt = new Map<number, Array<{ block: SequenceBlockModel; label: string }>>()

  for (const b of blocks) {
    const sl = blocksStartingAt.get(b.startSlot) ?? []
    sl.push(b)
    blocksStartingAt.set(b.startSlot, sl)

    const el = blocksEndingAt.get(b.endSlot) ?? []
    el.push(b)
    blocksEndingAt.set(b.endSlot, el)

    for (const sec of b.sections) {
      const secList = sectionsStartingAt.get(sec.startSlot) ?? []
      secList.push({ block: b, label: sec.label })
      sectionsStartingAt.set(sec.startSlot, secList)
    }
  }

  const blockTopY = new Map<string, number>()
  const blockBottomY = new Map<string, number>()
  const slotAnchorY = new Map<number, number>()
  const sectionDividers: Array<{ block: SequenceBlockModel; y: number; label: string }> = []

  for (let s = 0; s < events.length; s++) {
    // Pre-hooks: interleave block starts and section dividers by depth (outer -> inner)
    // so an outer alt/par section divider (else/and) always precedes a nested block starting at the same slot.
    type PreHook =
      | { kind: 'block'; depth: number; block: SequenceBlockModel }
      | { kind: 'section'; depth: number; block: SequenceBlockModel; label: string }

    const preHooks: PreHook[] = [
      ...(blocksStartingAt.get(s) ?? []).map(block => ({ kind: 'block' as const, depth: block.depth, block })),
      ...(sectionsStartingAt.get(s) ?? []).map(sec => ({
        kind: 'section' as const,
        depth: sec.block.depth,
        block: sec.block,
        label: sec.label,
      })),
    ].sort((a, b) => a.depth - b.depth || (a.kind === b.kind ? 0 : a.kind === 'block' ? -1 : 1))

    for (const hook of preHooks) {
      if (hook.kind === 'block') {
        const b = hook.block
        blockTopY.set(b.id, cursorY)
        const headerText = `${b.kind} ${b.label}`.trim()
        ops.push({
          type: 'text',
          x: blockLeftMap.get(b.id)! + 2,
          y: cursorY,
          text: headerText,
          align: 'left',
          layer: 'node',
        })
        cursorY += 2
      } else {
        sectionDividers.push({ block: hook.block, y: cursorY, label: hook.label })
        cursorY += 2
      }
    }

    const ev = events[s]
    if (ev.kind === 'message') {
      const fromIdx = orderById.get(ev.fromActorId)
      const toIdx = orderById.get(ev.toActorId)
      if (fromIdx === undefined || toIdx === undefined) {
        slotAnchorY.set(s, cursorY)
        cursorY += 1
      } else {
        const formatted = formatMessageText(ev.text, ev.sequenceNumber)
        const lines = formatted ? splitLines(formatted) : []
        const labelRows = lines.length
        const shaftY = cursorY + labelRows

        if (ev.isSelf) {
          const x0 = C[fromIdx]
          const loopW = Math.max(6, Math.min(10, Math.max(6, maxLineWidth(formatted) + 2)))
          lines.forEach((line, idx) => {
            ops.push({
              type: 'text',
              x: x0 + 2,
              y: cursorY + idx,
              text: line,
              align: 'left',
              layer: 'node',
            })
          })
          // 3-segment self loop
          ops.push({
            type: 'line',
            from: { x: x0, y: shaftY },
            to: { x: x0 + loopW, y: shaftY },
            stroke: ev.arrow.stroke,
            layer: 'edge',
          })
          ops.push({
            type: 'line',
            from: { x: x0 + loopW, y: shaftY },
            to: { x: x0 + loopW, y: shaftY + 2 },
            stroke: ev.arrow.stroke,
            layer: 'edge',
          })
          ops.push({
            type: 'line',
            from: { x: x0 + loopW, y: shaftY + 2 },
            to: { x: x0 + 1, y: shaftY + 2 },
            stroke: ev.arrow.stroke,
            endMarker: ev.arrow.endMarker,
            layer: 'edge',
          })
          slotAnchorY.set(s, shaftY)
          cursorY = shaftY + 4
        } else {
          const xFrom = C[fromIdx]
          const xTo = C[toIdx]
          const dir = xTo > xFrom ? 1 : -1
          const midX = Math.round((xFrom + xTo) / 2)
          lines.forEach((line, idx) => {
            ops.push({
              type: 'text',
              x: midX,
              y: cursorY + idx,
              text: line,
              align: 'center',
              layer: 'node',
            })
          })
          ops.push({
            type: 'line',
            from: { x: xFrom, y: shaftY },
            to: { x: xTo - dir, y: shaftY },
            stroke: ev.arrow.stroke,
            endMarker: ev.arrow.endMarker,
            layer: 'edge',
          })
          slotAnchorY.set(s, shaftY)
          cursorY = shaftY + 2
        }
      }
    } else if (ev.kind === 'note') {
      const lines = splitLines(ev.text)
      const noteW = Math.max(8, Math.max(1, ...lines.map(l => stringCellWidth(l))) + 4)
      const noteH = lines.length + 2
      const orders = ev.actorIds.map(id => orderById.get(id)).filter((o): o is number => o !== undefined)

      let noteX = 0
      if (orders.length > 0) {
        if (ev.placement === 'right') {
          noteX = C[orders[0]] + 2
        } else if (ev.placement === 'left') {
          noteX = Math.max(0, C[orders[0]] - 2 - noteW)
        } else {
          const minO = Math.min(...orders)
          const maxO = Math.max(...orders)
          const spanCenter = Math.round((C[minO] + C[maxO]) / 2)
          const spanW = minO < maxO ? Math.max(noteW, C[maxO] - C[minO] + 4) : noteW
          noteX = Math.max(0, spanCenter - Math.floor(spanW / 2))
        }
      }

      const finalW =
        ev.placement === 'over' && orders.length >= 2
          ? Math.max(noteW, C[Math.max(...orders)] - C[Math.min(...orders)] + 4)
          : noteW
      canvasWidth = Math.max(canvasWidth, noteX + finalW)

      ops.push({
        type: 'box',
        x: noteX,
        y: cursorY,
        width: finalW,
        height: noteH,
        cornerStyle: 'round',
        opaque: true,
        layer: 'node',
      })
      lines.forEach((line, idx) => {
        ops.push({
          type: 'text',
          x: noteX + 2,
          y: cursorY + 1 + idx,
          text: line,
          align: 'left',
          layer: 'node',
        })
      })
      slotAnchorY.set(s, cursorY + Math.floor(noteH / 2))
      cursorY += noteH + 1
    } else if (ev.kind === 'divider') {
      const label = ev.text ? ` ${ev.text} ` : ''
      const labelW = stringCellWidth(label)
      const centerX = Math.floor(canvasWidth / 2)
      const labelLeft = centerX - Math.floor(labelW / 2)
      const labelRight = labelLeft + labelW - 1
      if (labelLeft > 0) {
        ops.push({
          type: 'line',
          from: { x: 0, y: cursorY },
          to: { x: labelLeft - 1, y: cursorY },
          stroke: 'solid',
          layer: 'edge',
        })
      }
      if (labelRight + 1 < canvasWidth) {
        ops.push({
          type: 'line',
          from: { x: labelRight + 1, y: cursorY },
          to: { x: canvasWidth - 1, y: cursorY },
          stroke: 'solid',
          layer: 'edge',
        })
      }
      if (label) {
        ops.push({
          type: 'text',
          x: centerX,
          y: cursorY,
          text: label,
          align: 'center',
          layer: 'node',
        })
      }
      slotAnchorY.set(s, cursorY)
      cursorY += 2
    } else {
      slotAnchorY.set(s, cursorY)
      cursorY += 1
    }

    // Post-hooks: block ends (inner -> outer)
    const ends = (blocksEndingAt.get(s) ?? []).slice().sort((a, b) => b.depth - a.depth)
    for (const b of ends) {
      blockBottomY.set(b.id, cursorY)
      cursorY += 1
    }
  }

  const lifelineEndY = Math.max(lifelineStartY + 1, cursorY)
  let totalHeight = lifelineEndY + 1

  // 5. Emit participant boxes (bg)
  for (const pb of participantBoxes) {
    const left = Math.max(0, C[pb.startOrder] - halfLeft[pb.startOrder] - 2)
    const right = C[pb.endOrder] + halfRight[pb.endOrder] + 2
    canvasWidth = Math.max(canvasWidth, right + 1)
    const boxBottomY = model.mirrorActors ? lifelineEndY + actorHeaderHeight + 1 : lifelineEndY
    ops.push({
      type: 'box',
      x: left,
      y: pBoxTopY,
      width: right - left + 1,
      height: boxBottomY - pBoxTopY + 1,
      opaque: false,
      layer: 'bg',
    })
    if (pb.label) {
      ops.push({
        type: 'text',
        x: Math.floor((left + right) / 2),
        y: pBoxTopY + 1,
        text: pb.label,
        align: 'center',
        layer: 'node',
      })
    }
  }

  // 6. Emit control block frames (bg) and dashed section lines (bg)
  for (const b of blocks) {
    const topY = blockTopY.get(b.id)
    const botY = blockBottomY.get(b.id)
    if (topY === undefined || botY === undefined) continue
    const left = blockLeftMap.get(b.id)!
    const right = blockRightMap.get(b.id)!
    ops.push({
      type: 'box',
      x: left,
      y: topY,
      width: right - left + 1,
      height: botY - topY + 1,
      opaque: false,
      layer: 'bg',
    })
  }

  for (const sd of sectionDividers) {
    const left = blockLeftMap.get(sd.block.id)!
    const right = blockRightMap.get(sd.block.id)!
    ops.push({
      type: 'line',
      from: { x: left + 1, y: sd.y },
      to: { x: right - 1, y: sd.y },
      stroke: 'dashed',
      layer: 'bg',
    })
    if (sd.label) {
      ops.push({
        type: 'text',
        x: left + 2,
        y: sd.y,
        text: sd.label,
        align: 'left',
        layer: 'node',
      })
    }
  }

  // 7. Emit actor lifelines (edge) and header/footer boxes (node)
  for (let i = 0; i < N; i++) {
    const cx = C[i]
    const left = cx - halfLeft[i]
    ops.push({
      type: 'line',
      from: { x: cx, y: lifelineStartY },
      to: { x: cx, y: lifelineEndY },
      stroke: 'solid',
      layer: 'edge',
      role: 'muted',
    })
    ops.push({
      type: 'box',
      x: left,
      y: actorHeaderTopY,
      width: actorWidths[i],
      height: actorHeaderHeight,
      opaque: true,
      layer: 'node',
    })
    actorLines[i].forEach((line, idx) => {
      ops.push({
        type: 'text',
        x: cx,
        y: actorHeaderTopY + 1 + idx,
        text: line,
        align: 'center',
        layer: 'node',
      })
    })

    if (model.mirrorActors) {
      const footTopY = lifelineEndY + 1
      ops.push({
        type: 'box',
        x: left,
        y: footTopY,
        width: actorWidths[i],
        height: actorHeaderHeight,
        opaque: true,
        layer: 'node',
      })
      actorLines[i].forEach((line, idx) => {
        ops.push({
          type: 'text',
          x: cx,
          y: footTopY + 1 + idx,
          text: line,
          align: 'center',
          layer: 'node',
        })
      })
      totalHeight = Math.max(totalHeight, footTopY + actorHeaderHeight)
    }
  }

  // 8. Emit activations as single-column 'heavy' (depth 0 -> ┃) and 'double' (depth >= 1 -> ║) line spans
  const sortedActivations = activations.slice().sort((a, b) => a.level - b.level)
  for (const act of sortedActivations) {
    const idx = orderById.get(act.actorId)
    if (idx === undefined) continue
    const yStart = slotAnchorY.get(act.startSlot) ?? lifelineStartY
    const yEnd = slotAnchorY.get(act.endSlot) ?? yStart
    const top = Math.min(yStart, yEnd)
    const bot = Math.max(yStart, yEnd)
    ops.push({
      type: 'line',
      from: { x: C[idx], y: top },
      to: { x: C[idx], y: bot },
      stroke: act.level >= 1 ? 'double' : 'heavy',
      layer: 'edge',
      role: 'accent',
    })
  }

  return {
    width: Math.max(1, canvasWidth),
    height: Math.max(1, totalHeight),
    ops,
  }
}

function wrapSequenceModelForMaxWidth(model: SequenceSemanticModel, maxWidth: number): SequenceSemanticModel {
  const wrapCols = Math.max(16, Math.min(36, Math.floor(maxWidth * 0.4)))
  return {
    ...model,
    events: model.events.map(ev => {
      if (ev.kind === 'message' && ev.text) {
        return { ...ev, text: wrapTextByCellWidth(ev.text, wrapCols).join('\n') }
      }
      if (ev.kind === 'note' && ev.text) {
        return { ...ev, text: wrapTextByCellWidth(ev.text, wrapCols).join('\n') }
      }
      return ev
    }),
  }
}

export function compileSequenceModelToTextPlan(
  model: SequenceSemanticModel,
  opts?: TextArtistOptions,
): TextDiagramPlan {
  let plan = solveSequencePlan(model, {
    actorPad: 4,
    baseHeaderGap: 4,
    nestingStep: 2,
  })

  if (opts?.maxWidth && plan.width > opts.maxWidth) {
    const wrappedModel = wrapSequenceModelForMaxWidth(model, opts.maxWidth)
    const compactPlan = solveSequencePlan(wrappedModel, {
      actorPad: 2,
      baseHeaderGap: 2,
      nestingStep: 1,
    })
    if (compactPlan.width < plan.width) {
      plan = compactPlan
    }
  }

  return plan
}

export const sequenceTextArtist: IDiagramTextArtist<SequenceDiagramIR, SequenceConf> = {
  drawText(ir: SequenceDiagramIR, config?: SequenceConf, opts?: TextArtistOptions): TextDiagramPlan {
    const conf = getConf(ir, config)
    const model = buildSequenceSemanticModel(ir, conf)
    return compileSequenceModelToTextPlan(model, opts)
  },
}

export default sequenceTextArtist
