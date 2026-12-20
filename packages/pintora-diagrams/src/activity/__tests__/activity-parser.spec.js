import { parse } from '../parser'
import { db } from '../db'
import { stripStartEmptyLines } from '@pintora/test-shared'

describe('activity parser', () => {
  afterEach(() => {
    db.clear()
  })

  it('can parse action', () => {
    const example = stripStartEmptyLines(`
  activityDiagram
  :simple action;
  :multiline
  action;
`)
    parse(example)
    const ir = db.getDiagramIR()
    // console.log('ir', JSON.stringify(ir, null, 2))
    const actions = ir.steps.map(step => step.value)
    expect(actions).toMatchObject([
      {
        actionType: 'normal',
        message: 'simple action',
      },
      {
        actionType: 'normal',
        message: 'multiline\n  action',
      },
    ])
  })

  it('can parse conditions', () => {
    const example = stripStartEmptyLines(`
activityDiagram
if (diagram registered ?) then (yes)
  :get implementation;
else (no)
  :print error;
endif
`)
    parse(example)
    const ir = db.getDiagramIR()
    // console.log('ir', JSON.stringify(ir, null, 2))
    expect(ir.steps[0]).toMatchObject({
      type: 'condition',
      value: {
        message: 'diagram registered ?',
        then: {
          label: 'yes',
          children: [
            {
              type: 'action',
              value: {
                actionType: 'normal',
                message: 'get implementation',
              },
            },
          ],
        },
        else: {
          children: [
            {
              type: 'action',
              value: {
                actionType: 'normal',
                message: 'print error',
              },
            },
          ],
        },
      },
    })
  })

  it('can parse while loops', () => {
    const example = stripStartEmptyLines(`
activityDiagram
while (data available)
  :read data;
  :generate diagrams;
endwhile
`)
    parse(example)
    const ir = db.getDiagramIR()
    // console.log('ir', JSON.stringify(ir, null, 2))
    expect(ir.steps[0]).toMatchObject({
      type: 'while',
      value: {
        message: 'data available',
        children: [
          {
            type: 'action',
            value: {
              actionType: 'normal',
              message: 'read data',
            },
          },
          {
            type: 'action',
            value: {
              actionType: 'normal',
              message: 'generate diagrams',
            },
          },
        ],
      },
    })
  })

  it('can parse keywords', () => {
    const example = stripStartEmptyLines(`
activityDiagram
start
end
`)
    parse(example)
    const ir = db.getDiagramIR()
    const keywords = ir.steps.map(step => step.value.label)
    expect(keywords).toMatchObject(['start', 'end'])
  })

  it('can parse keyword in condition', () => {
    const example = stripStartEmptyLines(`
activityDiagram
  if (diagram registered ?) then
    :get implementation;
  else (no)
    :print error;
    end
  endif
`)
    parse(example)
    const ir = db.getDiagramIR()
    // console.log('ir', JSON.stringify(ir, null, 2))
    expect(ir.steps[0].value.else).toMatchObject({
      label: 'no',
      children: [
        {
          type: 'action',
          value: {
            actionType: 'normal',
            message: 'print error',
            id: 'id-3',
          },
          parentId: 'id-1',
        },
        {
          type: 'keyword',
          value: {
            id: 'id-4',
            label: 'end',
          },
          parentId: 'id-1',
        },
      ],
    })
  })

  it('can parse group', () => {
    const example = stripStartEmptyLines(`
activityDiagram
partition Init {
  :read config;
  :init internal services;
}
`)
    parse(example)
    const ir = db.getDiagramIR()
    // console.log('ir', JSON.stringify(ir, null, 2))
    expect(ir.steps[0]).toMatchObject({
      type: 'group',
      value: {
        id: 'id-1',
        type: 'group',
        name: 'Init',
        groupType: 'partition',
        label: 'Init',
        children: [
          {
            type: 'action',
            value: {
              actionType: 'normal',
              message: 'read config',
              id: 'id-2',
            },
          },
          {
            type: 'action',
            value: {
              actionType: 'normal',
              message: 'init internal services',
              id: 'id-3',
            },
          },
        ],
      },
    })
  })

  it('can parse group title with multiple words', () => {
    const example = stripStartEmptyLines(`
activityDiagram
partition "Init pintora" {
  :init internal services;
}
`)
    parse(example)
    const ir = db.getDiagramIR()
    // console.log('ir', JSON.stringify(ir, null, 2))
    expect(ir.steps[0].value).toMatchObject({
      id: 'id-1',
      type: 'group',
      name: 'Init pintora',
      groupType: 'partition',
      label: 'Init pintora',
      background: null,
      children: [
        {
          type: 'action',
          value: {
            actionType: 'normal',
            message: 'init internal services',
            id: 'id-2',
          },
          parentId: 'id-1',
        },
      ],
    })
  })
  it('can parse notes', () => {
    const example = stripStartEmptyLines(`
activityDiagram
:do something;
@start_note right
message: here -
@end_note
:step 2;
note left: message 2
`)
    parse(example)
    const ir = db.getDiagramIR()
    // console.log('ir', JSON.stringify(ir, null, 2))
    expect(ir.steps).toMatchObject([
      {
        type: 'action',
        value: {
          actionType: 'normal',
          message: 'do something',
          id: 'id-1',
        },
      },
      {
        type: 'action',
        value: {
          actionType: 'normal',
          message: 'step 2',
          id: 'id-3',
        },
      },
    ])
    expect(ir.notes).toMatchObject([
      {
        id: 'id-2',
        type: 'note',
        placement: 'right',
        text: 'message: here -',
        target: 'id-1',
      },
      {
        id: 'id-4',
        type: 'note',
        placement: 'left',
        text: 'message 2',
        target: 'id-3',
      },
    ])
  })
  it('can parse while-loops inside group', () => {
    const example = stripStartEmptyLines(`
activityDiagram
partition #aabb88 Inner {
  while (data available?) is (available)
    :read data;
  endwhile (no)
}
end
`)
    parse(example)
    const ir = db.getDiagramIR()
    // console.log('ir', JSON.stringify(ir, null, 2))
    expect(ir.steps[0]).toMatchObject({
      type: 'group',
      value: {
        id: 'id-1',
        type: 'group',
        name: 'Inner',
        groupType: 'partition',
        label: 'Inner',
        background: '#aabb88',
        children: [
          {
            type: 'while',
            value: {
              id: 'id-2',
              message: 'data available?',
              children: [
                {
                  type: 'action',
                  value: {
                    actionType: 'normal',
                    message: 'read data',
                    id: 'id-3',
                  },
                  parentId: 'id-2',
                },
              ],
              confirmLabel: 'available',
              denyLabel: 'no',
            },
            parentId: 'id-1',
          },
        ],
      },
    })
  })

  it('can parse conditions inside group', () => {
    const example = stripStartEmptyLines(`
activityDiagram
group Init {
  if (diagram registered ?) then
    :get implementation;
  else (no)
    :print error;
  endif
}
`)
    parse(example)
    const ir = db.getDiagramIR()
    // console.log('ir', JSON.stringify(ir, null, 2))
    expect(ir.steps[0].value.children).toMatchObject([
      {
        type: 'condition',
        value: {
          id: 'id-2',
          message: 'diagram registered ?',
          then: {
            children: [
              {
                type: 'action',
                value: {
                  actionType: 'normal',
                  message: 'get implementation',
                  id: 'id-3',
                },
                parentId: 'id-2',
              },
            ],
          },
          else: {
            children: [
              {
                type: 'action',
                value: {
                  actionType: 'normal',
                  message: 'print error',
                  id: 'id-4',
                },
                parentId: 'id-2',
              },
            ],
          },
        },
        parentId: 'id-1',
      },
    ])
  })

  it('can parse nested groups', () => {
    const example = stripStartEmptyLines(`
activityDiagram
group #eeeeee "Init phase" {
  partition Inner {
    :Text;
  }
}
`)
    parse(example)
    const ir = db.getDiagramIR()
    // console.log('ir', JSON.stringify(ir, null, 2))
    expect(ir.steps[0]).toMatchObject({
      type: 'group',
      value: {
        id: 'id-1',
        type: 'group',
        name: 'Init phase',
        groupType: 'group',
        label: 'Init phase',
        background: '#eeeeee',
        children: [
          {
            type: 'group',
            value: {
              id: 'id-2',
              type: 'group',
              name: 'Inner',
              groupType: 'partition',
              label: 'Inner',
              background: null,
              children: [
                {
                  type: 'action',
                  value: {
                    actionType: 'normal',
                    message: 'Text',
                    id: 'id-3',
                  },
                  parentId: 'id-2',
                },
              ],
              parent: 'Init phase',
            },
            parentId: 'id-1',
          },
        ],
      },
    })
  })

  it('can parse switch case sentence', () => {
    const example = stripStartEmptyLines(`
activityDiagram
  switch (test?)
  case ( condition A )
    :Text 1;
  case ( condition B )
    :Text 2;
    :Text 3;
  endswitch
`)
    parse(example)
    const ir = db.getDiagramIR()
    // console.log('ir', JSON.stringify(ir, null, 2))
    expect(ir.steps[0]).toMatchObject({
      type: 'switch',
      value: {
        id: 'id-1',
        message: 'test?',
        children: [
          {
            type: 'case',
            value: {
              id: 'id-2',
              confirmLabel: 'condition A',
              children: [
                {
                  type: 'action',
                  value: {
                    actionType: 'normal',
                    message: 'Text 1',
                    id: 'id-3',
                  },
                  parentId: 'id-2',
                },
              ],
            },
            parentId: 'id-1',
          },
          {
            type: 'case',
            value: {
              id: 'id-4',
              confirmLabel: 'condition B',
              children: [
                {
                  type: 'action',
                  value: {
                    actionType: 'normal',
                    message: 'Text 2',
                    id: 'id-5',
                  },
                  parentId: 'id-4',
                },
                {
                  type: 'action',
                  value: {
                    actionType: 'normal',
                    message: 'Text 3',
                    id: 'id-6',
                  },
                  parentId: 'id-4',
                },
              ],
            },
            parentId: 'id-1',
          },
        ],
      },
    })
  })

  it('can parse arrow statement', () => {
    const example = stripStartEmptyLines(`
activityDiagram
  :Text 1;
  -> Arrow label;
`)
    parse(example)
    const ir = db.getDiagramIR()
    // console.log('ir', JSON.stringify(ir, null, 2))
    expect(ir).toMatchObject({
      steps: [
        {
          type: 'action',
          value: {
            actionType: 'normal',
            message: 'Text 1',
            id: 'id-1',
          },
        },
      ],
      arrowLabels: [
        {
          id: 'id-2',
          type: 'arrowLabel',
          text: 'Arrow label',
          target: 'id-1',
        },
      ],
    })
  })

  it('can parse fork sentence', () => {
    const example = stripStartEmptyLines(`
activityDiagram
  fork
    :action 1;
  forkagain
    :action 2;
  endfork
`)
    parse(example)
    const ir = db.getDiagramIR()
    // console.log('ir', JSON.stringify(ir, null, 2))
    expect(ir.steps).toMatchObject([
      {
        type: 'fork',
        value: {
          id: 'id-1',
          branches: [
            {
              type: 'forkBranch',
              value: {
                id: 'id-2',
                children: [
                  {
                    type: 'action',
                    value: {
                      actionType: 'normal',
                      message: 'action 1',
                      id: 'id-3',
                    },
                    parentId: 'id-2',
                  },
                ],
              },
              parentId: 'id-1',
            },
            {
              type: 'forkBranch',
              value: {
                id: 'id-4',
                children: [
                  {
                    type: 'action',
                    value: {
                      actionType: 'normal',
                      message: 'action 2',
                      id: 'id-5',
                    },
                    parentId: 'id-4',
                  },
                ],
              },
              parentId: 'id-1',
            },
          ],
        },
      },
    ])
  })

  it('can parse fork with end merge', () => {
    const example = stripStartEmptyLines(`
activityDiagram
  fork
    :action 1;
    :action 11;
  forkagain
    :action 2;
  endmerge
`)
    parse(example)
    const ir = db.getDiagramIR()
    // console.log('ir', JSON.stringify(ir, null, 2))
    expect(ir.steps[0].value.shouldMerge).toBeTruthy()
  })

  it('can parse detach and kill', () => {
    const example = stripStartEmptyLines(`
activityDiagram
  fork
    :action 1;
    detach
  forkagain
    :action 2;
    kill
  endfork
`)
    parse(example)
    const ir = db.getDiagramIR()
    // console.log('ir', JSON.stringify(ir, null, 2))
    expect(ir.steps[0].value.branches[0].value.children[1]).toMatchObject({
      type: 'keyword',
      value: {
        label: 'detach',
      },
    })
    expect(ir.steps[0].value.branches[1].value.children[1]).toMatchObject({
      type: 'keyword',
      value: {
        label: 'kill',
      },
    })
  })

  it('can parse repeat loop', () => {
    const example = stripStartEmptyLines(`
activityDiagram
repeat
  :a;
repeatwhile (data available) is (yes) not (no)
`)
    parse(example)
    const ir = db.getDiagramIR()
    // console.log('ir', JSON.stringify(ir, null, 2))
    expect(ir.steps[0]).toMatchObject({
      type: 'repeat',
      value: {
        id: 'id-1',
        message: 'data available',
        children: [
          {
            type: 'action',
            value: {
              actionType: 'normal',
              message: 'a',
              id: 'id-2',
            },
            parentId: 'id-1',
          },
        ],
        confirmLabel: 'yes',
        denyLabel: 'no',
      },
    })
  })

  it('can parse repeat loop that has first action', () => {
    const example = stripStartEmptyLines(`
  activityDiagram
  repeat :in a loop;
    :a;
  repeatwhile (data available) is (yes)
  `)
    parse(example)
    const ir = db.getDiagramIR()
    // console.log('ir', JSON.stringify(ir, null, 2))
    expect(ir.steps[0]).toMatchObject({
      type: 'repeat',
      value: {
        id: 'id-1',
        message: 'data available',
        children: [
          {
            type: 'action',
            value: {
              actionType: 'normal',
              message: 'a',
              id: 'id-2',
            },
            parentId: 'id-1',
          },
        ],
        confirmLabel: 'yes',
        firstAction: {
          actionType: 'normal',
          message: 'in a loop',
        },
      },
    })
  })

  it('can parse title', () => {
    const example = stripStartEmptyLines(`
  activityDiagram
  title: Hello
  :do something;
  `)
    parse(example)
    const ir = db.getDiagramIR()
    expect(ir.title).toEqual('Hello')
  })

  it('can parse quoted word in action', () => {
    const example = stripStartEmptyLines(`
  activityDiagram
    :"for (var i = 0; i <= n; i++)";
      `)
    parse(example)
    const ir = db.getDiagramIR()
    expect(ir.steps[0].value.message).toEqual('for (var i = 0; i <= n; i++)')
  })

  it('keeps swimlanes empty and omits laneId for diagrams without swimlanes', () => {
    const example = stripStartEmptyLines(`
activityDiagram
start
:Only action;
end
`)
    parse(example)
    const ir = db.getDiagramIR()
    expect(ir.swimlanes).toEqual([])
    expect(ir.steps[0]).not.toHaveProperty('laneId')
    expect(ir.steps[1]).not.toHaveProperty('laneId')
  })

  it('can parse plain, quoted, and colored swimlanes preserving first color and order', () => {
    const example = stripStartEmptyLines(`
activityDiagram
|Client|
|#ffeedd|API Server|
|"Payment | Gateway"|
|lightblue|Audit|
|Client|
start
:Send request;
|#000000|API Server|
:Handle request;
|Team #1|
:Review;
end
`)
    parse(example)
    const ir = db.getDiagramIR()
    expect(ir.swimlanes).toEqual([
      { id: 'lane-0', name: 'Client' },
      { id: 'lane-1', name: 'API Server', color: '#ffeedd' },
      { id: 'lane-2', name: 'Payment | Gateway' },
      { id: 'lane-3', name: 'Audit', color: 'lightblue' },
      { id: 'lane-4', name: 'Team #1' },
    ])
    expect(ir.steps[0].laneId).toBe('lane-0')
    expect(ir.steps[1].laneId).toBe('lane-0')
    expect(ir.steps[2].laneId).toBe('lane-1')
    expect(ir.steps[3].laneId).toBe('lane-4')
    expect(ir.steps[4].laneId).toBe('lane-4')
  })

  it('inherits and restores lane across control-flow blocks without sibling leakage', () => {
    const example = stripStartEmptyLines(`
activityDiagram
|Client|
:Start;
if (ok?) then (yes)
  |Server|
  :Process;
else (no)
  :Retry;
endif
:After if;
switch (kind)
case (a)
  |Worker|
  :Job A;
case (b)
  :Job B;
endswitch
:After switch;
while (more?) is (yes)
  |Server|
  :Loop step;
endwhile (no)
:After while;
fork
  |Server|
  :Parallel 1;
forkagain
  :Parallel 2;
endfork
:After fork;
`)
    parse(example)
    const ir = db.getDiagramIR()
    const [startAction, ifStep, afterIf, switchStep, afterSwitch, whileStep, afterWhile, forkStep, afterFork] = ir.steps

    expect(startAction.laneId).toBe('lane-0')
    expect(ifStep.laneId).toBe('lane-0')
    expect(ifStep.value.then.children[0].laneId).toBe('lane-1')
    expect(ifStep.value.else.children[0].laneId).toBe('lane-0')
    expect(afterIf.laneId).toBe('lane-0')

    expect(switchStep.laneId).toBe('lane-0')
    expect(switchStep.value.children[0].value.children[0].laneId).toBe('lane-2')
    expect(switchStep.value.children[1].value.children[0].laneId).toBe('lane-0')
    expect(afterSwitch.laneId).toBe('lane-0')

    expect(whileStep.laneId).toBe('lane-0')
    expect(whileStep.value.children[0].laneId).toBe('lane-1')
    expect(afterWhile.laneId).toBe('lane-0')

    expect(forkStep.laneId).toBe('lane-0')
    expect(forkStep.value.branches[0].value.children[0].laneId).toBe('lane-1')
    expect(forkStep.value.branches[1].value.children[0].laneId).toBe('lane-0')
    expect(afterFork.laneId).toBe('lane-0')
  })

  it('keeps phases empty and omits phaseId when no phase is declared', () => {
    const example = stripStartEmptyLines(`
activityDiagram
|Client|
:Action;
`)
    parse(example)
    const ir = db.getDiagramIR()
    expect(ir.phases).toEqual([])
    expect(ir.steps[0]).not.toHaveProperty('phaseId')
  })

  it('parses orthogonal phases independently of swimlanes and restores both across control flow', () => {
    const example = stripStartEmptyLines(`
activityDiagram
|Client|
|Server|
== #eef6ff | Intake ==
== "Fulfillment" ==
|Client|
== Intake ==
:Submit;
|Server|
:Validate;
if (ok?) then (yes)
  == Fulfillment ==
  :Ship;
else (no)
  :Reject;
endif
:After;
`)
    parse(example)
    const ir = db.getDiagramIR()
    expect(ir.phases).toEqual([
      { id: 'phase-0', name: 'Intake', color: '#eef6ff' },
      { id: 'phase-1', name: 'Fulfillment' },
    ])
    const [submit, validate, cond, after] = ir.steps
    expect(submit).toMatchObject({ laneId: 'lane-0', phaseId: 'phase-0' })
    expect(validate).toMatchObject({ laneId: 'lane-1', phaseId: 'phase-0' })
    expect(cond).toMatchObject({ laneId: 'lane-1', phaseId: 'phase-0' })
    expect(cond.value.then.children[0]).toMatchObject({ laneId: 'lane-1', phaseId: 'phase-1' })
    expect(cond.value.else.children[0]).toMatchObject({ laneId: 'lane-1', phaseId: 'phase-0' })
    expect(after).toMatchObject({ laneId: 'lane-1', phaseId: 'phase-0' })
  })

  it('preserves == and | characters inside ordinary activity text and conditions', () => {
    const example = stripStartEmptyLines(`
activityDiagram
if (a == b) then (yes)
  :Read a | b;
else (no)
  :Keep x == y;
endif
`)
    parse(example)
    const ir = db.getDiagramIR()
    expect(ir.swimlanes).toEqual([])
    expect(ir.phases).toEqual([])
    expect(ir.steps[0].value.message).toBe('a == b')
    expect(ir.steps[0].value.then.children[0].value.message).toBe('Read a | b')
    expect(ir.steps[0].value.else.children[0].value.message).toBe('Keep x == y')
  })
})
