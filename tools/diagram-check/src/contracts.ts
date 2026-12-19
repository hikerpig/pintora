export type CheckStatus = 'ok' | 'suspicious' | 'fail'

export type CheckTarget = 'text' | 'svg' | 'both'

export type DiagramType =
  | 'er'
  | 'sequence'
  | 'class'
  | 'component'
  | 'dot'
  | 'activity'
  | 'mindmap'
  | 'gantt'
  | 'unknown'

export type CaseMeta = {
  id: string
  diagram_type: DiagramType
  title: string
  input_file: string
  tags: string[]
  checks: string[]
  escalation_policy?: {
    capture_browser_on: CheckStatus[]
  }
  golden?: {
    require_svg: boolean
    require_browser_png: boolean
  }
}

export type CaptureViewport = {
  width: number
  height: number
}

export const DEFAULT_PREVIEW_BASE_URL = 'http://localhost:3001/demo/preview/'
export const DEFAULT_CAPTURE_VIEWPORT: CaptureViewport = { width: 1440, height: 960 }
export const DEFAULT_CAPTURE_ARTIFACTS = {
  screenshot: 'browser.png',
  dom: 'dom.html',
}
