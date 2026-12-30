import { stringCellWidth } from '@pintora/core'
import { measureTextDiagramOps, translateTextDiagramOps } from '../util/text-diagram'
import { getConf } from './config'
import { layoutActivitySwimlanes } from './swimlane-layout'
type SwimlaneLayoutMetrics = import('./swimlane-layout').SwimlaneLayoutMetrics

type IDiagramTextArtist<IR, C> = import('@pintora/core').IDiagramTextArtist<IR, C>
type TextArtistOptions = import('@pintora/core').TextArtistOptions
type TextDiagramPlan = import('@pintora/core').TextDiagramPlan
type TextDiagramOp = import('@pintora/core').TextDiagramOp
type TextDiagramLineOp = import('@pintora/core').TextDiagramLineOp
type ActivityConf = import('./config').ActivityConf
type AGroup = import('./db').AGroup
type Action = import('./db').Action
type ActivityDiagramIR = import('./db').ActivityDiagramIR
type Case = import('./db').Case
type Condition = import('./db').Condition
type Fork = import('./db').Fork
type ForkBranch = import('./db').ForkBranch
type Keyword = import('./db').Keyword
type Note = import('./db').Note
type Repeat = import('./db').Repeat
type Switch = import('./db').Switch
type While = import('./db').While
type Step<T = any> = {
  type: string
  parentId?: string
  value: T
}
type Point = { x: number; y: number }

type ActivityTextBlock = {
  width: number
  height: number
  entry: Point
  exit: Point
  ops: TextDiagramOp[]
  terminates?: boolean
}

const MIN_BOX_WIDTH = 7
const BOX_HEIGHT = 3
const STACK_GAP = 2
const BRANCH_GAP = 6
const FRAME_PAD_X = 2
const FRAME_PAD_TOP = 2
const FRAME_PAD_BOTTOM = 1

function actionLabel(action: Action) {
  return action.message || action.actionType || action.id
}

function boxBlock(label: string, stroke?: 'solid' | 'dashed'): ActivityTextBlock {
  const lines = label.split(/\r?\n/)
  const maxLineWidth = lines.reduce((maxW, line) => Math.max(maxW, stringCellWidth(line)), 0)
  const width = Math.max(MIN_BOX_WIDTH, maxLineWidth + 4)
  const height = Math.max(BOX_HEIGHT, lines.length + 2)
  const centerX = Math.floor(width / 2)
  return {
    width,
    height,
    entry: { x: centerX, y: 0 },
    exit: { x: centerX, y: height - 1 },
    ops: [
      {
        type: 'box',
        x: 0,
        y: 0,
        width,
        height,
        ...(stroke ? { stroke } : {}),
        opaque: true,
        layer: 'node',
      },
      ...lines.map((line, idx) => ({
        type: 'text' as const,
        x: centerX,
        y: 1 + idx,
        text: line,
        align: 'center' as const,
        layer: 'node' as const,
      })),
    ],
  }
}

function decisionHeadBlock(label: string): ActivityTextBlock {
  const text = label.trim()
  const width = Math.max(MIN_BOX_WIDTH, stringCellWidth(text) + 6)
  const centerX = Math.floor(width / 2)
  return {
    width,
    height: BOX_HEIGHT,
    entry: { x: centerX, y: 0 },
    exit: { x: centerX, y: BOX_HEIGHT - 1 },
    ops: [
      { type: 'box', x: 0, y: 0, width, height: BOX_HEIGHT, cornerStyle: 'sloped', opaque: true, layer: 'node' },
      { type: 'text', x: centerX, y: 1, text, align: 'center', layer: 'node' },
    ],
  }
}

function terminalBlock(text: string, terminates = false): ActivityTextBlock {
  const width = Math.max(MIN_BOX_WIDTH, stringCellWidth(text))
  const centerX = Math.floor(width / 2)
  return {
    width,
    height: 1,
    entry: { x: centerX, y: 0 },
    exit: { x: centerX, y: 0 },
    ops: [{ type: 'text', x: centerX, y: 0, text, align: 'center', layer: 'node' }],
    terminates,
  }
}

function keywordBlock(keyword: Keyword): ActivityTextBlock {
  switch (keyword.label) {
    case 'start':
      return terminalBlock('(*) start')
    case 'end':
    case 'stop':
      return terminalBlock(`(o) ${keyword.label}`, true)
    case 'kill':
    case 'detach':
      return terminalBlock(`(x) ${keyword.label}`, true)
    default:
      return boxBlock(keyword.label)
  }
}

function emptyBlock(): ActivityTextBlock {
  return boxBlock('(empty)', 'dashed')
}

