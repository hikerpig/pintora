import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { runHarnessInspectAscii } from '../inspection/inspect-ascii'
import { runHarnessRenderAscii } from '../rendering/render-ascii'

describe('runHarnessRenderAscii', () => {
  it('renders ascii text and the source text diagram plan from a registry case', async () => {
    const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pintora-harness-ascii-'))

    const result = await runHarnessRenderAscii({
      cwd: process.cwd(),
      caseId: 'er.relationship-spacing-01',
      outDir,
    })

    const text = fs.readFileSync(path.join(outDir, 'render.txt'), 'utf8')
    const plan = JSON.parse(fs.readFileSync(path.join(outDir, 'plan.json'), 'utf8'))

    expect(result.status).toBe('ok')
    expect(result.diagramType).toBe('er')
    expect(result.artifacts).toEqual(['render.txt', 'plan.json'])
    expect(text).toContain('PERSON')
    expect(text).toContain('ORDER')
    expect(plan).toMatchObject({
      width: expect.any(Number),
      height: expect.any(Number),
      ops: expect.any(Array),
    })
  })

  it('renders the complex ER relationship layout case as visual ASCII', async () => {
    const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pintora-harness-er-ascii-'))

    const result = await runHarnessRenderAscii({
      cwd: process.cwd(),
      caseId: 'er.relationship-layout-ascii-01',
      outDir,
    })

    const text = fs.readFileSync(path.join(outDir, 'render.txt'), 'utf8')
    const plan = JSON.parse(fs.readFileSync(path.join(outDir, 'plan.json'), 'utf8'))

    expect(result.status).toBe('ok')
    expect(text).toContain('PERSON')
    expect(text).toContain('ORDER')
    expect(text).toContain('ISA')
    expect(text).toContain('places')
    expect(text).toMatch(/[─│┼┬┴├┤]/)
    expect(plan.ops.some((op: any) => op.type === 'line')).toBe(true)
  })

  it('renders the class relationship layout case as visual ASCII', async () => {
    const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pintora-harness-class-ascii-'))

    const result = await runHarnessRenderAscii({
      cwd: process.cwd(),
      caseId: 'class.relationship-layout-ascii-01',
      outDir,
    })

    const text = fs.readFileSync(path.join(outDir, 'render.txt'), 'utf8')
    const plan = JSON.parse(fs.readFileSync(path.join(outDir, 'plan.json'), 'utf8'))

    expect(result.status).toBe('ok')
    expect(result.diagramType).toBe('class')
    expect(text).toContain('Class ASCII Relationships')
    expect(text).toContain('User Service')
    expect(text).toContain('客户')
    expect(text).toContain('+获取姓名()')
    expect(text).toContain('places')
    expect(text).toContain('loads')
    expect(text).toContain('◆')
    expect(text).toContain('◇')
    expect(text).toMatch(/[△▽◁▷]/)
    expect(text).toMatch(/[╌┆]/)
    expect(plan.ops.some((op: any) => op.type === 'line')).toBe(true)
  })

  it('renders clean dashed class relationship corners for ascii inspection', async () => {
    const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pintora-harness-class-dashed-corner-ascii-'))

    const renderResult = await runHarnessRenderAscii({
      cwd: process.cwd(),
      caseId: 'class.dashed-corner-ascii-01',
      outDir,
    })
    const inspectResult = await runHarnessInspectAscii({
      textFile: path.join(outDir, 'render.txt'),
      planFile: path.join(outDir, 'plan.json'),
      outDir: path.join(outDir, 'inspect'),
      caseId: 'class.dashed-corner-ascii-01',
    })
    const text = fs.readFileSync(path.join(outDir, 'render.txt'), 'utf8')

    expect(renderResult.status).toBe('ok')
    expect(renderResult.diagramType).toBe('class')
    expect(text).toContain('UserService')
    expect(text).toContain('Order')
    expect(text).toContain('客户')
    expect(text).toContain('loads')
    expect(text).toMatch(/[┌┐└┘][╌┆]/)
    expect(text).not.toMatch(/(?:┆╌{2,}|╌{2,}┆)/)
    expect(inspectResult.status).toBe('ok')
    expect(inspectResult.findingCount).toBe(0)
  })

  it('renders gantt input as visual ASCII', async () => {
    const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pintora-harness-gantt-ascii-'))

    const result = await runHarnessRenderAscii({
      cwd: process.cwd(),
      inputFile: path.join(process.cwd(), 'packages/test-shared/example-files/gantt-1.pintora'),
      outDir,
    })

    const text = fs.readFileSync(path.join(outDir, 'render.txt'), 'utf8')
    const plan = JSON.parse(fs.readFileSync(path.join(outDir, 'plan.json'), 'utf8'))

    expect(result.status).toBe('ok')
    expect(result.diagramType).toBe('gantt')
    expect(text).toContain('Gantt example')
    expect(text).toContain('Develop Prototype')
    expect(text).toContain('Write grammar')
    expect(text).toContain('Release')
    expect(text).toContain('█')
    expect(text).toContain('◆')
    expect(text).toContain('┆')
    expect(plan).toMatchObject({
      width: expect.any(Number),
      height: expect.any(Number),
      ops: expect.any(Array),
    })
  })
})
