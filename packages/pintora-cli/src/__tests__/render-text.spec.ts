/**
 * @jest-environment node
 */
import { render, renderToText } from '../render'
import { TEXT_MIME_TYPE } from '../const'

describe('@pintora/cli text/plain rendering (zero-DOM)', () => {
  it('renders class and dot diagrams to plain text in unicode and ascii without JSDOM', async () => {
    expect(typeof (globalThis as any).document).toBe('undefined')

    const dotCode = `
dotDiagram
digraph G {
  A -> B [label="go"]
}
`
    const uni = (await render({ code: dotCode, mimeType: TEXT_MIME_TYPE })) as string
    expect(uni).toContain('A')
    expect(uni).toContain('B')
    expect(uni).toContain('go')
    expect(uni).toContain('┌')

    const asc = await renderToText({ code: dotCode, charset: 'ascii' })
    expect(asc).toContain('A')
    expect(asc).toContain('B')
    expect(asc).toContain('+')
    expect(asc).not.toMatch(/[┌┐└┘─│▼▶]/)
  })
})
