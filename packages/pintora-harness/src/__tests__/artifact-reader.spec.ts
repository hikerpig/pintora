import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { readHarnessArtifacts } from '../summary/artifact-reader'

describe('readHarnessArtifacts', () => {
  it('reads required metrics and findings and records optional artifacts', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pintora-summary-artifacts-'))
    const metrics = { viewBox: { x: 0, y: 0, width: 100, height: 80 } }
    const findings = [{ id: 'finding-1', message: 'unexpected shape' }]
    fs.writeFileSync(path.join(dir, 'metrics.json'), JSON.stringify(metrics))
    fs.writeFileSync(path.join(dir, 'findings.json'), JSON.stringify(findings))
    fs.writeFileSync(path.join(dir, 'render.svg'), '<svg></svg>')
    fs.writeFileSync(path.join(dir, 'browser.png'), 'png')

    const result = readHarnessArtifacts({ artifactsDir: dir })

    expect(result.metrics).toEqual(metrics)
    expect(result.findings).toEqual(findings)
    expect(result.artifacts.metrics).toBe('metrics.json')
    expect(result.artifacts.findings).toBe('findings.json')
    expect(result.artifacts.svg).toBe('render.svg')
    expect(result.artifacts.browser_png).toBe('browser.png')
  })

  it('returns null for missing optional artifacts', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pintora-summary-artifacts-'))
    fs.writeFileSync(path.join(dir, 'metrics.json'), JSON.stringify({}))
    fs.writeFileSync(path.join(dir, 'findings.json'), JSON.stringify([]))

    const result = readHarnessArtifacts({ artifactsDir: dir })

    expect(result.artifacts.svg).toBeNull()
    expect(result.artifacts.png).toBeNull()
    expect(result.artifacts.browser_png).toBeNull()
    expect(result.artifacts.dom_html).toBeNull()
  })

  it('throws when metrics.json is missing', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pintora-summary-artifacts-'))
    fs.writeFileSync(path.join(dir, 'findings.json'), JSON.stringify([]))

    expect(() => readHarnessArtifacts({ artifactsDir: dir })).toThrow('Missing required artifact: metrics.json')
  })

  it('throws when findings.json is missing', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pintora-summary-artifacts-'))
    fs.writeFileSync(path.join(dir, 'metrics.json'), JSON.stringify({}))

    expect(() => readHarnessArtifacts({ artifactsDir: dir })).toThrow('Missing required artifact: findings.json')
  })

  it('throws when findings.json does not contain an array', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pintora-summary-artifacts-'))
    fs.writeFileSync(path.join(dir, 'metrics.json'), JSON.stringify({}))
    fs.writeFileSync(path.join(dir, 'findings.json'), JSON.stringify({ message: 'not an array' }))

    expect(() => readHarnessArtifacts({ artifactsDir: dir })).toThrow(
      'Invalid findings artifact: expected findings.json to contain an array',
    )
  })

  it('throws when metrics.json does not contain an object', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pintora-summary-artifacts-'))
    fs.writeFileSync(path.join(dir, 'metrics.json'), JSON.stringify([]))
    fs.writeFileSync(path.join(dir, 'findings.json'), JSON.stringify([]))

    expect(() => readHarnessArtifacts({ artifactsDir: dir })).toThrow(
      'Invalid metrics artifact: expected metrics.json to contain an object',
    )
  })

  it('supports text-only artifacts and folds ascii-findings + parity failures in both mode', () => {
    const textDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pintora-summary-text-only-'))
    fs.writeFileSync(path.join(textDir, 'render.txt'), '┌─┐\n│A│\n└─┘')
    fs.writeFileSync(path.join(textDir, 'ascii-metrics.json'), JSON.stringify({ lineCount: 3, maxDisplayWidth: 3 }))
    fs.writeFileSync(path.join(textDir, 'ascii-findings.json'), JSON.stringify([]))

    const textOnly = readHarnessArtifacts({ artifactsDir: textDir })
    expect(textOnly.artifacts.svg).toBeNull()
    expect(textOnly.artifacts.metrics).toBe('ascii-metrics.json')
    expect(textOnly.artifacts.findings).toBe('ascii-findings.json')
    expect(textOnly.artifacts.text).toBe('render.txt')

    const bothDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pintora-summary-both-'))
    fs.writeFileSync(
      path.join(bothDir, 'metrics.json'),
      JSON.stringify({ viewBox: { x: 0, y: 0, width: 10, height: 10 } }),
    )
    fs.writeFileSync(path.join(bothDir, 'findings.json'), JSON.stringify([]))
    fs.writeFileSync(
      path.join(bothDir, 'ascii-findings.json'),
      JSON.stringify([{ id: 'warn-1', severity: 'warning', message: 'ascii warn' }]),
    )
    fs.writeFileSync(
      path.join(bothDir, 'parity.json'),
      JSON.stringify({
        ok: false,
        expectedLabels: ['Alpha'],
        missingInSvg: [],
        missingInUnicode: ['Alpha'],
        missingInAscii: [],
        malformedUnicodeCorners: false,
        nonAsciiGlyphsInAsciiOutput: false,
      }),
    )

    const both = readHarnessArtifacts({ artifactsDir: bothDir })
    expect(both.findings.map(f => f.id)).toEqual(['warn-1', 'parity-missing-in-unicode'])
  })
})
