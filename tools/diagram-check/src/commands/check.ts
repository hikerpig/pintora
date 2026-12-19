import * as fs from 'node:fs'
import * as path from 'node:path'
import { readDiagramSource, resolveDiagramInput } from '../cases/registry'
import { resolveSuiteCaseIds } from '../cases/suite-selector'
import type { CheckStatus, CheckTarget } from '../contracts'
import { deriveSuiteStatus, deriveSvgStatus, deriveTextStatus } from '../exit-codes'
import { buildAsciiMetrics } from '../inspection/ascii-metrics'
import type { HarnessFinding } from '../inspection/findings'
import { shouldEnableOrthoInspection } from '../inspection/inspect-svg'
import { checkSvgTextLabelParity } from '../inspection/label-parity'
import { runHarnessRules } from '../inspection/rules'
import { inspectPlanInvariants, runAsciiRules, runErAsciiRules } from '../inspection/rules/ascii-rules'
import { buildSvgMetrics } from '../inspection/svg-metrics'
import { withSvgRoot } from '../inspection/svg-parse'
import { inferDiagramType, renderDiagramAscii, renderDiagramSvg } from '../rendering/render-adapter'

export type CheckOptions = {
  cwd: string
  target?: CheckTarget
  caseId?: string
  inputFile?: string
  suite?: 'smoke' | 'all' | string
  outDir?: string
  ortho?: boolean
}

export type CheckCaseResult = {
  caseId: string
  diagramType: string
  target: CheckTarget
  status: CheckStatus
  findingCount: number
  findings: HarnessFinding[]
  artifacts?: string[]
}

export type CheckResult = {
  status: CheckStatus
  target: CheckTarget
  total: number
  ok: number
  suspicious: number
  fail: number
  cases: CheckCaseResult[]
  findings: Array<HarnessFinding & { caseId: string }>
}

function combineStatus(statuses: CheckStatus[]): CheckStatus {
  if (statuses.includes('fail')) return 'fail'
  if (statuses.includes('suspicious')) return 'suspicious'
  return 'ok'
}

