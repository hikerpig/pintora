import { makeIdCounter } from '@pintora/core'
import { BaseDb } from '../util/base-db'
import { BaseDiagramIR } from '../util/ir'
import { OverrideConfigAction, ParamAction, SetTitleAction } from '../util/config'
import { dedent } from '../util/text'
import { STYLE_ACTION_HANDLERS, type StylePayloads } from '../util/style-engine/parser'

export type Action = {
  id: string
  actionType: string
  message: string
}

export type Condition = {
  id: string
  message: string
  then: {
    label: string
    children: Step[]
  }
  else?: {
    label: string
    children: Step[]
  }
}

export type While = {
  id: string
  message: string
  children: Step[]
  confirmLabel: string | undefined
  denyLabel: string | undefined
}

export type Repeat = {
  id: string
  message: string
  confirmLabel: string | undefined
  firstAction: Action | undefined
  denyLabel: string | undefined
  children: Step[]
}

export type Keyword = {
  id: string
  label: string
}

/** element group */
export type AGroup = {
  id: string
  groupType: string
  name: string
  label?: string
  children: Step[]
  parent?: string
  background: string | null
}

export type Switch = {
  id: string
  message: string | undefined
  children: Step[]
}

export type Case = {
  id: string
  confirmLabel: string | undefined
  children: Step[]
}

export type Fork = {
  id: string
  branches: Step[]
  shouldMerge: boolean
}

export type ForkBranch = {
  id: string
  children: Step[]
}
export type Note = {
  id: string
  text: string
  placement: string
  target?: string
}

export type ArrowLabel = {
  id: string
  text: string
  target?: string
}

export type Swimlane = {
  id: string
  name: string
  color?: string
}

export type Phase = {
  id: string
  name: string
  color?: string
}

type StepValue = Action | Condition | While | Repeat | Keyword | AGroup | Switch | Case | Fork | ForkBranch | ArrowLabel

export type Step<T extends StepValue = StepValue> = {
  type: string
  parentId?: string
  laneId?: string
  phaseId?: string
  value: T
}

export type ActivityDiagramIR = BaseDiagramIR & {
  steps: Step[]
  notes: Note[]
  arrowLabels: ArrowLabel[]
  swimlanes: Swimlane[]
  phases: Phase[]
}

export type ApplyPart =
  | ParamAction
  | OverrideConfigAction
  | {
      type: 'addAction'
      action: Action
    }
  | {
      type: 'condition'
      message: string
      then: {
        label: string
        children: ApplyPart[]
      }
      else?: {
        label: string
        children: ApplyPart[]
      }
    }
  | {
      type: 'while'
      message: string
      confirmLabel: string
      denyLabel: string
      children: ApplyPart[]
    }
  | {
      type: 'repeat'
      message: string
      confirmLabel: string
      denyLabel: string
      firstAction: Action
      children: ApplyPart[]
    }
  | {
      type: 'switch'
      message: string
      children: ApplyPart[]
    }
  | {
      type: 'case'
      confirmLabel: string
      children: ApplyPart[]
    }
  | {
      type: 'keyword'
      label: string
    }
  | {
      type: 'group'
      groupType: string
      name: string
      label?: string
      children: ApplyPart[]
      background: string | null
    }
  | {
      type: 'note'
      text: string
      placement: string
    }
  | {
      type: 'arrowLabel'
      text: string
    }
  | {
      type: 'swimlane'
      name: string
      color?: string
    }
  | {
      type: 'phase'
      name: string
      color?: string
    }
  | {
      type: 'fork'
      branches: ApplyPart[]
      shouldMerge: boolean
    }
  | {
      type: 'forkBranch'
      children: ApplyPart[]
    }
  | SetTitleAction
  | ({ type: 'bindClass' } & StylePayloads['bindClass'])

type DbApplyState = {
  prevStepId?: string | undefined
  parentId?: string | undefined
}

class ActivityDb extends BaseDb {
  protected steps: Step[] = []
  protected notes: Note[] = []
  protected arrowLabels: ArrowLabel[] = []
  protected swimlanes: Swimlane[] = []
  protected swimlaneMap = new Map<string, Swimlane>()
  protected currentLaneId?: string
  protected phases: Phase[] = []
  protected phaseMap = new Map<string, Phase>()
  protected currentPhaseId?: string
  protected idCounter = makeIdCounter()

