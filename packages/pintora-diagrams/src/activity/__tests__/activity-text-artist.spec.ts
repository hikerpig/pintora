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

  it('renders terminal keywords, sloped while/repeat diamonds, clean repeat labels, and terminating kill branches', () => {
    const code = `
activityDiagram
  start
  while (retry?) is (yes)
    :Attempt;
  endwhile (no)
  repeat
    :Poll;
  repeatwhile (pending?) is (yes)
  fork
    :Branch A;
    kill
  forkagain
    :Branch B;
  endmerge
  stop
`
    const uni = renderToText(code, { charset: 'unicode' })
    expect(uni).toContain('(*) start')
    expect(uni).toContain('(x) kill')
    expect(uni).toContain('(o) stop')
    expect(uni).toContain('<  retry?  >')
    expect(uni).toContain('<  pending?  >')
    expect(uni).toContain('yes')
    expect(uni).toContain('no')

    // kill branch must not connect downward into the merge join
    const lines = uni.split('\n')
    const killIdx = lines.findIndex(l => l.includes('(x) kill'))
    const killCol = lines[killIdx].indexOf('x')
    expect(lines[killIdx + 1][killCol]).toBe(' ')

    const asc = renderToText(code, { charset: 'ascii' })
    expect(asc).toContain('(*) start')
    expect(asc).toContain('(x) kill')
    expect(asc).toContain('(o) stop')
    expect(asc).toContain('<  pending?  >')
    expect(asc).not.toMatch(/[┌┐└┘─│▼▶●◉✕]/)
  })

  it('draws a while false bypass line and places decision branch labels consistently after arrows', () => {
    const code = `
activityDiagram
  start
  switch (mode)
  case ( a )
    :Alpha;
  case ( b )
    :Beta;
  case ( c )
    :Gamma;
  endswitch
  while (more?) is (yes)
    :Work;
  endwhile (no)
  end
`
    const uni = renderToText(code, { charset: 'unicode' })
    expect(uni).toContain('▼ a')
    expect(uni).toContain('▼ b')
    expect(uni).toContain('▼ c')
    expect(uni).not.toContain('a ──▼')
    expect(uni).not.toContain('▼──b')
    expect(uni).toMatch(/┌─+<  more\?  >◀─+┐/)
    expect(uni).toMatch(/│\s+no\s+│/)
    expect(uni).toMatch(/└─+┐/)
  })
})
