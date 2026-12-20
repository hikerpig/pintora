import {
  Bounds,
  GraphicsIR,
  Group,
  IDiagramArtist,
  IFont,
  Mark,
  PathCommand,
  Rect,
  Text,
  calculateTextDimensions,
  compact,
  getPointAt,
  last,
  safeAssign,
  unique,
} from '@pintora/core'
import {
  adjustRootMarkBounds,
  calcDirection,
  drawArrowTo,
  getBaseNote,
  makeCircle,
  makeEmptyGroup,
  makeLabelBg,
  makeMark,
  DiagramTitleMaker,
} from '../util/artist-util'
import { calcBound, floorValues, updateBoundsByPoints } from '../util/bound'
import type { EnhancedConf } from '../util/config'
import { DagreWrapper } from '../util/dagre-wrapper'
import { setDevGlobal } from '../util/env'
import { getFontConfig } from '../util/font-config'
import { LayoutEdge, LayoutGraph, LayoutNode, createLayoutGraph, getGraphSplinesOption } from '../util/graph'
import { getPointsCurvePath, getPointsLinearPath } from '../util/line-util'
import { makeBounds, positionGroupContents, tryExpandBounds } from '../util/mark-positioner'
import { getTextDimensionsInPresicion } from '../util/text'
import { makeTextMark } from './artist-util'
import { ActivityConf, getConf } from './config'
import {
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
  Repeat,
  Step,
  Switch,
  While,
} from './db'
import { layoutActivitySwimlanes } from './swimlane-layout'
type SwimlaneLayoutMetrics = import('./swimlane-layout').SwimlaneLayoutMetrics
type SwimlaneNode = import('./swimlane-layout').SwimlaneNode

let model: ArtistModel
let activityDraw: ActivityDraw

function calcTextDims(text: string, attrs: Partial<Text['attrs']> = {}) {
  const _attrs = Object.assign(getFontConfig(model.conf), attrs)
  return calculateTextDimensions(text, _attrs)
}

function isDetachAlikeKeyword(keyword: Keyword) {
  return ['detach', 'kill'].includes(keyword.label)
}

function isEndAlikeKeyword(keyword: Keyword) {
  return ['end', 'stop'].includes(keyword.label)
}

const erArtist: IDiagramArtist<ActivityDiagramIR, ActivityConf> = {
  draw(ir, config, opts?) {
    const conf = getConf(ir, config)
    model = new ArtistModel(ir, conf)
    const fontConfig = getFontConfig(conf)
    // console.log('ir', JSON.stringify(ir, null, 2))

    if ((ir.swimlanes && ir.swimlanes.length > 0) || (ir.phases && ir.phases.length > 0)) {
      return drawSwimlaneActivity(ir, conf, fontConfig, opts)
    }

    const rootMark: Group = makeEmptyGroup()

    const g = createLayoutGraph({
      multigraph: true,
      directed: true,
      compound: true,
    })
      .setGraph({
        rankdir: 'TB',
        nodesep: 60,
        edgesep: conf.edgesep,
        ranksep: 30,
        splines: getGraphSplinesOption(conf.edgeType),
      })
      .setDefaultEdgeLabel(function () {
        return {}
      })

    model.preProcess()
    const dagreWrapper = new DagreWrapper(g)
    activityDraw = new ActivityDraw(model, g)
    activityDraw.fontConfig = fontConfig
    setDevGlobal('activityDraw', activityDraw)

    ir.steps.forEach(step => {
      activityDraw.drawStep(rootMark, step)
    })
    ir.notes.forEach(note => {
      activityDraw.drawNote(rootMark, note)
    })

    dagreWrapper.doLayout()

    dagreWrapper.callNodeOnLayout()

    const { bounds: edgeBounds } = drawEdges(rootMark, g)

    const bounds = floorValues(tryExpandBounds(dagreWrapper.getGraphBounds(), edgeBounds))
    const titleFont: IFont = fontConfig
    const titleMaker = new DiagramTitleMaker({
      title: ir.title,
      titleFont,
      theme: conf.themeConfig.themeVariables,
      className: 'activity__title',
    })
    const titleResult = titleMaker.appendTitleMark(rootMark)

    // console.log('bounds', bounds)
    const { width, height } = adjustRootMarkBounds({
      rootMark,
      gBounds: bounds,
      padX: conf.diagramPadding,
      padY: conf.diagramPadding,
      useMaxWidth: conf.useMaxWidth,
      containerSize: opts?.containerSize,
      ...titleResult,
    })

    const graphicsIR: GraphicsIR = {
      mark: rootMark,
      width,
      height,
    }

    return graphicsIR
  },
}

type StepModel = {
  id: string
  startId?: string
  endId?: string
  innerFrameId?: string
  type: Step['type']
  value: Step['value']
  prevId?: string // id or previous stepModel
  parentId?: string
  width: number
  height: number
}

function getActionRectSize(text: string) {
  const textDims = calcTextDims(text)
  const rectWidth = textDims.width + model.conf.actionPaddingX * 2
  const rectHeight = textDims.height + model.conf.actionPaddingY * 2
  return { rectWidth, rectHeight }
}

class ArtistModel {
  constructor(
    public ir: ActivityDiagramIR,
    public conf: EnhancedConf<ActivityConf>,
  ) {}

  stepModelMap = new Map<string, StepModel>()
  stepNotesMap = new Map<string, Note[]>()
  stepArrowLabelMap = new Map<string, ArrowLabel>()

  private shouldTouchPrevIds(step: Step) {
    return step.type !== 'group'
  }

