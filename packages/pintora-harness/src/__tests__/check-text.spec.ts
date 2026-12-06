import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { runHarnessCheckText } from '../orchestration/check-text'

describe('runHarnessCheckText (Tier 1 inner loop)', () => {
  it('checks a single registry case and writes artifacts when outDir is supplied', async () => {
    const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pintora-harness-check-text-'))
    const result = await runHarnessCheckText({
      cwd: process.cwd(),
      caseId: 'class.multi-rank-detour-ascii-01',
      outDir,
    })

    expect(result.status).toBe('ok')
    expect(result.totalCases).toBe(1)
    expect(result.failedCases).toBe(0)
    expect(fs.existsSync(path.join(outDir, 'render.txt'))).toBe(true)
    expect(fs.existsSync(path.join(outDir, 'render.ascii.txt'))).toBe(true)
    expect(fs.existsSync(path.join(outDir, 'plan.json'))).toBe(true)
    expect(fs.existsSync(path.join(outDir, 'ascii-findings.json'))).toBe(true)
  })

  it('passes all 8/8 diagram types under --suite all', async () => {
    const result = await runHarnessCheckText({
      cwd: process.cwd(),
      suite: 'all',
    })

    expect(result.status).toBe('ok')
    expect(result.totalCases).toBe(18)
    expect(result.failedCases).toBe(0)
    expect(result.findings).toEqual([])
  })
})
