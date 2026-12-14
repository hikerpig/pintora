import * as pintora from '@pintora/core'
import { renderTextDiagramPlan } from '@pintora/core'
import { EXAMPLES, stripStartEmptyLines } from '@pintora/test-shared'
import { testDraw, prepareDiagramConfig, traverseGraphicsIR } from '../../__tests__/test-util'
import { classDiagram, type ClassConf, type ClassIR } from '../index'
import { RowConfig, __testing } from '../artist'
import { defaultConfig } from '../config'

const { EntityLayoutEngine, EntityMarkBuilder } = __testing

describe('class-artist', () => {
  beforeAll(() => {
    prepareDiagramConfig()
    pintora.diagramRegistry.registerDiagram('classDiagram', classDiagram)
  })

  it('can draw multiple relations between same classes', () => {
    // This tests the commit: adjust layout nodes to avoid line overlap when multiple lines between two entities
    const code = stripStartEmptyLines(`
    classDiagram
      class A
      class B
      A --> B : relation 1
      A ..> B : relation 2
      A --> B : relation 3
    `)
    const result = testDraw(code)
    expect(result.graphicIR.mark).toBeTruthy()

    // Count relation lines
    let lineCount = 0
    traverseGraphicsIR(result.graphicIR, mark => {
      if (mark.class === 'class__rel-line') {
        lineCount++
      }
    })
    // Each relation creates 2 edge segments (start->dummy, dummy->end)
    expect(lineCount).toBe(6)
  })

  it('can draw relations with labels on both sides', () => {
    const code = stripStartEmptyLines(`
    classDiagram
      class Customer
      class Order
      Customer "1" --> "many" Order : places
    `)
    const result = testDraw(code)
    expect(result.graphicIR.mark).toBeTruthy()

    // Check for label marks in diagramIR
    const diagramIR = result.diagramIR as ClassIR
    expect(diagramIR.relations.length).toBe(1)
    expect(diagramIR.relations[0].labelLeft).toBe('1')
    expect(diagramIR.relations[0].labelRight).toBe('many')
    expect(diagramIR.relations[0].label).toBe('places')
  })

  it('keeps svg relation labels and endpoint labels after shared graph migration', () => {
    const code = stripStartEmptyLines(`
    classDiagram
      class Customer
      class Order
      Customer "1" --> "many" Order : places
    `)
    const result = testDraw(code)
    const textMarks: string[] = []

    traverseGraphicsIR(result.graphicIR, mark => {
      if (mark.type === 'text' && mark.attrs?.text) {
        textMarks.push(String(mark.attrs.text))
      }
    })

    expect(textMarks).toContain('Customer')
    expect(textMarks).toContain('Order')
    expect(textMarks).toContain('1')
    expect(textMarks).toContain('many')
    expect(textMarks).toContain('places')
  })

  it('can draw various relation types', () => {
    const code = stripStartEmptyLines(`
    classDiagram
      class A
      class B
      class C
      class D
      class E
      A <|-- B : inheritance
      A *-- C : composition
      A o-- D : aggregation
      A --> E : association
    `)
    const result = testDraw(code)
    expect(result.graphicIR.mark).toBeTruthy()

    // Verify all relations are parsed correctly
    const diagramIR = result.diagramIR as ClassIR
    expect(diagramIR.relations.length).toBe(4)
  })

  it('builds a generic text diagram plan via parseAndDrawText for ascii rendering', () => {
    const code = stripStartEmptyLines(`
    classDiagram
      title: Class ASCII
      class Fruit {
        <<interface>>
        +float sweetness
        +float getAge()
      }
      class Apple
      Fruit <|-- Apple : extends
    `)
    const result = pintora.parseAndDrawText(code)
    const plan = result?.plan

    expect(plan).toBeTruthy()
    const text = renderTextDiagramPlan(plan!)
    expect(text).toContain('Class ASCII')
    expect(text).toContain('Fruit')
    expect(text).toContain('Apple')
    expect(text).toContain('extends')
  })

  it('renders ascii through the parser path with class aliases and endpoint labels', () => {
    const code = stripStartEmptyLines(`
    classDiagram
      class "User Service" as UserService
      class Customer
      class Order
      Customer "1" --> "many" Order : places
      UserService ..> Order : loads
    `)
    const result = pintora.parseAndDrawText(code)
    const plan = result?.plan

    expect(plan).toBeTruthy()
    const text = renderTextDiagramPlan(plan!)
    expect(text).toContain('User Service')
    expect(text).not.toContain('UserService')
    expect(text).toContain('Customer')
    expect(text).toContain('Order')
    expect(text).toContain('1')
    expect(text).toContain('many')
    expect(text).toContain('places')
    expect(text).toContain('loads')
    expect(text).toMatch(/[╌┆]/)
  })

  it('keeps section background stroke while avoiding duplicate top separator line', () => {
    const code = stripStartEmptyLines(`
    classDiagram
      class Fruit {
        <<interface>>
        float sweetness
      }
    `)
    const result = testDraw(code)
    expect(result.graphicIR.mark).toBeTruthy()

    const sectionBgMarks: any[] = []
    const separatorLineYs: number[] = []
    traverseGraphicsIR(result.graphicIR, mark => {
      if (mark.class === 'class__section-bg') {
        sectionBgMarks.push(mark)
      }
      if (mark.class === 'class-entity__sep-line') {
        separatorLineYs.push(mark.attrs?.y1)
      }
    })

    expect(sectionBgMarks.length).toBeGreaterThan(0)
    expect(separatorLineYs.length).toBeGreaterThan(0)
    sectionBgMarks.forEach(mark => {
      expect(mark.attrs?.stroke).toBeTruthy()
      expect(separatorLineYs).not.toContain(mark.attrs?.y)
    })
  })

  describe('EntityLayoutEngine', () => {
    type ClassEntityLayoutInput = {
      header: string | string[]
      annotation?: string
      fields: Array<string | RowConfig>
      methods: Array<string | RowConfig>
    }

    const buildClassEntityLayout = (input: ClassEntityLayoutInput, conf: ClassConf = defaultConfig) => {
      const builder = new EntityMarkBuilder({} as any, conf)
      const headerLabel = Array.isArray(input.header) ? input.header[0] : input.header
      builder.addHeader(headerLabel ?? '', input.annotation)
      builder.addMemberSections([input.fields, input.methods])

      const layout = EntityLayoutEngine.build(builder.sections, builder.rowPadding, builder.getFontConfig())

      return {
        size: layout.size,
        contentHeight: layout.contentHeight,
        sections: layout.sections,
        sectionSeparatorYs: layout.sectionSeparatorYs,
        bodySectionBounds: layout.bodySectionBounds,
        labels: layout.labels,
      }
    }

    it('exposes layout data for header-only classes', () => {
      const layout = buildClassEntityLayout({
        header: ['User'],
        fields: [],
        methods: [],
      })
      expect(layout.size.width).toBeGreaterThan(0)
      expect(layout.size.height).toBeGreaterThan(0)
      expect(layout.sectionSeparatorYs).toBeDefined()
      expect(layout.bodySectionBounds).toBeDefined()
    })

    it('exposes underline positions for static members', () => {
      const layout = buildClassEntityLayout({
        header: ['User'],
        fields: [{ label: '+name: string', underline: true }],
        methods: ['+getName(): string'],
      })
      const underlineYs = layout.labels.filter(l => l.underlineY !== undefined).map(l => l.underlineY)
      expect(underlineYs.length).toBeGreaterThan(0)
    })

    it('keeps annotation and class name as separate header labels', () => {
      const layout = buildClassEntityLayout({
        header: ['User'],
        annotation: 'Service',
        fields: [],
        methods: [],
      })
      const headerLabels = layout.labels.filter(l => l.isHeader)
      expect(headerLabels.map(l => l.text)).toEqual(['<<Service>>', 'User'])
      expect(headerLabels[0].bold).toBeFalsy()
      expect(headerLabels[1].bold).toBeTruthy()
    })

    it('exposes measured content height for layout debugging', () => {
      const layout = buildClassEntityLayout({
        header: ['User'],
        fields: ['+name: string', '+age: number'],
        methods: ['+getName(): string'],
      })
      expect(layout.contentHeight).toBeGreaterThan(0)
      expect(layout.size.height).toBeGreaterThan(layout.contentHeight)
    })
  })

  describe('edgeType: ortho & namespace frames', () => {
    it('emits 1 unified orthogonal path per relation with port-anchored multiplicity labels and note avoidance', () => {
      const code = stripStartEmptyLines(`
      classDiagram
        @param edgeType ortho
        class A {
          +string id
        }
        class B {
          +int count
        }
        class C
        A "1" --> "many" B : rel1
        A ..> B : rel2
        B --> C : step
        A --> C : skipRank
        @note right of B : Attached note on B
      `)
      const result = testDraw(code)
      const relLines: pintora.PathCommand[][] = []
      const textMarks: string[] = []

      traverseGraphicsIR(result.graphicIR, mark => {
        if (mark.class === 'class__rel-line' && Array.isArray(mark.attrs?.path)) {
          relLines.push(mark.attrs.path as pintora.PathCommand[])
        }
        if (mark.type === 'text' && mark.attrs?.text) {
          textMarks.push(String(mark.attrs.text))
        }
      })

      // Single semantic <path> per relation (4 relations -> 4 paths, no dummy half-edge split)
      expect(relLines.length).toBe(4)

      for (const cmds of relLines) {
        let cx = 0
        let cy = 0
        for (const cmd of cmds) {
          if (cmd[0] === 'M') {
            cx = cmd[1]
            cy = cmd[2]
          } else if (cmd[0] === 'L') {
            const dx = Math.abs(cmd[1] - cx)
            const dy = Math.abs(cmd[2] - cy)
            expect(dx <= 0.5 || dy <= 0.5).toBe(true)
            cx = cmd[1]
            cy = cmd[2]
          } else if (cmd[0] === 'Q') {
            cx = cmd[3]
            cy = cmd[4]
          }
        }
      }

      expect(textMarks).toEqual(expect.arrayContaining(['1', 'many', 'rel1', 'rel2', 'Attached note on B']))
    })

    it('renders dashed compound namespace group frames and headers in SVG', () => {
      const code = stripStartEmptyLines(`
      classDiagram
        @param edgeType ortho
        class Billing.Invoice {
          +decimal total
        }
        class Billing.LineItem
        class Auth.Account
        Billing.Invoice *-- Billing.LineItem : contains
        Auth.Account --> Billing.Invoice : pays
      `)
      const result = testDraw(code)
      const nsLabels: string[] = []
      const nsRects: any[] = []

      traverseGraphicsIR(result.graphicIR, mark => {
        if (mark.class === 'class__namespace-label') {
          nsLabels.push(String(mark.attrs?.text))
        }
        if (mark.class === 'class__namespace-rect') {
          nsRects.push(mark)
        }
      })

      expect(nsLabels).toEqual(['Billing', 'Auth'])
      expect(nsRects.length).toBe(2)
      nsRects.forEach(r => {
        expect(r.attrs.lineDash).toEqual([4, 4])
        expect(r.attrs.width).toBeGreaterThan(0)
        expect(r.attrs.height).toBeGreaterThan(0)
      })
    })

    it('keeps all relation endpoints anchored onto Fruit box when @note right of Fruit is present (polyline and ortho)', () => {
      for (const mode of ['polyline', 'ortho'] as const) {
        const code =
          mode === 'ortho'
            ? EXAMPLES.class.code.replace('classDiagram', 'classDiagram\n  @param edgeType ortho')
            : EXAMPLES.class.code
        const result = testDraw(code)

        let fruitBox: { left: number; right: number; top: number; bottom: number } | undefined
        const relPaths: pintora.PathCommand[][] = []

        traverseGraphicsIR(result.graphicIR, mark => {
          if (mark.type === 'group' && mark.class === 'class__entity' && mark.itemId === 'class-Fruit') {
            const rect = mark.children[0] as pintora.Rect
            const tx = mark.matrix ? Number(mark.matrix[6]) : 0
            const ty = mark.matrix ? Number(mark.matrix[7]) : 0
            fruitBox = {
              left: tx + rect.attrs.x,
              top: ty + rect.attrs.y,
              right: tx + rect.attrs.x + rect.attrs.width,
              bottom: ty + rect.attrs.y + rect.attrs.height,
            }
          }
          if (mark.class === 'class__rel-line' && Array.isArray(mark.attrs?.path)) {
            relPaths.push(mark.attrs.path as pintora.PathCommand[])
          }
        })

        expect(fruitBox).toBeDefined()
        const fb = fruitBox!

        const pointOnFruitBorder = (x: number, y: number) =>
          x >= fb.left - 1.5 && x <= fb.right + 1.5 && y >= fb.top - 1.5 && y <= fb.bottom + 1.5

        // Apple -> Fruit, Banana -> Fruit (2 incoming endpoints) and Fruit -> Bag (1 outgoing endpoint)
        // must all touch Fruit's actual box rather than floating above the right-hand Note
        let touchesFruitCount = 0
        for (const cmds of relPaths) {
          const first = cmds[0] as ['M', number, number]
          const last = cmds[cmds.length - 1] as ['L', number, number]
          if (pointOnFruitBorder(first[1], first[2])) touchesFruitCount++
          if (pointOnFruitBorder(last[1], last[2])) touchesFruitCount++
        }
        expect(touchesFruitCount).toBe(3)
      }
    })
  })
})
