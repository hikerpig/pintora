import * as fs from 'node:fs'
import * as path from 'node:path'
import type { CheckStatus } from '../contracts'
import type { HarnessFinding } from '../inspection/findings'
import { type LabelParityResult, parityResultToFindings } from '../inspection/label-parity'
import { renderAsciiPreviewSvg } from '../rendering/ascii-preview-svg'

export type SideBySideInput = {
  caseId?: string | null
  diagramType?: string | null
  status?: CheckStatus
  svgContent?: string | null
  renderTxt?: string | null
  asciiPreviewSvg?: string | null
  findings?: Array<Partial<HarnessFinding>>
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function readOptionalText(filePath: string): string | null {
  return fs.existsSync(filePath) ? fs.readFileSync(filePath, 'utf8') : null
}

function readOptionalFindings(filePath: string): Array<Partial<HarnessFinding>> {
  if (!fs.existsSync(filePath)) return []
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'))
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

export function renderSideBySideHtml(input: SideBySideInput): { html: string; asciiPreviewSvg: string | null } {
  const asciiPreviewSvg =
    input.asciiPreviewSvg ?? (input.renderTxt != null ? renderAsciiPreviewSvg(input.renderTxt) : null)
  const findings = input.findings ?? []

  const findingsRows =
    findings.length > 0
      ? findings
          .map(f => {
            const cell = f.cell ? `(${f.cell.x}, ${f.cell.y})` : '-'
            const cropHtml = f.crop?.length ? `<pre class="crop">${escapeHtml(f.crop.join('\n'))}</pre>` : '-'
            return `<tr>
  <td><code>${escapeHtml(f.id ?? 'finding')}</code></td>
  <td>${escapeHtml(f.severity ?? 'warning')}</td>
  <td>${escapeHtml(f.ownerHint ?? '-')}</td>
  <td>${escapeHtml(cell)}</td>
  <td>${escapeHtml(f.message ?? '')}</td>
  <td>${cropHtml}</td>
</tr>`
          })
          .join('\n')
      : '<tr><td colspan="6">No findings recorded.</td></tr>'

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>Pintora Side-by-Side Comparison: ${escapeHtml(input.caseId ?? 'adhoc')}</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; margin: 20px; color: #1f2937; background: #f9fafb; }
    header { margin-bottom: 16px; padding: 12px 16px; background: #fff; border: 1px solid #e5e7eb; border-radius: 8px; }
    .meta { display: flex; gap: 16px; font-size: 13px; color: #4b5563; flex-wrap: wrap; }
    .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; margin-bottom: 16px; }
    .card { background: #fff; border: 1px solid #e5e7eb; border-radius: 8px; padding: 12px; overflow: auto; }
    .card h2 { font-size: 14px; margin: 0 0 10px 0; color: #111827; }
    pre { font-family: "Source Code Pro", Menlo, Consolas, monospace; font-size: 12px; line-height: 1.35; background: #f3f4f6; padding: 10px; border-radius: 6px; overflow: auto; }
    pre.crop { margin: 0; font-size: 11px; padding: 4px 6px; }
    table { width: 100%; border-collapse: collapse; background: #fff; border: 1px solid #e5e7eb; font-size: 13px; }
    th, td { border: 1px solid #e5e7eb; padding: 8px; text-align: left; vertical-align: top; }
    th { background: #f3f4f6; }
  </style>
</head>
<body>
  <header>
    <h1 style="margin:0 0 8px 0;font-size:18px;">Side-by-Side Visual Comparison</h1>
    <div class="meta">
      <span><strong>Case:</strong> ${escapeHtml(input.caseId ?? '(adhoc)')}</span>
      <span><strong>Type:</strong> ${escapeHtml(input.diagramType ?? 'unknown')}</span>
      <span><strong>Status:</strong> ${escapeHtml(input.status ?? 'ok')}</span>
      <span><strong>Findings:</strong> ${findings.length}</span>
    </div>
  </header>
  <section class="grid">
    <div class="card">
      <h2>Vector SVG (render.svg)</h2>
      ${input.svgContent ? `<div class="svg-wrap">${input.svgContent}</div>` : '<p>No SVG artifact present.</p>'}
    </div>
    <div class="card">
      <h2>Text Preview (ascii-preview.svg &amp; render.txt)</h2>
      ${asciiPreviewSvg ? `<div class="svg-wrap">${asciiPreviewSvg}</div>` : '<p>No ASCII preview generated.</p>'}
      ${input.renderTxt != null ? `<h3>Raw Text (render.txt)</h3><pre>${escapeHtml(input.renderTxt)}</pre>` : ''}
    </div>
  </section>
  <section class="card">
    <h2>Findings</h2>
    <table>
      <thead>
        <tr><th>ID</th><th>Severity</th><th>Owner Hint</th><th>Cell</th><th>Message</th><th>Crop</th></tr>
      </thead>
      <tbody>
        ${findingsRows}
      </tbody>
    </table>
  </section>
</body>
</html>
`
  return { html, asciiPreviewSvg }
}

export function writeSideBySidePack(opts: {
  outDir: string
  caseId?: string | null
  diagramType?: string | null
  status?: CheckStatus
  svgContent?: string | null
  renderTxt?: string | null
  findings?: Array<Partial<HarnessFinding>>
}) {
  const { html, asciiPreviewSvg } = renderSideBySideHtml(opts)
  fs.mkdirSync(opts.outDir, { recursive: true })
  const artifacts: string[] = []

  if (asciiPreviewSvg !== null) {
    fs.writeFileSync(path.join(opts.outDir, 'ascii-preview.svg'), asciiPreviewSvg)
    artifacts.push('ascii-preview.svg')
  }
  const htmlPath = path.join(opts.outDir, 'comparison.html')
  fs.writeFileSync(htmlPath, html)
  artifacts.push('comparison.html')

  return { htmlPath, hasAsciiPreview: asciiPreviewSvg !== null, artifacts }
}

function readOptionalParityFindings(filePath: string): Array<Partial<HarnessFinding>> {
  if (!fs.existsSync(filePath)) return []
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8')) as Partial<LabelParityResult>
    if (!parsed || typeof parsed !== 'object' || parsed.ok) return []
    return parityResultToFindings(parsed)
  } catch {
    return []
  }
}

export function buildSideBySideFromArtifactsDir(opts: {
  artifactsDir: string
  outDir: string
  caseId?: string | null
  diagramType?: string | null
  status?: CheckStatus
}) {
  const svgContent = readOptionalText(path.join(opts.artifactsDir, 'render.svg'))
  const renderTxt = readOptionalText(path.join(opts.artifactsDir, 'render.txt'))
  const existingPreview = readOptionalText(path.join(opts.artifactsDir, 'ascii-preview.svg'))
  const findings = [
    ...readOptionalFindings(path.join(opts.artifactsDir, 'findings.json')),
    ...readOptionalFindings(path.join(opts.artifactsDir, 'ascii-findings.json')),
    ...readOptionalParityFindings(path.join(opts.artifactsDir, 'parity.json')),
  ]
  const { html, asciiPreviewSvg } = renderSideBySideHtml({
    caseId: opts.caseId,
    diagramType: opts.diagramType,
    status: opts.status,
    svgContent,
    renderTxt,
    asciiPreviewSvg: renderTxt === null ? existingPreview : null,
    findings,
  })

  fs.mkdirSync(opts.outDir, { recursive: true })
  const artifacts: string[] = []
  if (asciiPreviewSvg !== null) {
    fs.writeFileSync(path.join(opts.outDir, 'ascii-preview.svg'), asciiPreviewSvg)
    artifacts.push('ascii-preview.svg')
  }
  const htmlPath = path.join(opts.outDir, 'comparison.html')
  fs.writeFileSync(htmlPath, html)
  artifacts.push('comparison.html')

  return { htmlPath, hasAsciiPreview: asciiPreviewSvg !== null, artifacts }
}