  preProcess() {
    const { ir } = this
    let prevIds: string[] = []

    const processRecursiveStep = (
      step: Step,
      stepModel: StepModel,
      opts: { childrenKeys?: string[]; parallelChildren?: boolean } = {},
    ) => {
      const { childrenKeys = ['children'], parallelChildren = false } = opts
      const value = step.value
      const shouldSetPrevId = this.shouldTouchPrevIds(step)
      if (shouldSetPrevId) stepModel.prevId = last(prevIds)
      const oldPrevIds = prevIds
      if (shouldSetPrevId) {
        prevIds = []
      }
      const endId = `${value.id}-end`
      safeAssign(stepModel, {
        endId,
      })
      childrenKeys.forEach(key => {
        if (value[key]) {
          value[key].forEach(s => {
            processStep(s)
            if (parallelChildren) {
              prevIds = []
            }
          })
        }
      })
      this.stepModelMap.set(value.id, stepModel)
      prevIds = oldPrevIds
    }

    const processStep = (step: Step) => {
      let stepModel: StepModel = this.makeStepModel(step)
      switch (step.type) {
        case 'action': {
          const action = step.value as Action
          const { rectWidth, rectHeight } = getActionRectSize(action.message)
          safeAssign(stepModel, {
            width: rectWidth,
            height: rectHeight,
          })

          this.stepModelMap.set(action.id, stepModel)
          break
        }
        case 'condition': {
          const condition = step.value as Condition
          stepModel.prevId = last(prevIds)
          const oldPrevIds = prevIds
          prevIds = []
          // prevIds = [step.value.id]
          condition.then.children.forEach(s => processStep(s))
          if (condition.else) {
            prevIds = []
            condition.else.children.forEach(s => processStep(s))
          }
          const endId = `${condition.id}-end`
          safeAssign(stepModel, {
            endId,
          })
          this.stepModelMap.set(condition.id, stepModel)
          prevIds = oldPrevIds
          break
        }
        case 'while': {
          processRecursiveStep(step, stepModel)
          break
        }
        case 'switch': {
          processRecursiveStep(step, stepModel, { parallelChildren: true })
          break
        }
        case 'case': {
          processRecursiveStep(step, stepModel)
          const value = step.value as Case
          const firstChild = value.children[0]
          const lastChild = last(value.children)
          safeAssign(stepModel, {
            startId: firstChild ? firstChild.value.id : value.id,
            endId: lastChild ? lastChild.value.id : value.id,
          })
          break
        }
        case 'repeat': {
          processRecursiveStep(step, stepModel)
          break
        }
        case 'group': {
          processRecursiveStep(step, stepModel)
          const aGroup = step.value as AGroup
          if (aGroup.children.length) {
            const firstChild = aGroup.children[0]
            const lastChild = last(aGroup.children)
            safeAssign(stepModel, {
              startId: firstChild.value.id,
              endId: lastChild.value.id,
            })
          }
          break
        }
        case 'keyword': {
          const keyword = step.value as Keyword
          const { rectWidth, rectHeight } = getActionRectSize(keyword.label)
          safeAssign(stepModel, {
            width: rectWidth,
            height: rectHeight,
          })
          this.stepModelMap.set(keyword.id, stepModel)
          break
        }
        case 'fork': {
          const fork = step.value as Fork
          processRecursiveStep(step, stepModel, { childrenKeys: ['branches'], parallelChildren: true })
          const endId = `${fork.id}-end`
          safeAssign(stepModel, {
            endId,
            innerFrameId: `${fork.id}-frame`,
          })
          break
        }
        case 'forkBranch': {
          processRecursiveStep(step, stepModel)
          break
        }
        default: {
          stepModel = null
        }
      }

      if (prevIds.length && stepModel && !stepModel.prevId) {
        if (step.type !== 'group') {
          const validPrevId = last(prevIds)
          const lastStepModel = this.stepModelMap.get(validPrevId)
          stepModel.prevId = lastStepModel ? lastStepModel.endId || lastStepModel.id : validPrevId
          // console.log('prevId of', stepModel.id, 'is', stepModel.prevId)
        }
      }
      let newPrevId: string
      if (stepModel && this.shouldTouchPrevIds(step)) {
        if (stepModel.endId) {
          newPrevId = stepModel.endId
        } else if ('startId' in stepModel) {
          newPrevId = stepModel.startId
        } else if ('id' in step.value) {
          newPrevId = step.value.id
        }
      }

      if (newPrevId) {
        prevIds.pop()
        prevIds.push(newPrevId)
      }
    }

    ir.steps.forEach(step => {
      processStep(step)
    })
    ir.notes.forEach(note => {
      const parentId = note.target
      if (parentId && this.stepModelMap.has(parentId)) {
        let stepNotes: Note[] = this.stepNotesMap.get(parentId)
        if (!stepNotes) {
          stepNotes = []
          this.stepNotesMap.set(parentId, stepNotes)
        }
        stepNotes.push(note)
      }
    })
    ir.arrowLabels.forEach(arrowLabel => {
      const parentId = arrowLabel.target
      if (parentId && this.stepModelMap.has(parentId)) {
        this.stepArrowLabelMap.set(parentId, arrowLabel)
      }
    })
  }

  protected makeStepModel(step: Step): StepModel {
    return {
      ...step,
      id: (step.value as any).id,
      width: 0,
      height: 0,
    }
  }
}

type DrawStepResult = {
  id: string
  endId?: string
  // startMark: Group | Rect
  startMark: Mark
  outLabel?: string
  stepModel?: StepModel
  hasEnded?: boolean
  hasDetached?: boolean
}

class ActivityDraw {
  private keywordStepResults: { [key: string]: DrawStepResult } = {}
  private results: { [key: string]: DrawStepResult } = {}
  fontConfig: IFont

  constructor(
    public model: ArtistModel,
    public g: LayoutGraph,
  ) {}

  drawStep(rootMark: Group, step: Step): DrawStepResult | null {
    const g = this.g
    let result: DrawStepResult
    switch (step.type) {
      case 'action': {
        result = drawAction(rootMark, step.value as Action, g)
        break
      }
      case 'condition': {
        const condition = step.value as Condition
        result = this.drawCondition(rootMark, condition)
        break
      }
      case 'while': {
        result = this.drawWhile(rootMark, step.value as While)
        break
      }
      case 'switch': {
        result = this.drawSwitch(rootMark, step.value as Switch)
        break
      }
      case 'case': {
        result = this.drawCase(rootMark, step.value as Case)
        break
      }
      case 'repeat': {
        result = this.drawRepeat(rootMark, step.value as Repeat)
        break
      }
      case 'group': {
        result = this.drawGroup(rootMark, step.value as AGroup)
        break
      }
      case 'keyword': {
        const keyword = step.value as Keyword
        result = this.drawKeyword(rootMark, keyword)
        this.keywordStepResults[keyword.label] = result
        break
      }
      case 'fork': {
        result = this.drawFork(rootMark, step.value as Fork)
        break
      }
      case 'forkBranch': {
        result = this.drawForkBranch(rootMark, step.value as ForkBranch)
        break
      }
      default:
        break
    }

    if (result && result.stepModel) {
      this.results[result.id] = result
      if (result.endId) this.results[result.endId] = result

      const prevId = result.stepModel.prevId
      const startIdOfCurrent = result.stepModel.startId || result.stepModel.id
      let label = ''
      const arrowLabel = this.model.stepArrowLabelMap.get(prevId)
      if (arrowLabel) {
        label = arrowLabel.text
      }
      if (prevId) {
        const prevStepModel = this.model.stepModelMap.get(prevId)
        const prevResult = this.results[prevId]
        if (!label && prevResult?.outLabel) {
          label = prevResult.outLabel
        }
        if (prevId === this.keywordStepResults.start?.id) {
          g.setEdge(prevId, startIdOfCurrent, { label })
        } else if (prevStepModel && prevStepModel.type === 'keyword') {
          g.setEdge(prevId, startIdOfCurrent, { label, isDummyEdge: true } as EdgeData)
        } else if (result.hasDetached) {
          g.setEdge(prevId, startIdOfCurrent, { label, isDummyEdge: true } as EdgeData)
        } else {
          g.setEdge(prevId, startIdOfCurrent, { label })
        }
      }
    }

    return result
      ? {
          ...result,
        }
      : null
  }

  private linkResult(start: DrawStepResult | string, end: DrawStepResult, label = '') {
    if (!(start && end)) return
    const startId = typeof start === 'string' ? start : start.endId || start.id
    this.g.setEdge(startId, end.id, { label })
  }

