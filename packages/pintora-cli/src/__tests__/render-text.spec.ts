/**
 * @jest-environment node
 */
import { execFileSync } from 'node:child_process'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { render, renderToText } from '../render'
import { TEXT_MIME_TYPE } from '../const'

const ANSI_SGR_RE = new RegExp(`${String.fromCharCode(0x1b)}\\[[0-9;]*m`)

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

  it('forwards colorMode to plain-text rendering and omits ANSI codes by default', async () => {
    const dotCode = `
dotDiagram
digraph G {
  A -> B [label="go"]
}
`
    const plain = await renderToText({ code: dotCode })
    expect(plain).not.toMatch(ANSI_SGR_RE)

    const colored = await renderToText({ code: dotCode, colorMode: 'ansi16' })
    expect(colored).toMatch(ANSI_SGR_RE)
    expect(colored).toContain('A')
    expect(colored).toContain('B')
  })

  it('supports --text-color in CLI and honors NO_COLOR', () => {
    const cliPath = path.resolve(__dirname, '../../lib/cli.js')
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pintora-cli-text-color-'))
    const inputPath = path.join(tmpDir, 'diagram.pintora')
    const coloredOut = path.join(tmpDir, 'colored.txt')
    const noColorOut = path.join(tmpDir, 'no-color.txt')
    const envWithoutNoColor = { ...process.env }
    delete envWithoutNoColor.NO_COLOR

    try {
      fs.writeFileSync(
        inputPath,
        `dotDiagram
digraph G {
  A -> B [label="go"]
}
`,
      )

      execFileSync(process.execPath, [cliPath, 'render', '-i', inputPath, '-o', coloredOut, '--text-color', 'ansi16'], {
        env: envWithoutNoColor,
      })
      const coloredText = fs.readFileSync(coloredOut, 'utf8')
      expect(coloredText).toMatch(ANSI_SGR_RE)

      execFileSync(process.execPath, [cliPath, 'render', '-i', inputPath, '-o', noColorOut, '--text-color', 'ansi16'], {
        env: { ...envWithoutNoColor, NO_COLOR: '1' },
      })
      const noColorText = fs.readFileSync(noColorOut, 'utf8')
      expect(noColorText).not.toMatch(ANSI_SGR_RE)
      expect(noColorText).toContain('A')
      expect(noColorText).toContain('B')
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true })
    }
  })
})
