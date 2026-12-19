import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { runCompare } from '../commands/compare'
import { writeSideBySidePack } from '../compare/side-by-side'

describe('compare / side-by-side pack', () => {
  it('writes comparison.html and ascii-preview.svg from rendered inputs', () => {
    const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pintora-compare-pack-'))
    const res = writeSideBySidePack({
      outDir,
      caseId: 'er.sample-01',
      diagramType: 'er',
      status: 'suspicious',
      svgContent: '<svg viewBox="0 0 10 10"></svg>',
      renderTxt: ['┌───┐', '│ A │', '└───┘'].join('\n'),
      findings: [
        {
          id: 'ascii-label-collision',
          severity: 'warning',
          message: 'Label overlap',
          ownerHint: 'diagram-text-artist',
          cell: { x: 2, y: 1 },
          crop: ['│ A │'],
        },
      ],
    })

    expect(res.hasAsciiPreview).toBe(true)
    expect(res.artifacts).toEqual(['ascii-preview.svg', 'comparison.html'])
    const html = fs.readFileSync(path.join(outDir, 'comparison.html'), 'utf8')
    expect(html).toContain('Side-by-Side Visual Comparison')
    expect(html).toContain('er.sample-01')
    expect(html).toContain('ascii-label-collision')
    expect(html).toContain('(2, 1)')
  })

  it('builds a comparison pack from existing artifacts directory', async () => {
    const artifactsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pintora-compare-src-'))
    const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pintora-compare-out-'))
    fs.writeFileSync(path.join(artifactsDir, 'render.svg'), '<svg viewBox="0 0 10 10"></svg>')
    fs.writeFileSync(path.join(artifactsDir, 'render.txt'), '┌─┐\n│A│\n└─┘')
    fs.writeFileSync(path.join(artifactsDir, 'findings.json'), JSON.stringify([]))

    const res = await runCompare({
      cwd: process.cwd(),
      artifactsDir,
      outDir,
      caseId: 'sample',
    })

    expect(res.status).toBe('ok')
    expect(res.mode).toBe('from-artifacts')
    expect(fs.existsSync(path.join(outDir, 'comparison.html'))).toBe(true)
    expect(fs.existsSync(path.join(outDir, 'ascii-preview.svg'))).toBe(true)
  })
})
