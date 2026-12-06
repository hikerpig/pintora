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

  it('renders fork bar without an empty placeholder box', () => {
    const code = `
activityDiagram
  start
  fork
    :Emit SVG;
  forkagain
    :Emit ASCII;
  endfork
  end
`
    const uni = renderToText(code)
    expect(uni).toContain('Emit SVG')
    expect(uni).toContain('Emit ASCII')
    // No empty box sitting on top of the horizontal fork bar
    expect(uni).not.toMatch(/─+│\s+│─+/)
  })

  it('connects partition ending with switch to following action and encloses attached notes', () => {
    const code = `
activityDiagram
  start
  partition Pipeline {
    switch (target)
    case ( svg )
      :Image;
    case ( ascii )
      :Text;
      note right: Fast path
    endswitch
  }
  :Done;
  end
`
    const lines = renderToText(code).split('\n')
    const partitionBottom = lines.findIndex(l => l.startsWith('└╌'))
    const doneLine = lines.findIndex(l => l.includes('Done'))
    expect(partitionBottom).toBeGreaterThan(0)
    expect(doneLine).toBeGreaterThan(partitionBottom)

    // There must be a downward arrow between partition bottom and Done
    const between = lines.slice(partitionBottom + 1, doneLine).join('\n')
    expect(between).toContain('▼')

    // The right-attached note must sit strictly inside the partition frame width
    const partitionWidth = lines[partitionBottom].length
    const noteLine = lines.find(l => l.includes('Fast path'))!
    expect(noteLine.length).toBeLessThanOrEqual(partitionWidth)
    expect(noteLine.endsWith('┆')).toBe(true)
  })
})
