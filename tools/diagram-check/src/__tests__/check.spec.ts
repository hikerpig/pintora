import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { runCheck } from '../commands/check'

describe('runCheck', () => {
  it('passes zero-DOM text check for all 25 registered cases', async () => {
    const result = await runCheck({
      cwd: process.cwd(),
      target: 'text',
      suite: 'all',
    })

    expect(result.target).toBe('text')
    expect(result.total).toBe(25)
    expect(result.fail).toBe(0)
    expect(result.findings).toEqual([])
    expect(result.status).toBe('ok')
  })

  it('writes svg, text, and parity artifacts for --target both', async () => {
    const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pintora-diagram-check-both-'))
    const result = await runCheck({
      cwd: process.cwd(),
      target: 'both',
      caseId: 'er.relationship-spacing-01',
      outDir,
    })

    expect(result.status).not.toBe('fail')
    expect(fs.existsSync(path.join(outDir, 'render.svg'))).toBe(true)
    expect(fs.existsSync(path.join(outDir, 'render.txt'))).toBe(true)
    expect(fs.existsSync(path.join(outDir, 'parity.json'))).toBe(true)
    expect(fs.existsSync(path.join(outDir, 'findings.json'))).toBe(true)
    expect(fs.existsSync(path.join(outDir, 'ascii-findings.json'))).toBe(true)
  })
})
