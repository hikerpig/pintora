import { renderTextDiagramPlan } from '@pintora/renderer/renderers/ascii/text-plan-renderer'
import { stripStartEmptyLines } from '@pintora/test-shared'
import { toClassTextDiagramPlan } from '../ascii'
import { defaultConfig } from '../config'
import db, { Relation, type ClassIR, type ClassRelation, type Note, type TClass, type TClassMember } from '../db'
import { parse } from '../parser'
import {
  endpointLabelPoint,
  relationArrowHeads,
  relationEndpointMarker,
  relationEndpoints,
  relationStroke,
} from '../ascii/relation-layout'

function member(raw: string, isMethod = false): TClassMember {
  return {
    raw,
    access: 'public' as any,
    isMethod,
  }
}

function classObj(
  fullName: string,
  options: {
    label?: string
    annotation?: string
    members?: TClassMember[]
  } = {},
): TClass {
  const name = fullName.includes('.') ? fullName.split('.').pop()! : fullName
  return {
    name,
    fullName,
    label: options.label || name,
    namespace: fullName.includes('.') ? fullName.split('.').slice(0, -1).join('.') : '',
    annotation: options.annotation,
    members: options.members || [],
    itemId: `class-${fullName}`,
  }
}

function classIr(input: { title?: string; classes: TClass[]; relations?: ClassRelation[]; notes?: Note[] }): ClassIR {
  return {
    title: input.title || '',
    configParams: [],
    overrideConfig: {},
    classes: Object.fromEntries(input.classes.map(c => [c.fullName, c])),
    relations: input.relations || [],
    notes: input.notes || [],
  }
}

function textOf(ir: ClassIR) {
  return renderTextDiagramPlan(toClassTextDiagramPlan(ir, { conf: defaultConfig }))
}

describe('class ascii relation helpers', () => {
  it('maps non-reversed endpoints from left to right', () => {
    const relation: ClassRelation = {
      left: 'Customer',
      right: 'Order',
      relation: Relation.ASSOCIATION,
      labelLeft: '1',
      labelRight: 'many',
    }

    expect(relationEndpoints(relation)).toEqual({
      sourceId: 'Customer',
      targetId: 'Order',
      startLabel: '1',
      endLabel: 'many',
    })
  })

  it('maps reversed endpoints from right to left', () => {
    const relation: ClassRelation = {
      left: 'Animal',
      right: 'Dog',
      relation: Relation.INHERITANCE,
      labelLeft: 'base',
      labelRight: 'child',
      reversed: true,
    }

    expect(relationEndpoints(relation)).toEqual({
      sourceId: 'Dog',
      targetId: 'Animal',
      startLabel: 'child',
      endLabel: 'base',
    })
  })

  it('maps relation semantics to ASCII stroke, heads, and markers', () => {
    expect(relationStroke({ dashed: true })).toBe('dashed')
    expect(relationStroke({ dashed: false })).toBe('solid')
    expect(relationArrowHeads({ relation: Relation.INHERITANCE })).toEqual({ endHead: 'open' })
    expect(relationArrowHeads({ relation: Relation.ASSOCIATION })).toEqual({ endHead: 'filled' })
    expect(relationArrowHeads({ relation: Relation.LINK })).toEqual({})
    expect(relationEndpointMarker({ relation: Relation.COMPOSITION })).toBe('◆')
    expect(relationEndpointMarker({ relation: Relation.AGGREGATION })).toBe('◇')
  })

  it('keeps endpoint labels separated from vertical connector cells', () => {
    expect(endpointLabelPoint({ x: 10, y: 5 }, '1', 'upper')).toEqual({ x: 12, y: 5 })
    expect(endpointLabelPoint({ x: 10, y: 5 }, 'many', 'lower')).toEqual({ x: 12, y: 5 })
  })
})