  drawCondition(parentMark: Group, condition: Condition): DrawStepResult {
    // console.log('[drawCondition] condition', condition)
    const group = makeEmptyGroup()
    const stepModel = model.stepModelMap.get(condition.id)

    const { bgMark: decisionBg, textMark, rectWidth, rectHeight } = this.drawDecisionMarks(condition.message)

    this.g.setNode(condition.id, {
      id: condition.id,
      mark: group,
      width: rectWidth,
      height: rectHeight,
      onLayout(data) {
        positionGroupContents(group, { ...data, x: data.x - data.width / 2, y: data.y - data.height / 2 })
      },
    })

    const id = condition.id
    const endId = stepModel.endId
    const result: DrawStepResult = {
      id,
      startMark: group,
      stepModel,
      endId,
    }

    const { mark: diamondMark } = this.drawDiamondMark(endId)

    parentMark.children.push(group, diamondMark)
    group.children.push(decisionBg, textMark)

    const drawChildren = (children: Step[], label: string) => {
      let hasEnded = false
      if (children.length) {
        const lastChildResult = last(
          children.map((child, i) => {
            if (hasEnded) return
            const childResult = this.drawStep(parentMark, child)
            if (child.type === 'keyword') {
              hasEnded = true
            }
            if (i === 0) {
              this.linkResult(id, childResult, label)
            }
            return childResult
          }),
        )
        if (lastChildResult) {
          this.g.setEdge(lastChildResult.endId || lastChildResult.id, endId, {
            label: '',
            isDummyEdge: hasEnded,
          } as EdgeData)
        }
      } else {
        // add a dummy node and edges in layout to draw the no-action-line
        const dummyNode = {
          id: `${id}-condition-dummy`,
        }
        this.g.setNode(dummyNode.id, {
          width: 1,
          height: 1,
        })

        this.g.setEdge(id, dummyNode.id, { label })
        this.g.setEdge(dummyNode.id, endId, { label: '' })
        if (stepModel.parentId) {
          // set parent to the cloest group
          const parentStepModel = this.model.stepModelMap.get(stepModel.parentId)
          let closestGroup = null
          let p = parentStepModel
          while (p) {
            if (p.type === 'group') {
              closestGroup = p
              break
            }
            if (p.parentId) {
              p = this.model.stepModelMap.get(p.parentId)
              if (!p) break
            } else {
              break
            }
          }
          if (closestGroup) {
            this.g.setParent(dummyNode.id, closestGroup.id)
          }
        }
      }
    }

    drawChildren(condition.then.children, condition.then.label || 'yes')

    if (condition.else) {
      drawChildren(condition.else.children, condition.else.label || 'no')
    }

    return result
  }

  private drawDecisionMarks(message: string) {
    const conf = model.conf
    const { rectWidth, rectHeight } = getActionRectSize(message)
    const side = Math.ceil(conf.fontSize * 0.8)
    const decisionBg = makeMark(
      'path',
      {
        fill: conf.actionBackground,
        stroke: conf.actionBorderColor,
        path: [
          ['m', 0, rectHeight / 2],
          ['l', side, rectHeight / 2],
          ['l', rectWidth - side * 2, 0],
          ['l', side, -rectHeight / 2],
          ['l', -side, -rectHeight / 2],
          ['l', -rectWidth + side * 2, 0],
          ['Z'],
        ],
      },
      { class: 'activity__decision-bg' },
    )

    const textDims = calcTextDims(message)

    const fontConfig = this.fontConfig
    const textMark = makeTextMark(conf, message, textDims, {
      y: rectHeight / 2,
      x: rectWidth / 2,
      ...fontConfig,
      textBaseline: 'middle',
      textAlign: 'center',
    })

    return {
      bgMark: decisionBg,
      textMark,
      rectWidth,
      rectHeight,
    }
  }

  private drawDiamondMark(id: string, attrs: Partial<Mark['attrs']> = {}, opts: { class?: string } = {}) {
    const conf = model.conf
    const diamondSide = 10
    const diamondMark = makeMark(
      'path',
      {
        width: 20,
        height: 20,
        path: [
          ['m', -diamondSide, 0],
          ['l', diamondSide, diamondSide],
          ['l', diamondSide, -diamondSide],
          ['l', -diamondSide, -diamondSide],
          ['Z'],
        ],
        fill: conf.actionBackground,
        stroke: conf.actionBorderColor,
        ...attrs,
      },
      { class: opts.class || 'activity__condition-end' },
    )

    const moveDiamond = (x: number, y: number) => {
      // for some strange reason, we can't specify two move commands at the first of the path,
      // otherwise the path will be invalid in canvas output, may be a 'g-canvas' bug or something else.
      // here is a trick to make the path commands valid and diamond centered.
      const firstCommand = (diamondMark.attrs.path as PathCommand[])[0]
      firstCommand[1] = x - diamondSide
      firstCommand[2] = y
    }

    this.g.setNode(id, {
      id: id,
      mark: diamondMark,
      width: diamondSide * 2,
      height: diamondSide * 2,
      onLayout(data) {
        moveDiamond(data.x, data.y)
      },
    })

    return {
      mark: diamondMark,
      diamondSide,
      moveDiamond,
    }
  }

  drawWhile(parentMark: Group, wh: While): DrawStepResult {
    const { message, id } = wh
    const group = makeEmptyGroup()
    const stepModel = model.stepModelMap.get(wh.id)

    const { bgMark: decisionBg, textMark, rectWidth, rectHeight } = this.drawDecisionMarks(message)

    this.g.setNode(id, {
      id: id,
      mark: group,
      width: rectWidth,
      height: rectHeight,
      onLayout(data) {
        positionGroupContents(group, { ...data, x: data.x - data.width / 2, y: data.y - data.height / 2 })
      },
    })

    const endId = stepModel.endId
    const result: DrawStepResult = {
      id,
      startMark: group,
      stepModel,
      endId,
    }

    const { mark: diamondMark } = this.drawDiamondMark(endId, {}, { class: 'activity__while-end' })

    parentMark.children.push(group, diamondMark)
    group.children.push(decisionBg, textMark)

    const lastChildResult = last(
      wh.children.map((s, i) => {
        const childResult = this.drawStep(parentMark, s)
        if (i === 0) {
          this.linkResult(id, childResult, wh.confirmLabel || '')
        }
        return childResult
      }),
    )
    if (lastChildResult) {
      this.g.setEdge(lastChildResult.endId || lastChildResult.id, id, { label: '' })
      this.g.setEdge(lastChildResult.endId || lastChildResult.id, endId, { label: '', isDummyEdge: true } as EdgeData)
    }
    this.g.setEdge(id, endId, { label: wh.denyLabel || '' }) // to end mark

    return result
  }

