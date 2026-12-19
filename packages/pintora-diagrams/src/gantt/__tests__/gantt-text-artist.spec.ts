/**
 * @jest-environment node
 */
import { diagramRegistry, renderToText } from '@pintora/core'
import { gantt } from '../index'

describe('ganttTextArtist (zero-DOM)', () => {
  beforeAll(() => {
    diagramRegistry.registerDiagram('gantt', gantt)
  })

  it('renders gantt bars, milestones, and mark dates in unicode and ascii without DOM', () => {
    expect(typeof (globalThis as any).document).toBe('undefined')

    const code = `
gantt
  title Release
  dateFormat YYYY-MM-DD
  axisFormat MM-DD
  markDate 2022-02-20
  section Build
  "Spec" : done, t1, 2022-02-17, 2d
  "Code" : t2, 2022-02-19, 2d
  "Ship" : milestone, m1, 2022-02-21, 0d
`
    const uni = renderToText(code)
    expect(uni).toContain('Release')
    expect(uni).toContain('[Build]')
    expect(uni).toContain('Spec')
    expect(uni).toContain('▓')
    expect(uni).toContain('█')
    expect(uni).toContain('◆')
    expect(uni).toContain('┆')

    const asc = renderToText(code, { charset: 'ascii' })
    expect(asc).toContain('Release')
    expect(asc).toContain('=')
    expect(asc).toContain('#')
    expect(asc).toContain('*')
    expect(asc).not.toMatch(/[█▓▒◆┌┐└┘─│┆]/)
  })

  it('distinguishes crit tasks and shrinks timeline width when maxWidth is set', () => {
    const code = `
gantt
  title Sprint
  dateFormat YYYY-MM-DD
  section Core
  "Design"   : done, t1, 2026-05-01, 5d
  "Hotfix"   : crit, t2, after t1, 6d
  "Feature"  : t3, after t2, 6d
`
    const uni = renderToText(code, { charset: 'unicode' })
    expect(uni).toContain('▓')
    expect(uni).toContain('▒')
    expect(uni).toContain('█')

    const asc = renderToText(code, { charset: 'ascii' })
    expect(asc).toContain('=')
    expect(asc).toContain('!')
    expect(asc).toContain('#')
    expect(asc).not.toMatch(/[█▓▒◆┌┐└┘─│┆]/)

    const defaultWidth = Math.max(...uni.split('\n').map(l => l.length))
    const compact = renderToText(code, { charset: 'unicode', maxWidth: 60 })
    const compactWidth = Math.max(...compact.split('\n').map(l => l.length))
    expect(compactWidth).toBeLessThan(defaultWidth)
    expect(compactWidth).toBeLessThanOrEqual(60)
  })
})
