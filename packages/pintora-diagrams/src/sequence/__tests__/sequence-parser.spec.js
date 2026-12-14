import { parse } from '../parser'
import { db } from '../db'
import { stripStartEmptyLines } from '@pintora/test-shared'

describe('sequence parser', () => {
  afterEach(() => {
    db.clear()
  })

  it('can parse unicode chars', () => {
    const backquoteExample = stripStartEmptyLines(`
sequenceDiagram
  autonumber
  用户 ->> Pintora: 帮我画张时序图
  activate Pintora
  alt DSL 正确
    Pintora->>用户: 返回绘制好的图表
  else DSL 有误
    Pintora->>用户: 返回报错信息
  end
  deactivate Pintora
`)
    parse(backquoteExample)
    const result = db.getDiagramIR()
    expect(result.messages.length).toBeGreaterThan(0)
    const messageTexts = result.messages.map(o => o.text).filter(s => Boolean(s))
    // console.log(messageTexts)
    expect(messageTexts).toMatchObject([
      '帮我画张时序图',
      'DSL 正确',
      '\b\b返回绘制好的图表',
      'DSL 有误',
      '\b\b返回报错信息',
    ])
  })

  it('can parse singleline note', () => {
    const backquoteExample = `sequenceDiagram
    @note right of User: singleline note
    `
    parse(backquoteExample)
    const result = db.getDiagramIR()
    // console.log('notes', result.notes)
    expect(result.notes.length).toEqual(1)
    expect(result.notes[0]).toMatchObject({
      actor: 'User',
      text: 'singleline note',
    })
  })

  it('can parse multiline note', () => {
    const multilineNoteExample = stripStartEmptyLines(`
sequenceDiagram
  @start_note right of Pintora
  aaa, note -
  bbb
  @end_note
    `)
    parse(multilineNoteExample)
    const result = db.getDiagramIR()
    // console.log('notes', result.notes)
    expect(result.notes.length).toEqual(1)
    // parseMessage will trim text, so this may be somehow strange
    const messageText = result.notes[0].text
    expect(messageText).toEqual('aaa, note -\nbbb')
    expect(result.notes[0].actor).toEqual('Pintora')
  })

  it('adds the participant of a left of / right of note', () => {
    const example = stripStartEmptyLines(`
sequenceDiagram
  participant B as "Bob"
  A->>B: hi
  note left of B: known
  note left of C: single
  @start_note right of D
  multi
  @end_note
  B->>C: ok
    `)
    parse(example)
    const result = db.getDiagramIR()
    expect(result.actorOrder).toEqual(['B', 'A', 'C', 'D'])
    expect(result.actors.B.description).toEqual('Bob')
    expect(result.notes.map(n => [n.actor, n.text])).toEqual([
      ['B', 'known'],
      ['C', 'single'],
      ['D', 'multi'],
    ])
  })

  it('can parse multiline note with over', () => {
    const multilineNoteExample = stripStartEmptyLines(`
sequenceDiagram
  @start_note over A,B
  second
  @end_note
    `)
    parse(multilineNoteExample)
    const result = db.getDiagramIR()
    const messageText = result.notes[0].text
    expect(messageText).toEqual('second')
    expect(result.notes[0].actor).toEqual(['A', 'B'])
  })

  it('does not add extra participants for multiline note over', () => {
    const example = stripStartEmptyLines(`
sequenceDiagram
  A->>B: hi
  @start_note over A,B
  first
  @end_note
  @start_note over A, B
  second
  @end_note
    `)
    parse(example)
    const result = db.getDiagramIR()
    expect(Object.keys(result.actors)).toEqual(['A', 'B'])
    expect(result.notes.map(n => n.actor)).toEqual([
      ['A', 'B'],
      ['A', 'B'],
    ])
  })

  it('can parse multiline note over with one participant', () => {
    const example = stripStartEmptyLines(`
sequenceDiagram
  participant John
  @start_note over John
  Text in note
  @end_note
    `)
    parse(example)
    const result = db.getDiagramIR()
    expect(Object.keys(result.actors)).toEqual(['John'])
    expect(result.notes[0].actor).toEqual(['John', 'John'])
    expect(result.notes[0].text).toEqual('Text in note')
  })

  it('does not read placement words inside participant names', () => {
    const example = stripStartEmptyLines(`
    sequenceDiagram
    participant hover_svc
    Rover->>overlord: hi
    overlord-->>hover_svc: ok
    note over Rover,overlord: both
    note left of hover_svc: left
    `)
    parse(example)
    const result = db.getDiagramIR()
    expect(Object.keys(result.actors)).toEqual(['hover_svc', 'Rover', 'overlord'])
    expect(result.messages.slice(0, 2).map(m => [m.from, m.to, m.text])).toEqual([
      ['Rover', 'overlord', 'hi'],
      ['overlord', 'hover_svc', 'ok'],
    ])
    expect(result.notes.map(n => [n.actor, n.text])).toEqual([
      [['Rover', 'overlord'], 'both'],
      ['hover_svc', 'left'],
    ])
  })

  it('can parse note over with one participant', () => {
    const example = stripStartEmptyLines(`
    sequenceDiagram
    participant John
    @note over John: Text in note
    `)
    parse(example)
    const result = db.getDiagramIR()
    expect(result.notes[0].actor).toEqual(['John', 'John'])
  })

  it('can parse divider', () => {
    const example = stripStartEmptyLines(`
sequenceDiagram
  Alice-->Bob: hello
  == 1 second later ==
  Bob-->Alice: hello there
  `)
    parse(example)
    const result = db.getDiagramIR()
    expect(result.messages.length).toEqual(3)
    expect(result.messages[1]).toMatchObject({
      text: '1 second later',
    })
  })

  it('should be correct when there is no char after divider', () => {
    const example = stripStartEmptyLines(`
  sequenceDiagram
    A->>B: m1
    == Divider ==`)
    parse(example)
    const result = db.getDiagramIR()
    // console.log('result', JSON.stringify(result, null, 2))
    expect(result.messages).toMatchObject([
      {
        from: 'A',
        to: 'B',
        text: 'm1',
        wrap: false,
        type: 0,
      },
      {
        text: 'Divider',
        wrap: false,
        type: 26,
      },
    ])
  })

  it('can parse participant', () => {
    const example = stripStartEmptyLines(`
sequenceDiagram
  participant A as "Alice"
  participant B as Bobby Bob
  participant C
  A-->B: hello
  A-->C: yoho
  `)
    parse(example)
    const ir = db.getDiagramIR()
    // console.log('ir', JSON.stringify(ir, null, 2))
    expect(ir.actors).toMatchObject({
      A: {
        name: 'A',
        description: 'Alice',
        wrap: false,
        prevActorId: null,
        nextActorId: 'B',
      },
      B: {
        name: 'B',
        description: 'Bobby Bob',
        wrap: false,
        prevActorId: 'A',
        nextActorId: 'C',
      },
      C: {
        name: 'C',
        description: 'C',
        wrap: false,
        prevActorId: 'B',
      },
    })
    expect(ir.messages[0]).toMatchObject({
      from: 'A',
      to: 'B',
    })
    expect(ir.messages[1]).toMatchObject({
      from: 'A',
      to: 'C',
    })
  })

  it('can parse participant with classifier', () => {
    const example = stripStartEmptyLines(`
sequenceDiagram
  participant [<actor> A]
  participant B as "[B]"
  `)
    parse(example)
    const ir = db.getDiagramIR()
    // console.log(JSON.stringify(ir, null, 2))
    expect(ir.actors).toMatchObject({
      A: {
        name: 'A',
        description: 'A',
        wrap: false,
        prevActorId: null,
        classifier: 'actor',
        nextActorId: 'B',
      },
      B: {
        name: 'B',
        description: '[B]',
        wrap: false,
        prevActorId: 'A',
      },
    })
  })

  it('can parse participant inside box', () => {
    const example = stripStartEmptyLines(`
sequenceDiagram
  box #d6d3fa "group participants"
  participant A as "Alice"
  participant B
  endbox
  `)
    parse(example)
    const ir = db.getDiagramIR()
    // console.log(JSON.stringify(ir, null, 2))
    expect(ir.participantBoxes).toMatchObject({
      1: {
        id: '1',
        text: 'group participants',
        actors: ['A', 'B'],
        background: '#d6d3fa',
      },
    })
    expect(ir.actors).toMatchObject({
      A: {
        name: 'A',
        description: 'Alice',
        boxId: '1',
      },
      B: {
        name: 'B',
        boxId: '1',
      },
    })
  })

  it('can parse participant box without title', () => {
    const example = stripStartEmptyLines(`
sequenceDiagram
  box
  participant A as "Alice"
  participant B
  endbox
  `)
    parse(example)
    const ir = db.getDiagramIR()
    // console.log(JSON.stringify(ir, null, 2))
    expect(ir.participantBoxes).toMatchObject({
      1: {
        id: '1',
        text: null,
        actors: ['A', 'B'],
      },
    })
  })

  it('can parse multiline message', () => {
    const example = stripStartEmptyLines(`
sequenceDiagram
  A-->B: hello\\nthere
  `)
    parse(example)
    const result = db.getDiagramIR()
    expect(result.messages[0]).toMatchObject({
      text: 'hello\nthere',
    })
  })

  it('turns every \\n into a line break, not only the first one', () => {
    const example = stripStartEmptyLines(`
sequenceDiagram
  participant A as "Alice\\nthe\\nfirst"
  loop one\\ntwo\\nthree
    A-->B: four\\nfive\\nsix
  end
  @note right of B: seven\\neight\\nnine
  `)
    parse(example)
    const result = db.getDiagramIR()
    expect(result.actors.A.description).toEqual('Alice\nthe\nfirst')
    const messageTexts = result.messages.map(o => o.text).filter(s => Boolean(s))
    expect(messageTexts).toEqual(['one\ntwo\nthree', 'four\nfive\nsix', 'seven\neight\nnine'])
  })

  it('keywords can appear in messages', () => {
    const example = stripStartEmptyLines(`
sequenceDiagram
  A-->B: participant and title
  A-->B: parser is not 'par'
  `)
    parse(example)
    const result = db.getDiagramIR()
    expect(result.messages[0]).toMatchObject({
      text: 'participant and title',
    })
  })

  it('group', () => {
    const example = stripStartEmptyLines(`
sequenceDiagram
  par DSL 正确
    A-->B: inside group
  end
  `)
    parse(example)
    const result = db.getDiagramIR()
    // console.log(JSON.stringify(result, null, 2))
    const messageList = result.messages.map(o => o.text)
    expect(messageList.slice(0, 2)).toMatchObject(['DSL 正确', 'inside group'])
  })

  it('group color', () => {
    const example = stripStartEmptyLines(`
sequenceDiagram
  loop #e9f5dc can have color
    A-->B: inside group
    B-->C: second
  end
  `)
    parse(example)
    const ir = db.getDiagramIR()
    // console.log(JSON.stringify(ir, null, 2))
    expect(ir.messages[0]).toMatchObject({
      text: 'can have color',
      attrs: {
        background: '#e9f5dc',
      },
    })
    expect(ir.messages[1]).toMatchObject({
      text: 'inside group',
    })
    expect(ir.messages[2]).toMatchObject({
      text: 'second',
    })
  })

  it('can parse activations', () => {
    const example = stripStartEmptyLines(`
  sequenceDiagram
    autonumber
    A->>B: m1
    activate A
    B->>A: m2
    deactivate A
  `)
    parse(example)
    const ir = db.getDiagramIR()
    expect(ir.messages).toMatchObject([
      {
        from: 'A',
        to: 'B',
        text: 'm1',
        wrap: false,
        type: 0,
      },
      {
        from: 'A',
        to: '',
        text: '',
        wrap: false,
        type: 17,
      },
      {
        from: 'B',
        to: 'A',
        text: 'm2',
        wrap: false,
        type: 0,
      },
      {
        from: 'A',
        to: '',
        text: '',
        wrap: false,
        type: 18,
      },
    ])
  })

  it('activate adds its participant', () => {
    const example = stripStartEmptyLines(`
  sequenceDiagram
    participant B as "Bob"
    A->>B: m1
    activate B
    activate C
    deactivate C
  `)
    parse(example)
    const ir = db.getDiagramIR()
    expect(ir.actorOrder).toEqual(['B', 'A', 'C'])
    expect(ir.actors.B.description).toEqual('Bob')
    expect(ir.messages.map(o => [o.from, o.type])).toEqual([
      ['A', 0],
      ['B', 17],
      ['C', 17],
      ['C', 18],
    ])
  })

  it('can parse activations with plus/minus token', () => {
    const example = stripStartEmptyLines(`
  sequenceDiagram
    A-->>+B: m1
    B-->>-A: m2
  `)
    parse(example)
    const ir = db.getDiagramIR()
    expect(ir.messages).toMatchObject([
      {
        from: 'A',
        to: 'B',
        text: 'm1',
        wrap: false,
        type: 1,
      },
      {
        from: 'B',
        to: '',
        text: '',
        wrap: false,
        type: 17,
      },
      {
        from: 'B',
        to: 'A',
        text: 'm2',
        wrap: false,
        type: 1,
      },
      {
        from: 'B',
        to: '',
        text: '',
        wrap: false,
        type: 18,
      },
    ])
  })

  it('can parse alt/else', () => {
    const example = stripStartEmptyLines(`
  sequenceDiagram
    alt #ccdd77 Success
      A-->B: Congrats!
    else #ff6666 Fail
      A-->B: error handling
    end
  `)
    parse(example)
    const ir = db.getDiagramIR()
    // console.log(JSON.stringify(ir, null, 2))
    expect(ir.messages).toMatchObject([
      {
        text: 'Success',
        wrap: false,
        type: 12,
        attrs: {
          background: '#ccdd77',
        },
      },
      {
        from: 'A',
        to: 'B',
        text: 'Congrats!',
        wrap: false,
        type: 6,
      },
      {
        text: 'Fail',
        wrap: false,
        type: 13,
        attrs: {
          background: '#ff6666',
        },
      },
      {
        from: 'A',
        to: 'B',
        text: 'error handling',
        wrap: false,
        type: 6,
      },
      {
        text: '',
        wrap: false,
        type: 14,
      },
    ])
  })

  it('can parse par/and', () => {
    const example = stripStartEmptyLines(`
  sequenceDiagram
    par #ccdd77 Success
      A-->B: m1
    and #ff6666 Fail
      A-->B: m2
    end
  `)
    parse(example)
    const ir = db.getDiagramIR()
    // console.log(JSON.stringify(ir, null, 2))
    expect(ir.messages).toMatchObject([
      {
        text: 'Success',
        wrap: false,
        type: 19,
        attrs: {
          background: '#ccdd77',
        },
      },
      {
        from: 'A',
        to: 'B',
        text: 'm1',
        wrap: false,
        type: 6,
      },
      {
        text: 'Fail',
        wrap: false,
        type: 20,
        attrs: {
          background: '#ff6666',
        },
      },
      {
        from: 'A',
        to: 'B',
        text: 'm2',
        wrap: false,
        type: 6,
      },
      {
        text: '',
        wrap: false,
        type: 21,
      },
    ])
  })

  it('should be correct when there is blank line inside par', () => {
    const example = stripStartEmptyLines(`
sequenceDiagram
  par Success
    A-->B: m1

  end
  `)
    parse(example)
    const ir = db.getDiagramIR()
    // console.log(JSON.stringify(ir, null, 2))
    expect(ir.messages).toMatchObject([
      {
        text: 'Success',
        wrap: false,
        type: 19,
        attrs: {
          background: null,
        },
      },
      {
        from: 'A',
        to: 'B',
        text: 'm1',
        wrap: false,
        type: 6,
      },
      {
        text: '',
        wrap: false,
        type: 21,
      },
    ])
  })

  it('can parse comments', () => {
    const example = stripStartEmptyLines(`
sequenceDiagram
  %% comment in one line
  A->>B: m1
  `)
    parse(example)
    const ir = db.getDiagramIR()
    expect(ir.messages.length).toBe(1)
  })
})
