import { stringCellWidth } from '@pintora/core'
import type { IDiagramTextArtist, TextArtistOptions, TextCharset, TextDiagramOp, TextDiagramPlan } from '@pintora/core'
import { scaleTime } from 'd3-scale'
import dayjs from 'dayjs'
import { measureTextDiagramOps } from '../util/text-diagram'
import { defaultConfig, getConf, type GanttConf } from './config'
import { GanttIR, getAxisTimeInterval, Task } from './db'

const LABEL_GAP = 2
const MIN_TIMELINE_WIDTH = 24
const MAX_TIMELINE_WIDTH = 96
const MIN_TICK_GAP = 2
const TITLE_GAP = 2
const AXIS_TO_BODY_GAP = 2
const SECTION_PREFIX = '['
const SECTION_SUFFIX = ']'
const BAR_CHAR_UNICODE = '█'
const DONE_BAR_CHAR_UNICODE = '▓'
const CRIT_BAR_CHAR_UNICODE = '▒'
const MILESTONE_CHAR_UNICODE = '◆'
const BAR_CHAR_ASCII = '#'
const DONE_BAR_CHAR_ASCII = '='
const CRIT_BAR_CHAR_ASCII = '!'
const MILESTONE_CHAR_ASCII = '*'

type GanttTextPlanOptions = {
  conf?: Partial<GanttConf>
  charset?: TextCharset
  maxWidth?: number
}

type TextTask = Task & {
  renderEnd: Date
}

function isValidDate(date: Date | undefined | null): date is Date {
  return date instanceof Date && !Number.isNaN(Number(date))
}

function orderedTasks(ir: GanttIR): TextTask[] {
  return Object.values(ir.tasks)
    .filter(task => isValidDate(task.startTime) && isValidDate(task.renderEndTime || task.endTime))
    .sort((a, b) => a.order - b.order)
    .map(task => ({
      ...task,
      renderEnd: task.renderEndTime || task.endTime,
    }))
}

function maxTaskTextWidth(tasks: TextTask[]) {
  return tasks.reduce((maxWidth, task) => {
    const sectionWidth = task.section ? stringCellWidth(`${SECTION_PREFIX}${task.section}${SECTION_SUFFIX}`) : 0
    return Math.max(maxWidth, sectionWidth, stringCellWidth(task.label))
  }, 0)
}

function getTimeBounds(tasks: TextTask[]) {
  const startMs = Math.min(...tasks.map(task => Number(task.startTime)))
  const endMs = Math.max(...tasks.map(task => Number(task.renderEnd)))
  const start = new Date(startMs)
  let end = new Date(endMs)
  if (Number(end) <= Number(start)) {
    end = dayjs(start).add(1, 'day').toDate()
  }
  return { start, end }
}

function getTimelineTicks(ir: GanttIR, conf: Partial<GanttConf>, start: Date, end: Date) {
  const axisFormat = ir.attrs.axisFormat || conf.axisFormat || defaultConfig.axisFormat
  const timeInterval = getAxisTimeInterval({ axisFormat, axisInterval: ir.attrs.axisInterval })
  const ticks = scaleTime().domain([start, end]).ticks(timeInterval)
  const normalizedTicks = ticks.length ? ticks : [start, end]
  return normalizedTicks.map(date => ({
    date,
    label: dayjs(date).format(axisFormat),
  }))
}

function getTimelineWidth(ticks: Array<{ label: string }>, tasks: TextTask[]) {
  const maxTickLabelWidth = ticks.reduce((maxWidth, tick) => Math.max(maxWidth, stringCellWidth(tick.label)), 0)
  const tickDrivenWidth = Math.max(0, ticks.length - 1) * (maxTickLabelWidth + MIN_TICK_GAP)
  const taskDrivenWidth = Math.max(MIN_TIMELINE_WIDTH, tasks.length * 6)
  return Math.min(MAX_TIMELINE_WIDTH, Math.max(MIN_TIMELINE_WIDTH, tickDrivenWidth, taskDrivenWidth))
}

function sectionLabel(section: string) {
  return `${SECTION_PREFIX}${section}${SECTION_SUFFIX}`
}

function hasTag(task: TextTask, tag: string) {
  return task.tags?.includes(tag)
}

function pushAxisOps(
  ops: TextDiagramOp[],
  ticks: Array<{ date: Date; label: string }>,
  opts: {
    axisY: number
    bodyBottomY: number
    labelWidth: number
    timelineWidth: number
    scale: (date: Date) => number
    markDateXs: Set<number>
  },
) {
  const { axisY, bodyBottomY, labelWidth, timelineWidth, scale, markDateXs } = opts
  const axisLineY = axisY + 1
  const timelineLeft = labelWidth + LABEL_GAP
  const timelineRight = timelineLeft + timelineWidth - 1

  ops.push({
    type: 'line',
    from: { x: timelineLeft, y: axisLineY },
    to: { x: timelineRight, y: axisLineY },
    layer: 'bg',
  })

  let lastLabelRight = -Infinity
  ticks.forEach(tick => {
    const x = timelineLeft + scale(tick.date)
    if (!markDateXs.has(x)) {
      ops.push({ type: 'line', from: { x, y: axisLineY }, to: { x, y: bodyBottomY }, layer: 'bg' })
    }

    const tickW = stringCellWidth(tick.label)
    const labelLeft = x - Math.floor(tickW / 2)
    if (labelLeft > lastLabelRight + MIN_TICK_GAP) {
      ops.push({ type: 'text', x, y: axisY, text: tick.label, align: 'center', layer: 'node' })
      lastLabelRight = labelLeft + tickW - 1
    }
  })
}