  drawGroup(parentMark: Group, aGroup: AGroup): DrawStepResult {
    const conf = model.conf
    const { id } = aGroup
    const group = makeEmptyGroup()

    const stepModel = model.stepModelMap.get(id)

    const endId = stepModel.endId
    const result: DrawStepResult = {
      id,
      startMark: group,
      stepModel,
      endId,
    }

    const bgMark = makeMark(
      'rect',
      {
        fill: aGroup.background || conf.groupBackground,
        stroke: conf.groupBorderColor,
        lineWidth: 2,
        radius: 2,
      },
      { class: 'activity__group-rect' },
    )

    const groupLabel = aGroup.label || aGroup.name
    const fontConfig = getFontConfig(conf)

    const labelMark = makeMark(
      'text',
      {
        text: groupLabel,
        fill: conf.textColor,
        ...fontConfig,
        fontWeight: 'bold',
        textBaseline: 'top',
      },
      { class: 'activity__group-rect' },
    )
    const labelTextDims = calcTextDims(groupLabel, fontConfig)

    const labelId = `${id}-label`
    this.g.setNode(labelId, {
      id: labelId,
      mark: labelMark,
      width: labelTextDims.width,
      height: labelTextDims.height,
    })

    this.g.setNode(id, {
      id,
      mark: group,
      onLayout: (data: LayoutNode) => {
        const { x, y, width, height } = data
        // console.log('group onLayout', id, data)
        const containerWidth = Math.max(width, labelTextDims.width + 10)
        safeAssign(bgMark.attrs, { x: x - containerWidth / 2, y: y - height / 2, width: containerWidth, height })
        // label should be a the top-left of the group
        safeAssign(labelMark.attrs, { x: x - containerWidth / 2 + fontConfig.fontSize / 2, y: y - height / 2 })
      },
    })

    this.g.setParent(labelId, id)

    group.children.push(bgMark, labelMark)
    parentMark.children.push(group)

    const setParentRecursive = (m: StepModel) => {
      if (m.type === 'group') return
      unique(compact([m.id, m.startId, m.endId])).forEach(modelId => {
        // console.log('will set parent', modelId, id, m.type)
        if (modelId) this.g.setParent(modelId, id)
      })
      if (m.innerFrameId) {
        this.g.setParent(m.innerFrameId, id)
      } else {
        this.traverseStep(m, child => {
          const childStepModel = this.model.stepModelMap.get(child.value.id)
          if (childStepModel) setParentRecursive(childStepModel)
        })
      }
    }

    aGroup.children.map(s => {
      const childResult = this.drawStep(parentMark, s)
      // console.log('will set parent', childResult.id, id)
      this.g.setParent(childResult.id, id)
      setParentRecursive(childResult.stepModel)
      return childResult
    })
    return result
  }

  drawSwitch(parentMark: Group, s: Switch): DrawStepResult {
    const { id, message } = s
    const group = makeEmptyGroup()
    const stepModel = model.stepModelMap.get(id)

    const { bgMark: decisionBg, textMark, rectWidth, rectHeight } = this.drawDecisionMarks(message)

    this.g.setNode(id, {
      id: id,
      mark: group,
      width: rectWidth,
      height: rectHeight,
      onLayout(data) {
        positionGroupContents(group, { ...data, x: data.x - data.width / 2, y: data.y - data.height / 2 })
      },
    })

    const endId = stepModel.endId
    const result: DrawStepResult = {
      id,
      startMark: group,
      stepModel,
      endId,
    }

    const { mark: diamondMark } = this.drawDiamondMark(endId)

    group.children.push(decisionBg, textMark)
    parentMark.children.push(group, diamondMark)

    s.children.map((caseStep: Step<Case>) => {
      const childResult = this.drawStep(parentMark, caseStep)
      // console.log('[drawSwitch]childResult', childResult)
      this.g.setEdge(id, childResult.stepModel.startId || childResult.id, {
        label: caseStep.value.confirmLabel,
        simplifyStartEdge: true,
      } as EdgeData)
      if (!childResult.hasEnded) {
        this.g.setEdge(childResult.endId, endId, { label: '' })
      }
      return childResult
    })

    return result
  }

  drawCase(parentMark: Group, c: Case): DrawStepResult {
    const { id } = c
    const group = makeEmptyGroup()
    const stepModel = model.stepModelMap.get(id)

    const endId = stepModel.endId
    const result: DrawStepResult = {
      id,
      startMark: group,
      stepModel,
      endId,
      hasEnded: false,
    }

    parentMark.children.push(group)

    if (c.children.length) {
      c.children.forEach(caseClause => {
        if (result.hasEnded) return
        if (caseClause.type === 'keyword') {
          result.hasEnded = true
        }
        this.drawStep(parentMark, caseClause)
      })
    } else {
      const holderMark = makeCircle({
        r: 1,
      })
      parentMark.children.push(holderMark)
      this.g.setNode(endId, {
        width: 1,
        height: 1,
        mark: holderMark,
      })
    }

    return result
  }

  drawRepeat(parentMark: Group, repeat: Repeat): DrawStepResult {
    const { message, id } = repeat
    const denyLabel = repeat.denyLabel || 'no'
    const group = makeEmptyGroup()
    const stepModel = model.stepModelMap.get(id)

    const { bgMark: decisionBg, textMark, rectWidth, rectHeight } = this.drawDecisionMarks(message)

    const endId = stepModel.endId
    const startId = stepModel.id
    const result: DrawStepResult = {
      id,
      startMark: group,
      stepModel,
      endId,
      outLabel: denyLabel,
    }

    let startMark: Mark
    if (repeat.firstAction) {
      const firstActionGroup = makeEmptyGroup()
      firstActionGroup.class = 'activity__repeat-start'
      const { rectMark, textMark, actionInfo } = drawActionMarks({
        message: repeat.firstAction.message,
        conf: model.conf,
      })
      firstActionGroup.children.push(rectMark, textMark)
      startMark = firstActionGroup

      this.g.setNode(startId, {
        id: startId,
        mark: firstActionGroup,
        width: actionInfo.rectWidth,
        height: actionInfo.rectHeight,
        onLayout(data) {
          positionGroupContents(firstActionGroup, { ...data, x: data.x - data.width / 2, y: data.y - data.height / 2 })
        },
      })
    } else {
      const diamondResult = this.drawDiamondMark(startId, {}, { class: 'activity__repeat-start' })

      startMark = diamondResult.mark

      this.g.setNode(startId, {
        mark: startMark,
        width: diamondResult.diamondSide * 2,
        height: diamondResult.diamondSide * 2,
        onLayout(data) {
          diamondResult.moveDiamond(data.x, data.y)
        },
      })
    }

    result.startMark = startMark

    this.g.setNode(endId, {
      id: endId,
      mark: group,
      width: rectWidth,
      height: rectHeight,
      onLayout(data) {
        positionGroupContents(group, { ...data, x: data.x - data.width / 2, y: data.y - data.height / 2 })
      },
    })

    parentMark.children.push(group, startMark)
    group.children.push(decisionBg, textMark)

    const childrenResults = repeat.children.map(s => {
      const childResult = this.drawStep(parentMark, s)
      return childResult
    })
    const firstChildResult = childrenResults[0]
    if (firstChildResult) {
      this.linkResult(startId, firstChildResult)
    }

    const lastChildResult = last(childrenResults)
    if (lastChildResult) {
      const hasEnded = lastChildResult.hasDetached || lastChildResult.hasEnded
      this.g.setEdge(lastChildResult.endId || lastChildResult.id, endId, { isDummyEdge: hasEnded } as EdgeData)
    }
    this.g.setEdge(endId, startId, { label: repeat.confirmLabel || '' })

    return result
  }

