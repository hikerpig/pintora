import { checkSvgTextLabelParity } from '../inspection/label-parity'
import { renderHarnessAscii, renderHarnessSvg } from '../rendering/render-adapter'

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
  class Animal {
    +String name
    +eat()
  }
  class Dog {
    +bark()
  }
  Dog --|> Animal : extends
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
})