function pushTaskOps(
  ops: TextDiagramOp[],
  task: TextTask,
  opts: {
    y: number
    timelineLeft: number
    scale: (date: Date) => number
    charset: TextCharset
  },
) {
  const { y, timelineLeft, scale, charset } = opts
  ops.push({ type: 'text', x: 2, y, text: task.label, layer: 'node' })

  const startX = timelineLeft + scale(task.startTime)
  const endX = timelineLeft + scale(task.renderEnd)
  if (hasTag(task, 'MILESTONE')) {
    const milestoneChar = charset === 'ascii' ? MILESTONE_CHAR_ASCII : MILESTONE_CHAR_UNICODE
    ops.push({ type: 'fill', x: startX, y, width: 1, height: 1, char: milestoneChar, layer: 'node' })
    return
  }

  const char = hasTag(task, 'DONE')
    ? charset === 'ascii'
      ? DONE_BAR_CHAR_ASCII
      : DONE_BAR_CHAR_UNICODE
    : hasTag(task, 'CRIT')
    ? charset === 'ascii'
      ? CRIT_BAR_CHAR_ASCII
      : CRIT_BAR_CHAR_UNICODE
    : charset === 'ascii'
    ? BAR_CHAR_ASCII
    : BAR_CHAR_UNICODE
  ops.push({
    type: 'fill',
    x: Math.min(startX, endX),
    y,
    width: Math.max(1, Math.abs(endX - startX) + 1),
    height: 1,
    char,
    layer: 'node',
  })
}

function pushMarkDateOps(
  ops: TextDiagramOp[],
  ir: GanttIR,
  opts: {
    start: Date
    end: Date
    topY: number
    bottomY: number
    timelineLeft: number
    scale: (date: Date) => number
  },
) {
  const { start, end, topY, bottomY, timelineLeft, scale } = opts
  ir.markDates.forEach(date => {
    if (!isValidDate(date) || Number(date) < Number(start) || Number(date) > Number(end)) return
    const x = timelineLeft + scale(date)
    ops.push({ type: 'line', from: { x, y: topY }, to: { x, y: bottomY }, stroke: 'dashed', layer: 'edge' })
  })
}

export function toGanttTextDiagramPlan(ir: GanttIR, options: GanttTextPlanOptions = {}): TextDiagramPlan {
  const tasks = orderedTasks(ir)
  const title = ir.attrs.title?.trim()
  const charset: TextCharset = options.charset ?? 'unicode'
  const ops: TextDiagramOp[] = []

  if (!tasks.length) {
    if (title) {
      ops.push({
        type: 'text',
        x: Math.floor(stringCellWidth(title) / 2),
        y: 0,
        text: title,
        align: 'center',
        layer: 'overlay',
      })
    }
    const measured = measureTextDiagramOps(ops, Math.max(1, title ? stringCellWidth(title) : 1))
    return { ...measured, ops }
  }

  const { start, end } = getTimeBounds(tasks)
  const conf = options.conf || {}
  const ticks = getTimelineTicks(ir, conf, start, end)
  const labelWidth = Math.max(maxTaskTextWidth(tasks) + 2, 8)
  let timelineWidth = getTimelineWidth(ticks, tasks)
  if (options.maxWidth) {
    const availableTimeline = options.maxWidth - labelWidth - LABEL_GAP
    if (availableTimeline < timelineWidth) {
      timelineWidth = Math.max(MIN_TIMELINE_WIDTH, availableTimeline)
    }
  }
  const width = Math.max(labelWidth + LABEL_GAP + timelineWidth, title ? stringCellWidth(title) : 0)
  const timelineLeft = labelWidth + LABEL_GAP
  const timeScale = scaleTime()
    .domain([start, end])
    .rangeRound([0, timelineWidth - 1])
  const scale = (date: Date) => Math.max(0, Math.min(timelineWidth - 1, timeScale(date)))

  let cursorY = 0
  if (title) {
    ops.push({ type: 'text', x: Math.floor(width / 2), y: cursorY, text: title, align: 'center', layer: 'overlay' })
    cursorY += TITLE_GAP
  }

  const axisY = cursorY
  cursorY += AXIS_TO_BODY_GAP

  let previousSection: string | undefined
  tasks.forEach(task => {
    if (task.section && task.section !== previousSection) {
      ops.push({ type: 'text', x: 0, y: cursorY, text: sectionLabel(task.section), layer: 'node' })
      cursorY += 1
      previousSection = task.section
    }
    pushTaskOps(ops, task, { y: cursorY, timelineLeft, scale, charset })
    cursorY += 1
  })

  const bodyBottomY = Math.max(axisY + 1, cursorY - 1)
  const markDateXs = new Set<number>()
  ir.markDates.forEach(date => {
    if (!isValidDate(date) || Number(date) < Number(start) || Number(date) > Number(end)) return
    markDateXs.add(timelineLeft + scale(date))
  })
  pushAxisOps(ops, ticks, {
    axisY,
    bodyBottomY,
    labelWidth,
    timelineWidth,
    scale,
    markDateXs,
  })
  pushMarkDateOps(ops, ir, {
    start,
    end,
    topY: axisY + 1,
    bottomY: bodyBottomY,
    timelineLeft,
    scale,
  })

  const measured = measureTextDiagramOps(ops, width)
  return {
    width: Math.max(width, measured.width),
    height: Math.max(1, measured.height),
    ops,
  }
}

export const ganttTextArtist: IDiagramTextArtist<GanttIR, GanttConf> = {
  drawText(ir: GanttIR, config?: GanttConf, opts?: TextArtistOptions): TextDiagramPlan {
    const conf = getConf(ir, config)
    return toGanttTextDiagramPlan(ir, { conf, charset: opts?.charset, maxWidth: opts?.maxWidth })
  },
}

export default ganttTextArtist
