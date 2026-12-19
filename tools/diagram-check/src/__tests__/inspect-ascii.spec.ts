import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { renderTextDiagramPlan } from '@pintora/core'
import { runHarnessInspectAscii } from '../inspection/inspect-ascii'
import { inspectPlanInvariants } from '../inspection/rules/ascii-rules'

describe('runHarnessInspectAscii', () => {
  it('writes ascii metrics and findings for a healthy text plan', async () => {
    const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pintora-harness-ascii-inspect-'))
    const textFile = path.join(outDir, 'render.txt')
    const planFile = path.join(outDir, 'plan.json')

    fs.writeFileSync(textFile, ['┌───┐', '│ A │', '└───┘'].join('\n'))
    fs.writeFileSync(
      planFile,
      JSON.stringify({
        width: 5,
        height: 3,
        ops: [
          { type: 'box', x: 0, y: 0, width: 5, height: 3 },
          { type: 'text', x: 2, y: 1, text: 'A', align: 'center' },
        ],
      }),
    )

    const result = await runHarnessInspectAscii({
      textFile,
      planFile,
      outDir,
    })

    const metrics = JSON.parse(fs.readFileSync(path.join(outDir, 'ascii-metrics.json'), 'utf8'))
    const findings = JSON.parse(fs.readFileSync(path.join(outDir, 'ascii-findings.json'), 'utf8'))

    expect(result.status).toBe('ok')
    expect(metrics).toMatchObject({
      lineCount: 3,
      maxDisplayWidth: 5,
      plan: {
        width: 5,
        height: 3,
        opOutOfBoundsCount: 0,
        textLineConflictCount: 0,
      },
    })
    expect(findings).toEqual([])
  })

  it('reports suspicious findings when plan text overlaps planned line cells', async () => {
    const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pintora-harness-ascii-inspect-'))
    const textFile = path.join(outDir, 'render.txt')
    const planFile = path.join(outDir, 'plan.json')

    fs.writeFileSync(textFile, 'A─B\n')
    fs.writeFileSync(
      planFile,
      JSON.stringify({
        width: 3,
        height: 1,
        ops: [
          { type: 'line', from: { x: 0, y: 0 }, to: { x: 2, y: 0 } },
          { type: 'text', x: 1, y: 0, text: 'A' },
        ],
      }),
    )

    const result = await runHarnessInspectAscii({
      textFile,
      planFile,
      outDir,
    })

    const findings = JSON.parse(fs.readFileSync(path.join(outDir, 'ascii-findings.json'), 'utf8'))

    expect(result.status).toBe('fail')
    expect(findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: 'ascii-text-render-mismatch',
        }),
        expect.objectContaining({
          id: 'ascii-text-line-conflict',
        }),
      ]),
    )
  })

  it('reports an error when rendered text does not match the text plan', async () => {
    const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pintora-harness-ascii-inspect-'))
    const textFile = path.join(outDir, 'render.txt')
    const planFile = path.join(outDir, 'plan.json')

    fs.writeFileSync(textFile, '@pin│ora/core\n')
    fs.writeFileSync(
      planFile,
      JSON.stringify({
        width: 13,
        height: 1,
        ops: [{ type: 'text', x: 0, y: 0, text: '@pintora/core' }],
      }),
    )

    const result = await runHarnessInspectAscii({
      textFile,
      planFile,
      outDir,
    })

    const metrics = JSON.parse(fs.readFileSync(path.join(outDir, 'ascii-metrics.json'), 'utf8'))
    const findings = JSON.parse(fs.readFileSync(path.join(outDir, 'ascii-findings.json'), 'utf8'))

    expect(result.status).toBe('fail')
    expect(metrics.plan.textRenderMismatchCount).toBe(1)
    expect(findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: 'ascii-text-render-mismatch',
          severity: 'error',
        }),
      ]),
    )
  })

  it('does not report a text-line conflict when the rendered text remains visible', async () => {
    const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pintora-harness-ascii-inspect-'))
    const textFile = path.join(outDir, 'render.txt')
    const planFile = path.join(outDir, 'plan.json')

    fs.writeFileSync(textFile, 'A\n')
    fs.writeFileSync(
      planFile,
      JSON.stringify({
        width: 1,
        height: 1,
        ops: [
          { type: 'line', from: { x: 0, y: 0 }, to: { x: 0, y: 0 } },
          { type: 'text', x: 0, y: 0, text: 'A' },
        ],
      }),
    )

    const result = await runHarnessInspectAscii({
      textFile,
      planFile,
      outDir,
    })

    const metrics = JSON.parse(fs.readFileSync(path.join(outDir, 'ascii-metrics.json'), 'utf8'))
    const findings = JSON.parse(fs.readFileSync(path.join(outDir, 'ascii-findings.json'), 'utf8'))

    expect(result.status).toBe('ok')
    expect(metrics.plan.textLineConflictCount).toBe(0)
    expect(findings.some((finding: any) => finding.id === 'ascii-text-line-conflict')).toBe(false)
  })

  it('reports suspicious findings when a switch head connector intrudes into the head shape', async () => {
    const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pintora-harness-ascii-inspect-'))
    const textFile = path.join(outDir, 'render.txt')
    const planFile = path.join(outDir, 'plan.json')

    fs.writeFileSync(textFile, [' /─────\\', '  < A >', ' \\──│──/', '    │'].join('\n'))
    fs.writeFileSync(
      planFile,
      JSON.stringify({
        width: 8,
        height: 4,
        ops: [
          { type: 'text', x: 4, y: 1, text: '< A >', align: 'center' },
          { type: 'line', from: { x: 4, y: 2 }, to: { x: 4, y: 3 } },
        ],
      }),
    )

    const result = await runHarnessInspectAscii({
      textFile,
      planFile,
      outDir,
    })

    const metrics = JSON.parse(fs.readFileSync(path.join(outDir, 'ascii-metrics.json'), 'utf8'))
    const findings = JSON.parse(fs.readFileSync(path.join(outDir, 'ascii-findings.json'), 'utf8'))

    expect(result.status).toBe('suspicious')
    expect(metrics.plan.switchHeadIntrusionCount).toBe(1)
    expect(findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: 'ascii-switch-head-intrusion',
        }),
      ]),
    )
  })

  it('reports suspicious findings for adjacent line glyphs that should share a corner cell', async () => {
    const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pintora-harness-ascii-inspect-'))
    const textFile = path.join(outDir, 'render.txt')
    const planFile = path.join(outDir, 'plan.json')

    fs.writeFileSync(textFile, ['│─────────│', '▼         ▼'].join('\n'))
    fs.writeFileSync(
      planFile,
      JSON.stringify({
        width: 11,
        height: 2,
        ops: [
          { type: 'line', from: { x: 0, y: 0 }, to: { x: 0, y: 1 } },
          { type: 'line', from: { x: 1, y: 0 }, to: { x: 9, y: 0 } },
          { type: 'line', from: { x: 10, y: 0 }, to: { x: 10, y: 1 } },
        ],
      }),
    )

    const result = await runHarnessInspectAscii({
      textFile,
      planFile,
      outDir,
    })

    const metrics = JSON.parse(fs.readFileSync(path.join(outDir, 'ascii-metrics.json'), 'utf8'))
    const findings = JSON.parse(fs.readFileSync(path.join(outDir, 'ascii-findings.json'), 'utf8'))

    expect(result.status).toBe('suspicious')
    expect(metrics.plan.adjacentLineJoinCount).toBe(2)
    expect(findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: 'ascii-adjacent-line-join',
        }),
      ]),
    )
  })

  it('reports missing solid route corner glyphs from the text plan', async () => {
    const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pintora-harness-ascii-inspect-'))
    const textFile = path.join(outDir, 'render.txt')
    const planFile = path.join(outDir, 'plan.json')

    fs.writeFileSync(textFile, ['│───', '│'].join('\n'))
    fs.writeFileSync(
      planFile,
      JSON.stringify({
        width: 4,
        height: 2,
        ops: [
          { type: 'line', from: { x: 0, y: 0 }, to: { x: 0, y: 1 } },
          { type: 'line', from: { x: 0, y: 0 }, to: { x: 3, y: 0 } },
        ],
      }),
    )

    const result = await runHarnessInspectAscii({
      textFile,
      planFile,
      outDir,
    })

    const metrics = JSON.parse(fs.readFileSync(path.join(outDir, 'ascii-metrics.json'), 'utf8'))
    const findings = JSON.parse(fs.readFileSync(path.join(outDir, 'ascii-findings.json'), 'utf8'))

    expect(result.status).toBe('suspicious')
    expect(metrics.plan.lineCornerMissingCount).toBe(1)
    expect(findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: 'ascii-line-corner-missing',
          severity: 'warning',
        }),
      ]),
    )
  })

  it('does not require a corner glyph at arrowhead endpoints', async () => {
    const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pintora-harness-ascii-inspect-'))
    const textFile = path.join(outDir, 'render.txt')
    const planFile = path.join(outDir, 'plan.json')

    fs.writeFileSync(textFile, ['│', '▼───'].join('\n'))
    fs.writeFileSync(
      planFile,
      JSON.stringify({
        width: 4,
        height: 2,
        ops: [
          { type: 'line', from: { x: 0, y: 0 }, to: { x: 0, y: 1 }, endMarker: 'arrow' },
          { type: 'line', from: { x: 0, y: 1 }, to: { x: 3, y: 1 } },
        ],
      }),
    )

    const result = await runHarnessInspectAscii({
      textFile,
      planFile,
      outDir,
    })

    const metrics = JSON.parse(fs.readFileSync(path.join(outDir, 'ascii-metrics.json'), 'utf8'))
    const findings = JSON.parse(fs.readFileSync(path.join(outDir, 'ascii-findings.json'), 'utf8'))

    expect(result.status).toBe('ok')
    expect(metrics.plan.lineCornerMissingCount).toBe(0)
    expect(findings.some((finding: any) => finding.id === 'ascii-line-corner-missing')).toBe(false)
  })

  it('does not count solid lines crossing dashed borders as adjacent route corners', async () => {
    const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pintora-harness-ascii-inspect-'))
    const textFile = path.join(outDir, 'render.txt')
    const planFile = path.join(outDir, 'plan.json')

    fs.writeFileSync(textFile, '└╌╌│╌╌┘\n')
    fs.writeFileSync(
      planFile,
      JSON.stringify({
        width: 7,
        height: 1,
        ops: [{ type: 'line', from: { x: 3, y: 0 }, to: { x: 3, y: 0 } }],
      }),
    )

    const result = await runHarnessInspectAscii({
      textFile,
      planFile,
      outDir,
    })

    const metrics = JSON.parse(fs.readFileSync(path.join(outDir, 'ascii-metrics.json'), 'utf8'))
    const findings = JSON.parse(fs.readFileSync(path.join(outDir, 'ascii-findings.json'), 'utf8'))

    expect(result.status).toBe('ok')
    expect(metrics.plan.adjacentLineJoinCount).toBe(0)
    expect(findings.some((finding: any) => finding.id === 'ascii-adjacent-line-join')).toBe(false)
  })

  it('does not treat non-rect line corners as box corner mismatches when a plan is available', async () => {
    const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pintora-harness-ascii-inspect-'))
    const textFile = path.join(outDir, 'render.txt')
    const planFile = path.join(outDir, 'plan.json')

    fs.writeFileSync(textFile, ['┌──┐', '│A │', '└──┘', '┌──┐'].join('\n'))
    fs.writeFileSync(
      planFile,
      JSON.stringify({
        width: 4,
        height: 4,
        ops: [
          { type: 'box', x: 0, y: 0, width: 4, height: 3 },
          { type: 'line', from: { x: 0, y: 3 }, to: { x: 3, y: 3 } },
        ],
      }),
    )

    const result = await runHarnessInspectAscii({
      textFile,
      planFile,
      outDir,
    })

    const findings = JSON.parse(fs.readFileSync(path.join(outDir, 'ascii-findings.json'), 'utf8'))

    expect(result.status).toBe('ok')
    expect(findings.some((finding: any) => finding.id === 'ascii-box-corner-mismatch')).toBe(false)
  })

  it('flags ER ASCII output that falls back to raw relationship text', async () => {
    const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pintora-harness-er-inspect-'))
    fs.writeFileSync(path.join(outDir, 'render.txt'), 'CUSTOMER ||--o{ ORDER : places\n')
    fs.writeFileSync(path.join(outDir, 'plan.json'), JSON.stringify({ width: 34, height: 1, ops: [] }))

    const result = await runHarnessInspectAscii({
      caseId: 'er.relationship-layout-ascii-01',
      outDir,
    })

    const findings = JSON.parse(fs.readFileSync(path.join(outDir, 'ascii-findings.json'), 'utf8'))

    expect(result.findingCount).toBeGreaterThan(0)
    expect(findings.some((finding: any) => finding.id === 'er-raw-relationship-legend')).toBe(true)
  })

  it('validates round and sloped boxes without ascii-box-corner-mismatch false positives', async () => {
    const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pintora-harness-round-sloped-'))
    const plan = {
      width: 20,
      height: 5,
      ops: [
        { type: 'box' as const, x: 0, y: 0, width: 8, height: 3, cornerStyle: 'round' as const, opaque: true },
        { type: 'box' as const, x: 10, y: 0, width: 8, height: 3, cornerStyle: 'sloped' as const, opaque: true },
      ],
    }
    const text = renderTextDiagramPlan(plan, { charset: 'unicode' })
    fs.writeFileSync(path.join(outDir, 'render.txt'), text)
    fs.writeFileSync(path.join(outDir, 'plan.json'), JSON.stringify(plan))

    const result = await runHarnessInspectAscii({ outDir })
    const findings = JSON.parse(fs.readFileSync(path.join(outDir, 'ascii-findings.json'), 'utf8'))

    expect(result.status).toBe('ok')
    expect(findings).toEqual([])
  })

  it('emits pinpoint cell, crop, and ownerHint for plan-box-overlap, plan-edge-pierces-box, plan-marker-clobbered, and ascii-charset-leak', () => {
    const overlapPlan = {
      width: 12,
      height: 6,
      ops: [
        { type: 'box' as const, x: 0, y: 0, width: 6, height: 4, opaque: true },
        { type: 'box' as const, x: 3, y: 2, width: 6, height: 4, opaque: true },
      ],
    }
    const overlapFindings = inspectPlanInvariants(renderTextDiagramPlan(overlapPlan), overlapPlan, 'unicode')
    expect(overlapFindings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: 'plan-box-overlap',
          severity: 'error',
          cell: { x: 3, y: 2 },
          ownerHint: 'graph-scene/layout',
          crop: expect.any(Array),
        }),
      ]),
    )

    const piercePlan = {
      width: 12,
      height: 7,
      ops: [
        { type: 'box' as const, x: 2, y: 2, width: 7, height: 3, opaque: true, layer: 'node' as const },
        { type: 'line' as const, from: { x: 5, y: 0 }, to: { x: 5, y: 6 }, layer: 'edge' as const },
      ],
    }
    const pierceFindings = inspectPlanInvariants(renderTextDiagramPlan(piercePlan), piercePlan, 'unicode')
    expect(pierceFindings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: 'plan-edge-pierces-box',
          severity: 'error',
          cell: { x: 5, y: 3 },
          ownerHint: 'graph-scene/routing',
          crop: expect.any(Array),
        }),
      ]),
    )

    const clobberedPlan = {
      width: 10,
      height: 3,
      ops: [
        { type: 'line' as const, from: { x: 0, y: 1 }, to: { x: 5, y: 1 }, endMarker: 'arrow' as const },
        { type: 'text' as const, x: 5, y: 1, text: 'X', layer: 'overlay' as const },
      ],
    }
    const clobberedFindings = inspectPlanInvariants(renderTextDiagramPlan(clobberedPlan), clobberedPlan, 'unicode')
    expect(clobberedFindings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: 'plan-marker-clobbered',
          severity: 'error',
          cell: { x: 5, y: 1 },
          ownerHint: 'graph-scene/routing',
          crop: expect.any(Array),
        }),
      ]),
    )

    const leakPlan = { width: 5, height: 1, ops: [] }
    const leakFindings = inspectPlanInvariants('AB─CD', leakPlan, 'ascii')
    expect(leakFindings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: 'ascii-charset-leak',
          severity: 'error',
          cell: { x: 2, y: 0 },
          ownerHint: 'diagram-text-artist',
          crop: expect.any(Array),
        }),
      ]),
    )
  })

  it('detects plan-unintended-collinear-merge and plan-excessive-empty-slice', () => {
    const collinearPlan = {
      width: 12,
      height: 3,
      ops: [
        {
          type: 'line' as const,
          from: { x: 1, y: 1 },
          to: { x: 8, y: 1 },
          layer: 'edge' as const,
          junctionGroup: 'e1',
        },
        {
          type: 'line' as const,
          from: { x: 4, y: 1 },
          to: { x: 10, y: 1 },
          layer: 'edge' as const,
          junctionGroup: 'e2',
        },
      ],
    }
    const collinearFindings = inspectPlanInvariants(renderTextDiagramPlan(collinearPlan), collinearPlan, 'unicode')
    expect(collinearFindings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: 'plan-unintended-collinear-merge',
          severity: 'error',
          ownerHint: 'graph-scene/routing',
        }),
      ]),
    )

    const slicePlan = {
      width: 24,
      height: 3,
      ops: [
        { type: 'box' as const, x: 0, y: 0, width: 5, height: 3, opaque: true },
        { type: 'box' as const, x: 18, y: 0, width: 5, height: 3, opaque: true },
        { type: 'line' as const, from: { x: 5, y: 1 }, to: { x: 17, y: 1 }, layer: 'edge' as const },
      ],
    }
    const sliceFindings = inspectPlanInvariants(renderTextDiagramPlan(slicePlan), slicePlan, 'unicode')
    expect(sliceFindings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: 'plan-excessive-empty-slice',
          severity: 'warning',
          ownerHint: 'graph-scene/compact',
        }),
      ]),
    )
  })
})
