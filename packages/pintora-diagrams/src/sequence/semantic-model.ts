import type { SequenceConf } from './config'
import { LINETYPE, PLACEMENT } from './db'
import type { Message, SequenceDiagramIR } from './db'

export type SequenceArrowSemantic = {
  stroke: 'solid' | 'dashed'
  endMarker: 'arrow' | 'open-arrow' | 'cross' | 'circle'
}

export type SequenceBlockKind = 'loop' | 'opt' | 'alt' | 'par' | 'rect'

export type SequenceParticipantModel = {
  id: string
  label: string
  classifier?: string
  order: number
  boxId?: string
}

export type SequenceParticipantBoxModel = {
  id: string
  label?: string
  actorIds: string[]
  startOrder: number
  endOrder: number
}

export type SequenceTimelineEvent =
  | {
      kind: 'message'
      slot: number
      fromActorId: string
      toActorId: string
      isSelf: boolean
      text: string
      sequenceNumber?: number
      arrow: SequenceArrowSemantic
    }
  | {
      kind: 'note'
      slot: number
      placement: 'left' | 'right' | 'over'
      actorIds: string[]
      text: string
    }
  | {
      kind: 'divider'
      slot: number
      text: string
    }
  | {
      kind: 'empty-slot'
      slot: number
    }

export type SequenceBlockSectionModel = {
  label: string
  startSlot: number
}

export type SequenceBlockModel = {
  id: string
  kind: SequenceBlockKind
  label: string
  depth: number
  nestingPadLevel: number
  startSlot: number
  endSlot: number
  involvedActorOrders: [minOrder: number, maxOrder: number]
  sections: SequenceBlockSectionModel[]
}

export type SequenceActivationModel = {
  actorId: string
  level: number
  startSlot: number
  endSlot: number
}

export type SequenceSemanticModel = {
  title?: string
  mirrorActors: boolean
  participants: SequenceParticipantModel[]
  participantBoxes: SequenceParticipantBoxModel[]
  events: SequenceTimelineEvent[]
  blocks: SequenceBlockModel[]
  activations: SequenceActivationModel[]
}

const SIGNAL_LINE_TYPES = [
  LINETYPE.SOLID,
  LINETYPE.DOTTED,
  LINETYPE.SOLID_OPEN,
  LINETYPE.DOTTED_OPEN,
  LINETYPE.SOLID_CROSS,
  LINETYPE.DOTTED_CROSS,
  LINETYPE.SOLID_POINT,
  LINETYPE.DOTTED_POINT,
] as const

type SignalLineType = (typeof SIGNAL_LINE_TYPES)[number]

const SIGNAL_ARROW_MAP: Record<SignalLineType, SequenceArrowSemantic> = {
  [LINETYPE.SOLID]: { stroke: 'solid', endMarker: 'arrow' },
  [LINETYPE.DOTTED]: { stroke: 'dashed', endMarker: 'arrow' },
  [LINETYPE.SOLID_OPEN]: { stroke: 'solid', endMarker: 'open-arrow' },
  [LINETYPE.DOTTED_OPEN]: { stroke: 'dashed', endMarker: 'open-arrow' },
  [LINETYPE.SOLID_CROSS]: { stroke: 'solid', endMarker: 'cross' },
  [LINETYPE.DOTTED_CROSS]: { stroke: 'dashed', endMarker: 'cross' },
  [LINETYPE.SOLID_POINT]: { stroke: 'solid', endMarker: 'circle' },
  [LINETYPE.DOTTED_POINT]: { stroke: 'dashed', endMarker: 'circle' },
}

const BLOCK_START_KIND: Record<number, SequenceBlockKind> = {
  [LINETYPE.LOOP_START]: 'loop',
  [LINETYPE.OPT_START]: 'opt',
  [LINETYPE.ALT_START]: 'alt',
  [LINETYPE.PAR_START]: 'par',
  [LINETYPE.RECT_START]: 'rect',
}

const BLOCK_END_TYPES = new Set<number>([
  LINETYPE.LOOP_END,
  LINETYPE.OPT_END,
  LINETYPE.ALT_END,
  LINETYPE.PAR_END,
  LINETYPE.RECT_END,
])

function isSignalLineType(t: number | undefined): t is SignalLineType {
  return t !== undefined && t in SIGNAL_ARROW_MAP
}

function stripBrackets(raw?: string): string {
  if (!raw) return ''
  const trimmed = raw.trim()
  if (trimmed.startsWith('[') && trimmed.endsWith(']')) {
    return trimmed.slice(1, -1).trim()
  }
  return trimmed
}