  drawKeyword(parentMark: Group, keyword: Keyword): DrawStepResult {
    const conf = model.conf
    const stepModel = model.stepModelMap.get(keyword.id)
    const group = makeEmptyGroup()
    group.class = 'activity__keyword'
    const { label, id } = keyword
    const r = 10
    const stroke = conf.keywordBackground
    const fill = conf.keywordBackground
    if (label === 'start') {
      const bgMark = makeCircle({
        r,
        fill,
      })
      group.children.push(bgMark)
    } else if (label === 'stop' || label === 'end') {
      const bgMark = makeCircle({
        r,
        stroke,
      })
      const centerCircle = makeCircle({
        r: r * 0.6,
        fill,
      })
      group.children.push(bgMark, centerCircle)
    }
    parentMark.children.push(group)

    this.g.setNode(id, {
      id,
      mark: group,
      width: r * 2,
      height: r * 2,
      onLayout(data) {
        positionGroupContents(group, { ...data, x: data.x, y: data.y })
      },
    })
    const hasDetached = isDetachAlikeKeyword(keyword)
    const result: DrawStepResult = {
      id,
      startMark: group,
      stepModel,
      hasEnded: isEndAlikeKeyword(keyword),
      hasDetached,
    }
    return result
  }

  traverseStepCollection = (steps: Step[], cb: (child: Step) => boolean | void) => {
    if (!steps) return
    let shouldStop = false
    steps.forEach(child => {
      if (cb(child) === false) {
        shouldStop = true
        return
      }
      this.traverseStep(child, cb)
    })
    return !shouldStop
  }

  traverseStep = (step: Step, cb: (child: Step) => boolean | void) => {
    if (!step) return
    const value = step.value
    if ('children' in value) {
      this.traverseStepCollection(value.children, cb)
    } else if ('then' in value) {
      this.traverseStepCollection(value.then.children, cb)
      if (value.else) {
        this.traverseStepCollection(value.else.children, cb)
      }
    } else if ('branches' in value) {
      this.traverseStepCollection(value.branches, cb)
    }
  }

  drawFork(parentMark: Group, fork: Fork): DrawStepResult {
    const conf = model.conf
    const { id } = fork
    const group = makeEmptyGroup()
    const stepModel = model.stepModelMap.get(id)

    const startMark = makeMark('rect', {
      width: 100, // this width doesn't matter, later we will replace it with frame width
      height: 4,
      x: 0,
      y: 0,
      fill: conf.keywordBackground,
      radius: 2,
    })

    const getFrameBounds = (): LayoutNode => {
      const bounds = this.g.node(frameId) as LayoutNode
      return bounds
    }

    const getBorderShrinkedWidth = (bounds: LayoutNode | undefined) => {
      if (!bounds) return
      // console.log('[getBorderShrinkedWidth] bounds', bounds, 'frameId', frameId)
      const shrinkedWidth = bounds.width
      const x = bounds.x
      return { ...bounds, width: shrinkedWidth, x }
    }

    this.g.setNode(id, {
      id: id,
      mark: startMark,
      width: startMark.attrs.width,
      height: startMark.attrs.height,
      onLayout: data => {
        // console.log('[drawFork] start onLayout', data, id)
        const fb = getBorderShrinkedWidth(getFrameBounds())
        if (fb) {
          safeAssign(startMark.attrs, { x: fb.x - fb.width / 2, y: data.y - data.height / 2, width: fb.width })
          data.width = fb.width
        }
      },
    })

    const endId = stepModel.endId
    const result: DrawStepResult = {
      id,
      startMark,
      stepModel,
      endId,
    }

    // a frame to hold inner branches
    const frameId = stepModel.innerFrameId
    this.g.setNode(frameId, {
      mark: group,
      width: 0,
      // onLayout(data) {
      //   console.log('[drawFork] frame onLayout', data)
      // },
    })

    let endMark: Mark

    if (!fork.shouldMerge) {
      endMark = makeMark('rect', {
        ...startMark.attrs,
      })
      this.g.setNode(endId, {
        id: endId,
        mark: endMark,
        width: endMark.attrs.width,
        height: endMark.attrs.height,
        onLayout(data) {
          // console.log('[drawFork] end onLayout', data)
          const fb = getBorderShrinkedWidth(getFrameBounds())
          if (fb) {
            safeAssign(endMark.attrs, { x: fb.x - fb.width / 2, y: data.y - data.height / 2, width: fb.width })
            data.width = fb.width
          }
        },
      })
    } else {
      const { mark: diamondMark, diamondSide, moveDiamond } = this.drawDiamondMark(endId)
      endMark = diamondMark
      this.g.setNode(endId, {
        id: endId,
        mark: endMark,
        width: endMark.attrs.width,
        height: endMark.attrs.height,
        onLayout(data) {
          const fb = getFrameBounds()
          if (fb) {
            moveDiamond(fb.x + diamondSide + 1, data.y) // why is this +1 ?
          }
        },
      })
    }

    group.children.push(startMark)
    parentMark.children.push(group, endMark)

    fork.branches.map((branch: Step<ForkBranch>) => {
      const childResult = this.drawStep(group, branch)
      const firstChildId = branch.value.children[0]?.value.id
      if (firstChildId) {
        this.g.setEdge(id, firstChildId, {
          label: '',
          isForkStartStraightLine: true,
        } as EdgeData)
      }

      let hasEnded = false
      const childrenIds = branch.value.children.map(o => o.value.id)
      childrenIds.forEach(childId => {
        if (hasEnded) return
        const childStepModel = this.model.stepModelMap.get(childId)
        if (childStepModel && childStepModel.type === 'keyword') {
          hasEnded = true
        }
        this.g.setParent(childId, frameId)
      })

      this.g.setEdge(childResult.endId, endId, {
        label: '',
        isForkEndStraightLine: !fork.shouldMerge,
        isDummyEdge: hasEnded,
      } as EdgeData)
      return childResult
    })
    return result
  }
  drawForkBranch(parentMark: Group, branch: ForkBranch): DrawStepResult {
    const { id } = branch
    const group = makeEmptyGroup()
    const stepModel = model.stepModelMap.get(id)

    const result: DrawStepResult = {
      id,
      startMark: group,
      stepModel,
      endId: '',
    }

    parentMark.children.push(group)

    const childResults = branch.children.map((step: Step) => {
      const childResult = this.drawStep(parentMark, step)
      group.children.push(childResult.startMark)
      return childResult
    })
    const lastChild = last(childResults)
    if (lastChild) {
      result.endId = lastChild.id
    }
    return result
  }

