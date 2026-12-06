/**
 * @jest-environment node
 */
import { diagramRegistry, renderToText } from '@pintora/core'
import { classDiagram } from '../index'

describe('classTextArtist (zero-DOM)', () => {
  beforeAll(() => {
    diagramRegistry.registerDiagram('class', classDiagram)
  })

  it('renders classes, annotations, fields, methods, relations, multiplicities, and notes in unicode and ascii without DOM', () => {
    expect(typeof (globalThis as any).document).toBe('undefined')

    const code = `
classDiagram
  title: Domain Model
  class Animal {
    <<abstract>>
    +String name
    +eat()
  }
  class Dog {
    +bark()
  }
  note right of Dog : Good boy
  Dog --|> Animal : extends
`
    const uni = renderToText(code)
    expect(uni).toContain('Domain Model')
    expect(uni).toContain('<<abstract>>')
    expect(uni).toContain('Animal')
    expect(uni).toContain('+String name')
    expect(uni).toContain('+eat()')
    expect(uni).toContain('Dog')
    expect(uni).toContain('+bark()')
    expect(uni).toContain('Good boy')
    expect(uni).toContain('extends')
    expect(uni).toContain('├')

    const asc = renderToText(code, { charset: 'ascii' })
    expect(asc).toContain('Animal')
    expect(asc).toContain('Good boy')
    expect(asc).toContain('+')
    expect(asc).not.toMatch(/[┌┐└┘─│╭╮╰╯]/)
  })

  it('groups namespaced classes into namespace group frames', () => {
    const code = `
classDiagram
  class Core.Models.User {
    +String id
  }
  class Core.Models.Order
  Core.Models.User --> Core.Models.Order : owns
`
    const uni = renderToText(code)
    expect(uni).toContain('Core.Models')
    expect(uni).toContain('User')
    expect(uni).toContain('Order')
    expect(uni).toContain('owns')
  })

  it('distinguishes inheritance triangle from association arrow in ascii charset', () => {
    const code = `
classDiagram
  @param layoutDirection LR
  class Base
  class Child
  class Target
  Base <|-- Child
  Child --> Target
`
    const asc = renderToText(code, { charset: 'ascii' })
    expect(asc).toContain('|>')
    expect(asc).toContain('->')
    expect(asc).not.toMatch(/[┌┐└┘─│▶◀▷◁]/)
  })
})
