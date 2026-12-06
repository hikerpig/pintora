/**
 * @jest-environment node
 */
import { diagramRegistry, renderToText } from '@pintora/core'
import { activityDiagram } from '../index'

describe('activityTextArtist (zero-DOM)', () => {
  beforeAll(() => {
    diagramRegistry.registerDiagram('activity', activityDiagram)
  })

  it('renders activity flow with sloped decision frames in unicode and ascii without DOM', () => {
    expect(typeof (globalThis as any).document).toBe('undefined')

    const code = `
activityDiagram
  start
  :Check;
  if (ok?) then
    :Run;
  else (no)
    :Stop;
  endif
  end
`
    const uni = renderToText(code)
    expect(uni).toContain('Check')
    expect(uni).toContain('ok?')
    expect(uni).toContain('<')
    expect(uni).toContain('Run')
    expect(uni).toContain('Stop')

    const asc = renderToText(code, { charset: 'ascii' })
    expect(asc).toContain('Check')
    expect(asc).toContain('ok?')
    expect(asc).toContain('/')
    expect(asc).not.toMatch(/[┌┐└┘─│▼▶]/)
  })
})
