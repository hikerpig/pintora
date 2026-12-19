import { DEFAULT_CAPTURE_ARTIFACTS, DEFAULT_CAPTURE_VIEWPORT } from '../contracts'
import { readDiagramSource, resolveDiagramInput } from '../cases/registry'
import { capturePreviewArtifacts } from './browser-capture'
import { buildBrowserPreviewUrl } from './browser-preview-url'

export async function runCaptureBrowser(opts: {
  cwd: string
  caseId?: string
  inputFile?: string
  outDir: string
  baseUrl?: string
  viewport?: { width: number; height: number }
}) {
  const resolved = resolveDiagramInput({
    cwd: opts.cwd,
    caseId: opts.caseId,
    inputFile: opts.inputFile,
  })
  const code = readDiagramSource(resolved.inputFile)
  const previewUrl = buildBrowserPreviewUrl({
    code,
    baseUrl: opts.baseUrl,
  })

  await capturePreviewArtifacts({
    previewUrl,
    outDir: opts.outDir,
    viewport: opts.viewport || DEFAULT_CAPTURE_VIEWPORT,
  })

  return {
    status: 'ok' as const,
    artifacts: [DEFAULT_CAPTURE_ARTIFACTS.screenshot, DEFAULT_CAPTURE_ARTIFACTS.dom],
    renderer: 'svg-preview' as const,
    previewUrl,
  }
}
