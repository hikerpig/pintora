import * as fs from 'node:fs'
import * as path from 'node:path'
import { readHarnessSource, resolveHarnessInput } from '../cases/read-input'
import { runHarnessInspectAscii } from '../inspection/inspect-ascii'
import { runHarnessInspectSvg } from '../inspection/inspect-svg'
import { checkSvgTextLabelParity } from '../inspection/label-parity'
import { renderHarnessAscii } from '../rendering/render-adapter'
import { inferDiagramType, runHarnessRenderAscii } from '../rendering/render-ascii'
import { runHarnessRenderSvg } from '../rendering/render-svg'
import { runHarnessSummarizeCase } from '../summary/summarize-case'
import type { HarnessTarget, RunCaseOptions, RunCaseResult } from './run-contracts'

async function runTextAndParityForBoth(opts: RunCaseOptions, svgFile: string) {
  const resolved = resolveHarnessInput({
    cwd: opts.cwd,
    caseId: opts.caseId,
    inputFile: opts.inputFile,
  })
  const code = readHarnessSource(resolved.inputFile)
  const diagramType = resolved.caseMeta?.diagram_type ?? inferDiagramType(code)
  const asciiRes = await renderHarnessAscii({ code })

  fs.mkdirSync(opts.artifactsDir, { recursive: true })
  const textFile = path.join(opts.artifactsDir, 'render.txt')
  const asciiFile = path.join(opts.artifactsDir, 'render.ascii.txt')
  const planFile = path.join(opts.artifactsDir, 'plan.json')
  fs.writeFileSync(textFile, asciiRes.text)
  fs.writeFileSync(asciiFile, asciiRes.asciiText)
  fs.writeFileSync(planFile, JSON.stringify(asciiRes.plan, null, 2))

  await runHarnessInspectAscii({
    textFile,
    planFile,
    caseId: opts.caseId,
    outDir: opts.artifactsDir,
  })

  const svg = fs.readFileSync(svgFile, 'utf8')
  const parity = checkSvgTextLabelParity({
    diagramType,
    diagramIR: asciiRes.diagramIR,
    svg,
    unicodeText: asciiRes.text,
    asciiText: asciiRes.asciiText,
  })
  fs.writeFileSync(path.join(opts.artifactsDir, 'parity.json'), JSON.stringify(parity, null, 2))
}

export async function runHarnessCase(opts: RunCaseOptions): Promise<RunCaseResult> {
  const target: HarnessTarget = opts.target ?? 'svg'
  const renderFile = path.join(opts.artifactsDir, 'render.svg')
  const summaryFile = path.join(opts.artifactsDir, 'summary.json')
  const summarizeOptions = {
    cwd: opts.cwd,
    caseId: opts.caseId,
    inputFile: opts.inputFile,
    artifactsDir: opts.artifactsDir,
    outFile: summaryFile,
  }

  if (target === 'text') {
    await runHarnessRenderAscii({
      cwd: opts.cwd,
      caseId: opts.caseId,
      inputFile: opts.inputFile,
      outDir: opts.artifactsDir,
    })

    await runHarnessInspectAscii({
      textFile: path.join(opts.artifactsDir, 'render.txt'),
      planFile: path.join(opts.artifactsDir, 'plan.json'),
      caseId: opts.caseId,
      outDir: opts.artifactsDir,
    })

    const summary = await runHarnessSummarizeCase(summarizeOptions)
    return {
      status: summary.status,
      nextAction: summary.nextAction,
      artifactsDir: opts.artifactsDir,
      summary: summary.summary,
      captureBrowserTriggered: false,
    }
  }

  await runHarnessRenderSvg({
    cwd: opts.cwd,
    caseId: opts.caseId,
    inputFile: opts.inputFile,
    outFile: renderFile,
  })

  await runHarnessInspectSvg({
    cwd: opts.cwd,
    svgFile: renderFile,
    caseId: opts.caseId,
    outDir: opts.artifactsDir,
  })

  if (target === 'both') {
    await runTextAndParityForBoth(opts, renderFile)
  }

  let summary = await runHarnessSummarizeCase(summarizeOptions)

  let captureBrowserTriggered = false
  if (summary.nextAction === 'capture_browser' && opts.enableCaptureBrowser) {
    const { runHarnessCaptureBrowser } = (await Promise.resolve().then(() =>
      require('../browser/capture-browser'),
    )) as typeof import('../browser/capture-browser')
    await runHarnessCaptureBrowser({
      cwd: opts.cwd,
      caseId: opts.caseId,
      inputFile: opts.inputFile,
      outDir: opts.artifactsDir,
      baseUrl: opts.baseUrl,
      viewport: opts.viewport,
    })
    captureBrowserTriggered = true
    summary = await runHarnessSummarizeCase(summarizeOptions)
  }

  return {
    status: summary.status,
    nextAction: summary.nextAction,
    artifactsDir: opts.artifactsDir,
    summary: summary.summary,
    captureBrowserTriggered,
  }
}
