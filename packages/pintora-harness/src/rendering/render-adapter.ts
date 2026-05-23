import type { RenderOptions, IRenderer } from '@pintora/renderer'
import { pintoraStandalone, type PintoraConfig, type DeepPartial } from '@pintora/standalone'
import { CanvasPattern, createCanvas } from 'canvas'
import { JSDOM } from 'jsdom'
import * as fs from 'node:fs'
import * as path from 'node:path'
import * as ts from 'typescript'

type PintoraCoreRuntime = typeof import('@pintora/core')
type PintoraDiagramsRuntime = typeof import('@pintora/diagrams')
type PintoraRendererRuntime = typeof import('@pintora/renderer')
type CommonJsModuleWithCompile = NodeJS.Module & { _compile(code: string, filename: string): void }
type CanvasWindow = {
  HTMLCanvasElement: {
    prototype: HTMLCanvasElement
  }
}

const DEFAULT_BACKGROUND = {
  light: '#FFFFFF',
  dark: '#282A36',
}

type HarnessRenderOptions = {
  code: string
  backgroundColor?: string
  pintoraConfig?: DeepPartial<PintoraConfig>
  width?: number
}

type HarnessRenderSvgOptions = HarnessRenderOptions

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

let workspaceEsmHookInstalled = false
let workspacePackageLibDirs: string[] | undefined

function installWorkspaceEsmRequireHook() {
  if (workspaceEsmHookInstalled) return

  const defaultJsLoader = require.extensions['.js']
  workspacePackageLibDirs = ['@pintora/core', '@pintora/diagrams', '@pintora/renderer'].map(packageName => {
    return path.dirname(require.resolve(packageName))
  })

  require.extensions['.js'] = (module, filename) => {
    if (workspacePackageLibDirs?.some(dir => filename.startsWith(dir + path.sep))) {
      const source = fs.readFileSync(filename, 'utf8')
      const output = ts.transpileModule(source, {
        compilerOptions: {
          target: ts.ScriptTarget.ES2019,
          module: ts.ModuleKind.CommonJS,
          esModuleInterop: true,
          sourceMap: false,
        },
        fileName: filename,
      }).outputText
      ;(module as CommonJsModuleWithCompile)._compile(output, filename)
      return
    }

    defaultJsLoader(module, filename)
  }

  workspaceEsmHookInstalled = true
}

function loadPintoraWorkspaceRuntime() {
  installWorkspaceEsmRequireHook()
  const core = require('@pintora/core') as PintoraCoreRuntime
  const diagrams = require('@pintora/diagrams') as PintoraDiagramsRuntime
  const renderer = require('@pintora/renderer') as PintoraRendererRuntime
  return { core, diagrams, renderer }
}