function shiftBlock(block: ActivityTextBlock, dx: number, dy: number): ActivityTextBlock {
  return {
    ...block,
    entry: { x: block.entry.x + dx, y: block.entry.y + dy },
    exit: { x: block.exit.x + dx, y: block.exit.y + dy },
    ops: translateTextDiagramOps(block.ops, dx, dy),
  }
}

function v2Line(
  from: Point,
  to: Point,
  extra: Pick<TextDiagramLineOp, 'stroke' | 'startMarker' | 'endMarker'> = {},
): TextDiagramLineOp {
  return { type: 'line', from, to, ...extra, layer: 'edge' }
}

function v2Text(
  x: number,
  y: number,
  text: string,
  align?: 'left' | 'center' | 'right',
  layer: 'node' | 'overlay' = 'node',
): TextDiagramOp {
  return align ? { type: 'text', x, y, text, align, layer } : { type: 'text', x, y, text, layer }
}

function connect(ops: TextDiagramOp[], from: Point, to: Point, label = '') {
  const pushLine = (
    lineFrom: Point,
    lineTo: Point,
    extra: Pick<TextDiagramLineOp, 'stroke' | 'startMarker' | 'endMarker'> = {},
  ) => {
    if (lineFrom.x === lineTo.x && lineFrom.y === lineTo.y) return
    ops.push(v2Line(lineFrom, lineTo, extra))
  }

  if (from.x === to.x) {
    const startY = Math.min(from.y + 1, to.y)
    const endY = Math.max(startY, to.y - 1)
    pushLine({ x: from.x, y: startY }, { x: to.x, y: endY }, { endMarker: 'arrow' })
    if (label) ops.push(v2Text(from.x + 2, Math.max(from.y + 1, to.y - 1), label))
    return
  }

  const midY = Math.floor((from.y + to.y) / 2)
  if (midY > from.y) pushLine({ x: from.x, y: from.y + 1 }, { x: from.x, y: midY })
  pushLine({ x: from.x, y: midY }, { x: to.x, y: midY })
  pushLine({ x: to.x, y: midY }, { x: to.x, y: to.y - 1 }, { endMarker: 'arrow' })
  if (label) {
    const labelX = to.x >= from.x ? to.x + 2 : to.x - stringCellWidth(label) - 1
    ops.push(v2Text(labelX, midY + 1, label))
  }
}

function connectDecisionBranchStart(ops: TextDiagramOp[], from: Point, to: Point, label = '') {
  const busY = to.y - 2
  const arrowY = to.y - 1
  ops.push(v2Line({ x: from.x, y: from.y + 1 }, { x: from.x, y: busY }))
  if (to.x !== from.x) {
    ops.push(v2Line({ x: from.x, y: busY }, { x: to.x, y: busY }))
  }

  ops.push(v2Line({ x: to.x, y: busY }, { x: to.x, y: arrowY }, { endMarker: 'arrow' }))
  if (label) {
    ops.push(v2Text(to.x + 2, arrowY, label))
  }
}

function connectBranchJoin(ops: TextDiagramOp[], from: Point, to: Point) {
  if (from.x === to.x) {
    ops.push(v2Line({ x: from.x, y: from.y + 1 }, to))
    return
  }

  ops.push(v2Line({ x: from.x, y: from.y + 1 }, { x: from.x, y: to.y }))
  ops.push(v2Line({ x: from.x, y: to.y }, to))
}

function stackBlocks(blocks: ActivityTextBlock[], labels: string[] = []): ActivityTextBlock {
  const visibleBlocks = blocks.length ? blocks : [emptyBlock()]
  const baseWidth = Math.max(...visibleBlocks.map(block => block.width))
  const centerX = Math.floor(baseWidth / 2)
  let y = 0
  let placed = visibleBlocks.map(block => {
    const dx = centerX - block.entry.x
    const shifted = shiftBlock(block, dx, y)
    y += block.height + STACK_GAP
    return { block: shifted, left: dx, right: dx + block.width }
  })

  const minLeft = Math.min(0, ...placed.map(p => p.left))
  if (minLeft < 0) {
    const shiftRight = -minLeft
    placed = placed.map(p => ({
      block: shiftBlock(p.block, shiftRight, 0),
      left: p.left + shiftRight,
      right: p.right + shiftRight,
    }))
  }

  const width = Math.max(baseWidth, ...placed.map(p => p.right))
  const ops = placed.flatMap(p => p.block.ops)
  for (let i = 1; i < placed.length; i++) {
    if (!placed[i - 1].block.terminates) {
      connect(ops, placed[i - 1].block.exit, placed[i].block.entry, labels[i - 1] || '')
    }
  }

  return {
    width,
    height: y - STACK_GAP,
    entry: placed[0].block.entry,
    exit: placed[placed.length - 1].block.exit,
    ops,
    terminates: placed[placed.length - 1].block.terminates,
  }
}

