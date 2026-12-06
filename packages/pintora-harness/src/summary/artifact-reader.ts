import * as fs from 'node:fs'
import * as path from 'node:path'
import type { SummaryArtifacts } from '../contracts/summary'
import type { HarnessFinding } from '../inspection/findings'
import type { LabelParityResult } from '../inspection/label-parity'

const OPTIONAL_ARTIFACTS = {
  svg: 'render.svg',
  png: 'render.png',
  browser_png: 'browser.png',
  dom_html: 'dom.html',
  text: 'render.txt',
  ascii_metrics: 'ascii-metrics.json',
  ascii_findings: 'ascii-findings.json',
  parity: 'parity.json',
} as const

const REQUIRED_ARTIFACTS = {
  metrics: 'metrics.json',
  findings: 'findings.json',
} as const

type SummaryMetricsSnapshot = {
  viewBox: unknown | null
  rootChildCount?: number | null
  lineCount?: number | null
  maxDisplayWidth?: number | null
}

type ReadHarnessArtifactsResult = {
  metrics: SummaryMetricsSnapshot
  findings: Array<Partial<HarnessFinding> & { message?: string }>
  artifacts: SummaryArtifacts
}

function readJsonFile<T>(filePath: string) {
  return JSON.parse(fs.readFileSync(filePath, 'utf8')) as T
}

function readMetricsFile(filePath: string, fileName = 'metrics.json'): SummaryMetricsSnapshot {
  const metrics = readJsonFile<unknown>(filePath)
  if (!metrics || typeof metrics !== 'object' || Array.isArray(metrics)) {
    throw new Error(`Invalid metrics artifact: expected ${fileName} to contain an object`)
  }
  return metrics as SummaryMetricsSnapshot
}

function readFindingsFile(
  filePath: string,
  fileName = 'findings.json',
): Array<Partial<HarnessFinding> & { message?: string }> {
  const findings = readJsonFile<unknown>(filePath)
  if (!Array.isArray(findings)) {
    throw new Error(`Invalid findings artifact: expected ${fileName} to contain an array`)
  }
  return findings as Array<Partial<HarnessFinding> & { message?: string }>
}

function readOptionalArtifact(artifactsDir: string, fileName: string) {
  return fs.existsSync(path.join(artifactsDir, fileName)) ? fileName : null
}

function buildParityFindings(parity: LabelParityResult): HarnessFinding[] {
  if (parity.ok) return []
  const findings: HarnessFinding[] = []
  if (parity.missingInSvg.length > 0) {
    findings.push({
      id: 'parity-missing-in-svg',
      severity: 'error',
      message: `labels missing in SVG output: ${parity.missingInSvg.join(', ')}`,
      ownerHint: 'diagram-text-artist',
    })
  }
  if (parity.missingInUnicode.length > 0) {
    findings.push({
      id: 'parity-missing-in-unicode',
      severity: 'error',
      message: `labels missing in Unicode text output: ${parity.missingInUnicode.join(', ')}`,
      ownerHint: 'diagram-text-artist',
    })
  }
  if (parity.missingInAscii.length > 0) {
    findings.push({
      id: 'parity-missing-in-ascii',
      severity: 'error',
      message: `labels missing in ASCII text output: ${parity.missingInAscii.join(', ')}`,
      ownerHint: 'diagram-text-artist',
    })
  }
  if (parity.malformedUnicodeCorners) {
    findings.push({
      id: 'parity-malformed-unicode-corners',
      severity: 'error',
      message: 'Unicode text output contains malformed unmerged L-corners',
      ownerHint: 'text-canvas',
    })
  }
  if (parity.nonAsciiGlyphsInAsciiOutput) {
    findings.push({
      id: 'parity-non-ascii-glyphs',
      severity: 'error',
      message: 'ASCII text output contains non-ASCII diagram glyphs',
      ownerHint: 'diagram-text-artist',
    })
  }
  return findings
}