function mapPlacement(placement: any): 'left' | 'right' | 'over' {
  if (placement === PLACEMENT.LEFTOF) return 'left'
  if (placement === PLACEMENT.RIGHTOF) return 'right'
  return 'over'
}

type OpenBlockFrame = {
  id: string
  kind: SequenceBlockKind
  label: string
  depth: number
  startSlot: number
  currentSectionStartSlot: number
  sections: SequenceBlockSectionModel[]
  children: SequenceBlockModel[]
}

/**
 * Pure, DOM-free state machine converting SequenceDiagramIR into SequenceSemanticModel.
 */
export function buildSequenceSemanticModel(ir: SequenceDiagramIR, conf?: Partial<SequenceConf>): SequenceSemanticModel {
  const orderedIds: string[] = []
  const seenActors = new Set<string>()
  for (const id of ir.actorOrder || []) {
    if (ir.actors[id] && !seenActors.has(id)) {
      seenActors.add(id)
      orderedIds.push(id)
    }
  }
  for (const id of Object.keys(ir.actors || {})) {
    if (!seenActors.has(id)) {
      seenActors.add(id)
      orderedIds.push(id)
    }
  }

  const actorOrderMap = new Map<string, number>()
  const participants: SequenceParticipantModel[] = orderedIds.map((id, order) => {
    actorOrderMap.set(id, order)
    const actor = ir.actors[id]
    return {
      id,
      label: actor.description || actor.name || id,
      classifier: actor.classifier,
      order,
      boxId: actor.boxId,
    }
  })

  const participantBoxes: SequenceParticipantBoxModel[] = []
  for (const box of Object.values(ir.participantBoxes || {})) {
    const orders = box.actors.map(aid => actorOrderMap.get(aid)).filter((o): o is number => o !== undefined)
    if (orders.length === 0) continue
    participantBoxes.push({
      id: box.id,
      label: box.text || undefined,
      actorIds: box.actors.filter(aid => actorOrderMap.has(aid)),
      startOrder: Math.min(...orders),
      endOrder: Math.max(...orders),
    })
  }

  const events: SequenceTimelineEvent[] = []
  const completedBlocks: SequenceBlockModel[] = []
  const activations: SequenceActivationModel[] = []

  let slot = 0
  let sequenceNumber = 1
  const showSequenceNumbers = Boolean(ir.showSequenceNumbers || conf?.showSequenceNumbers)
  let blockCounter = 0
  const openBlockStack: OpenBlockFrame[] = []
  const openActivationsByActor = new Map<string, Array<{ startSlot: number; level: number }>>()

  const closeBlockFrame = (frame: OpenBlockFrame) => {
    if (slot === frame.currentSectionStartSlot) {
      events.push({ kind: 'empty-slot', slot })
      slot += 1
    }
    const endSlot = Math.max(frame.startSlot, slot - 1)
    const nestingPadLevel =
      frame.children.length === 0 ? 0 : 1 + Math.max(...frame.children.map(c => c.nestingPadLevel))

    let minOrder = Infinity
    let maxOrder = -Infinity
    for (let s = frame.startSlot; s <= endSlot; s++) {
      const ev = events[s]
      if (!ev) continue
      if (ev.kind === 'message') {
        const f = actorOrderMap.get(ev.fromActorId)
        const t = actorOrderMap.get(ev.toActorId)
        if (f !== undefined) {
          minOrder = Math.min(minOrder, f)
          maxOrder = Math.max(maxOrder, f)
        }
        if (t !== undefined) {
          minOrder = Math.min(minOrder, t)
          maxOrder = Math.max(maxOrder, t)
        }
      } else if (ev.kind === 'note') {
        for (const aid of ev.actorIds) {
          const o = actorOrderMap.get(aid)
          if (o !== undefined) {
            minOrder = Math.min(minOrder, o)
            maxOrder = Math.max(maxOrder, o)
          }
        }
      }
    }
    for (const child of frame.children) {
      minOrder = Math.min(minOrder, child.involvedActorOrders[0])
      maxOrder = Math.max(maxOrder, child.involvedActorOrders[1])
    }
    if (minOrder === Infinity) {
      minOrder = 0
      maxOrder = Math.max(0, participants.length - 1)
    }

    const blockModel: SequenceBlockModel = {
      id: frame.id,
      kind: frame.kind,
      label: frame.label,
      depth: frame.depth,
      nestingPadLevel,
      startSlot: frame.startSlot,
      endSlot,
      involvedActorOrders: [minOrder, maxOrder],
      sections: frame.sections,
    }
    completedBlocks.push(blockModel)
    if (openBlockStack.length > 0) {
      openBlockStack[openBlockStack.length - 1].children.push(blockModel)
    }
  }

  for (const msg of ir.messages || ([] as Message[])) {
    const t = msg.type

    if (isSignalLineType(t)) {
      const arrow = SIGNAL_ARROW_MAP[t]
      events.push({
        kind: 'message',
        slot,
        fromActorId: msg.from,
        toActorId: msg.to,
        isSelf: msg.from === msg.to,
        text: msg.text || '',
        sequenceNumber: showSequenceNumbers ? sequenceNumber : undefined,
        arrow,
      })
      sequenceNumber += 1
      slot += 1
      continue
    }

    if (t === LINETYPE.NOTE) {
      const actorIds = Array.from(new Set([msg.from, msg.to].filter(Boolean)))
      events.push({
        kind: 'note',
        slot,
        placement: mapPlacement(msg.placement),
        actorIds,
        text: msg.text || '',
      })
      slot += 1
      continue
    }

    if (t === LINETYPE.DIVIDER) {
      events.push({
        kind: 'divider',
        slot,
        text: msg.text || '',
      })
      slot += 1
      continue
    }

    if (t === LINETYPE.ACTIVE_START) {
      const actorId = msg.from
      if (!actorId) continue
      const stack = openActivationsByActor.get(actorId) ?? []
      const prevEvent = slot > 0 ? events[slot - 1] : undefined
      const anchorSlot =
        prevEvent &&
        prevEvent.kind === 'message' &&
        (prevEvent.fromActorId === actorId || prevEvent.toActorId === actorId)
          ? prevEvent.slot
          : slot
      stack.push({ startSlot: anchorSlot, level: stack.length })
      openActivationsByActor.set(actorId, stack)
      continue
    }

    if (t === LINETYPE.ACTIVE_END) {
      const actorId = msg.from
      if (!actorId) continue
      const stack = openActivationsByActor.get(actorId)
      if (!stack || stack.length === 0) continue
      const frame = stack.pop()!
      const endSlot = Math.max(frame.startSlot, slot - 1)
      activations.push({
        actorId,
        level: frame.level,
        startSlot: frame.startSlot,
        endSlot,
      })
      continue
    }

    if (t !== undefined && t in BLOCK_START_KIND) {
      const kind = BLOCK_START_KIND[t]!
      openBlockStack.push({
        id: `block-${++blockCounter}`,
        kind,
        label: stripBrackets(msg.text),
        depth: openBlockStack.length,
        startSlot: slot,
        currentSectionStartSlot: slot,
        sections: [],
        children: [],
      })
      continue
    }

    if (t === LINETYPE.ALT_ELSE || t === LINETYPE.PAR_AND) {
      const top = openBlockStack[openBlockStack.length - 1]
      if (!top) continue
      if (slot === top.currentSectionStartSlot) {
        events.push({ kind: 'empty-slot', slot })
        slot += 1
      }
      top.sections.push({
        label: stripBrackets(msg.text),
        startSlot: slot,
      })
      top.currentSectionStartSlot = slot
      continue
    }

    if (t !== undefined && BLOCK_END_TYPES.has(t)) {
      const frame = openBlockStack.pop()
      if (!frame) continue
      closeBlockFrame(frame)
      continue
    }
  }

  // End-of-stream cleanup: auto-close remaining open activations and blocks
  const lastSlot = Math.max(0, slot - 1)
  for (const [actorId, stack] of openActivationsByActor) {
    while (stack.length > 0) {
      const frame = stack.pop()!
      activations.push({
        actorId,
        level: frame.level,
        startSlot: frame.startSlot,
        endSlot: Math.max(frame.startSlot, lastSlot),
      })
    }
  }

  while (openBlockStack.length > 0) {
    const frame = openBlockStack.pop()!
    closeBlockFrame(frame)
  }

  // Sort blocks deterministically by startSlot, then outer depth first
  completedBlocks.sort((a, b) => a.startSlot - b.startSlot || a.depth - b.depth)

  return {
    title: ir.title || undefined,
    mirrorActors: conf?.mirrorActors ?? false,
    participants,
    participantBoxes,
    events,
    blocks: completedBlocks,
    activations,
  }
}