async function checkSingleCase(opts: {
  cwd: string
  target: CheckTarget
  caseId?: string
  inputFile?: string
  outDir?: string
  ortho?: boolean
}): Promise<CheckCaseResult> {
  const resolved = resolveDiagramInput({
    cwd: opts.cwd,
    caseId: opts.caseId,
    inputFile: opts.inputFile,
  })
  const code = readDiagramSource(resolved.inputFile)
  const diagramType = resolved.caseMeta?.diagram_type ?? inferDiagramType(code)
  const caseId = resolved.caseMeta?.id ?? path.basename(resolved.inputFile)
  const artifacts: string[] = []
  const findings: HarnessFinding[] = []
  const statuses: CheckStatus[] = []

  if (opts.outDir) {
    fs.mkdirSync(opts.outDir, { recursive: true })
  }

  let svgText: string | null = null
  let unicodeText: string | null = null
  let asciiOutput: string | null = null
  let diagramIR: unknown = null

  if (opts.target === 'svg' || opts.target === 'both') {
    svgText = await renderDiagramSvg({ code })
    const ortho = shouldEnableOrthoInspection(opts.cwd, opts.caseId, resolved.caseMeta, opts.ortho)
    const metrics = withSvgRoot(svgText, root => buildSvgMetrics(root, { ortho }))
    const svgFindings = runHarnessRules(diagramType, metrics, { ortho })
    findings.push(...svgFindings)
    statuses.push(deriveSvgStatus(metrics.viewBox, metrics.rootChildCount, svgFindings))

    if (opts.outDir) {
      fs.writeFileSync(path.join(opts.outDir, 'render.svg'), svgText)
      fs.writeFileSync(path.join(opts.outDir, 'metrics.json'), JSON.stringify(metrics, null, 2))
      fs.writeFileSync(path.join(opts.outDir, 'findings.json'), JSON.stringify(svgFindings, null, 2))
      artifacts.push('render.svg', 'metrics.json', 'findings.json')
    }
  }

  if (opts.target === 'text' || opts.target === 'both') {
    const { text, asciiText, plan, diagramIR: ir } = await renderDiagramAscii({ code })
    unicodeText = text
    asciiOutput = asciiText
    diagramIR = ir
    const unicodeMetrics = buildAsciiMetrics(text, plan, { charset: 'unicode' })
    const asciiMetrics = buildAsciiMetrics(asciiText, plan, { charset: 'ascii' })

    const textFindings: HarnessFinding[] = []
    if (unicodeMetrics.lineCount === 0 || unicodeMetrics.maxDisplayWidth === 0 || !plan) {
      textFindings.push({
        id: 'text-render-empty',
        severity: 'error',
        message: 'text diagram render produced empty output or null plan',
        ownerHint: 'diagram-text-artist',
      })
    } else {
      textFindings.push(...runAsciiRules(unicodeMetrics))
      textFindings.push(...inspectPlanInvariants(text, plan, 'unicode'))
      if (diagramType === 'er') {
        textFindings.push(...runErAsciiRules({ text }))
      }

      const asciiFindings = [...runAsciiRules(asciiMetrics), ...inspectPlanInvariants(asciiText, plan, 'ascii')]
      for (const af of asciiFindings) {
        textFindings.push({
          ...af,
          message: `[ascii] ${af.message}`,
        })
      }
    }

    findings.push(...textFindings)
    statuses.push(deriveTextStatus(unicodeMetrics.lineCount, unicodeMetrics.maxDisplayWidth, textFindings))

    if (opts.outDir) {
      fs.writeFileSync(path.join(opts.outDir, 'render.txt'), text)
      fs.writeFileSync(path.join(opts.outDir, 'render.ascii.txt'), asciiText)
      fs.writeFileSync(path.join(opts.outDir, 'plan.json'), JSON.stringify(plan, null, 2))
      fs.writeFileSync(path.join(opts.outDir, 'ascii-metrics.json'), JSON.stringify(unicodeMetrics, null, 2))
      fs.writeFileSync(path.join(opts.outDir, 'ascii-findings.json'), JSON.stringify(textFindings, null, 2))
      artifacts.push('render.txt', 'render.ascii.txt', 'plan.json', 'ascii-metrics.json', 'ascii-findings.json')
    }
  }

  if (opts.target === 'both' && svgText !== null && unicodeText !== null && asciiOutput !== null) {
    const parity = checkSvgTextLabelParity({
      diagramType,
      diagramIR,
      svg: svgText,
      unicodeText,
      asciiText: asciiOutput,
    })
    if (!parity.ok) {
      const parityFindings: HarnessFinding[] = []
      if (parity.missingInSvg.length > 0) {
        parityFindings.push({
          id: 'label-parity-missing-svg',
          severity: 'warning',
          message: `Missing labels in SVG: ${parity.missingInSvg.join(', ')}`,
          ownerHint: 'diagram-svg-artist',
        })
      }
      if (parity.missingInUnicode.length > 0) {
        parityFindings.push({
          id: 'label-parity-missing-unicode',
          severity: 'warning',
          message: `Missing labels in unicode text: ${parity.missingInUnicode.join(', ')}`,
          ownerHint: 'diagram-text-artist',
        })
      }
      if (parity.missingInAscii.length > 0) {
        parityFindings.push({
          id: 'label-parity-missing-ascii',
          severity: 'warning',
          message: `Missing labels in ascii text: ${parity.missingInAscii.join(', ')}`,
          ownerHint: 'diagram-text-artist',
        })
      }
      if (parity.malformedUnicodeCorners) {
        parityFindings.push({
          id: 'label-parity-malformed-corners',
          severity: 'error',
          message: 'Unicode output contains malformed corner glyphs',
          ownerHint: 'text-plan-renderer',
        })
      }
      if (parity.nonAsciiGlyphsInAsciiOutput) {
        parityFindings.push({
          id: 'label-parity-non-ascii',
          severity: 'error',
          message: 'ASCII output contains non-ASCII diagram glyphs',
          ownerHint: 'text-plan-renderer',
        })
      }
      findings.push(...parityFindings)
      statuses.push(parityFindings.some(f => f.severity === 'error') ? 'fail' : 'suspicious')
    }
    if (opts.outDir) {
      fs.writeFileSync(path.join(opts.outDir, 'parity.json'), JSON.stringify(parity, null, 2))
      artifacts.push('parity.json')
    }
  }

  return {
    caseId,
    diagramType,
    target: opts.target,
    status: combineStatus(statuses),
    findingCount: findings.length,
    findings,
    ...(artifacts.length > 0 ? { artifacts } : {}),
  }
}

export async function runCheck(opts: CheckOptions): Promise<CheckResult> {
  const target: CheckTarget = opts.target ?? 'text'
  const cases: CheckCaseResult[] = []

  if (opts.suite) {
    const caseIds = resolveSuiteCaseIds({ cwd: opts.cwd, suite: opts.suite })
    if (caseIds.length === 0) throw new Error(`Suite ${opts.suite} resolved no cases`)
    for (const caseId of caseIds) {
      const caseOutDir = opts.outDir ? path.join(opts.outDir, caseId) : undefined
      cases.push(await checkSingleCase({ cwd: opts.cwd, target, caseId, outDir: caseOutDir, ortho: opts.ortho }))
    }
  } else if (opts.caseId || opts.inputFile) {
    cases.push(
      await checkSingleCase({
        cwd: opts.cwd,
        target,
        caseId: opts.caseId,
        inputFile: opts.inputFile,
        outDir: opts.outDir,
        ortho: opts.ortho,
      }),
    )
  } else {
    throw new Error('check requires one of --case, --input, or --suite')
  }

  let ok = 0
  let suspicious = 0
  let fail = 0
  const allFindings: Array<HarnessFinding & { caseId: string }> = []

  for (const item of cases) {
    if (item.status === 'ok') ok += 1
    else if (item.status === 'suspicious') suspicious += 1
    else fail += 1
    for (const finding of item.findings) {
      allFindings.push({ ...finding, caseId: item.caseId })
    }
  }

  return {
    status: deriveSuiteStatus({ fail, suspicious }),
    target,
    total: cases.length,
    ok,
    suspicious,
    fail,
    cases,
    findings: allFindings,
  }
}
