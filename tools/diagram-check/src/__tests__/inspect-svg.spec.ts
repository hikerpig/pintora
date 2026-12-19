import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { runHarnessInspectSvg } from '../inspection/inspect-svg'
import { runCheck } from '../commands/check'

describe('runHarnessInspectSvg', () => {
  it('writes metrics.json and findings.json for a healthy ER case', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pintora-harness-inspect-'))
    const svg = path.join(tmpDir, 'render.svg')
    fs.writeFileSync(
      svg,
      '<svg viewBox="0 0 200 100"><rect x="10" y="10" width="180" height="80" /><text x="30" y="40">PERSON</text></svg>',
    )

    const result = await runHarnessInspectSvg({
      cwd: process.cwd(),
      svgFile: svg,
      caseId: 'er.relationship-spacing-01',
      outDir: tmpDir,
    })

    expect(result.status).toBe('ok')
    expect(fs.existsSync(path.join(tmpDir, 'metrics.json'))).toBe(true)
    expect(fs.existsSync(path.join(tmpDir, 'findings.json'))).toBe(true)
  })

  it('returns suspicious when text is too close to the viewBox edge', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pintora-harness-inspect-'))
    const svg = path.join(tmpDir, 'render.svg')
    fs.writeFileSync(svg, '<svg viewBox="0 0 120 40"><text x="1" y="10">edge</text></svg>')

    const result = await runHarnessInspectSvg({
      cwd: process.cwd(),
      svgFile: svg,
      caseId: 'sequence.lifeline-label-separation-01',
      outDir: tmpDir,
    })

    expect(result.status).toBe('suspicious')
    expect(result.findingCount).toBeGreaterThan(0)
  })

  it('returns fail for an empty svg with viewBox and writes rootChildCount into metrics.json', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pintora-harness-inspect-'))
    const svg = path.join(tmpDir, 'render.svg')
    fs.writeFileSync(svg, '<svg viewBox="0 0 120 40"></svg>')

    const result = await runHarnessInspectSvg({
      cwd: process.cwd(),
      svgFile: svg,
      caseId: 'sequence.lifeline-label-separation-01',
      outDir: tmpDir,
    })

    const metrics = JSON.parse(fs.readFileSync(path.join(tmpDir, 'metrics.json'), 'utf8'))

    expect(result.status).toBe('fail')
    expect(metrics.rootChildCount).toBe(0)
  })

  it('treats svg width and height as a fallback viewport when viewBox is absent', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pintora-harness-inspect-'))
    const svg = path.join(tmpDir, 'render.svg')
    fs.writeFileSync(svg, '<svg width="200" height="100"><text x="30" y="40">PERSON</text></svg>')

    const result = await runHarnessInspectSvg({
      cwd: process.cwd(),
      svgFile: svg,
      caseId: 'er.relationship-spacing-01',
      outDir: tmpDir,
    })

    expect(result.status).toBe('ok')
  })

  it('throws when caseId is unknown', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pintora-harness-inspect-'))
    const svg = path.join(tmpDir, 'render.svg')
    fs.writeFileSync(svg, '<svg viewBox="0 0 120 40"><text x="30" y="20">ok</text></svg>')

    await expect(
      runHarnessInspectSvg({
        cwd: process.cwd(),
        svgFile: svg,
        caseId: 'sequence.missing-case',
        outDir: tmpDir,
      }),
    ).rejects.toThrow('Unknown harness case: sequence.missing-case')
  })

  describe('SVG Manhattan orthogonal rules', () => {
    it('accepts orthogonal L + Q fillet routes and flags diagonal L segments', async () => {
      const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pintora-harness-ortho-ok-'))
      const okSvg = path.join(tmpDir, 'ok.svg')
      fs.writeFileSync(
        okSvg,
        [
          '<svg viewBox="0 0 300 240">',
          '  <g transform="matrix(1,0,0,1,15,15)">',
          '    <rect x="20" y="10" width="80" height="40" fill="#fdb05e" stroke="#333" />',
          '    <rect x="140" y="140" width="80" height="40" fill="#fdb05e" stroke="#333" />',
          '    <path class="class__rel-line" fill="none" stroke="#333" d="M 60 50L 60 89Q 60 95 66 95L 174 95Q 180 95 180 101L 180 140" />',
          '    <text x="60" y="30">A</text>',
          '  </g>',
          '</svg>',
        ].join('\n'),
      )

      const okRes = await runHarnessInspectSvg({
        cwd: process.cwd(),
        svgFile: okSvg,
        outDir: tmpDir,
        ortho: true,
      })
      expect(okRes.status).toBe('ok')
      expect(okRes.findings).toEqual([])

      const badDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pintora-harness-ortho-diag-'))
      const badSvg = path.join(badDir, 'diag.svg')
      fs.writeFileSync(
        badSvg,
        [
          '<svg viewBox="0 0 300 240">',
          '  <rect x="20" y="10" width="80" height="40" fill="#fdb05e" stroke="#333" />',
          '  <rect x="140" y="140" width="80" height="40" fill="#fdb05e" stroke="#333" />',
          '  <path class="class__rel-line" fill="none" stroke="#333" d="M 60 50 L 180 140" />',
          '</svg>',
        ].join('\n'),
      )

      const badRes = await runHarnessInspectSvg({
        cwd: process.cwd(),
        svgFile: badSvg,
        outDir: badDir,
        ortho: true,
      })
      expect(badRes.status).toBe('fail')
      expect(badRes.findings).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ id: 'svg-ortho-non-orthogonal-segment', severity: 'error' }),
        ]),
      )
    })

    it('flags svg-ortho-edge-pierces-node and svg-ortho-collinear-overlap', async () => {
      const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pintora-harness-ortho-pierce-'))
      const svg = path.join(tmpDir, 'pierce.svg')
      fs.writeFileSync(
        svg,
        [
          '<svg viewBox="0 0 300 300">',
          '  <g transform="matrix(1,0,0,1,10,10)">',
          '    <rect x="40" y="10" width="80" height="40" fill="#fdb05e" stroke="#333" />',
          '    <rect x="40" y="100" width="80" height="50" fill="#fdb05e" stroke="#333" />',
          '    <rect x="40" y="210" width="80" height="40" fill="#fdb05e" stroke="#333" />',
          '    <path class="class__rel-line" fill="none" stroke="#333" d="M 80 50 L 80 210" />',
          '    <path class="class__rel-line" fill="none" stroke="#333" d="M 20 80 L 180 80" />',
          '    <path class="class__rel-line" fill="none" stroke="#333" d="M 50 81 L 210 81" />',
          '  </g>',
          '</svg>',
        ].join('\n'),
      )

      const res = await runHarnessInspectSvg({
        cwd: process.cwd(),
        svgFile: svg,
        outDir: tmpDir,
        ortho: true,
      })
      expect(res.status).toBe('fail')
      expect(res.findings).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ id: 'svg-ortho-edge-pierces-node', severity: 'error' }),
          expect.objectContaining({ id: 'svg-ortho-collinear-overlap', severity: 'warning' }),
        ]),
      )
    })

    it.each([
      'er.ortho-crowfoot-stubs-01',
      'class.ortho-namespace-and-notes-01',
      'component.ortho-nested-packages-01',
      'dot.ortho-subgraph-shapes-01',
      'er.ortho-lr-sharp-01',
      'class.ortho-selfloop-parallel-01',
      'dot.ortho-lr-parallel-selfloop-01',
    ])('passes check --target both with 0 errors and full parity for %s', async caseId => {
      const artifactsDir = fs.mkdtempSync(path.join(os.tmpdir(), `pintora-diagram-check-ortho-${caseId}-`))
      const res = await runCheck({
        cwd: process.cwd(),
        caseId,
        outDir: artifactsDir,
        target: 'both',
      })

      const svgFindings = JSON.parse(fs.readFileSync(path.join(artifactsDir, 'findings.json'), 'utf8'))
      const asciiFindings = JSON.parse(fs.readFileSync(path.join(artifactsDir, 'ascii-findings.json'), 'utf8'))
      const parity = JSON.parse(fs.readFileSync(path.join(artifactsDir, 'parity.json'), 'utf8'))

      expect(svgFindings.filter((f: any) => f.severity === 'error')).toEqual([])
      expect(asciiFindings.filter((f: any) => f.severity === 'error')).toEqual([])
      expect(parity.ok).toBe(true)
      expect(res.status).not.toBe('fail')
    })
  })
})