describe('toClassTextDiagramPlan', () => {
  afterEach(() => {
    db.clear()
  })

  it('renders a header-only class box', () => {
    const text = textOf(
      classIr({
        classes: [classObj('User')],
      }),
    )

    expect(text).toContain('User')
    expect(text).toContain('┌')
    expect(text).toContain('┐')
    expect(text).toContain('└')
    expect(text).toContain('┘')
    expect(text).not.toMatch(/├─+┤/)
  })

  it('renders annotation, field rows, method rows, and separators', () => {
    const text = textOf(
      classIr({
        classes: [
          classObj('Fruit', {
            annotation: 'interface',
            members: [member('+float sweetness'), member('-float age'), member('+float getAge()', true)],
          }),
        ],
      }),
    )

    expect(text).toContain('<<interface>>')
    expect(text).toContain('Fruit')
    expect(text).toContain('+float sweetness')
    expect(text).toContain('-float age')
    expect(text).toContain('+float getAge()')
    expect((text.match(/├/g) || []).length).toBeGreaterThanOrEqual(2)
  })

  it('renders CJK class and member labels without cropping text', () => {
    const text = textOf(
      classIr({
        classes: [
          classObj('用户', {
            members: [member('+姓名'), member('+获取姓名()', true)],
          }),
        ],
      }),
    )

    expect(text).toContain('用户')
    expect(text).toContain('+姓名')
    expect(text).toContain('+获取姓名()')
    expect(text.split('\n').some(line => line.includes('│ +获取姓名()'))).toBe(true)
  })

  it('renders method-only classes without an artificial blank field row', () => {
    const text = textOf(
      classIr({
        classes: [classObj('Repo', { members: [member('+findById(id)', true)] })],
      }),
    )
    const lines = text.split('\n')
    const separatorLines = lines
      .map((line, index) => ({ line, index }))
      .filter(item => item.line.includes('├') && item.line.includes('┤'))

    expect(text).toContain('Repo')
    expect(text).toContain('+findById(id)')
    expect(text).toMatch(/├─+┤/)
    expect(separatorLines).toHaveLength(1)
  })

  it('renders the declared class label instead of the internal class name', () => {
    const text = textOf(
      classIr({
        classes: [classObj('UserService', { label: 'User Service' })],
      }),
    )

    expect(text).toContain('User Service')
    expect(text).not.toContain('UserService')
  })

  it('renders inheritance with an open arrow head at the semantic target', () => {
    const text = textOf(
      classIr({
        classes: [classObj('Animal'), classObj('Dog')],
        relations: [{ left: 'Animal', right: 'Dog', relation: Relation.INHERITANCE, reversed: true }],
      }),
    )

    expect(text).toContain('Animal')
    expect(text).toContain('Dog')
    expect(text).toMatch(/[△▽◁▷]/)
  })

  it('places inheritance open head closer to the semantic target for reversed syntax', () => {
    const plan = toClassTextDiagramPlan(
      classIr({
        classes: [classObj('Animal'), classObj('Dog')],
        relations: [{ left: 'Animal', right: 'Dog', relation: Relation.INHERITANCE, reversed: true }],
      }),
      { conf: { ...defaultConfig, layoutDirection: 'LR' } },
    )
    const animalText = plan.ops.find(op => op.type === 'text' && op.text === 'Animal')
    const dogText = plan.ops.find(op => op.type === 'text' && op.text === 'Dog')
    const openHeadLine = plan.ops.find(op => op.type === 'line' && op.endHead === 'open')

    expect(animalText).toBeTruthy()
    expect(dogText).toBeTruthy()
    expect(openHeadLine).toBeTruthy()

    const distanceToAnimal = Math.abs(openHeadLine!.to.x - animalText!.x) + Math.abs(openHeadLine!.to.y - animalText!.y)
    const distanceToDog = Math.abs(openHeadLine!.to.x - dogText!.x) + Math.abs(openHeadLine!.to.y - dogText!.y)
    expect(distanceToAnimal).toBeLessThan(distanceToDog)
  })

  it('places inheritance open head closer to the semantic target for forward syntax', () => {
    const plan = toClassTextDiagramPlan(
      classIr({
        classes: [classObj('Animal'), classObj('Dog')],
        relations: [{ left: 'Dog', right: 'Animal', relation: Relation.INHERITANCE }],
      }),
      { conf: { ...defaultConfig, layoutDirection: 'LR' } },
    )
    const animalText = plan.ops.find(op => op.type === 'text' && op.text === 'Animal')
    const dogText = plan.ops.find(op => op.type === 'text' && op.text === 'Dog')
    const openHeadLine = plan.ops.find(op => op.type === 'line' && op.endHead === 'open')

    expect(animalText).toBeTruthy()
    expect(dogText).toBeTruthy()
    expect(openHeadLine).toBeTruthy()

    const distanceToAnimal = Math.abs(openHeadLine!.to.x - animalText!.x) + Math.abs(openHeadLine!.to.y - animalText!.y)
    const distanceToDog = Math.abs(openHeadLine!.to.x - dogText!.x) + Math.abs(openHeadLine!.to.y - dogText!.y)
    expect(distanceToAnimal).toBeLessThan(distanceToDog)
  })

  it('collapses redundant intermediate route rows for vertical inheritance edges', () => {
    const plan = toClassTextDiagramPlan(
      classIr({
        classes: [
          classObj('Fruit', {
            annotation: 'interface',
            members: [member('float sweetness'), member('-float age'), member('float getAge()', true)],
          }),
          classObj('Apple', {
            members: [member('float softness'), member('Apple fromString(str)', true)],
          }),
        ],
        relations: [{ left: 'Fruit', right: 'Apple', relation: Relation.INHERITANCE, reversed: true }],
      }),
      { conf: defaultConfig },
    )

    const openHeadLine = plan.ops.find(op => op.type === 'line' && op.endHead === 'open')
    expect(openHeadLine).toBeTruthy()

    const relationLines = plan.ops.filter(
      op =>
        op.type === 'line' &&
        op.from.x >= 0 &&
        op.to.x >= 0 &&
        (op.from.x === openHeadLine!.from.x || op.to.x === openHeadLine!.to.x || op.endHead),
    )

    expect(relationLines.length).toBeLessThanOrEqual(2)
  })

  it('keeps the final inheritance segment pointing into the target box side', () => {
    const plan = toClassTextDiagramPlan(
      classIr({
        classes: [classObj('Fruit'), classObj('Apple'), classObj('Banana'), classObj('Bag')],
        relations: [
          { left: 'Fruit', right: 'Apple', relation: Relation.INHERITANCE, reversed: true },
          { left: 'Fruit', right: 'Banana', relation: Relation.INHERITANCE, reversed: true },
          {
            left: 'Fruit',
            right: 'Bag',
            relation: Relation.COMPOSITION,
            reversed: true,
            labelLeft: 'many',
            labelRight: '1',
            label: 'packed into',
          },
        ],
      }),
      { conf: defaultConfig },
    )

    const fruitText = plan.ops.find(op => op.type === 'text' && op.text === 'Fruit')
    const fruitBox = plan.ops.find(
      op =>
        op.type === 'rect' &&
        fruitText &&
        fruitText.x >= op.x &&
        fruitText.x < op.x + op.width &&
        fruitText.y >= op.y &&
        fruitText.y < op.y + op.height,
    )
    const openHeadLines = plan.ops.filter(op => op.type === 'line' && op.endHead === 'open')

    expect(fruitBox).toBeTruthy()
    expect(openHeadLines.length).toBeGreaterThanOrEqual(2)
    openHeadLines.forEach(line => {
      expect(line.to.y).toBe(fruitBox!.y - 1)
      expect(line.from.x).toBe(line.to.x)
      expect(line.from.y).toBeLessThan(line.to.y)
    })
  })

  it('renders composition and aggregation diamond markers', () => {
    const text = textOf(
      classIr({
        classes: [classObj('Car'), classObj('Wheel'), classObj('Team'), classObj('Player')],
        relations: [
          { left: 'Car', right: 'Wheel', relation: Relation.COMPOSITION, reversed: true },
          { left: 'Team', right: 'Player', relation: Relation.AGGREGATION, reversed: true },
        ],
      }),
    )

    expect(text).toContain('◆')
    expect(text).toContain('◇')
  })

  it('renders association, link, dashed stroke, and center labels', () => {
    const text = textOf(
      classIr({
        classes: [classObj('A'), classObj('B'), classObj('C'), classObj('D'), classObj('E'), classObj('F')],
        relations: [
          { left: 'A', right: 'B', relation: Relation.ASSOCIATION, label: 'uses' },
          { left: 'C', right: 'D', relation: Relation.LINK },
          { left: 'E', right: 'F', relation: Relation.ASSOCIATION, dashed: true, label: 'async' },
        ],
      }),
    )

    expect(text).toContain('uses')
    expect(text).toContain('async')
    expect(text).toMatch(/[▲▼◀▶]/)
    expect(text).toMatch(/[╌┆]/)
  })

  it('renders notes declared next to classes', () => {
    const example = stripStartEmptyLines(`
      classDiagram
        Fruit "many" --* "1" Bag: packed into
        @note right of Fruit: The base class
    `)
    parse(example)
    const text = textOf(db.getDiagramIR())

    expect(text).toContain('Fruit')
    expect(text).toContain('Bag')
    expect(text).toContain('packed into')
    expect(text).toContain('The base class')
  })

  it('top-aligns right-side notes with their target class like svg', () => {
    const example = stripStartEmptyLines(`
      classDiagram

        class Fruit {
          <<interface>>
          float sweetness
          -float age
          float getAge()
        }

        Fruit "many" --* "1" Bag: packed into
        @note right of Fruit: The base class
    `)
    parse(example)
    const plan = toClassTextDiagramPlan(db.getDiagramIR(), { conf: defaultConfig })
    const fruitText = plan.ops.find(op => op.type === 'text' && op.text === 'Fruit')
    const noteText = plan.ops.find(op => op.type === 'text' && op.text === 'The base class')
    const fruitBox = plan.ops.find(
      op =>
        op.type === 'rect' &&
        fruitText &&
        fruitText.x >= op.x &&
        fruitText.x < op.x + op.width &&
        fruitText.y >= op.y &&
        fruitText.y < op.y + op.height,
    )
    const noteBox = plan.ops.find(
      op =>
        op.type === 'rect' &&
        noteText &&
        noteText.x >= op.x &&
        noteText.x < op.x + op.width &&
        noteText.y >= op.y &&
        noteText.y < op.y + op.height,
    )

    expect(fruitBox).toBeTruthy()
    expect(noteBox).toBeTruthy()
    expect(noteBox!.x).toBeGreaterThan(fruitBox!.x)
    expect(noteBox!.y).toBe(fruitBox!.y)
  })

  it('keeps class ascii routes stable after shared graph builder migration', () => {
    const text = textOf(
      classIr({
        classes: [classObj('UserService'), classObj('Order'), classObj('客户')],
        relations: [
          { left: 'UserService', right: 'Order', relation: Relation.ASSOCIATION, dashed: true, label: 'loads' },
          { left: '客户', right: 'UserService', relation: Relation.INHERITANCE, reversed: true, label: 'extends' },
        ],
      }),
    )

    expect(text).toContain('UserService')
    expect(text).toContain('Order')
    expect(text).toContain('客户')
    expect(text).toContain('loads')
    expect(text).toContain('extends')
    expect(text).toMatch(/[┌┐└┘]/)
    expect(text).toMatch(/[╌┆]/)
    expect(text).toMatch(/[△▽◁▷]/)
    expect(text).not.toMatch(/(?:┆╌{2,}|╌{2,}┆)/)
  })

  it('renders endpoint labels without cropping', () => {
    const text = textOf(
      classIr({
        classes: [classObj('Customer'), classObj('Order')],
        relations: [
          {
            left: 'Customer',
            right: 'Order',
            relation: Relation.ASSOCIATION,
            labelLeft: '1',
            labelRight: 'many',
            label: 'places',
          },
        ],
      }),
    )

    expect(text).toContain('Customer')
    expect(text).toContain('Order')
    expect(text).toContain('1')
    expect(text).toContain('many')
    expect(text).toContain('places')
  })

  it('keeps multiple edges between the same classes distinguishable', () => {
    const text = textOf(
      classIr({
        classes: [classObj('A'), classObj('B')],
        relations: [
          { left: 'A', right: 'B', relation: Relation.ASSOCIATION, label: 'one' },
          { left: 'A', right: 'B', relation: Relation.ASSOCIATION, dashed: true, label: 'two' },
          { left: 'A', right: 'B', relation: Relation.ASSOCIATION, label: 'three' },
        ],
      }),
    )

    expect(text).toContain('one')
    expect(text).toContain('two')
    expect(text).toContain('three')
  })

  it('honors left-to-right layout direction', () => {
    const plan = toClassTextDiagramPlan(
      classIr({
        classes: [classObj('A'), classObj('B')],
        relations: [{ left: 'A', right: 'B', relation: Relation.ASSOCIATION }],
      }),
      { conf: { ...defaultConfig, layoutDirection: 'LR' } },
    )

    const aText = plan.ops.find(op => op.type === 'text' && op.text === 'A')
    const bText = plan.ops.find(op => op.type === 'text' && op.text === 'B')

    expect(aText).toBeTruthy()
    expect(bText).toBeTruthy()
    expect(aText!.x).toBeLessThan(bText!.x)
    expect(Math.abs(aText!.y - bText!.y)).toBeLessThanOrEqual(2)
  })

  it('honors right-to-left layout direction', () => {
    const plan = toClassTextDiagramPlan(
      classIr({
        classes: [classObj('A'), classObj('B')],
        relations: [{ left: 'A', right: 'B', relation: Relation.ASSOCIATION }],
      }),
      { conf: { ...defaultConfig, layoutDirection: 'RL' } },
    )

    const aText = plan.ops.find(op => op.type === 'text' && op.text === 'A')
    const bText = plan.ops.find(op => op.type === 'text' && op.text === 'B')

    expect(aText).toBeTruthy()
    expect(bText).toBeTruthy()
    expect(aText!.x).toBeGreaterThan(bText!.x)
    expect(Math.abs(aText!.y - bText!.y)).toBeLessThanOrEqual(2)
  })

  it('honors bottom-to-top layout direction', () => {
    const plan = toClassTextDiagramPlan(
      classIr({
        classes: [classObj('A'), classObj('B')],
        relations: [{ left: 'A', right: 'B', relation: Relation.ASSOCIATION }],
      }),
      { conf: { ...defaultConfig, layoutDirection: 'BT' } },
    )

    const aText = plan.ops.find(op => op.type === 'text' && op.text === 'A')
    const bText = plan.ops.find(op => op.type === 'text' && op.text === 'B')

    expect(aText).toBeTruthy()
    expect(bText).toBeTruthy()
    expect(aText!.y).toBeGreaterThan(bText!.y)
    expect(Math.abs(aText!.x - bText!.x)).toBeLessThanOrEqual(2)
  })

  it('renders a title above the class graph', () => {
    const text = textOf(
      classIr({
        title: 'Class Demo',
        classes: [classObj('User')],
      }),
    )

    expect(text.split('\n')[0]).toContain('Class Demo')
    expect(text).toContain('User')
  })
})
