import { diagramRegistry, parseAndDrawText, renderTextDiagramPlan, renderToText } from '@pintora/core'
import { DIAGRAMS } from '@pintora/diagrams'
import type { DeepPartial, PintoraConfig } from '@pintora/standalone'
import type { DiagramType } from '../contracts'

type CanvasWindow = {
  HTMLCanvasElement: {
    prototype: HTMLCanvasElement
  }
}

const DEFAULT_BACKGROUND = {
  light: '#FFFFFF',
  dark: '#282A36',
}

export type DiagramRenderOptions = {
  code: string
  backgroundColor?: string
  pintoraConfig?: DeepPartial<PintoraConfig>
  width?: number
}

export function inferDiagramType(code: string): DiagramType {
  if (/^\s*erDiagram\b/m.test(code)) return 'er'
  if (/^\s*sequenceDiagram\b/m.test(code)) return 'sequence'
  if (/^\s*classDiagram\b/m.test(code)) return 'class'
  if (/^\s*componentDiagram\b/m.test(code)) return 'component'
  if (/^\s*activityDiagram\b/m.test(code)) return 'activity'
  if (/^\s*mindmap\b/m.test(code)) return 'mindmap'
  if (/^\s*dotDiagram\b/m.test(code)) return 'dot'
  if (/^\s*gantt\b/m.test(code)) return 'gantt'
  return 'unknown'
}

class GlobalPatcher {
  private records: Record<string, { descriptor?: PropertyDescriptor; prevValue: unknown; value: unknown }> = {}

  set<K extends keyof typeof globalThis>(key: K, value: (typeof globalThis)[K]) {
    const descriptor = Object.getOwnPropertyDescriptor(globalThis, key)
    const prevValue = globalThis[key]
    this.records[key as string] = { descriptor, prevValue, value }

    if (!descriptor || descriptor.writable) {
      globalThis[key] = value
      return
    }

    Object.defineProperty(globalThis, key, {
      configurable: true,
      enumerable: descriptor.enumerable ?? true,
      writable: true,
      value,
    })
  }

  restore() {
    for (const [key, record] of Object.entries(this.records)) {
      if ((globalThis as Record<string, unknown>)[key] !== record.value) continue
      if (record.descriptor) {
        Object.defineProperty(globalThis, key, record.descriptor)
      } else {
        ;(globalThis as Record<string, unknown>)[key] = record.prevValue
      }
    }
  }
}

function patchWindowCanvas(window: CanvasWindow, createCanvas: typeof import('canvas').createCanvas) {
  const prototype = window.HTMLCanvasElement.prototype
  const descriptor = Object.getOwnPropertyDescriptor(prototype, 'getContext')

  Object.defineProperty(prototype, 'getContext', {
    configurable: true,
    value(this: HTMLCanvasElement, contextId: string, ...args: unknown[]) {
      const self = this as HTMLCanvasElement & { __diagramCheckCanvas?: ReturnType<typeof createCanvas> }
      if (!self.__diagramCheckCanvas) {
        self.__diagramCheckCanvas = createCanvas(self.width || 300, self.height || 150)
      }
      return (self.__diagramCheckCanvas.getContext as (...params: unknown[]) => unknown)(contextId, ...args)
    },
  })

  return () => {
    if (descriptor) {
      Object.defineProperty(prototype, 'getContext', descriptor)
    } else {
      delete (prototype as { getContext?: unknown }).getContext
    }
  }
}

function registerDiagramsForText() {
  for (const name of Object.keys(DIAGRAMS)) {
    if (diagramRegistry.getDiagram(name)) continue
    diagramRegistry.registerDiagram(name, DIAGRAMS[name as keyof typeof DIAGRAMS])
  }
}

export async function renderDiagramAscii(opts: DiagramRenderOptions & { charset?: 'unicode' | 'ascii' }) {
  registerDiagramsForText()
  const res = parseAndDrawText(opts.code, {
    config: opts.pintoraConfig,
    charset: opts.charset,
  })
  const plan = res?.plan || null
  const text = plan ? renderTextDiagramPlan(plan, { charset: opts.charset ?? 'unicode' }) : ''
  const asciiText = renderToText(opts.code, {
    config: opts.pintoraConfig,
    charset: 'ascii',
  })
  return { text, asciiText, plan, diagramIR: res?.diagramIR }
}

export async function renderDiagramSvg(opts: DiagramRenderOptions): Promise<string> {
  const { CanvasPattern, createCanvas } = require('canvas') as typeof import('canvas')
  const { JSDOM } = require('jsdom') as typeof import('jsdom')
  const { pintoraStandalone } = require('@pintora/standalone') as typeof import('@pintora/standalone')

  const dom = new JSDOM('<!DOCTYPE html><body></body>')
  const document = dom.window.document
  const container = document.createElement('div')
  container.id = 'diagram-check-container'

  const patcher = new GlobalPatcher()
  patcher.set('window', dom.window as unknown as typeof globalThis.window)
  patcher.set('document', document as unknown as typeof globalThis.document)
  patcher.set('CanvasPattern', CanvasPattern as unknown as typeof globalThis.CanvasPattern)
  const restoreCanvas = patchWindowCanvas(dom.window, createCanvas)
  ;(dom.window as unknown as { devicePixelRatio: number }).devicePixelRatio = 2

  return new Promise<string>((resolve, reject) => {
    let config = pintoraStandalone.getConfig<PintoraConfig>()
    if (opts.pintoraConfig) {
      config = pintoraStandalone.configApi.gnernateNewConfig(opts.pintoraConfig)
    }

    const containerSize = opts.width ? { width: opts.width } : undefined
    if (opts.width) {
      config = pintoraStandalone.configApi.gnernateNewConfig({ core: { useMaxWidth: true } })
    }

    const cleanup = () => {
      restoreCanvas()
      patcher.restore()
    }

    pintoraStandalone.renderTo(opts.code, {
      container,
      renderer: 'svg',
      containerSize,
      enhanceGraphicIR(ir) {
        if (!ir.bgColor) {
          const themeVariables: Partial<PintoraConfig['themeConfig']['themeVariables']> =
            config.themeConfig.themeVariables || {}
          ir.bgColor =
            opts.backgroundColor ||
            themeVariables.canvasBackground ||
            (themeVariables.isDark ? DEFAULT_BACKGROUND.dark : DEFAULT_BACKGROUND.light)
        }
        return ir
      },
      onRender(renderer) {
        try {
          const rootElement = renderer.getRootElement() as SVGSVGElement
          rootElement.setAttribute('xmlns', 'http://www.w3.org/2000/svg')
          resolve(rootElement.outerHTML)
        } finally {
          cleanup()
        }
      },
      onError(error) {
        cleanup()
        reject(error)
      },
    })
  })
}
