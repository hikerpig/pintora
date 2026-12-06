/**
 * @jest-environment node
 */
import { diagramRegistry, renderToText } from '@pintora/core'
import { mindmap } from '../index'

describe('mindmapTextArtist (zero-DOM)', () => {
  beforeAll(() => {
    diagramRegistry.registerDiagram('mindmap', mindmap)
  })

  it('renders mindmap tree in unicode and ascii without DOM', () => {
    expect(typeof (globalThis as any).document).toBe('undefined')

    const code = `
mindmap
  title: Plan
  + Root
  ++ Right
  -- Left
`
    const uni = renderToText(code)
    expect(uni).toContain('Plan')
    expect(uni).toContain('Root')
    expect(uni).toContain('Right')
    expect(uni).toContain('Left')
    expect(uni).toContain('▶')
    expect(uni).toContain('◀')
    // Depth-0 root box uses double stroke
    expect(uni).toContain('╔')
    expect(uni).toContain('═')

    const asc = renderToText(code, { charset: 'ascii' })
    expect(asc).toContain('Root')
    expect(asc).toContain('+======+')
    expect(asc).toContain('>')
    expect(asc).toContain('<')
    expect(asc).not.toMatch(/[┌┐└┘╔╗╚╝─═│║▶◀]/)
  })
})