  drawNote(parentMark: Group, note: Note) {
    const { id, text } = note
    const conf = model.conf

    const group = makeMark(
      'group',
      {
        x: 0,
        y: 0,
      },
      { children: [], class: 'activity__note' },
    )
    parentMark.children.push(group)

    const fontConfig = { fontSize: conf.fontSize, fontFamily: conf.fontFamily }
    const textDims = calcTextDims(text, fontConfig)
    const rectAttrs = getBaseNote(conf.themeConfig.themeVariables)
    const noteModel = {
      width: textDims.width + 2 * conf.noteMargin,
      height: textDims.height + 2 * conf.noteMargin,
    }
    const noteRect: Rect = {
      type: 'rect',
      class: 'note__bg',
      attrs: rectAttrs,
    }

    const textMark: Text = {
      type: 'text',
      attrs: { fill: conf.noteTextColor, text, textBaseline: 'middle', ...fontConfig },
    }

    const targetStepModel = this.model.stepModelMap.get(note.target)
    if (targetStepModel) {
      if (targetStepModel.parentId) {
        this.g.setParent(targetStepModel.parentId, id)
      }
    }

    this.g.setNode(id, {
      mark: group,
      width: noteModel.width,
      height: noteModel.height,
      onLayout: () => {
        const targetNodeData = this.g.node(targetStepModel.id) as LayoutNode
        let x
        if (note.placement === 'left') {
          x = targetNodeData.x - targetNodeData.width / 2 - noteModel.width - conf.noteMargin
        } else {
          x = targetNodeData.x + targetNodeData.width / 2 + conf.noteMargin
        }
        const y = targetNodeData.y - targetNodeData.height / 2

        safeAssign(textMark.attrs, {
          x: x + conf.noteMargin,
          y: y + textDims.height / 2 + conf.noteMargin,
          width: noteModel.width,
        })

        safeAssign(rectAttrs, {
          x,
          y,
          width: noteModel.width,
          height: noteModel.height,
        })

        const node = this.g.node(id)
        node.outerLeft = x
        node.outerRight = x + noteModel.width
      },
    })
    group.children.push(noteRect, textMark)
  }
}

function drawAction(parentMark: Group, action: Action, g: LayoutGraph): DrawStepResult {
  const stepModel = model.stepModelMap.get(action.id)
  const group = makeEmptyGroup()
  const { textMark, rectMark, actionInfo } = drawActionMarks({ message: action.message, conf: model.conf })
  const { rectWidth, rectHeight } = actionInfo
  group.children.push(rectMark, textMark)

  g.setNode(action.id, {
    id: action.id,
    mark: group,
    width: rectWidth,
    height: rectHeight,
    onLayout(data) {
      // console.log('[drawAction] onLayout', data)
      positionGroupContents(group, { ...data, x: data.x - data.width / 2, y: data.y - data.height / 2 })
    },
  })

  parentMark.children.push(group)

  return {
    id: action.id,
    startMark: group,
    stepModel,
  }
}

type DrawActionMarksOpts = {
  message: string
  conf: ActivityConf
}

function drawActionMarks({ message, conf }: DrawActionMarksOpts) {
  const fontConfig = getFontConfig(conf)
  const textDims = getTextDimensionsInPresicion(message, fontConfig)
  const actionInfo = getActionRectSize(message)
  const rectMark = makeMark('rect', {
    width: actionInfo.rectWidth,
    height: actionInfo.rectHeight,
    x: 0,
    y: 0,
    fill: conf.actionBackground,
    stroke: conf.actionBorderColor,
  })
  const textMark = makeTextMark(conf, message, textDims, {
    y: actionInfo.rectHeight / 2,
    x: actionInfo.rectWidth / 2,
    ...fontConfig,
    textBaseline: 'middle',
    textAlign: 'center',
  })

  return {
    rectMark,
    textMark,
    actionInfo,
  }
}

type EdgeData = LayoutEdge<{
  label?: string
  simplifyStartEdge?: boolean
  isForkStartStraightLine?: boolean
  isForkEndStraightLine?: boolean
  /** this edge is for layout, should not be drawn */
  isDummyEdge?: boolean
}>

function drawEdges(parent: Group, g: LayoutGraph) {
  const edgeGroup = makeMark('group', {}, { children: [] })
  const bounds = makeBounds()
  const conf = model.conf

  g.edges().forEach(e => {
    const edge: EdgeData = g.edge(e)
    if (!edge.points) return

    updateBoundsByPoints(bounds, edge.points)

    if (edge.isDummyEdge) return

    const [startPoint, ...restPoints] = edge.points
    const lastPoint = restPoints[restPoints.length - 1]
    // if (edge.simplifyStartEdge) {
    //   const secondPoint = restPoints[0]
    //   safeAssign(secondPoint, {
    //     y: startPoint.y,
    //   })
    // }
    if (edge.isForkStartStraightLine) {
      edge.points.slice(0, edge.points.length - 2).forEach(p => {
        safeAssign(p, {
          x: lastPoint.x,
        })
      })
    } else if (edge.isForkEndStraightLine) {
      edge.points.slice(1).forEach(p => {
        safeAssign(p, {
          x: startPoint.x,
        })
      })
    }

    const shouldUseCurvePath = conf.edgeType === 'curved'
    const path = shouldUseCurvePath ? getPointsCurvePath(edge.points) : getPointsLinearPath(edge.points)

    const linePath = makeMark('path', {
      path,
      stroke: conf.edgeColor,
      lineJoin: 'round',
    })
    const pointsForDirection = restPoints.slice(-2)
    const arrowRad = calcDirection.apply(null, pointsForDirection)
    const arrowMark = drawArrowTo(lastPoint, 8, arrowRad, {
      color: conf.edgeColor,
    })

    // Find the half-way point
    const labelPoint = edge.labelPoint || getPointAt(edge.points, 0.4, true)
    if (!labelPoint) return
    const labelX = labelPoint.x
    const labelY = labelPoint.y
    // if (edge.simplifyStartEdge) {
    //   labelY = (startPoint.y + lastPoint.y) / 2
    // }

    let labelMark: Text | null = null
    let labelBgMark: Rect | null = null
    if (edge.label) {
      const fontConfig = getFontConfig(conf)
      const labelDims = calcTextDims(edge.label, fontConfig)
      labelBgMark = makeLabelBg(
        labelDims,
        { x: labelX, y: labelY },
        { fill: conf.labelBackground },
        model.conf.themeConfig.themeVariables,
      )
      labelMark = makeMark(
        'text',
        {
          text: edge.label,
          id: [e.v, e.w].join('-'),
          textAlign: 'center',
          textBaseline: 'middle',
          x: labelX,
          y: labelY,
          fill: conf.labelTextColor,
          ...fontConfig,
        },
        { class: 'activity__edge-label' },
      )
      const labelBounds: Bounds = calcBound([labelBgMark])
      tryExpandBounds(bounds, labelBounds)
    }

    edgeGroup.children.push(...compact([linePath, labelBgMark, labelMark, arrowMark]))
  })
  parent.children.push(edgeGroup)
  return { bounds }
}

