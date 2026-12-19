/**
 * @jest-environment node
 */
import { diagramRegistry, renderToText } from '@pintora/core'
import { EXAMPLES } from '@pintora/test-shared'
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
    expect(asc).not.toMatch(/[┌┐└┘─│○╤╟╢╧═║]/)
  })

  it('distinguishes all 4 standard ER cardinalities in unicode and ascii', () => {
    const code = `
erDiagram
  @param layoutDirection LR
  A ||--|| B : only-one
  A |o--o| C : zero-or-one
  A ||--|{ D : one-or-more
  A ||--o{ E : zero-or-more
`
    const uni = renderToText(code, { charset: 'unicode' })
    expect(uni).toContain('║')
    expect(uni).toContain('○│')
    expect(uni).toContain('│╟')
    expect(uni).toContain('○╟')

    const asc = renderToText(code, { charset: 'ascii' })
    expect(asc).toContain('||')
    expect(asc).toContain('o|')
    expect(asc).toContain('|<')
    expect(asc).toContain('o<')
    expect(asc).not.toMatch(/[┌┐└┘─│○╤╟╢╧═║]/)
  })

  it('bundles multiple ER inheritances targeting the same super-entity onto one shared ISA port', () => {
    const code = `
erDiagram
  CUSTOMER inherit PERSON
  AGENT inherit PERSON
`
    const uni = renderToText(code, { charset: 'unicode' })
    expect(uni).toContain('CUSTOMER')
    expect(uni).toContain('AGENT')
    expect(uni).toContain('PERSON')
    // Both ISA edges converge onto a single ▽ endpoint on PERSON
    expect((uni.match(/▽/g) || []).length).toBe(1)
  })

  it('keeps completes and ISA labels separated on the official ER example', () => {
    const uni = renderToText(EXAMPLES.er.code, { charset: 'unicode' })
    expect(uni).toContain('completes')
    expect((uni.match(/ISA/g) || []).length).toBe(2)
    expect(uni).not.toContain('completes───ISA')
  })
})