function branchBlock(
  branches: Array<{ label: string; block: ActivityTextBlock }>,
  head: ActivityTextBlock,
  opts: { alignMiddleBranchToHead?: boolean; drawJoin?: boolean; startConnector?: 'decision' | 'direct' } = {},
) {
  const drawJoin = opts.drawJoin ?? true
  const startConnector = opts.startConnector || 'direct'
  const safeBranches = branches.length ? branches : [{ label: '', block: emptyBlock() }]
  const branchStartY = head.height + STACK_GAP + (startConnector === 'decision' ? 1 : 0)
  let x = 0
  const placedBranches = safeBranches.map(branch => {
    const shifted = shiftBlock(branch.block, x, branchStartY)
    x += branch.block.width + BRANCH_GAP
    return { ...branch, block: shifted }
  })
  const branchWidth = x - BRANCH_GAP
  const middleBranchIndex =
    opts.alignMiddleBranchToHead && safeBranches.length % 2 === 1 ? Math.floor(safeBranches.length / 2) : -1
  let width = Math.max(head.width, branchWidth)
  let headX = Math.floor((width - head.width) / 2)
  let branchX = Math.floor((width - branchWidth) / 2)
  if (middleBranchIndex >= 0) {
    const middleEntryX = placedBranches[middleBranchIndex].block.entry.x
    branchX = 0
    headX = middleEntryX - head.exit.x
    if (headX < 0) {
      branchX = -headX
      headX = 0
    }
    width = Math.max(headX + head.width, branchX + branchWidth)
  }
  const placedHead = shiftBlock(head, headX, 0)
  const normalizedBranches = placedBranches.map(branch => ({
    ...branch,
    block: shiftBlock(branch.block, branchX, 0),
  }))

  const joinY = Math.max(...normalizedBranches.map(branch => branch.block.exit.y)) + STACK_GAP
  const exit = { x: placedHead.exit.x, y: joinY }
  const ops = [...placedHead.ops, ...normalizedBranches.flatMap(branch => branch.block.ops)]

  normalizedBranches.forEach(branch => {
    if (startConnector === 'decision') {
      connectDecisionBranchStart(ops, placedHead.exit, branch.block.entry, branch.label)
    } else {
      connect(ops, placedHead.exit, branch.block.entry, branch.label)
    }
    if (drawJoin && !branch.block.terminates) connectBranchJoin(ops, branch.block.exit, exit)
  })

  return {
    width,
    height: drawJoin ? joinY + 1 : Math.max(...normalizedBranches.map(branch => branch.block.exit.y)) + 1,
    entry: placedHead.entry,
    exit,
    ops,
    terminates: normalizedBranches.every(branch => Boolean(branch.block.terminates)),
  }
}

function conditionBlock(condition: Condition, renderSteps: (steps: Step[]) => ActivityTextBlock): ActivityTextBlock {
  const branches = [
    {
      label: condition.then.label || 'yes',
      block: renderSteps(condition.then.children),
    },
  ]
  if (condition.else) {
    branches.push({
      label: condition.else.label || 'no',
      block: renderSteps(condition.else.children),
    })
  }
  return branchBlock(branches, decisionHeadBlock(condition.message), { startConnector: 'decision' })
}

function switchBlock(s: Switch, renderStep: (step: Step) => ActivityTextBlock, hasNext: boolean): ActivityTextBlock {
  return branchBlock(
    s.children.map((step: Step<Case>) => ({
      label: step.value.confirmLabel || '',
      block: renderStep(step),
    })),
    decisionHeadBlock(s.message || 'switch'),
    { alignMiddleBranchToHead: true, drawJoin: hasNext, startConnector: 'decision' },
  )
}