function patchWindowCanvas(window: CanvasWindow) {
  const prototype = window.HTMLCanvasElement.prototype
  const descriptor = Object.getOwnPropertyDescriptor(prototype, 'getContext')

  Object.defineProperty(prototype, 'getContext', {
    configurable: true,
    value(this: HTMLCanvasElement, contextId: string, ...args: unknown[]) {
      const self = this as HTMLCanvasElement & { __pintoraHarnessCanvas?: ReturnType<typeof createCanvas> }
      if (!self.__pintoraHarnessCanvas) {
        self.__pintoraHarnessCanvas = createCanvas(self.width || 300, self.height || 150)
      }
      return (self.__pintoraHarnessCanvas.getContext as (...params: unknown[]) => unknown)(contextId, ...args)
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

function prepareRender(opts: HarnessRenderOptions, rendererType: RenderOptions['renderer']) {
  const dom = new JSDOM('<!DOCTYPE html><body></body>')
  const document = dom.window.document
  const container = document.createElement('div')
  container.id = 'pintora-harness-container'

  const patcher = new GlobalPatcher()
  patcher.set('window', dom.window as unknown as typeof globalThis.window)
  patcher.set('document', document as unknown as typeof globalThis.document)
  patcher.set('CanvasPattern', CanvasPattern as unknown as typeof globalThis.CanvasPattern)
  const restoreCanvas = patchWindowCanvas(dom.window)
  ;(dom.window as unknown as { devicePixelRatio: number }).devicePixelRatio = 2

  const renderOptions: Pick<RenderOptions, 'renderer'> = { renderer: rendererType }

  return new Promise<{ renderer: IRenderer; cleanup(): void }>((resolve, reject) => {
    let config = pintoraStandalone.getConfig<PintoraConfig>()
    if (opts.pintoraConfig) {
      config = pintoraStandalone.configApi.gnernateNewConfig(opts.pintoraConfig)
    }

    const containerSize = opts.width ? { width: opts.width } : undefined
    if (opts.width) {
      config = pintoraStandalone.configApi.gnernateNewConfig({ core: { useMaxWidth: true } })
    }

    pintoraStandalone.renderTo(opts.code, {
      container,
      renderer: renderOptions.renderer,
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
        resolve({
          renderer,
          cleanup() {
            restoreCanvas()
            patcher.restore()
          },
        })
      },
      onError(error) {
        restoreCanvas()
        patcher.restore()
        reject(error)
      },
    })
  })
}

export async function renderHarnessSvg(opts: HarnessRenderSvgOptions) {
  const { renderer, cleanup } = await prepareRender(opts, 'svg')

  try {
    const rootElement = renderer.getRootElement() as SVGSVGElement
    rootElement.setAttribute('xmlns', 'http://www.w3.org/2000/svg')
    return rootElement.outerHTML
  } finally {
    cleanup()
  }
}

export async function renderHarnessAscii(opts: HarnessRenderOptions) {
  const { renderer, cleanup } = await prepareAsciiRender(opts)

  try {
    const text = (renderer as any).getTextContent?.() || (renderer.getRootElement() as HTMLElement).textContent || ''
    const plan = (renderer as any).ir?.rendererData?.ascii?.plan || null
    return { text, plan }
  } finally {
    cleanup()
  }
}

function registerDiagramsForAscii() {
  const { core, diagrams } = loadPintoraWorkspaceRuntime()

  Object.keys(diagrams.DIAGRAMS).forEach(name => {
    if (core.diagramRegistry.getDiagram(name)) return
    core.diagramRegistry.registerDiagram(name, diagrams.DIAGRAMS[name as keyof typeof diagrams.DIAGRAMS])
  })
}

function prepareAsciiRender(opts: HarnessRenderOptions) {
  const dom = new JSDOM('<!DOCTYPE html><body></body>')
  const document = dom.window.document
  const container = document.createElement('div')
  container.id = 'pintora-harness-ascii-container'

  const patcher = new GlobalPatcher()
  patcher.set('window', dom.window as unknown as typeof globalThis.window)
  patcher.set('document', document as unknown as typeof globalThis.document)
  patcher.set('CanvasPattern', CanvasPattern as unknown as typeof globalThis.CanvasPattern)
  const restoreCanvas = patchWindowCanvas(dom.window)
  ;(dom.window as unknown as { devicePixelRatio: number }).devicePixelRatio = 2

  registerDiagramsForAscii()

  return new Promise<{ renderer: IRenderer; cleanup(): void }>((resolve, reject) => {
    try {
      const { core, renderer: rendererRuntime } = loadPintoraWorkspaceRuntime()
      const drawResult = core.parseAndDraw(opts.code, {
        containerSize: opts.width ? { width: opts.width } : { width: 800 },
        config: opts.pintoraConfig as PintoraConfig,
      })
      if (!drawResult) throw new Error('Failed to parse and draw diagram for ASCII harness render')

      rendererRuntime.render(drawResult.graphicIR, {
        container,
        renderer: 'ascii' as RenderOptions['renderer'],
        onRender(renderer) {
          resolve({
            renderer,
            cleanup() {
              restoreCanvas()
              patcher.restore()
            },
          })
        },
      })
    } catch (error) {
      restoreCanvas()
      patcher.restore()
      reject(error)
    }
  })
}
