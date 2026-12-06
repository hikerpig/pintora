import * as fs from 'node:fs'
import * as path from 'node:path'
import { readHarnessSource, resolveHarnessInput } from '../cases/read-input'
import type { HarnessStatus } from '../contracts/harness'
import { buildAsciiMetrics } from '../inspection/ascii-metrics'
import type { HarnessFinding } from '../inspection/findings'
import { inspectPlanInvariants, runAsciiRules, runErAsciiRules } from '../inspection/rules/ascii-rules'
import { renderHarnessAscii } from '../rendering/render-adapter'
import { inferDiagramType } from '../rendering/render-ascii'
import { resolveSuiteCaseIds } from './suite-selector'

export type CheckTextOptions = {
  cwd: string
  caseId?: string
  inputFile?: string
  suite?: 'smoke' | 'all' | string
  outDir?: string
}

export type CheckTextCaseResult = {
  caseId: string
  diagramType: string
  status: HarnessStatus
  findingCount: number
  findings: HarnessFinding[]
}

export type CheckTextResult = {
  status: HarnessStatus
  total: number
  totalCases: number
  ok: number
  suspicious: number
  fail: number
  failedCases: number
  cases: CheckTextCaseResult[]
  findings: Array<HarnessFinding & { caseId: string }>
}

async function checkSingleTextTarget(opts: {
  cwd: string
  caseId?: string
  inputFile?: string
  outDir?: string
}): Promise<CheckTextCaseResult> {
  const resolved = resolveHarnessInput({
    cwd: opts.cwd,
    caseId: opts.caseId,
    inputFile: opts.inputFile,
  })
  const code = readHarnessSource(resolved.inputFile)
  const diagramType = resolved.caseMeta?.diagram_type ?? inferDiagramType(code)
  const caseId = resolved.caseMeta?.id ?? path.basename(resolved.inputFile)

  const { text, asciiText, plan } = await renderHarnessAscii({ code })
  const unicodeMetrics = buildAsciiMetrics(text, plan, { charset: 'unicode' })
  const asciiMetrics = buildAsciiMetrics(asciiText, plan, { charset: 'ascii' })

  const findings: HarnessFinding[] = []
  if (unicodeMetrics.lineCount === 0 || unicodeMetrics.maxDisplayWidth === 0 || !plan) {
    findings.push({
      id: 'text-render-empty',
      severity: 'error',
      message: 'text diagram render produced empty output or null plan',
      ownerHint: 'diagram-text-artist',
    })
  } else {
    findings.push(...runAsciiRules(unicodeMetrics))
    findings.push(...inspectPlanInvariants(text, plan, 'unicode'))
    if (diagramType === 'er') {
      findings.push(...runErAsciiRules({ text }))
    }

    const asciiFindings = [...runAsciiRules(asciiMetrics), ...inspectPlanInvariants(asciiText, plan, 'ascii')]
    for (const af of asciiFindings) {
      findings.push({
        ...af,
        message: `[ascii] ${af.message}`,
      })
    }
  }

  const status: HarnessStatus =
    unicodeMetrics.lineCount === 0 || unicodeMetrics.maxDisplayWidth === 0
      ? 'fail'
      : findings.some(f => f.severity === 'error')
      ? 'fail'
      : findings.length > 0
      ? 'suspicious'
      : 'ok'

  if (opts.outDir) {
    fs.mkdirSync(opts.outDir, { recursive: true })
    fs.writeFileSync(path.join(opts.outDir, 'render.txt'), text)
    fs.writeFileSync(path.join(opts.outDir, 'render.ascii.txt'), asciiText)
    fs.writeFileSync(path.join(opts.outDir, 'plan.json'), JSON.stringify(plan, null, 2))
    fs.writeFileSync(path.join(opts.outDir, 'ascii-findings.json'), JSON.stringify(findings, null, 2))
  }

  return {
    caseId,
    diagramType,
    status,
    findingCount: findings.length,
    findings,
  }
}

export async function runHarnessCheckText(opts: CheckTextOptions): Promise<CheckTextResult> {
  const cases: CheckTextCaseResult[] = []

  if (opts.suite) {
    const caseIds = resolveSuiteCaseIds({ cwd: opts.cwd, suite: opts.suite })
    if (caseIds.length === 0) throw new Error(`Harness suite ${opts.suite} resolved no cases`)
    for (const caseId of caseIds) {
      const caseOutDir = opts.outDir ? path.join(opts.outDir, caseId) : undefined
      cases.push(await checkSingleTextTarget({ cwd: opts.cwd, caseId, outDir: caseOutDir }))
    }
  } else if (opts.caseId || opts.inputFile) {
    cases.push(
      await checkSingleTextTarget({
        cwd: opts.cwd,
        caseId: opts.caseId,
        inputFile: opts.inputFile,
        outDir: opts.outDir,
      }),
    )
  } else {
    throw new Error('check-text requires one of --case, --input, or --suite')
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

  const status: HarnessStatus = fail > 0 ? 'fail' : suspicious > 0 ? 'suspicious' : 'ok'

  return {
    status,
    total: cases.length,
    totalCases: cases.length,
    ok,
    suspicious,
    fail,
    failedCases: fail,
    cases,
    findings: allFindings,
  }
}