  protected ensureSwimlane(name: string, color?: string): Swimlane {
    const existing = this.swimlaneMap.get(name)
    if (existing) {
      return existing
    }
    const lane: Swimlane = {
      id: `lane-${this.swimlanes.length}`,
      name,
      ...(color ? { color } : {}),
    }
    this.swimlanes.push(lane)
    this.swimlaneMap.set(name, lane)
    return lane
  }

  protected ensurePhase(name: string, color?: string): Phase {
    const existing = this.phaseMap.get(name)
    if (existing) {
      return existing
    }
    const phase: Phase = {
      id: `phase-${this.phases.length}`,
      name,
      ...(color ? { color } : {}),
    }
    this.phases.push(phase)
    this.phaseMap.set(name, phase)
    return phase
  }

  protected makeId() {
    // we will have to set a prefix to the number, otherwise g._children[k] object will have order issue
    // trye print `some = { '1-label': true, '1': true }` in the console,
    //   and you will find '1' key always preceeds '1-label'.
    return `id-${this.idCounter.next()}`
  }

  apply(part: ApplyPart, ignoreAdd?: boolean, state?: DbApplyState): Step
  apply(part: ApplyPart[], ignoreAdd?: boolean, state?: DbApplyState): Step[]
  apply(part: ApplyPart | ApplyPart[], ignoreAdd = false, state: DbApplyState = {}): Step | Step[] {
    if (Array.isArray(part)) {
      const partResults: any[] = []
      let currentStep: Step
      part.forEach(p => {
        const result = this.apply(p, ignoreAdd, { ...state, prevStepId: currentStep?.value?.id })
        if (result) {
          partResults.push(result)
          currentStep = result
        }
      })
      return partResults
    }
    if (!part) return
    // console.log('[activity] apply', part)
    let step: Step
    const entryLaneId = this.currentLaneId
    const entryPhaseId = this.currentPhaseId
    switch (part.type) {
      case 'swimlane': {
        const lane = this.ensureSwimlane(part.name, part.color)
        this.currentLaneId = lane.id
        return undefined as any
      }
      case 'phase': {
        const phase = this.ensurePhase(part.name, part.color)
        this.currentPhaseId = phase.id
        return undefined as any
      }
      case 'addAction':
        {
          const action = { ...part.action, id: this.makeId() }
          step = { type: 'action', value: action }
        }
        break
      case 'condition':
        {
          const id = this.makeId()
          const savedLaneId = this.currentLaneId
          const savedPhaseId = this.currentPhaseId
          this.currentLaneId = savedLaneId
          this.currentPhaseId = savedPhaseId
          const thenResult = this.apply(part.then.children, true, { ...state, parentId: id })
          const condition: Condition = {
            id,
            message: part.message,
            then: {
              label: part.then.label,
              children: thenResult,
            },
          }
          if (part.else) {
            this.currentLaneId = savedLaneId
            this.currentPhaseId = savedPhaseId
            const elseResult = this.apply(part.else.children, true, { ...state, parentId: id })
            condition.else = {
              label: part.else.label,
              children: elseResult,
            }
          }
          this.currentLaneId = savedLaneId
          this.currentPhaseId = savedPhaseId
          step = { type: 'condition', value: condition }
        }
        break
      case 'while': {
        const id = this.makeId()
        const savedLaneId = this.currentLaneId
        const savedPhaseId = this.currentPhaseId
        const loopResult = this.apply(part.children, true, { ...state, parentId: id })
        this.currentLaneId = savedLaneId
        this.currentPhaseId = savedPhaseId
        const whileSentence: While = {
          id,
          message: part.message,
          children: loopResult,
          confirmLabel: part.confirmLabel,
          denyLabel: part.denyLabel,
        }
        step = { type: 'while', value: whileSentence }
        break
      }
      case 'repeat': {
        const id = this.makeId()
        const savedLaneId = this.currentLaneId
        const savedPhaseId = this.currentPhaseId
        const loopResult = this.apply(part.children, true, { ...state, parentId: id })
        this.currentLaneId = savedLaneId
        this.currentPhaseId = savedPhaseId
        const sentence: Repeat = {
          id,
          message: part.message,
          children: loopResult,
          confirmLabel: part.confirmLabel,
          denyLabel: part.denyLabel,
          firstAction: part.firstAction,
        }
        step = { type: 'repeat', value: sentence }
        break
      }
      case 'switch': {
        const id = this.makeId()
        const savedLaneId = this.currentLaneId
        const savedPhaseId = this.currentPhaseId
        const cases = this.apply(part.children, true, { ...state, parentId: id })
        this.currentLaneId = savedLaneId
        this.currentPhaseId = savedPhaseId
        const switchSentence: Switch = {
          id,
          message: part.message,
          children: cases as any,
        }
        step = { type: 'switch', value: switchSentence }
        break
      }
      case 'case': {
        const id = this.makeId()
        const savedLaneId = this.currentLaneId
        const savedPhaseId = this.currentPhaseId
        const children = this.apply(part.children, true, { ...state, parentId: id })
        this.currentLaneId = savedLaneId
        this.currentPhaseId = savedPhaseId
        const caseClause: Case = {
          id,
          confirmLabel: part.confirmLabel,
          children,
        }
        step = { type: 'case', value: caseClause }
        break
      }
      case 'fork': {
        const id = this.makeId()
        const savedLaneId = this.currentLaneId
        const savedPhaseId = this.currentPhaseId
        const branches = this.apply(part.branches, true, { ...state, parentId: id })
        this.currentLaneId = savedLaneId
        this.currentPhaseId = savedPhaseId
        const forkSentence: Fork = {
          id,
          shouldMerge: part.shouldMerge,
          branches,
        }
        step = { type: 'fork', value: forkSentence }
        break
      }
      case 'forkBranch': {
        const id = this.makeId()
        const savedLaneId = this.currentLaneId
        const savedPhaseId = this.currentPhaseId
        const children = this.apply(part.children, true, { ...state, parentId: id })
        this.currentLaneId = savedLaneId
        this.currentPhaseId = savedPhaseId
        const forkBranch: ForkBranch = {
          id,
          children,
        }
        step = { type: 'forkBranch', value: forkBranch }
        break
      }
      case 'keyword': {
        step = { type: 'keyword', value: { id: this.makeId(), label: part.label } }
        break
      }
      case 'group': {
        const id = this.makeId()
        const savedLaneId = this.currentLaneId
        const savedPhaseId = this.currentPhaseId
        const childrenResult = this.apply(part.children, true, { ...state, parentId: id })
        this.currentLaneId = savedLaneId
        this.currentPhaseId = savedPhaseId
        step = { type: 'group', value: { id, ...part, children: childrenResult } }
        break
      }
      case 'note': {
        const value: Note = { id: this.makeId(), ...part, text: dedent(part.text) }
        const prevStepId = state.prevStepId
        if (prevStepId) {
          value.target = prevStepId
        }
        this.notes.push(value)
        break
      }
      case 'arrowLabel': {
        const value: ArrowLabel = { id: this.makeId(), ...part }
        const prevStepId = state.prevStepId
        if (prevStepId) {
          value.target = prevStepId
        }
        this.arrowLabels.push(value)
        break
      }
      case 'setTitle': {
        this.title = part.text
        break
      }
      case 'addParam': {
        this.configParams.push(part)
        break
      }
      case 'overrideConfig': {
        this.addOverrideConfig(part)
        break
      }
      case 'bindClass': {
        STYLE_ACTION_HANDLERS.bindClass.call(this, part)
        break
      }
      default: {
      }
    }
    if (step && !ignoreAdd) {
      this.steps.push(step)
    }
    if (step) {
      step.parentId = state.parentId
      if (entryLaneId) {
        step.laneId = entryLaneId
      }
      if (entryPhaseId) {
        step.phaseId = entryPhaseId
      }
    }
    return step as any
  }

  getDiagramIR(): ActivityDiagramIR {
    return {
      steps: this.steps,
      notes: this.notes,
      arrowLabels: this.arrowLabels,
      swimlanes: this.swimlanes,
      phases: this.phases,
      ...this.getBaseDiagramIR(),
    }
  }

  clear() {
    super.clear()
    this.idCounter.reset()
    this.steps = []
    this.notes = []
    this.arrowLabels = []
    this.swimlanes = []
    this.swimlaneMap.clear()
    this.currentLaneId = undefined
    this.phases = []
    this.phaseMap.clear()
    this.currentPhaseId = undefined
  }
}

export const db = new ActivityDb()
