/**
 * @jest-environment node
 */
import { diagramRegistry, renderToText } from '@pintora/core'
import { dotDiagram } from '../index'

describe('dotTextArtist (zero-DOM)', () => {
  beforeAll(() => {
    diagramRegistry.registerDiagram('dot', dotDiagram)
  })

  it('renders digraph nodes, shapes, styles, subgraphs, and edges in unicode and ascii without DOM', () => {
    expect(typeof (globalThis as any).document).toBe('undefined')

    const code = `
dotDiagram
digraph G {
  subgraph S1 {
    label="Cluster A"
    a [label="Start", shape="ellipse"]
    b [label="Check", shape="diamond"]
    a -> b [label="next"]
  }
  c [label="Plain", shape="plaintext"]
  d [label="Dashed", style="dashed"]
  S1 -> c [style="dashed", label="out"]
  b -> d [arrowhead="open"]
  a -> d [style="invis"]
}
`
    const uni = renderToText(code)
    expect(uni).toContain('Cluster A')
    expect(uni).toContain('Start')
    expect(uni).toContain('Check')
    expect(uni).toContain('Plain')
    expect(uni).toContain('Dashed')
    expect(uni).toContain('next')
    expect(uni).toContain('out')
    // ellipse -> round corners, diamond -> sloped frame
    expect(uni).toContain('╭')
    expect(uni).toContain('<')

    const asc = renderToText(code, { charset: 'ascii' })
    expect(asc).toContain('Cluster A')
    expect(asc).toContain('Start')
    expect(asc).toContain('Check')
    expect(asc).not.toMatch(/[┌┐└┘╭╮╰╯─│╌┆▶▷]/)
  })

  it('renders bold node and edge styles using heavy strokes in unicode and = in ascii', () => {
    const code = `
dotDiagram
digraph G {
  a [label="Core", style="bold"]
  b [label="Leaf"]
  a -> b [style="bold"]
}
`
    const uni = renderToText(code, { charset: 'unicode' })
    expect(uni).toContain('┏')
    expect(uni).toContain('━')
    expect(uni).toContain('┃')

    const asc = renderToText(code, { charset: 'ascii' })
    expect(asc).toContain('+======+')
    expect(asc).not.toMatch(/[┏┓┗┛━┃┌┐└┘─│]/)
  })
})
