import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { runHarnessCase } from '../orchestration/run-case'

describe('runHarnessCase e2e', () => {
  it('runs a registry case through render, inspect, and summary', async () => {
    const artifactsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pintora-harness-run-case-'))

    const result = await runHarnessCase({
      cwd: process.cwd(),
      caseId: 'er.relationship-spacing-01',
      artifactsDir,
      enableCaptureBrowser: false,
    })

    expect(result.status).toBe('suspicious')
    expect(fs.existsSync(path.join(artifactsDir, 'render.svg'))).toBe(true)
    expect(fs.existsSync(path.join(artifactsDir, 'metrics.json'))).toBe(true)
    expect(fs.existsSync(path.join(artifactsDir, 'findings.json'))).toBe(true)
    expect(fs.existsSync(path.join(artifactsDir, 'summary.json'))).toBe(true)
  })

  it('supports target=text without DOM SVG rendering and target=both with parity.json', async () => {
    const textDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pintora-harness-run-case-text-'))
    const textResult = await runHarnessCase({
      cwd: process.cwd(),
      caseId: 'class.multi-rank-detour-ascii-01',
      artifactsDir: textDir,
      enableCaptureBrowser: false,
      target: 'text',
    })

    expect(textResult.status).toBe('ok')
    expect(textResult.nextAction).toBe('done')
    expect(fs.existsSync(path.join(textDir, 'render.txt'))).toBe(true)
    expect(fs.existsSync(path.join(textDir, 'ascii-metrics.json'))).toBe(true)
    expect(fs.existsSync(path.join(textDir, 'ascii-findings.json'))).toBe(true)
    expect(fs.existsSync(path.join(textDir, 'render.svg'))).toBe(false)

    const bothDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pintora-harness-run-case-both-'))
    const bothResult = await runHarnessCase({
      cwd: process.cwd(),
      caseId: 'class.multi-rank-detour-ascii-01',
      artifactsDir: bothDir,
      enableCaptureBrowser: false,
      target: 'both',
    })

    expect(bothResult.status).toBe('ok')
    expect(fs.existsSync(path.join(bothDir, 'render.svg'))).toBe(true)
    expect(fs.existsSync(path.join(bothDir, 'render.txt'))).toBe(true)
    expect(fs.existsSync(path.join(bothDir, 'parity.json'))).toBe(true)
    const summary = JSON.parse(fs.readFileSync(path.join(bothDir, 'summary.json'), 'utf8'))
    expect(summary.pipeline).toEqual(
      expect.arrayContaining(['render-svg', 'inspect-svg', 'render-ascii', 'inspect-ascii', 'check-parity']),
    )
  })
})
