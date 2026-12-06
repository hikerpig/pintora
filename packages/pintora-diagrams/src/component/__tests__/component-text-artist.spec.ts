/**
 * @jest-environment node
 */
import { diagramRegistry, renderToText } from '@pintora/core'
import { componentDiagram } from '../index'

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
})
