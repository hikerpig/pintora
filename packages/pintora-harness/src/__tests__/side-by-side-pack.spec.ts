import * as fs from 'node:fs'
import * as path from 'node:path'
import { sideBySidePackAdapter } from '../review/adapters/side-by-side-pack'
import type { HarnessReviewPayload } from '../review/review-contracts'
import { makeTempDir } from '../test-helpers/harness'

describe('sideBySidePackAdapter (Tier 3 visual escalation)', () => {
  it('generates ascii-preview.svg and self-contained comparison.html from SVG + Text artifacts', async () => {
    const artifactsDir = makeTempDir('pintora-harness-sbs-')
    fs.writeFileSync(
      path.join(artifactsDir, 'render.svg'),
      '<svg xmlns="http://www.w3.org/2000/svg"><text>Alpha</text></svg>',
    )
    fs.writeFileSync(path.join(artifactsDir, 'render.txt'), '┌─────┐\n│Alpha│\n└─────┘')
    fs.writeFileSync(
      path.join(artifactsDir, 'findings.json'),
      JSON.stringify([
        {
          id: 'plan-edge-pierces-box',
          severity: 'error',
          message: 'edge line pierces box',
          cell: { x: 2, y: 1 },
          crop: ['┌─────┐', '│Alpha│', '└─────┘'],
          ownerHint: 'graph-scene/routing',
        },
      ]),
    )
    fs.writeFileSync(path.join(artifactsDir, 'ascii-findings.json'), '[]')

    const payload: HarnessReviewPayload = {
      run_id: 'run-sbs',
      case_id: 'class.multi-rank-detour-ascii-01',
      diagram_type: 'class',
      status: 'suspicious',
      next_action: 'human_review_or_visual_judge',
      top_findings: ['edge line pierces box'],
      artifacts: {
        svg: 'render.svg',
        browser_png: null,
        dom_html: null,
        metrics: 'metrics.json',
        findings: 'findings.json',
        summary: 'summary.json',
      },
      judge_inputs: ['render.svg', 'findings.json'],
    }

    const result = await sideBySidePackAdapter.run({
      artifactsDir,
      outFile: path.join(artifactsDir, 'review.json'),
      payload,
    })

    const packDir = path.join(artifactsDir, 'review-pack')
    expect(result.adapter).toBe('side-by-side-pack')
    expect(result.status).toBe('completed')
    expect(fs.existsSync(path.join(packDir, 'payload.json'))).toBe(true)
    expect(fs.existsSync(path.join(packDir, 'ascii-preview.svg'))).toBe(true)
    const html = fs.readFileSync(path.join(packDir, 'comparison.html'), 'utf8')
    expect(html).toContain('Side-by-Side Visual Review')
    expect(html).toContain('<text>Alpha</text>')
    expect(html).toContain('┌─────┐')
    expect(html).toContain('plan-edge-pierces-box')
    expect(html).toContain('graph-scene/routing')
  })
})
