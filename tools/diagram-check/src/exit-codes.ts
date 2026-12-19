import type { CheckStatus } from './contracts'
import type { HarnessFinding } from './inspection/findings'

export function statusToExitCode(status: CheckStatus) {
  if (status === 'suspicious') return 10
  if (status === 'fail') return 20
  return 0
}

export function deriveSuiteStatus(counts: { fail: number; suspicious: number }): CheckStatus {
  if (counts.fail > 0) return 'fail'
  if (counts.suspicious > 0) return 'suspicious'
  return 'ok'
}

export function deriveSvgStatus(
  viewBox: unknown | null,
  rootChildCount: number | null | undefined,
  findings: Array<Partial<HarnessFinding>>,
): CheckStatus {
  if (!viewBox || rootChildCount === 0) return 'fail'
  if (findings.some(f => f.severity === 'error')) return 'fail'
  return findings.length > 0 ? 'suspicious' : 'ok'
}

export function deriveTextStatus(
  lineCount: number | null | undefined,
  maxDisplayWidth: number | null | undefined,
  findings: Array<Partial<HarnessFinding>>,
): CheckStatus {
  if (!lineCount || !maxDisplayWidth) return 'fail'
  if (findings.some(f => f.severity === 'error')) return 'fail'
  return findings.length > 0 ? 'suspicious' : 'ok'
}
