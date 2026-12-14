import * as fs from 'node:fs'
import * as path from 'node:path'
import { loadCaseRegistry, resolveCaseInput } from '../cases/case-registry'
import { deriveStatus } from '../summary/summary-rules'
import { runHarnessRules } from './rules'
import { buildSvgMetrics } from './svg-metrics'
import { withSvgRoot } from './svg-parse'

const ORTHO_DIRECTIVE_RE = /@param\s+edgeType\s+ortho\b|"edgeType"\s*:\s*"ortho"/

function shouldEnableOrthoInspection(
  cwd: string,
  caseId: string | undefined,
  registryItem: { tags?: string[]; checks?: string[] } | null | undefined,
  explicitOrtho?: boolean,
): boolean {
  if (explicitOrtho !== undefined) return explicitOrtho
  if (registryItem?.tags?.includes('ortho') || registryItem?.checks?.includes('svg-ortho')) {
    return true
  }
  if (caseId && registryItem) {
    try {
      const inputPath = resolveCaseInput(cwd, caseId)
      if (fs.existsSync(inputPath)) {
        const src = fs.readFileSync(inputPath, 'utf8')
        if (ORTHO_DIRECTIVE_RE.test(src)) return true
      }
    } catch {
      // Ignore missing input file during synthetic unit tests
    }
  }
  return false
}

export async function runHarnessInspectSvg(opts: {
  cwd: string
  svgFile: string
  caseId?: string
  outDir: string
  ortho?: boolean
}) {
  const svgText = fs.readFileSync(opts.svgFile, 'utf8')
  const registryItem = opts.caseId ? loadCaseRegistry(opts.cwd).get(opts.caseId) : null
  if (opts.caseId && !registryItem) {
    throw new Error(`Unknown harness case: ${opts.caseId}`)
  }

  const ortho = shouldEnableOrthoInspection(opts.cwd, opts.caseId, registryItem, opts.ortho)
  const metrics = withSvgRoot(svgText, root => buildSvgMetrics(root, { ortho }))
  const findings = runHarnessRules(registryItem?.diagram_type, metrics, { ortho })
  const status = deriveStatus(metrics.viewBox, metrics.rootChildCount, findings)

  fs.mkdirSync(opts.outDir, { recursive: true })
  fs.writeFileSync(path.join(opts.outDir, 'metrics.json'), JSON.stringify(metrics, null, 2))
  fs.writeFileSync(path.join(opts.outDir, 'findings.json'), JSON.stringify(findings, null, 2))

  return {
    status,
    findingCount: findings.length,
    findings,
    artifacts: ['metrics.json', 'findings.json'],
  }
}
