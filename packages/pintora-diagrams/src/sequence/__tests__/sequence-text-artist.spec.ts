/**
 * @jest-environment node
 */
import { diagramRegistry, renderToText } from '@pintora/core'
import { sequenceDiagram } from '../index'
import { buildSequenceSemanticModel } from '../semantic-model'
import { db } from '../db'
import { parse } from '../parser'

describe('SequenceSemanticModel & sequenceTextArtist (zero-DOM)', () => {
  beforeAll(() => {
    diagramRegistry.registerDiagram('sequence', sequenceDiagram)
  })

  it('builds semantic model and renders actors, blocks, activations, notes, dividers, and autonumber without DOM', () => {
    expect(typeof (globalThis as any).document).toBe('undefined')

    const code = `
sequenceDiagram
  title: Checkout Flow
  autonumber
  participant Client
  participant API
  Client->>API: request
  activate API
  alt cache miss
    API->>API: recompute
  else cache hit
    API-->>Client: fast
  end
  == Done ==
  @note right of API: audited
  API-->>Client: response
  deactivate API
`
    db.clear()
    parse(code)
    const model = buildSequenceSemanticModel(db.getDiagramIR())
    expect(model.participants.map(p => p.id)).toEqual(['Client', 'API'])
    expect(model.blocks.length).toBe(1)
    expect(model.blocks[0].kind).toBe('alt')
    expect(model.blocks[0].sections.length).toBe(1)
    expect(model.activations.length).toBe(1)

    const uni = renderToText(code)
    expect(uni).toContain('Checkout Flow')
    expect(uni).toContain('Client')
    expect(uni).toContain('API')
    expect(uni).toContain('1. request')
    expect(uni).toContain('alt cache miss')
    expect(uni).toContain('cache hit')
    expect(uni).toContain('Done')
    expect(uni).toContain('audited')
    expect(uni).toContain('┃')

    const asc = renderToText(code, { charset: 'ascii' })
    expect(asc).toContain('Checkout Flow')
    expect(asc).toContain('1. request')
    expect(asc).toContain('audited')
    expect(asc).not.toMatch(/[┌┐└┘╭╮╰╯─│╌┆▶◀▷◁]/)
  })

  it('preserves empty loop/opt blocks instead of dropping them', () => {
    const code = `
sequenceDiagram
  participant A
  participant B
  loop retry
  end
`
    const uni = renderToText(code)
    expect(uni).toContain('loop retry')
  })

  it('tracks nested activations and renders nested par/loop blocks cleanly', () => {
    const code = `
sequenceDiagram
  participant A
  participant B
  A->>+B: outer
  par branch one
    loop retry
      B->>+B: nested
      B-->>-B: unwind
    end
  and branch two
    B->>A: notify
  end
  B-->>-A: done
`
    db.clear()
    parse(code)
    const model = buildSequenceSemanticModel(db.getDiagramIR())
    expect(model.activations.map(a => a.level).sort()).toEqual([0, 1])
    expect(model.blocks.map(b => b.kind)).toEqual(['par', 'loop'])

    const uni = renderToText(code)
    expect(uni).toContain('par branch one')
    expect(uni).toContain('branch two')
    expect(uni).toContain('loop retry')
    expect(uni).toContain('nested')
    expect(uni).toContain('unwind')
    expect(uni).toContain('notify')
    expect(uni).toContain('done')
    expect(uni).toContain('┃')
  })

  it('orders outer alt else divider before a nested loop starting at the same slot', () => {
    const code = `
sequenceDiagram
  alt ok
    A->>B: pass
  else expired
    loop retry 3 times
      A->>B: retry
    end
  end
`
    const lines = renderToText(code).split('\n')
    const elseLine = lines.findIndex(l => l.includes('expired'))
    const loopLine = lines.findIndex(l => l.includes('loop retry 3 times'))
    expect(elseLine).toBeGreaterThanOrEqual(0)
    expect(loopLine).toBeGreaterThan(elseLine)
  })

  it('respects @param showSequenceNumbers true in text output', () => {
    const code = `
sequenceDiagram
  @param showSequenceNumbers true
  A->>B: first
  B-->>A: second
`
    const uni = renderToText(code)
    expect(uni).toContain('1. first')
    expect(uni).toContain('2. second')
  })

  it('renders participant classifiers, distinct ascii open/filled arrows, heavy/double nested activations, and maxWidth wrapping', () => {
    const code = `
sequenceDiagram
  participant [<actor> User]
  participant [<database> DB]
  User->>+DB: query
  DB->>+DB: nested call
  DB-->>-DB: inner done
  DB->User: ack
  DB-->>-User: done
`
    const uni = renderToText(code, { charset: 'unicode' })
    expect(uni).toContain('<<actor>>')
    expect(uni).toContain('<<database>>')
    expect(uni).toContain('┃')
    expect(uni).toContain('║')
    expect(uni).toContain('▶')
    expect(uni).toContain('◁')

    const asc = renderToText(code, { charset: 'ascii' })
    expect(asc).toContain('<<actor>>')
    expect(asc).toContain('<<database>>')
    expect(asc).toContain('>')
    expect(asc).toContain('(')
    expect(asc).not.toMatch(/[┌┐└┘─│┃║▶◀▷◁]/)

    const longMsgCode = `
sequenceDiagram
  Client->>Server: This is a very long multi word request message that should wrap under maxWidth
`
    const wide = renderToText(longMsgCode)
    const wrapped = renderToText(longMsgCode, { maxWidth: 45 })
    const wideCols = Math.max(...wide.split('\n').map(l => l.length))
    const wrappedCols = Math.max(...wrapped.split('\n').map(l => l.length))
    expect(wrappedCols).toBeLessThan(wideCols)
  })
})