function whileBlock(wh: While, renderSteps: (steps: Step[]) => ActivityTextBlock): ActivityTextBlock {
  const head = decisionHeadBlock(wh.message)
  const body = renderSteps(wh.children)
  const rawStacked = stackBlocks([head, body], [wh.confirmLabel || 'yes'])
  const leftGutter = wh.denyLabel ? Math.max(4, stringCellWidth(wh.denyLabel) + 3) : 4
  const stacked = shiftBlock(rawStacked, leftGutter, 0)
  const ops = stacked.ops.slice()
  const returnX = leftGutter + rawStacked.width + 3
  const loopBottomY = stacked.exit.y + 2
  const headRightX = stacked.entry.x + Math.floor(head.width / 2)
  const headLeftX = stacked.entry.x - Math.floor(head.width / 2)
  const headMiddleY = head.entry.y + 1
  ops.push(v2Line({ x: stacked.exit.x, y: stacked.exit.y + 1 }, { x: stacked.exit.x, y: loopBottomY }))
  ops.push(v2Line({ x: stacked.exit.x, y: loopBottomY }, { x: returnX, y: loopBottomY }))
  ops.push(v2Line({ x: returnX, y: loopBottomY }, { x: returnX, y: headMiddleY }))
  ops.push(v2Line({ x: returnX, y: headMiddleY }, { x: headRightX + 1, y: headMiddleY }, { endMarker: 'arrow' }))

  // Draw explicit false/deny bypass from left waist of the diamond around the loop body to the exit below
  const bypassX = 0
  const exitY = loopBottomY + 1
  ops.push(v2Line({ x: headLeftX - 1, y: headMiddleY }, { x: bypassX, y: headMiddleY }))
  ops.push(v2Line({ x: bypassX, y: headMiddleY }, { x: bypassX, y: exitY }))
  ops.push(v2Line({ x: bypassX, y: exitY }, { x: stacked.exit.x, y: exitY }))
  ops.push(v2Line({ x: stacked.exit.x, y: exitY }, { x: stacked.exit.x, y: exitY + 1 }))
  if (wh.denyLabel) {
    ops.push(v2Text(bypassX + 2, head.exit.y + 1, wh.denyLabel))
  }
  return {
    ...stacked,
    exit: { x: stacked.exit.x, y: exitY },
    height: exitY + 1,
    width: returnX + 1,
    ops,
  }
}

function repeatBlock(repeat: Repeat, renderSteps: (steps: Step[]) => ActivityTextBlock): ActivityTextBlock {
  const decision = decisionHeadBlock(repeat.message)
  const blocks: ActivityTextBlock[] = []
  if (repeat.firstAction) blocks.push(boxBlock(actionLabel(repeat.firstAction)))
  blocks.push(renderSteps(repeat.children), decision)
  const rawStacked = stackBlocks(blocks)
  const labelW = repeat.confirmLabel ? stringCellWidth(repeat.confirmLabel) : 0
  const leftGutter = Math.max(4, labelW + 3)
  const stacked = shiftBlock(rawStacked, leftGutter, 0)
  const ops = stacked.ops.slice()
  const returnX = 0
  const firstMidY = stacked.entry.y + 1
  const firstLeftX = stacked.entry.x - Math.floor(blocks[0].width / 2)
  const decisionMidY = stacked.exit.y - 1
  const decisionLeftX = stacked.exit.x - Math.floor(decision.width / 2)
  ops.push(v2Line({ x: decisionLeftX - 1, y: decisionMidY }, { x: returnX, y: decisionMidY }))
  ops.push(v2Line({ x: returnX, y: decisionMidY }, { x: returnX, y: firstMidY }))
  ops.push(v2Line({ x: returnX, y: firstMidY }, { x: firstLeftX - 1, y: firstMidY }, { endMarker: 'arrow' }))
  if (repeat.confirmLabel) {
    ops.push(v2Text(returnX + 2, Math.floor((firstMidY + decisionMidY) / 2), repeat.confirmLabel))
  }
  return {
    ...stacked,
    width: rawStacked.width + leftGutter,
    ops,
  }
}

function caseBlock(c: Case, renderSteps: (steps: Step[]) => ActivityTextBlock): ActivityTextBlock {
  return renderSteps(c.children)
}

function forkBarHead(): ActivityTextBlock {
  return {
    width: MIN_BOX_WIDTH,
    height: 1,
    entry: { x: Math.floor(MIN_BOX_WIDTH / 2), y: 0 },
    exit: { x: Math.floor(MIN_BOX_WIDTH / 2), y: 0 },
    ops: [],
  }
}

function forkBlock(fork: Fork, renderStep: (step: Step) => ActivityTextBlock): ActivityTextBlock {
  const branches = fork.branches.map((branch: Step<ForkBranch>) => ({
    label: '',
    block: renderStep(branch),
  }))
  const block = branchBlock(branches, forkBarHead())
  const ops = block.ops.slice()
  ops.push(v2Line({ x: 1, y: 0 }, { x: block.width - 2, y: 0 }))
  if (!fork.shouldMerge) ops.push(v2Line({ x: 1, y: block.exit.y }, { x: block.width - 2, y: block.exit.y }))
  return { ...block, ops }
}

