import { diagramRegistry, parseAndDrawText, renderTextDiagramPlan } from '@pintora/core'
import { EXAMPLES } from '@pintora/test-shared'
import {
  testDraw,
  prepareDiagramConfig,
  stripDrawResultForSnapshot,
  traverseGraphicsIR,
} from '../../__tests__/test-util'
import { componentDiagram } from '../index'

function stripSvgResultForSnapshot(result) {
  return stripDrawResultForSnapshot(result)
}

describe('component-artist', () => {
  beforeAll(() => {
    prepareDiagramConfig()
    diagramRegistry.registerDiagram('componentDiagram', componentDiagram)
  })

  it('match example snapshot', () => {
    expect(stripSvgResultForSnapshot(testDraw(EXAMPLES.component.code))).toMatchSnapshot()
  })

  it('can parse and handle bindClass', () => {
    const code = `
    componentDiagram
    component comp1
    
    @bindClass node-comp1 test-class
    `
    expect(stripSvgResultForSnapshot(testDraw(code))).toMatchSnapshot()
  })

  it('should not freeze when connecting child component to parent package', () => {
    // issue #387
    const code = `
      componentDiagram
      package "Foo" {
        [Bar]
      }
      [Bar] --> [Foo]
    `
    const result = testDraw(code)
    expect(result).toBeTruthy()
    // Verify that the skipped edge is actually drawn with a non-empty path
    const lineMarks = result.graphicIR.mark.children
      .filter(child => child.type === 'group')
      .flatMap(group => group.children || [])
      .filter(child => child.class === 'component__rel-line')
    expect(lineMarks.length).toBeGreaterThan(0)
    expect(lineMarks[0].attrs.path).toBeTruthy()
    expect(lineMarks[0].attrs.path.length).toBeGreaterThan(0)
  })

  it('should not freeze when connecting parent package to child component', () => {
    const code = `
      componentDiagram
      package "Foo" {
        [Bar]
      }
      [Foo] --> [Bar]
    `
    const result = testDraw(code)
    expect(result).toBeTruthy()
    // Verify that the skipped edge is actually drawn with a non-empty path
    const lineMarks = result.graphicIR.mark.children
      .filter(child => child.type === 'group')
      .flatMap(group => group.children || [])
      .filter(child => child.class === 'component__rel-line')
    expect(lineMarks.length).toBeGreaterThan(0)
    expect(lineMarks[0].attrs.path).toBeTruthy()
    expect(lineMarks[0].attrs.path.length).toBeGreaterThan(0)
  })

  it('should not crash on a non-empty group self-edge in polyline, curved, and ortho modes', () => {
    for (const edgeType of ['polyline', 'curved', 'ortho']) {
      const code = `
        componentDiagram
        @param edgeType ${edgeType}
        package "Foo" {
          [Bar]
        }
        [Foo] --> [Foo]
      `
      const result = testDraw(code)
      expect(result).toBeTruthy()
      const lineMarks = result.graphicIR.mark.children
        .filter(child => child.type === 'group')
        .flatMap(group => group.children || [])
        .filter(child => child.class === 'component__rel-line')
      expect(lineMarks.length).toBe(1)
      expect(lineMarks[0].attrs.path.length).toBeGreaterThan(0)
    }
  })

  it('should not crash when a component shares the same name as an enclosing package (self-parenting or parent cycle)', () => {
    const selfParentCode = `
      componentDiagram
      package "Foo" {
        [Foo]
      }
      [Foo] --> [Foo]
    `
    expect(testDraw(selfParentCode)).toBeTruthy()

    const twoStepCycleCode = `
      componentDiagram
      package "A" {
        package "B" {
          [A]
        }
      }
    `
    expect(testDraw(twoStepCycleCode)).toBeTruthy()
  })

  it('does not leak stale state across consecutive runs or after a parse error', () => {
    const invalidCode = 'componentDiagram package "Foo" { [Bar] } [Bar] --> [Foo]'
    expect(() => testDraw(invalidCode)).toThrow()

    const childToParentCode = `
      componentDiagram
      package "Foo" {
        [Bar]
      }
      [Bar] --> [Foo]
    `
    const firstValid = testDraw(childToParentCode)
    expect(Object.keys(firstValid.diagramIR.components)).toEqual(['Bar'])
    expect(Object.keys(firstValid.diagramIR.groups)).toEqual(['Foo'])

    const nextCode = `
      componentDiagram
      [Alpha] --> [Beta]
    `
    const secondValid = testDraw(nextCode)
    expect(Object.keys(secondValid.diagramIR.components)).toEqual(['Alpha', 'Beta'])
    expect(Object.keys(secondValid.diagramIR.groups)).toEqual([])
    expect(secondValid.diagramIR.relationships).toHaveLength(1)
  })

  describe('empty groups', () => {
    function findNonFiniteNumbers(value, path = 'graphicIR', found = []) {
      if (typeof value === 'number') {
        if (!Number.isFinite(value)) found.push(path)
      } else if (Array.isArray(value)) {
        value.forEach((item, i) => findNonFiniteNumbers(item, `${path}[${i}]`, found))
      } else if (value && typeof value === 'object') {
        Object.entries(value).forEach(([key, item]) => findNonFiniteNumbers(item, `${path}.${key}`, found))
      }
      return found
    }

    function findMarks(mark, test, found = []) {
      if (test(mark)) found.push(mark)
      ;(mark.children || []).forEach(child => findMarks(child, test, found))
      return found
    }

    const groupTypes = ['package', 'node', 'folder', 'frame', 'cloud', 'database', 'rectangle', 'component']
    groupTypes.forEach(groupType => {
      it(`draws an empty ${groupType} with finite geometry`, () => {
        const code = `
      componentDiagram
      ${groupType} "Empty" {
      }
      [A] --> [B]
    `
        const result = testDraw(code)
        expect(findNonFiniteNumbers(result.graphicIR)).toEqual([])
      })
    })

    it('draws an empty group inside another group with finite geometry', () => {
      const code = `
      componentDiagram
      package "Outer" {
        package "Inner" {
        }
      }
    `
      const result = testDraw(code)
      expect(findNonFiniteNumbers(result.graphicIR)).toEqual([])
    })

    it('keeps the label and the type of an empty group inside its box', () => {
      const code = `
      componentDiagram
      rectangle "Empty" {
      }
    `
      const result = testDraw(code)
      const [rect] = findMarks(result.graphicIR.mark, m => m.class === 'component__group-rect')
      const [label] = findMarks(result.graphicIR.mark, m => m.class === 'component__group-label')
      const [type] = findMarks(result.graphicIR.mark, m => m.class === 'component__type')
      expect(rect.attrs.width).toBeGreaterThan(0)
      expect(rect.attrs.height).toBeGreaterThan(0)
      for (const text of [label, type]) {
        expect(text.attrs.y).toBeGreaterThan(rect.attrs.y)
        expect(text.attrs.y).toBeLessThan(rect.attrs.y + rect.attrs.height)
      }
    })
  })

  it('builds a component ASCII text plan via parseAndDrawText with groups, nodes, and relationships', () => {
    const code = `
      componentDiagram
      title: ASCII Component
      package "Core" {
        () GraphicsIR
        [Diagram Registry] as registry
      }
      [registry] --> GraphicsIR : returns
    `

    const result = parseAndDrawText(code)
    const plan = result?.plan

    expect(plan).toBeTruthy()
    expect(plan.ops).toEqual(expect.arrayContaining([expect.objectContaining({ type: 'line' })]))
    expect(plan.ops).toEqual(expect.arrayContaining([expect.objectContaining({ type: 'text', text: 'Core' })]))
    expect(plan.ops).toEqual(expect.arrayContaining([expect.objectContaining({ type: 'text', text: 'returns' })]))

    const text = renderTextDiagramPlan(plan)
    expect(text).toContain('ASCII Component')
    expect(text).toContain('Core')
    expect(text).toContain('GraphicsIR')
    expect(text).toContain('Diagram Registry')
    expect(text).toContain('returns')
    expect(text).toMatch(/[│─]/)
    expect(text).toMatch(/[▶▼]/)
  })

  describe('edgeType: ortho (Manhattan routing)', () => {
    it('routes nested packages, interfaces, and ancestor-descendant edges strictly orthogonally', () => {
      const code = `
      componentDiagram
      @param edgeType ortho
      package "Platform" {
        package "Core" {
          () GraphicsIR
          [Registry]
        }
        [Renderer]
        [Registry] --> [Platform] : registers
      }
      [CLI] --> [Renderer] : invokes
      [Renderer] ..> GraphicsIR : consumes
      `
      const result = testDraw(code)
      const relPaths = []
      traverseGraphicsIR(result.graphicIR, mark => {
        if (mark.class === 'component__rel-line' && Array.isArray(mark.attrs?.path)) {
          relPaths.push(mark.attrs.path)
        }
      })

      expect(relPaths.length).toBe(3)
      for (const cmds of relPaths) {
        expect(cmds.length).toBeGreaterThanOrEqual(2)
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
    })
  })
})
