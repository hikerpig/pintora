import { stringCellWidth } from '@pintora/core'
import { measureTextDiagramOps, translateTextDiagramOps } from '../util/text-diagram'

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

export function toActivityTextDiagramPlan(ir: ActivityDiagramIR): TextDiagramPlan {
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
  drawText(ir: ActivityDiagramIR, _config?: ActivityConf, _opts?: TextArtistOptions): TextDiagramPlan {
    return toActivityTextDiagramPlan(ir)
  },
}

export default activityTextArtist