function groupBlock(
  group: AGroup,
  renderSteps: (steps: Step[], parentHasNext?: boolean) => ActivityTextBlock,
  hasNext = false,
): ActivityTextBlock {
  const child = renderSteps(group.children, hasNext)
  const label = group.label || group.name
  const width = Math.max(child.width + FRAME_PAD_X * 2, stringCellWidth(label) + 4)
  const shiftedChild = shiftBlock(child, Math.floor((width - child.width) / 2), FRAME_PAD_TOP)
  const height = shiftedChild.height + FRAME_PAD_TOP + FRAME_PAD_BOTTOM
  return {
    width,
    height,
    entry: shiftedChild.entry,
    exit: shiftedChild.exit,
    ops: [
      { type: 'box', x: 0, y: 0, width, height, stroke: 'dashed', opaque: false, layer: 'bg' },
      v2Text(2, 0, label),
      ...shiftedChild.ops,
    ],
  }
}

function noteBox(note: Note) {
  return boxBlock(note.text, 'dashed')
}

function attachNotes(block: ActivityTextBlock, notes: Note[], placement: string | undefined) {
  if (!notes.length) return block
  const noteBlock = stackBlocks(notes.map(note => noteBox(note)))
  const gap = 3
  const noteOnLeft = placement === 'left'
  const width = block.width + gap + noteBlock.width
  const mainX = noteOnLeft ? noteBlock.width + gap : 0
  const noteX = noteOnLeft ? 0 : block.width + gap
  const main = shiftBlock(block, mainX, 0)
  const noteY = Math.max(0, main.entry.y)
  const note = shiftBlock(noteBlock, noteX, noteY)
  const ops = [...main.ops, ...note.ops]
  const connectorY = main.height === 1 ? main.entry.y : Math.min(main.entry.y + 1, note.entry.y + 1)
  const connectorFrom = noteOnLeft
    ? { x: noteX + noteBlock.width - 1, y: connectorY }
    : { x: mainX + block.width - 1, y: connectorY }
  const connectorTo = noteOnLeft ? { x: mainX, y: connectorY } : { x: noteX, y: connectorY }
  ops.push(v2Line(connectorFrom, connectorTo, { stroke: 'dashed' }))
  return {
    width,
    height: Math.max(main.height, note.height + noteY),
    entry: main.entry,
    exit: main.exit,
    ops,
    ...(block.terminates ? { terminates: true } : {}),
  }
}