export function readHarnessArtifacts(opts: { artifactsDir: string }): ReadHarnessArtifactsResult {
  const metricsPath = path.join(opts.artifactsDir, REQUIRED_ARTIFACTS.metrics)
  const findingsPath = path.join(opts.artifactsDir, REQUIRED_ARTIFACTS.findings)
  const asciiMetricsPath = path.join(opts.artifactsDir, OPTIONAL_ARTIFACTS.ascii_metrics)
  const asciiFindingsPath = path.join(opts.artifactsDir, OPTIONAL_ARTIFACTS.ascii_findings)

  const hasSvgMetrics = fs.existsSync(metricsPath)
  const hasSvgFindings = fs.existsSync(findingsPath)
  const hasAsciiMetrics = fs.existsSync(asciiMetricsPath)
  const hasAsciiFindings = fs.existsSync(asciiFindingsPath)

  // Text-only run (target: 'text'): ascii-metrics.json + ascii-findings.json without SVG metrics.json
  if (!hasSvgMetrics && !hasSvgFindings && hasAsciiMetrics && hasAsciiFindings) {
    const textArtifact = readOptionalArtifact(opts.artifactsDir, OPTIONAL_ARTIFACTS.text)
    return {
      metrics: readMetricsFile(asciiMetricsPath, OPTIONAL_ARTIFACTS.ascii_metrics),
      findings: readFindingsFile(asciiFindingsPath, OPTIONAL_ARTIFACTS.ascii_findings),
      artifacts: {
        svg: null,
        png: null,
        browser_png: readOptionalArtifact(opts.artifactsDir, OPTIONAL_ARTIFACTS.browser_png),
        dom_html: readOptionalArtifact(opts.artifactsDir, OPTIONAL_ARTIFACTS.dom_html),
        metrics: OPTIONAL_ARTIFACTS.ascii_metrics,
        findings: OPTIONAL_ARTIFACTS.ascii_findings,
        ...(textArtifact ? { text: textArtifact } : {}),
        ascii_metrics: OPTIONAL_ARTIFACTS.ascii_metrics,
        ascii_findings: OPTIONAL_ARTIFACTS.ascii_findings,
      },
    }
  }

  if (!hasSvgMetrics) {
    throw new Error('Missing required artifact: metrics.json')
  }
  if (!hasSvgFindings) {
    throw new Error('Missing required artifact: findings.json')
  }

  const findings = [...readFindingsFile(findingsPath)]
  const asciiFindingsFile = readOptionalArtifact(opts.artifactsDir, OPTIONAL_ARTIFACTS.ascii_findings)
  if (asciiFindingsFile) {
    findings.push(...readFindingsFile(asciiFindingsPath, OPTIONAL_ARTIFACTS.ascii_findings))
  }

  const parityFile = readOptionalArtifact(opts.artifactsDir, OPTIONAL_ARTIFACTS.parity)
  if (parityFile) {
    const parity = readJsonFile<LabelParityResult>(path.join(opts.artifactsDir, parityFile))
    findings.push(...buildParityFindings(parity))
  }

  const textArtifact = readOptionalArtifact(opts.artifactsDir, OPTIONAL_ARTIFACTS.text)
  const asciiMetricsFile = readOptionalArtifact(opts.artifactsDir, OPTIONAL_ARTIFACTS.ascii_metrics)

  return {
    metrics: readMetricsFile(metricsPath),
    findings,
    artifacts: {
      svg: readOptionalArtifact(opts.artifactsDir, OPTIONAL_ARTIFACTS.svg),
      png: readOptionalArtifact(opts.artifactsDir, OPTIONAL_ARTIFACTS.png),
      browser_png: readOptionalArtifact(opts.artifactsDir, OPTIONAL_ARTIFACTS.browser_png),
      dom_html: readOptionalArtifact(opts.artifactsDir, OPTIONAL_ARTIFACTS.dom_html),
      metrics: REQUIRED_ARTIFACTS.metrics,
      findings: REQUIRED_ARTIFACTS.findings,
      ...(textArtifact ? { text: textArtifact } : {}),
      ...(asciiMetricsFile ? { ascii_metrics: asciiMetricsFile } : {}),
      ...(asciiFindingsFile ? { ascii_findings: asciiFindingsFile } : {}),
      ...(parityFile ? { parity: parityFile } : {}),
    },
  }
}
