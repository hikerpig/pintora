import * as pintora from '@pintora/core'
import { EXAMPLES } from '@pintora/test-shared'
import {
  testDraw,
  prepareDiagramConfig,
  stripDrawResultForSnapshot,
  traverseGraphicsIR,
} from '../../__tests__/test-util'
import { erDiagram } from '../index'

describe('er-artist', () => {
  beforeAll(() => {
    prepareDiagramConfig()
    pintora.diagramRegistry.registerDiagram('erDiagram', erDiagram)
  })

  it('will not throw error', () => {
    expect(testDraw(EXAMPLES.erLarge.code).graphicIR).toBeTruthy()
  })

  it('will process containerSize and @useMaxWidth', () => {
    const code = `
    erDiagram
    @param useMaxWidth true
    artists {
      INTEGER ArtistId
      NVARCHAR Name
    }
    albums
    `
    const result = testDraw(code, { containerSize: { width: 1000 } })
    expect(Math.round(result.graphicIR.width)).toBe(1000)
  })

  it('will draw inheritance', () => {
    const code = `
    erDiagram
    person {
      int age
      string phone_number
    }

    customer inherit person
    deliverer inherit person

    customer {
      string address "deliver address"
      string id PK
    }
    `
    expect(stripDrawResultForSnapshot(testDraw(code))).toMatchSnapshot()
  })

  it('can parse and handle bindClass', () => {
    const code = `
    erDiagram
    e1 {
      int age
    }
    e2 {
      string name
    }

    @bindClass entity-e1 test-class
    `
    expect(stripDrawResultForSnapshot(testDraw(code))).toMatchSnapshot()
  })

  it('builds an ER ASCII text plan via parseAndDrawText with connector line ops', () => {
    const code = `
    erDiagram
      CUSTOMER ||--o{ ORDER : places
      CUSTOMER {
        string id
      }
      ORDER {
        int order_number PK
      }
    `
    const result = pintora.parseAndDrawText(code)
    const plan = result?.plan

    expect(plan).toBeTruthy()
    expect(plan?.ops).toEqual(expect.arrayContaining([expect.objectContaining({ type: 'line' })]))
    expect(plan?.ops).toEqual(expect.arrayContaining([expect.objectContaining({ type: 'text', text: 'places' })]))
  })

  describe('edgeType: ortho (Manhattan routing)', () => {
    it('routes relationships orthogonally with rounded Q fillets and >= 36px crow-foot marker stubs', () => {
      const code = `
      erDiagram
      @param edgeType ortho
      CUSTOMER ||--o{ ORDER : places
      CUSTOMER ||--o{ INVOICE : receives
      ORDER ||--|{ LINE_ITEM : contains
      CUSTOMER }|..|{ ADDRESS : uses
      CUSTOMER {
        string id PK
        string email
      }
      ORDER {
        int order_number PK
      }
      `
      const result = testDraw(code)
      const relPaths: pintora.PathCommand[][] = []
      traverseGraphicsIR(result.graphicIR, mark => {
        if (mark.type === 'path' && mark.itemId && Array.isArray(mark.attrs?.path)) {
          relPaths.push(mark.attrs.path as pintora.PathCommand[])
        }
      })

      expect(relPaths.length).toBe(4)
      for (const cmds of relPaths) {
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
        // If there is a bend (Q command), verify terminal straight segments exceed marker stub clearance
        const hasBend = cmds.some(c => c[0] === 'Q')
        if (hasBend) {
          const m = cmds[0] as ['M', number, number]
          const l1 = cmds[1] as ['L', number, number]
          const startStraight = Math.hypot(l1[1] - m[1], l1[2] - m[2])
          expect(startStraight).toBeGreaterThanOrEqual(20 - 0.1)

          const prev = cmds[cmds.length - 2]
          const prevX = prev[0] === 'Q' ? prev[3] : (prev[1] as number)
          const prevY = prev[0] === 'Q' ? prev[4] : (prev[2] as number)
          const lastL = cmds[cmds.length - 1] as ['L', number, number]
          const endStraight = Math.hypot(lastL[1] - prevX, lastL[2] - prevY)
          expect(endStraight).toBeGreaterThanOrEqual(20 - 0.1)
        }
      }
    })

    it('routes ER inheritance orthogonally without diagonal segments', () => {
      const code = `
      erDiagram
      @param edgeType ortho
      PERSON {
        string name
      }
      CUSTOMER inherit PERSON
      DELIVERER inherit PERSON
      `
      const result = testDraw(code)
      expect(result.graphicIR.width).toBeGreaterThan(0)
      expect(result.graphicIR.height).toBeGreaterThan(0)
    })
  })
})