export function toActivitySwimlaneTextDiagramPlan(
  ir: ActivityDiagramIR,
  config?: Partial<ActivityConf>,
): TextDiagramPlan {
  const conf = getConf(ir, config)
  const direction = conf.layoutDirection || 'TB'
  const titleOffset = ir.title ? 2 : 0
  const metrics: SwimlaneLayoutMetrics = {
    direction,
    measureNode(kind, label, keywordLabel) {
      if (kind === 'action') {
        const lines = label.split(/\r?\n/)
        const maxW = lines.reduce((m, l) => Math.max(m, stringCellWidth(l)), 0)
        return {
          width: Math.max(MIN_BOX_WIDTH, maxW + 4),
          height: Math.max(BOX_HEIGHT, lines.length + 2),
        }
      }
      if (kind === 'decision') {
        const text = label.trim()
        return {
          width: Math.max(MIN_BOX_WIDTH, stringCellWidth(text) + 6),
          height: BOX_HEIGHT,
        }
      }
      if (kind === 'merge') {
        return { width: 3, height: 1 }
      }
      if (kind === 'keyword') {
        const kw = keywordLabel || label
        const text =
          kw === 'start'
            ? '(*) start'
            : kw === 'end' || kw === 'stop'
            ? `(o) ${kw}`
            : kw === 'kill' || kw === 'detach'
            ? `(x) ${kw}`
            : kw
        return { width: Math.max(MIN_BOX_WIDTH, stringCellWidth(text)), height: 1 }
      }
      if (kind === 'fork-start' || kind === 'fork-end') {
        return { width: MIN_BOX_WIDTH, height: 1 }
      }
      return { width: MIN_BOX_WIDTH, height: BOX_HEIGHT }
    },
    measureHeader(name) {
      const lines = name.split(/\r?\n/)
      const maxW = lines.reduce((m, l) => Math.max(m, stringCellWidth(l)), 0)
      return { width: maxW + 4, height: Math.max(3, lines.length + 2) }
    },
    measureLabel(text) {
      return { width: stringCellWidth(text), height: 1 }
    },
    headerHeight: 3,
    lanePadX: 2,
    subColGap: 4,
    rowGap: 3,
    channelTrackStep: 1,
    minLaneWidth: 12,
    laneWidthMode: config?.swimlaneWidth || 'auto',
    forkBarPad: 2,
    outerChannelOffset: 6,
    topPadding: titleOffset,
    bottomPadding: 2,
  }

  const layout = layoutActivitySwimlanes(ir, metrics)
  const ops: TextDiagramOp[] = []

  // 1. Title
  if (ir.title) {
    ops.push(v2Text(Math.floor(layout.width / 2), 0, ir.title, 'center', 'overlay'))
  }

  // 2. Swimlane header boxes and lane dividers (bg layer)
  const headerTop = layout.headerTop
  const headerHeight = layout.columns[0]?.headerHeight ?? 3
  const laneBottom = layout.height - 1

  if (layout.direction === 'LR') {
    const laneRight = layout.width - 1
    layout.columns.forEach((col, idx) => {
      const top = Math.round(col.y)
      const h = Math.max(3, Math.round(col.headerHeight))
      const hw = Math.max(3, Math.round(col.headerWidth))
      const headerLines = col.lane.name.split(/\r?\n/)
      ops.push({
        type: 'box',
        x: Math.round(col.x),
        y: top,
        width: hw,
        height: h,
        opaque: false,
        layer: 'bg',
      })
      headerLines.forEach((line, lineIdx) => {
        ops.push({
          type: 'text',
          x: Math.round(col.x + hw / 2),
          y: Math.round(top + h / 2 - (headerLines.length - 1) / 2 + lineIdx),
          text: line,
          align: 'center',
          layer: 'bg',
        })
      })
      if (idx > 0) {
        ops.push({
          type: 'line',
          from: { x: Math.round(col.x + hw), y: top },
          to: { x: laneRight, y: top },
          stroke: 'dashed',
          layer: 'bg',
        })
      }
    })
  } else {
    layout.columns.forEach((col, idx) => {
      const left = Math.round(col.x)
      const right = Math.round(col.x + col.width - 1)
      const headerLines = col.lane.name.split(/\r?\n/)
      ops.push({
        type: 'box',
        x: left,
        y: headerTop,
        width: Math.max(3, right - left + 1),
        height: headerHeight,
        opaque: false,
        layer: 'bg',
      })
      headerLines.forEach((line, lineIdx) => {
        ops.push({
          type: 'text',
          x: Math.floor((left + right) / 2),
          y: headerTop + 1 + lineIdx,
          text: line,
          align: 'center',
          layer: 'bg',
        })
      })
      // Vertical lane divider between adjacent columns
      if (idx > 0) {
        ops.push({
          type: 'line',
          from: { x: left, y: headerTop + headerHeight },
          to: { x: left, y: laneBottom },
          stroke: 'dashed',
          layer: 'bg',
        })
      }
    })
  }

  // 2a. Phase band headers and dividers (bg layer) for 2D lane x phase grids
  layout.phases.forEach((pb, idx) => {
    const hx = Math.round(pb.headerX)
    const hy = Math.round(pb.headerY)
    const hw = Math.max(3, Math.round(pb.headerWidth))
    const hh = Math.max(3, Math.round(pb.headerHeight))
    ops.push({
      type: 'box',
      x: hx,
      y: hy,
      width: hw,
      height: hh,
      opaque: false,
      layer: 'bg',
    })
    ops.push({
      type: 'text',
      x: Math.round(hx + hw / 2),
      y: Math.round(hy + hh / 2),
      text: pb.phase.name,
      align: 'center',
      layer: 'bg',
    })
    if (idx > 0) {
      if (layout.direction === 'LR') {
        ops.push({
          type: 'line',
          from: { x: Math.round(pb.x), y: Math.round(pb.y + hh) },
          to: { x: Math.round(pb.x), y: Math.round(pb.y + pb.height - 1) },
          stroke: 'dashed',
          layer: 'bg',
        })
      } else {
        ops.push({
          type: 'line',
          from: { x: Math.round(pb.x + hw), y: Math.round(pb.y) },
          to: { x: Math.round(pb.x + pb.width - 1), y: Math.round(pb.y) },
          stroke: 'dashed',
          layer: 'bg',
        })
      }
    }
  })

  // 2b. Group / partition frames spanning lanes (bg layer)
  layout.groups.forEach(group => {
    const left = Math.round(group.x)
    const top = Math.round(group.y)
    const minW = Math.max(Math.round(group.width), stringCellWidth(group.label) + 4)
    const height = Math.max(3, Math.round(group.height))
    ops.push({
      type: 'box',
      x: left,
      y: top,
      width: minW,
      height,
      stroke: 'dashed',
      opaque: false,
      layer: 'bg',
    })
    ops.push({
      type: 'text',
      x: left + 2,
      y: top,
      text: group.label,
      align: 'left',
      layer: 'overlay',
    })
  })

  // 3. Orthogonal edges
  layout.edges.forEach(edge => {
    if (edge.points.length < 2) return
    const targetNode = layout.nodeMap.get(edge.toId)
    for (let i = 0; i < edge.points.length - 1; i++) {
      let from = { x: Math.round(edge.points[i].x), y: Math.round(edge.points[i].y) }
      let to = { x: Math.round(edge.points[i + 1].x), y: Math.round(edge.points[i + 1].y) }
      const isLast = i === edge.points.length - 2
      // Pull terminal arrow back by 1 cell so it sits strictly outside the target node glyph/border
      if (isLast && targetNode && targetNode.kind !== 'fork-end') {
        if (from.x === to.x && to.y > from.y) {
          to = { x: to.x, y: to.y - 1 }
        } else if (from.x === to.x && to.y < from.y) {
          to = { x: to.x, y: to.y + 1 }
        } else if (from.y === to.y && to.x > from.x) {
          to = { x: to.x - 1, y: to.y }
        } else if (from.y === to.y && to.x < from.x) {
          to = { x: to.x + 1, y: to.y }
        }
      }
      if (from.x === to.x && from.y === to.y) continue
      // Skip degenerate downward start that would sit on the bottom border row of a box/decision (TB only)
      if (i === 0 && layout.direction === 'TB') {
        const sourceNode = layout.nodeMap.get(edge.fromId)
        if (sourceNode && (sourceNode.kind === 'action' || sourceNode.kind === 'decision')) {
          const sourceBottom = Math.round(sourceNode.y - sourceNode.height / 2) + Math.round(sourceNode.height) - 1
          if (from.y <= sourceBottom && to.y > from.y && from.x === to.x) {
            from = { x: from.x, y: sourceBottom + 1 }
          }
        }
      }
      if (from.x === to.x && from.y === to.y) continue
      // Avoid overwriting a horizontal bend on the bottom border row of a source box (TB only)
      if (i === 0 && layout.direction === 'TB' && from.y === to.y) {
        const sourceNode = layout.nodeMap.get(edge.fromId)
        if (sourceNode && (sourceNode.kind === 'action' || sourceNode.kind === 'decision')) {
          const sourceBottom = Math.round(sourceNode.y - sourceNode.height / 2) + Math.round(sourceNode.height) - 1
          if (from.y <= sourceBottom) {
            continue
          }
        }
      }
      ops.push(v2Line(from, to, isLast ? { endMarker: 'arrow' } : {}))
    }
    if (edge.label && edge.labelPoint) {
      ops.push(v2Text(Math.round(edge.labelPoint.x) + 1, Math.round(edge.labelPoint.y), edge.label, 'left', 'overlay'))
    }
  })

  // 4. Nodes
  layout.nodes.forEach(node => {
    const cx = Math.round(node.x)
    const cy = Math.round(node.y)
    const left = Math.round(node.x - node.width / 2)
    const top = Math.round(node.y - node.height / 2)

    switch (node.kind) {
      case 'action': {
        const lines = node.label.split(/\r?\n/)
        ops.push({
          type: 'box',
          x: left,
          y: top,
          width: Math.round(node.width),
          height: Math.round(node.height),
          opaque: true,
          layer: 'node',
        })
        lines.forEach((line, idx) => {
          ops.push(v2Text(cx, top + 1 + idx, line, 'center', 'node'))
        })
        break
      }
      case 'decision': {
        ops.push({
          type: 'box',
          x: left,
          y: top,
          width: Math.round(node.width),
          height: Math.round(node.height),
          cornerStyle: 'sloped',
          opaque: true,
          layer: 'node',
        })
        ops.push(v2Text(cx, top + 1, node.label.trim(), 'center', 'node'))
        break
      }
      case 'merge': {
        ops.push(v2Text(cx, cy, '<>', 'center', 'node'))
        break
      }
      case 'keyword': {
        const kw = node.keywordLabel || node.label
        const text =
          kw === 'start'
            ? '(*) start'
            : kw === 'end' || kw === 'stop'
            ? `(o) ${kw}`
            : kw === 'kill' || kw === 'detach'
            ? `(x) ${kw}`
            : kw
        ops.push(v2Text(cx, cy, text, 'center', 'node'))
        break
      }
      case 'fork-start':
      case 'fork-end': {
        if (layout.direction === 'LR') {
          const barTop = Math.round(node.barTop ?? top)
          const barBottom = Math.round(node.barBottom ?? top + node.height - 1)
          ops.push({
            type: 'line',
            from: { x: cx, y: barTop },
            to: { x: cx, y: barBottom },
            stroke: 'heavy',
            layer: 'node',
          })
          break
        }
        const barLeft = Math.round(node.barLeft ?? left)
        const barRight = Math.round(node.barRight ?? left + node.width - 1)
        ops.push({
          type: 'line',
          from: { x: barLeft, y: cy },
          to: { x: barRight, y: cy },
          stroke: 'heavy',
          layer: 'node',
        })
        break
      }
    }

    // Attached notes in swimlane ASCII mode
    node.notes.forEach((note, idx) => {
      const noteLines = note.text.split(/\r?\n/)
      const maxNoteW = noteLines.reduce((m, l) => Math.max(m, stringCellWidth(l)), 0)
      const noteW = Math.max(MIN_BOX_WIDTH, maxNoteW + 4)
      const noteH = Math.max(BOX_HEIGHT, noteLines.length + 2)
      const gap = 2
      const noteX = note.placement === 'left' ? Math.max(0, left - noteW - gap) : left + Math.round(node.width) + gap
      const noteY = Math.max(0, top + idx * (noteH + 1))
      ops.push({
        type: 'box',
        x: noteX,
        y: noteY,
        width: noteW,
        height: noteH,
        stroke: 'dashed',
        opaque: true,
        layer: 'overlay',
      })
      noteLines.forEach((line, lineIdx) => {
        ops.push(v2Text(noteX + Math.floor(noteW / 2), noteY + 1 + lineIdx, line, 'center', 'overlay'))
      })
    })
  })

  const size = measureTextDiagramOps(ops, layout.width)
  return {
    width: size.width,
    height: size.height,
    ops,
  }
}