function drawSwimlaneActivity(
  ir: ActivityDiagramIR,
  conf: EnhancedConf<ActivityConf>,
  fontConfig: IFont,
  opts?: { containerSize?: { width: number; height?: number } },
): GraphicsIR {
  const headerFont: IFont = { ...fontConfig, fontWeight: 'bold' }
  const metrics: SwimlaneLayoutMetrics = {
    direction: conf.layoutDirection || 'TB',
    measureNode(kind, label) {
      if (kind === 'action' || kind === 'decision') {
        const { rectWidth, rectHeight } = getActionRectSize(label)
        return {
          width: kind === 'decision' ? rectWidth + Math.ceil(conf.fontSize * 0.8) : rectWidth,
          height: rectHeight,
        }
      }
      if (kind === 'merge') {
        return { width: 20, height: 20 }
      }
      if (kind === 'keyword') {
        return { width: 20, height: 20 }
      }
      if (kind === 'fork-start' || kind === 'fork-end') {
        return { width: 100, height: 4 }
      }
      return { width: 40, height: 20 }
    },
    measureHeader(name) {
      const dims = calculateTextDimensions(name, headerFont)
      return { width: dims.width, height: dims.height + 16 }
    },
    measureLabel(text) {
      const dims = calcTextDims(text, fontConfig)
      return { width: dims.width + 6, height: dims.height + 4 }
    },
    headerHeight: Math.max(32, conf.fontSize + 18),
    lanePadX: 24,
    subColGap: 28,
    rowGap: Math.max(28, conf.edgesep),
    channelTrackStep: 12,
    minLaneWidth: conf.swimlaneMinWidth || 160,
    laneWidthMode: conf.swimlaneWidth || 'auto',
    forkBarPad: 24,
    outerChannelOffset: 36,
    topPadding: 0,
    bottomPadding: 24,
  }

  const layout = layoutActivitySwimlanes(ir, metrics)
  const rootMark: Group = makeEmptyGroup()
  const laneGroup = makeMark('group', {}, { children: [], class: 'activity__swimlanes' })
  const phaseGroupLayer = makeMark('group', {}, { children: [], class: 'activity__swimlane-phases' })
  const groupFrameLayer = makeMark('group', {}, { children: [], class: 'activity__swimlane-groups' })
  const edgeGroup = makeMark('group', {}, { children: [], class: 'activity__swimlane-edges' })
  const nodeGroup = makeMark('group', {}, { children: [], class: 'activity__swimlane-nodes' })
  const noteGroup = makeMark('group', {}, { children: [], class: 'activity__swimlane-notes' })

  const bodyBottom = layout.height

  // 1. Draw swimlane backgrounds, headers, and borders
  layout.columns.forEach(col => {
    const colGroup = makeMark('group', {}, { children: [], class: 'activity__swimlane' })
    const bgRect = makeMark(
      'rect',
      {
        x: col.x,
        y: col.y,
        width: col.width,
        height: col.height,
        fill: conf.swimlaneBackground,
        stroke: conf.swimlaneBorderColor,
        lineWidth: 1,
      },
      { class: 'activity__swimlane-bg' },
    )
    const headerRect = makeMark(
      'rect',
      {
        x: col.x,
        y: col.y,
        width: col.headerWidth,
        height: col.headerHeight,
        fill: col.lane.color || conf.swimlaneHeaderBackground,
        stroke: conf.swimlaneBorderColor,
        lineWidth: 1,
      },
      { class: 'activity__swimlane-header' },
    )
    const headerDims = calculateTextDimensions(col.lane.name, headerFont)
    const headerText = makeMark(
      'text',
      {
        text: col.lane.name,
        x: col.x + col.headerWidth / 2,
        y: col.y + col.headerHeight / 2,
        width: headerDims.width,
        height: headerDims.height,
        fill: conf.swimlaneTitleColor,
        ...headerFont,
        textAlign: 'center',
        textBaseline: 'middle',
      },
      { class: 'activity__swimlane-title' },
    )
    colGroup.children.push(bgRect, headerRect, headerText)
    laneGroup.children.push(colGroup)
  })

  // 2. Draw group frames & orthogonal edges
  const bounds = makeBounds()
  bounds.left = 0
  bounds.top = 0
  bounds.right = layout.width
  bounds.bottom = layout.height

  // 1b. Draw 2D phase band dividers and headers
  layout.phases.forEach(pb => {
    const pGroup = makeMark('group', {}, { children: [], class: 'activity__phase' })
    const headerRect = makeMark(
      'rect',
      {
        x: pb.headerX,
        y: pb.headerY,
        width: pb.headerWidth,
        height: pb.headerHeight,
        fill: pb.phase.color || conf.swimlanePhaseHeaderBackground,
        stroke: conf.swimlanePhaseBorderColor,
        lineWidth: 1,
      },
      { class: 'activity__phase-header' },
    )
    const headerDims = calculateTextDimensions(pb.phase.name, headerFont)
    const headerText = makeMark(
      'text',
      {
        text: pb.phase.name,
        x: pb.headerX + pb.headerWidth / 2,
        y: pb.headerY + pb.headerHeight / 2,
        width: headerDims.width,
        height: headerDims.height,
        fill: conf.swimlanePhaseTitleColor,
        ...headerFont,
        textAlign: 'center',
        textBaseline: 'middle',
      },
      { class: 'activity__phase-title' },
    )
    const bandRect = makeMark(
      'rect',
      {
        x: pb.x,
        y: pb.y,
        width: pb.width,
        height: pb.height,
        fill: 'transparent',
        stroke: conf.swimlanePhaseBorderColor,
        lineWidth: 1,
        lineDash: [6, 4],
      },
      { class: 'activity__phase-band' },
    )
    pGroup.children.push(bandRect, headerRect, headerText)
    phaseGroupLayer.children.push(pGroup)
    tryExpandBounds(bounds, calcBound([headerRect, bandRect]))
  })

  layout.groups.forEach(group => {
    const gMark = makeMark('group', {}, { children: [], class: 'activity__group' })
    const rectMark = makeMark(
      'rect',
      {
        x: group.x,
        y: group.y,
        width: group.width,
        height: group.height,
        fill: group.background || conf.groupBackground,
        fillOpacity: group.background ? 0.28 : 0.16,
        stroke: conf.groupBorderColor,
        lineWidth: 1.5,
        lineDash: [4, 3],
        radius: 4,
      },
      { class: 'activity__group-rect' },
    )
    const labelMark = makeMark(
      'text',
      {
        text: group.label,
        x: group.x + 8,
        y: group.y + 6,
        fill: conf.textColor,
        ...fontConfig,
        fontWeight: 'bold',
        textBaseline: 'top',
        textAlign: 'left',
      },
      { class: 'activity__group-label' },
    )
    gMark.children.push(rectMark, labelMark)
    groupFrameLayer.children.push(gMark)
    tryExpandBounds(bounds, calcBound([rectMark]))
  })

  layout.edges.forEach(edge => {
    if (!edge.points.length) return
    updateBoundsByPoints(bounds, edge.points)
    const shouldUseCurvePath = conf.edgeType === 'curved'
    const path = shouldUseCurvePath ? getPointsCurvePath(edge.points) : getPointsLinearPath(edge.points)
    const linePath = makeMark(
      'path',
      {
        path,
        stroke: conf.edgeColor,
        lineJoin: 'round',
      },
      { class: 'activity__edge' },
    )
    const lastPt = edge.points[edge.points.length - 1]
    const prevPt = edge.points[edge.points.length - 2] || lastPt
    const arrowRad = calcDirection(prevPt, lastPt)
    const arrowMark = drawArrowTo(lastPt, 8, arrowRad, { color: conf.edgeColor })
    edgeGroup.children.push(linePath, arrowMark)

    if (edge.label && edge.labelPoint) {
      const labelDims = calcTextDims(edge.label, fontConfig)
      const labelBgMark = makeLabelBg(
        labelDims,
        edge.labelPoint,
        { fill: conf.labelBackground },
        conf.themeConfig.themeVariables,
      )
      const labelMark = makeMark(
        'text',
        {
          text: edge.label,
          id: `${edge.fromId}-${edge.toId}`,
          textAlign: 'center',
          textBaseline: 'middle',
          x: edge.labelPoint.x,
          y: edge.labelPoint.y,
          fill: conf.labelTextColor,
          ...fontConfig,
        },
        { class: 'activity__edge-label' },
      )
      tryExpandBounds(bounds, calcBound([labelBgMark]))
      edgeGroup.children.push(labelBgMark, labelMark)
    }
  })

  // 3. Draw nodes
  const drawSwimlaneNode = (node: SwimlaneNode) => {
    switch (node.kind) {
      case 'action': {
        const group = makeEmptyGroup()
        const { rectMark, textMark } = drawActionMarks({ message: node.label, conf })
        rectMark.attrs.width = node.width
        rectMark.attrs.height = node.height
        textMark.attrs.x = node.width / 2
        textMark.attrs.y = node.height / 2
        group.children.push(rectMark, textMark)
        positionGroupContents(group, {
          x: node.x - node.width / 2,
          y: node.y - node.height / 2,
          width: node.width,
          height: node.height,
        })
        nodeGroup.children.push(group)
        break
      }
      case 'decision': {
        const group = makeEmptyGroup()
        const side = Math.ceil(conf.fontSize * 0.8)
        const w = node.width
        const h = node.height
        const decisionBg = makeMark(
          'path',
          {
            fill: conf.actionBackground,
            stroke: conf.actionBorderColor,
            path: [
              ['m', 0, h / 2],
              ['l', side, h / 2],
              ['l', w - side * 2, 0],
              ['l', side, -h / 2],
              ['l', -side, -h / 2],
              ['l', -w + side * 2, 0],
              ['Z'],
            ],
          },
          { class: 'activity__decision-bg' },
        )
        const textDims = calcTextDims(node.label)
        const textMark = makeTextMark(conf, node.label, textDims, {
          x: w / 2,
          y: h / 2,
          ...fontConfig,
          textBaseline: 'middle',
          textAlign: 'center',
        })
        group.children.push(decisionBg, textMark)
        positionGroupContents(group, {
          x: node.x - w / 2,
          y: node.y - h / 2,
          width: w,
          height: h,
        })
        nodeGroup.children.push(group)
        break
      }
      case 'merge': {
        const s = 10
        const diamondMark = makeMark(
          'path',
          {
            width: s * 2,
            height: s * 2,
            path: [['m', node.x - s, node.y], ['l', s, s], ['l', s, -s], ['l', -s, -s], ['Z']],
            fill: conf.actionBackground,
            stroke: conf.actionBorderColor,
          },
          { class: 'activity__condition-end' },
        )
        nodeGroup.children.push(diamondMark)
        break
      }
      case 'keyword': {
        const r = 10
        const group = makeEmptyGroup()
        group.class = 'activity__keyword'
        const kw = node.keywordLabel || node.label
        if (kw === 'start') {
          group.children.push(makeCircle({ r, fill: conf.keywordBackground }))
        } else if (kw === 'stop' || kw === 'end') {
          group.children.push(
            makeCircle({ r, stroke: conf.keywordBackground }),
            makeCircle({ r: r * 0.6, fill: conf.keywordBackground }),
          )
        } else {
          group.children.push(makeCircle({ r, stroke: conf.keywordBackground, fill: conf.labelBackground }))
        }
        positionGroupContents(group, { x: node.x, y: node.y, width: r * 2, height: r * 2 })
        nodeGroup.children.push(group)
        break
      }
      case 'fork-start':
      case 'fork-end': {
        if (layout.direction === 'LR') {
          const barTop = node.barTop ?? node.y - node.height / 2
          const barHeight = (node.barBottom ?? node.y + node.height / 2) - barTop
          const barMark = makeMark(
            'rect',
            {
              x: node.x - node.width / 2,
              y: barTop,
              width: node.width,
              height: barHeight,
              fill: conf.keywordBackground,
              radius: 2,
            },
            { class: 'activity__fork-bar' },
          )
          nodeGroup.children.push(barMark)
          break
        }
        const barLeft = node.barLeft ?? node.x - node.width / 2
        const barWidth = (node.barRight ?? node.x + node.width / 2) - barLeft
        const barMark = makeMark(
          'rect',
          {
            x: barLeft,
            y: node.y - node.height / 2,
            width: barWidth,
            height: node.height,
            fill: conf.keywordBackground,
            radius: 2,
          },
          { class: 'activity__fork-bar' },
        )
        nodeGroup.children.push(barMark)
        break
      }
    }

    // Draw notes attached to this node
    node.notes.forEach((note, idx) => {
      const noteTextDims = calcTextDims(note.text, { fontSize: conf.fontSize, fontFamily: conf.fontFamily })
      const noteW = noteTextDims.width + 2 * conf.noteMargin
      const noteH = noteTextDims.height + 2 * conf.noteMargin
      const noteX =
        note.placement === 'left'
          ? node.x - node.width / 2 - noteW - conf.noteMargin
          : node.x + node.width / 2 + conf.noteMargin
      const noteY = node.y - node.height / 2 + idx * (noteH + 6)
      const rectAttrs = getBaseNote(conf.themeConfig.themeVariables)
      safeAssign(rectAttrs, { x: noteX, y: noteY, width: noteW, height: noteH })
      const noteRect: Rect = { type: 'rect', class: 'note__bg', attrs: rectAttrs }
      const textMark: Text = {
        type: 'text',
        attrs: {
          fill: conf.noteTextColor,
          text: note.text,
          textBaseline: 'middle',
          x: noteX + conf.noteMargin,
          y: noteY + noteH / 2,
          width: noteW,
          fontSize: conf.fontSize,
          fontFamily: conf.fontFamily,
        },
      }
      const gNote = makeMark('group', { x: 0, y: 0 }, { children: [noteRect, textMark], class: 'activity__note' })
      noteGroup.children.push(gNote)
      tryExpandBounds(bounds, calcBound([noteRect]))
    })
  }

  layout.nodes.forEach(drawSwimlaneNode)

  rootMark.children.push(laneGroup, phaseGroupLayer, groupFrameLayer, edgeGroup, nodeGroup, noteGroup)

  const titleMaker = new DiagramTitleMaker({
    title: ir.title,
    titleFont: fontConfig,
    theme: conf.themeConfig.themeVariables,
    className: 'activity__title',
  })
  const titleResult = titleMaker.appendTitleMark(rootMark)

  const { width, height } = adjustRootMarkBounds({
    rootMark,
    gBounds: floorValues(bounds),
    padX: conf.diagramPadding,
    padY: conf.diagramPadding,
    useMaxWidth: conf.useMaxWidth,
    containerSize: opts?.containerSize,
    ...titleResult,
  })

  return {
    mark: rootMark,
    width,
    height,
  }
}

export default erArtist
