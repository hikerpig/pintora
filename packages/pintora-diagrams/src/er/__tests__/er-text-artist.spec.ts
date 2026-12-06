/**
 * @jest-environment node
 */
import { diagramRegistry, renderToText } from '@pintora/core'
import { erDiagram } from '../index'

describe('erTextArtist (zero-DOM)', () => {
  beforeAll(() => {
    diagramRegistry.registerDiagram('er', erDiagram)
  })

  it('renders entities, attributes, cardinalities, and inheritances in unicode and ascii without DOM', () => {
    expect(typeof (globalThis as any).document).toBe('undefined')

    const code = `
erDiagram
  CUSTOMER {
    int id PK
    string email UK
  }
  ORDER {
    int order_id PK
  }
  VIP_CUSTOMER {
    int level
  }
  CUSTOMER ||--o{ ORDER : places
  CUSTOMER inherit VIP_CUSTOMER
`
    const uni = renderToText(code)
    expect(uni).toContain('CUSTOMER')
    expect(uni).toContain('ORDER')
    expect(uni).toContain('VIP_CUSTOMER')
    expect(uni).toContain('places')
    expect(uni).toContain('ISA')
    expect(uni).toContain('email')
    expect(uni).toContain('○')

    const asc = renderToText(code, { charset: 'ascii' })
    expect(asc).toContain('CUSTOMER')
    expect(asc).toContain('ORDER')
    expect(asc).toContain('places')
    expect(asc).not.toMatch(/[┌┐└┘─│○╤╟╢╧]/)
  })
})
