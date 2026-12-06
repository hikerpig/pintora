import * as fs from 'node:fs'
import * as path from 'node:path'
import type { HarnessFinding } from '../../inspection/findings'
import { renderAsciiPreviewSvg } from '../../rendering/ascii-preview-svg'
import type { HarnessReviewAdapter, HarnessReviewAdapterInput } from '../review-contracts'
import { writePackDirPayload } from './pack-dir'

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

export function buildSideBySideComparisonAssets(opts: {
  artifactsDir: string
  resolvedPackDir: string
  input: HarnessReviewAdapterInput
}) {
  const { artifactsDir, resolvedPackDir, input } = opts
  const svgFile = input.payload.artifacts.svg
    ? path.join(artifactsDir, input.payload.artifacts.svg)
    : path.join(artifactsDir, 'render.svg')
  const svgContent = readOptionalText(svgFile)
  const renderTxt = readOptionalText(path.join(artifactsDir, 'render.txt'))

  const existingPreview = readOptionalText(path.join(artifactsDir, 'ascii-preview.svg'))
  const asciiPreviewSvg = existingPreview ?? (renderTxt !== null ? renderAsciiPreviewSvg(renderTxt) : null)
  if (asciiPreviewSvg !== null) {
    fs.writeFileSync(path.join(resolvedPackDir, 'ascii-preview.svg'), asciiPreviewSvg)
  }

  const combinedFindings: Array<Partial<HarnessFinding>> = [
    ...readOptionalFindings(path.join(artifactsDir, input.payload.artifacts.findings)),
    ...(input.payload.artifacts.findings !== 'ascii-findings.json'
      ? readOptionalFindings(path.join(artifactsDir, 'ascii-findings.json'))
      : []),
  ]

  const findingsRows =
    combinedFindings.length > 0
      ? combinedFindings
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
  <title>Pintora Side-by-Side Review: ${escapeHtml(input.payload.case_id ?? input.payload.run_id)}</title>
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
    <h1 style="margin:0 0 8px 0;font-size:18px;">Side-by-Side Visual Review</h1>
    <div class="meta">
      <span><strong>Case:</strong> ${escapeHtml(input.payload.case_id ?? '(adhoc)')}</span>
      <span><strong>Type:</strong> ${escapeHtml(input.payload.diagram_type ?? 'unknown')}</span>
      <span><strong>Status:</strong> ${escapeHtml(input.payload.status)}</span>
      <span><strong>Next:</strong> ${escapeHtml(input.payload.next_action)}</span>
    </div>
  </header>
  <section class="grid">
    <div class="card">
      <h2>Vector SVG (render.svg)</h2>
      ${svgContent ? `<div class="svg-wrap">${svgContent}</div>` : '<p>No SVG artifact present.</p>'}
    </div>
    <div class="card">
      <h2>Text Preview (ascii-preview.svg &amp; render.txt)</h2>
      ${asciiPreviewSvg ? `<div class="svg-wrap">${asciiPreviewSvg}</div>` : '<p>No ASCII preview generated.</p>'}
      ${renderTxt !== null ? `<h3>Raw Text (render.txt)</h3><pre>${escapeHtml(renderTxt)}</pre>` : ''}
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
  fs.writeFileSync(path.join(resolvedPackDir, 'comparison.html'), html)
  return {
    hasAsciiPreview: asciiPreviewSvg !== null,
  }
}

export const sideBySidePackAdapter: HarnessReviewAdapter = {
  name: 'side-by-side-pack',
  async run(input) {
    const packDir = input.packDir ?? path.resolve(input.artifactsDir, 'review-pack')
    const { resolvedPackDir, relativePackDir } = writePackDirPayload({
      artifactsDir: input.artifactsDir,
      packDir,
      payload: input.payload,
    })

    buildSideBySideComparisonAssets({
      artifactsDir: input.artifactsDir,
      resolvedPackDir,
      input,
    })

    return {
      adapter: 'side-by-side-pack',
      status: 'completed',
      verdict: 'needs_human_review',
      confidence: null,
      summary: 'side-by-side SVG and Text comparison pack generated for visual review',
      artifacts: {
        pack_dir: relativePackDir,
      },
    }
  },
}
