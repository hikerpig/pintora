import * as fs from 'node:fs'
import * as path from 'node:path'
import { buildSideBySideFromArtifactsDir } from '../compare/side-by-side'
import { runCheck } from './check'

export type CompareOptions = {
  cwd: string
  caseId?: string
  inputFile?: string
  artifactsDir?: string
  outDir: string
}

export async function runCompare(opts: CompareOptions) {
  if (opts.artifactsDir) {
    const result = buildSideBySideFromArtifactsDir({
      artifactsDir: opts.artifactsDir,
      outDir: opts.outDir,
      caseId: opts.caseId ?? path.basename(opts.artifactsDir),
    })
    return {
      status: 'ok' as const,
      mode: 'from-artifacts' as const,
      ...result,
    }
  }

  if (!opts.caseId && !opts.inputFile) {
    throw new Error('compare requires one of --case, --input, or --artifacts-dir')
  }

  fs.mkdirSync(opts.outDir, { recursive: true })
  const checkResult = await runCheck({
    cwd: opts.cwd,
    target: 'both',
    caseId: opts.caseId,
    inputFile: opts.inputFile,
    outDir: opts.outDir,
  })
  const single = checkResult.cases[0]
  const pack = buildSideBySideFromArtifactsDir({
    artifactsDir: opts.outDir,
    outDir: opts.outDir,
    caseId: single?.caseId ?? opts.caseId,
    diagramType: single?.diagramType,
    status: checkResult.status,
  })

  return {
    status: checkResult.status,
    mode: 'render' as const,
    caseId: single?.caseId,
    diagramType: single?.diagramType,
    findingCount: checkResult.findings.length,
    ...pack,
  }
}
