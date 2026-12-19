import { runCaptureBrowser } from '../capture/capture-browser'

export type CaptureOptions = {
  cwd: string
  caseId?: string
  inputFile?: string
  outDir: string
  baseUrl?: string
  viewport?: { width: number; height: number }
}

export async function runCapture(opts: CaptureOptions) {
  return runCaptureBrowser(opts)
}
