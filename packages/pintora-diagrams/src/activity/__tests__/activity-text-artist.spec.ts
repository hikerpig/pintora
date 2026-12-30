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

  it('preserves terminates metadata when a terminal keyword has an attached note', () => {
    const code = `
activityDiagram
  fork
    :Branch A;
    kill
    note right: Aborted
  forkagain
    :Branch B;
  endmerge
  :After;
`
    const uni = renderToText(code)
    expect(uni).toContain('(x) kill')
    expect(uni).toContain('Aborted')
    const lines = uni.split('\n')
    const killIdx = lines.findIndex(l => l.includes('(x) kill'))
    const killCol = lines[killIdx].indexOf('x')
    // Must not continue straight downward from the annotated kill into the merge bar
    expect(lines[killIdx + 1][killCol]).toBe(' ')
  })

  it('centers titles wider than the body without truncating leading characters', () => {
    const title = 'A substantially longer activity diagram title'
    const code = `
activityDiagram
  title: ${title}
  :Run;
`
    const uni = renderToText(code)
    expect(uni).toContain(title)
    expect(uni).toContain('Run')
    const lines = uni.split('\n')
    expect(lines[0].trim()).toBe(title)
  })

  it('renders multiline action and note labels on separate rows', () => {
    const code = `
activityDiagram
  :First
Second;
  @start_note right
  Note A
  Note B
  @end_note
`
    const uni = renderToText(code)
    expect(uni).toContain('First')
    expect(uni).toContain('Second')
    expect(uni).not.toContain('FirstSecond')
    expect(uni).toContain('Note A')
    expect(uni).toContain('Note B')
    expect(uni).not.toContain('Note ANote B')
    const lines = uni.split('\n')
    const firstIdx = lines.findIndex(l => l.includes('First'))
    const secondIdx = lines.findIndex(l => l.includes('Second'))
    expect(secondIdx).toBe(firstIdx + 1)
    const noteAIdx = lines.findIndex(l => l.includes('Note A'))
    const noteBIdx = lines.findIndex(l => l.includes('Note B'))
    expect(noteBIdx).toBe(noteAIdx + 1)
  })

  it('renders activity swimlanes in unicode and ascii without DOM', () => {
    expect(typeof (globalThis as any).document).toBe('undefined')
    const code = `
activityDiagram
  |Client|
  |API Server|
  |Worker|
  |Client|
  start
  :Submit;
  |API Server|
  if (Valid?) then (yes)
    |Worker|
    :Process;
  else (no)
    |Client|
    :Reject;
  endif
  |Client|
  end
`
    const uni = renderToText(code)
    expect(uni).toContain('Client')
    expect(uni).toContain('API Server')
    expect(uni).toContain('Worker')
    expect(uni).toContain('Submit')
    expect(uni).toContain('Valid?')
    expect(uni).toContain('Process')
    expect(uni).toContain('Reject')

    // Lane header order from left to right
    const headerLine = uni
      .split('\n')
      .find(l => l.includes('Client') && l.includes('API Server') && l.includes('Worker'))
    expect(headerLine).toBeTruthy()
    expect(headerLine!.indexOf('Client')).toBeLessThan(headerLine!.indexOf('API Server'))
    expect(headerLine!.indexOf('API Server')).toBeLessThan(headerLine!.indexOf('Worker'))

    const asc = renderToText(code, { charset: 'ascii' })
    expect(asc).toContain('Client')
    expect(asc).toContain('API Server')
    expect(asc).toContain('Worker')
    expect(asc).not.toMatch(/[┌┐└┘─│▼▶]/)
  })

  it('renders partition frame spanning multiple swimlanes without DOM', () => {
    const code = `
activityDiagram
  |Client|
  |Server|
  |Client|
  start
  partition "Checkout Flow" {
    :Submit Cart;
    |Server|
    :Charge Card;
  }
  |Client|
  end
`
    const uni = renderToText(code)
    expect(uni).toContain('Checkout Flow')
    expect(uni).toContain('Submit Cart')
    expect(uni).toContain('Charge Card')
    expect(uni).toMatch(/┌╌+Checkout Flow|┌╌ Checkout Flow|Checkout Flow╌+/)
  })

  it('renders LR horizontal swimlanes with left-side headers and left-to-right flow without DOM', () => {
    const code = `
activityDiagram
  @param {
    layoutDirection LR
  }
  |Client|
  |Server|
  |Client|
  start
  :Send;
  |Server|
  :Handle;
  |Client|
  :Done;
  end
`
    const uni = renderToText(code)
    const lines = uni.split('\n')
    const clientLineIdx = lines.findIndex(l => l.includes('Client'))
    const serverLineIdx = lines.findIndex(l => l.includes('Server'))
    expect(clientLineIdx).toBeGreaterThanOrEqual(0)
    expect(serverLineIdx).toBeGreaterThan(clientLineIdx)

    const sendLine = lines.find(l => l.includes('Send'))!
    const doneLine = lines.find(l => l.includes('Done'))!
    expect(sendLine.indexOf('Send')).toBeLessThan(doneLine.indexOf('Done'))
  })

  it('renders 2D lane x phase grid in TB without DOM', () => {
    const code = `
activityDiagram
  |Client|
  |Server|
  == Intake ==
  == Fulfillment ==
  |Client|
  == Intake ==
  :Submit;
  |Server|
  :Validate;
  == Fulfillment ==
  :Ship;
  end
`
    const uni = renderToText(code)
    expect(uni).toContain('Client')
    expect(uni).toContain('Server')
    expect(uni).toContain('Intake')
    expect(uni).toContain('Fulfillment')
    expect(uni).toContain('Submit')
    expect(uni).toContain('Ship')

    const lines = uni.split('\n')
    const intakeIdx = lines.findIndex(l => l.includes('Intake'))
    const fulfillIdx = lines.findIndex(l => l.includes('Fulfillment'))
    expect(intakeIdx).toBeGreaterThan(0)
    expect(fulfillIdx).toBeGreaterThan(intakeIdx)
  })

  it('connects consecutive same-lane actions in LR and preserves repeat deny labels and notes in swimlane ASCII', () => {
    const lrCode = `
activityDiagram
  @param {
    layoutDirection LR
  }
  |Client|
  :First;
  :Second;
`
    const lrText = renderToText(lrCode)
    expect(lrText).toContain('First')
    expect(lrText).toContain('Second')
    expect(lrText).toMatch(/[─-]+▶/)

    const fullCode = `
activityDiagram
  |Client|
  |Server|
  == Intake ==
  == Review ==
  |Client|
  == Intake ==
  start
  while (retry?) is (yes)
    |Server|
    :Attempt;
    note right: retry note
  endwhile (no)
  repeat :Prepare;
    :Poll;
    note right: poll note
  repeatwhile (more?) is (again) not (done)
  if (check?) then (ok)
    == Review ==
    :Review Step;
  else (skip)
  endif
  :After If;
  fork
    :Branch A;
  forkagain
    |Server|
    :Branch B;
    kill
  endmerge
  end
`
    const uni = renderToText(fullCode)
    expect(uni).toContain('retry note')
    expect(uni).toContain('poll note')
    expect(uni).toContain('done')
    expect(uni).toContain('again')
    expect(uni).toContain('Review Step')
    expect(uni).toContain('(x) kill')
  })
})
