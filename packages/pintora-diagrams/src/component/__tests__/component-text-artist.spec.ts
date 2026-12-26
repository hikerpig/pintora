/**
 * @jest-environment node
 */
import { diagramRegistry, renderToText } from '@pintora/core'
import { EXAMPLES } from '@pintora/test-shared'
import { componentDiagram } from '../index'
import { getConf } from '../config'
import { componentIRToGraphScene } from '../text-artist'

describe('componentTextArtist (zero-DOM)', () => {
  beforeAll(() => {
    diagramRegistry.registerDiagram('component', componentDiagram)
  })

  it('renders packages, components, interfaces, and relationships in unicode and ascii without DOM', () => {
    expect(typeof (globalThis as any).document).toBe('undefined')

    const code = `
componentDiagram
  package "Core" {
    [API]
    interface "HTTP" as http
  }
  [Client] --> http : calls
  http --> [API]
`
    const uni = renderToText(code)
    expect(uni).toContain('Core')
    expect(uni).toContain('API')
    expect(uni).toContain('() HTTP')
    expect(uni).toContain('Client')
    expect(uni).toContain('calls')

    const asc = renderToText(code, { charset: 'ascii' })
    expect(asc).toContain('Core')
    expect(asc).toContain('() HTTP')
    expect(asc).toContain('calls')
    expect(asc).not.toMatch(/[┌┐└┘─│▶]/)
  })

  it('respects @param hideGroupType true', () => {
    const code = `
componentDiagram
  @param hideGroupType true
  package "Core" {
    [API]
  }
`
    const uni = renderToText(code)
    expect(uni).toContain('Core')
    expect(uni).toContain('API')
    expect(uni).not.toContain('[package]')
  })

  it('orders GraphScene nodes as components -> interfaces -> groups to match SVG Dagre layout', () => {
    componentDiagram.clear()
    const ir = componentDiagram.parser.parse(EXAMPLES.component.code, {})
    const scene = componentIRToGraphScene(ir, getConf(ir))

    const componentCount = Object.keys(ir.components).length
    const interfaceCount = Object.keys(ir.interfaces).length
    const groupCount = Object.keys(ir.groups).length

    expect(scene.nodes.slice(0, componentCount).every(n => n.kind === 'box' && !n.borderless)).toBe(true)
    expect(
      scene.nodes.slice(componentCount, componentCount + interfaceCount).every(n => n.kind === 'box' && n.borderless),
    ).toBe(true)
    expect(scene.nodes.slice(componentCount + interfaceCount).every(n => n.kind === 'group')).toBe(true)
    expect(scene.nodes.length).toBe(componentCount + interfaceCount + groupCount)

    const uni = renderToText(EXAMPLES.component.code)
    const lines = uni.split('\n')
    const rendererRow = lines.findIndex(l => l.includes('┆ @pintora/renderer'))
    const diagramsRow = lines.findIndex(l => l.includes('┆ @pintora/diagrams'))
    const svgRenderRow = lines.findIndex(l => l.includes('SVGRender'))
    const renderFnRow = lines.findIndex(l => l.includes('() render()'))

    expect(rendererRow).toBeGreaterThan(-1)
    expect(diagramsRow).toBe(rendererRow)
    expect(lines[rendererRow].indexOf('┆ @pintora/renderer')).toBeLessThan(
      lines[diagramsRow].indexOf('┆ @pintora/diagrams'),
    )
    expect(renderFnRow).toBe(svgRenderRow)
    expect(uni).toContain('register all of @pintora/diagrams')
    expect(uni).toContain('call with GraphicsIR')
    expect(uni).toContain('import')
    expect(uni).toContain('generate')
    expect(uni).toContain('accepts')
  })

  it('handles non-empty group self-edges and cyclic/self-parenting without crashing', () => {
    const groupSelfEdge = `
componentDiagram
  package "Foo" {
    [Bar]
  }
  [Foo] --> [Foo]
`
    const selfEdgeText = renderToText(groupSelfEdge)
    expect(selfEdgeText).toContain('Foo')
    expect(selfEdgeText).toContain('Bar')

    const selfParent = `
componentDiagram
  package "Foo" {
    [Foo]
  }
`
    expect(renderToText(selfParent)).toContain('Foo')

    const selfParentWithEdge = `
componentDiagram
  package "Foo" {
    [Foo]
  }
  [Foo] --> [Foo]
`
    expect(renderToText(selfParentWithEdge)).toContain('Foo')

    const twoStepCycle = `
componentDiagram
  package "A" {
    package "B" {
      [A]
    }
  }
`
    const cycleText = renderToText(twoStepCycle)
    expect(cycleText).toContain('A')
    expect(cycleText).toContain('B')

    const twoStepCycleWithEdge = `
componentDiagram
  package "A" {
    package "B" {
      [A]
    }
  }
  [A] --> [B]
`
    const cycleEdgeText = renderToText(twoStepCycleWithEdge)
    expect(cycleEdgeText).toContain('A')
    expect(cycleEdgeText).toContain('B')
  })
})