export function toActivityTextDiagramPlan(ir: ActivityDiagramIR, config?: Partial<ActivityConf>): TextDiagramPlan {
  if ((ir.swimlanes && ir.swimlanes.length > 0) || (ir.phases && ir.phases.length > 0)) {
    return toActivitySwimlaneTextDiagramPlan(ir, config)
  }
  const notesByTarget = new Map<string, Note[]>()
  ir.notes.forEach(note => {
    if (!note.target) return
    const notes = notesByTarget.get(note.target) || []
    notes.push(note)
    notesByTarget.set(note.target, notes)
  })

  const arrowLabelByTarget = new Map(ir.arrowLabels.map(label => [label.target, label.text]))

  const renderSteps = (steps: Step[], parentHasNext = false) =>
    stackBlocks(
      steps.map((step, index) => renderStep(step, { hasNext: index < steps.length - 1 || parentHasNext })),
      steps.map(step => arrowLabelByTarget.get((step.value as { id?: string }).id) || ''),
    )

  const renderStep = (step: Step, opts: { hasNext?: boolean } = {}): ActivityTextBlock => {
    let block: ActivityTextBlock
    switch (step.type) {
      case 'action':
        block = boxBlock(actionLabel(step.value as Action))
        break
      case 'condition':
        block = conditionBlock(step.value as Condition, renderSteps)
        break
      case 'while':
        block = whileBlock(step.value as While, renderSteps)
        break
      case 'repeat':
        block = repeatBlock(step.value as Repeat, renderSteps)
        break
      case 'switch':
        block = switchBlock(step.value as Switch, renderStep, opts.hasNext || false)
        break
      case 'case':
        block = caseBlock(step.value as Case, renderSteps)
        break
      case 'group':
        block = groupBlock(step.value as AGroup, renderSteps, opts.hasNext || false)
        break
      case 'keyword':
        block = keywordBlock(step.value as Keyword)
        break
      case 'fork':
        block = forkBlock(step.value as Fork, renderStep)
        break
      case 'forkBranch':
        block = renderSteps((step.value as ForkBranch).children)
        break
      default:
        block = emptyBlock()
        break
    }

    const id = (step.value as { id?: string }).id
    return id ? attachNotes(block, notesByTarget.get(id) || [], (notesByTarget.get(id) || [])[0]?.placement) : block
  }

  const titleOffset = ir.title ? 2 : 0
  const body = shiftBlock(renderSteps(ir.steps), 0, titleOffset)
  const orphanNotes = ir.notes.filter(note => !note.target).map(note => noteBox(note))
  const fullBody = orphanNotes.length ? stackBlocks([body, ...orphanNotes]) : body
  const titleWidth = stringCellWidth(ir.title || '')
  const finalWidth = Math.max(fullBody.width, titleWidth)
  const centeredBody =
    ir.title && finalWidth > fullBody.width
      ? shiftBlock(fullBody, Math.floor((finalWidth - fullBody.width) / 2), 0)
      : fullBody
  const ops = centeredBody.ops.slice()
  if (ir.title) ops.unshift(v2Text(Math.floor(finalWidth / 2), 0, ir.title, 'center', 'overlay'))
  const size = measureTextDiagramOps(ops, finalWidth)

  return {
    width: size.width,
    height: size.height,
    ops,
  }
}

export const activityTextArtist: IDiagramTextArtist<ActivityDiagramIR, ActivityConf> = {
  drawText(ir: ActivityDiagramIR, config?: ActivityConf, _opts?: TextArtistOptions): TextDiagramPlan {
    return toActivityTextDiagramPlan(ir, config)
  },
}

export default activityTextArtist
