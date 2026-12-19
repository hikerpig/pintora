import { checkSvgTextLabelParity, containsExpectedLabel, extractExpectedDomainLabels } from '../inspection/label-parity'
import {
  renderDiagramAscii as renderHarnessAscii,
  renderDiagramSvg as renderHarnessSvg,
} from '../rendering/render-adapter'

const DIAGRAM_SAMPLES: Array<{ type: string; code: string }> = [
  {
    type: 'sequence',
    code: `
sequenceDiagram
  title: Auth Flow
  participant Client
  participant Server
  Client->>Server: login
  Server-->>Client: token
`,
  },
  {
    type: 'er',
    code: `
erDiagram
  USER {
    int id PK
    string email UK
  }
  ORDER {
    int order_id PK
  }
  USER ||--o{ ORDER : places
`,
  },
  {
    type: 'component',
    code: `
componentDiagram
  package "Backend" {
    [API]
    () HTTP
  }
  [Client] --> HTTP : calls
  HTTP --> [API]
`,
  },
  {
    type: 'activity',
    code: `
activityDiagram
  start
  :Check Input;
  if (valid?) then
    :Process;
  else (no)
    :Reject;
  endif
  end
`,
  },
  {
    type: 'mindmap',
    code: `
mindmap
  title: Roadmap
  + Core
  ++ Text Engine
  -- Docs
`,
  },
  {
    type: 'gantt',
    code: `
gantt
  title Release
  dateFormat YYYY-MM-DD
  axisFormat MM-DD
  section Build
  "Spec" : done, t1, 2022-02-17, 2d
  "Code" : t2, 2022-02-19, 2d
`,
  },
  {
    type: 'dot',
    code: `
dotDiagram
digraph G {
  A [label="Start"]
  B [label="Finish"]
  A -> B [label="step"]
}
`,
  },
  {
    type: 'class',
    code: `
classDiagram
  title: Entities
  class Core.Animal {
    +String name
    +eat()
  }
  class Pets.Dog {
    +bark()
  }
  Pets.Dog --|> Core.Animal : extends
`,
  },
]

describe('checkSvgTextLabelParity (all 8 diagrams)', () => {
  it.each(DIAGRAM_SAMPLES)(
    'maintains SVG vs Unicode vs ASCII label parity for $type diagrams',
    async ({ type, code }) => {
      const [svg, asciiRes] = await Promise.all([renderHarnessSvg({ code }), renderHarnessAscii({ code })])

      const result = checkSvgTextLabelParity({
        diagramType: type,
        diagramIR: asciiRes.diagramIR,
        svg,
        unicodeText: asciiRes.text,
        asciiText: asciiRes.asciiText,
      })

      expect(result.expectedLabels.length).toBeGreaterThan(0)
      expect(result.missingInSvg).toEqual([])
      expect(result.missingInUnicode).toEqual([])
      expect(result.missingInAscii).toEqual([])
      expect(result.malformedUnicodeCorners).toBe(false)
      expect(result.nonAsciiGlyphsInAsciiOutput).toBe(false)
      expect(result.ok).toBe(true)
    },
  )

  it('uses display-column indexing for hasMalformedCorner on CJK rows', () => {
    const cleanCjk = [
      '┌──────────┐',
      '│ 客户信息 │──',
      '└────┬─────┘',
      '     │',
      '┌────┴─────┐',
      '│  Order   │',
      '└──────────┘',
    ].join('\n')

    const cleanResult = checkSvgTextLabelParity({
      diagramType: 'er',
      diagramIR: null,
      svg: '',
      unicodeText: cleanCjk,
      asciiText: 'Order',
    })
    expect(cleanResult.malformedUnicodeCorners).toBe(false)

    const brokenCjk = ['  客户信息 │──', '           │'].join('\n')
    const brokenResult = checkSvgTextLabelParity({
      diagramType: 'er',
      diagramIR: null,
      svg: '',
      unicodeText: brokenCjk,
      asciiText: 'Order',
    })
    expect(brokenResult.malformedUnicodeCorners).toBe(true)
  })

  it('uses token-boundary matching for short ASCII labels and extracts extended labels', () => {
    expect(containsExpectedLabel('API ISA Order', 'A')).toBe(false)
    expect(containsExpectedLabel('A -> B', 'A')).toBe(true)
    expect(containsExpectedLabel('客户订单', '客户')).toBe(true)

    const classLabels = extractExpectedDomainLabels('class', {
      classes: { 'Billing.A': { name: 'A', namespace: 'Billing' }, B: { name: 'B' } },
      relations: [{ label: 'uses', labelLeft: '1', labelRight: '0..*' }],
    })
    expect(classLabels).toEqual(expect.arrayContaining(['Billing', '1', '0..*', 'uses']))

    const compLabels = extractExpectedDomainLabels('component', {
      groups: { g1: { name: 'Backend', groupType: 'package' } },
    })
    expect(compLabels).toEqual(expect.arrayContaining(['Backend', 'package']))

    const actLabels = extractExpectedDomainLabels('activity', {
      steps: [
        {
          type: 'condition',
          value: {
            message: 'ok?',
            then: { label: 'pass', children: [] },
            else: { label: 'fail', children: [] },
          },
        },
        {
          type: 'while',
          value: { message: 'retry?', confirmLabel: 'again', denyLabel: 'done', children: [] },
        },
      ],
      arrowLabels: [{ target: 's1', text: 'next' }],
    })
    expect(actLabels).toEqual(expect.arrayContaining(['pass', 'fail', 'again', 'done', 'next']))
  })
})
