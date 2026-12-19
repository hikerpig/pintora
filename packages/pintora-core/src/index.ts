export * from './type'
import configApi, { PintoraConfig } from './config'
import * as configEngine from './config-engine'
import { ConfigMeta, ConfigParam, interpreteConfigs } from './config-engine'
import { DEFAULT_FONT_FAMILY } from './consts'
import { DiagramEvent, diagramEventMakerFactory, diagramEventManager } from './diagram-event'
import { diagramRegistry } from './diagram-registry'
import { logger, setLogLevel } from './logger'
import { preprocessExtractor } from './pre'
import { SymbolDef, symbolRegistry, SymbolStyleAttrs } from './symbol-registry'
import { ITheme, themeRegistry } from './themes'
import {
  DiagramArtistOptions,
  DeepPartial,
  TextArtistOptions,
  TextCharset,
  TextColorMode,
  TextDiagramPlan,
  TextRendererConfig,
} from './type'
import { IDiagramEvent, IGraphicEvent } from './types/event'
import {
  calculateTextDimensions,
  decodeCodeInUrl,
  encodeForUrl,
  makeMark,
  parseColor,
  renderTextDiagramPlan,
  tinycolor,
} from './util'

export * from './util'

export type DrawOptions = {
  onError?(error: Error): void
  config?: PintoraConfig
} & DiagramArtistOptions

export type DrawTextOptions = {
  onError?(error: Error): void
  config?: DeepPartial<PintoraConfig>
} & TextArtistOptions

const VALID_COLOR_MODES = new Set<TextColorMode>(['none', 'ansi16', 'ansi256', 'truecolor'])

function resolveTextRendererConfig(diagramIR: unknown, opts?: DrawTextOptions): TextRendererConfig {
  const ir = diagramIR as {
    configParams?: ConfigParam[]
    overrideConfig?: DeepPartial<PintoraConfig>
  }

  let paramCharset: TextCharset | undefined
  let paramMaxWidth: number | undefined
  let paramColorMode: TextColorMode | undefined
  if (Array.isArray(ir?.configParams)) {
    for (const param of ir.configParams) {
      if (param.key === 'textCharset' && (param.value === 'unicode' || param.value === 'ascii')) {
        paramCharset = param.value
      } else if (param.key === 'textMaxWidth' || param.key === 'maxWidth') {
        const parsed = parseInt(param.value, 10)
        if (!isNaN(parsed) && parsed > 0) {
          paramMaxWidth = parsed
        }
      } else if (param.key === 'textColor' && VALID_COLOR_MODES.has(param.value as TextColorMode)) {
        paramColorMode = param.value as TextColorMode
      }
    }
  }

  const overrideTextRenderer = ir?.overrideConfig?.core?.textRenderer
  const callConfigTextRenderer = opts?.config?.core?.textRenderer
  const globalTextRenderer = configApi.getConfig<PintoraConfig>().core?.textRenderer

  const charset: TextCharset =
    opts?.charset ??
    paramCharset ??
    overrideTextRenderer?.charset ??
    callConfigTextRenderer?.charset ??
    globalTextRenderer?.charset ??
    'unicode'

  const maxWidth: number | undefined =
    opts?.maxWidth ??
    paramMaxWidth ??
    overrideTextRenderer?.maxWidth ??
    callConfigTextRenderer?.maxWidth ??
    globalTextRenderer?.maxWidth

  const colorMode: TextColorMode =
    opts?.colorMode ??
    paramColorMode ??
    overrideTextRenderer?.colorMode ??
    callConfigTextRenderer?.colorMode ??
    globalTextRenderer?.colorMode ??
    'none'

  return {
    charset,
    ...(maxWidth !== undefined ? { maxWidth } : {}),
    colorMode,
  }
}

function getConfigForDiagram(diagram: { configKey?: string }, config?: DeepPartial<PintoraConfig>) {
  if (config && diagram.configKey && (config as any)[diagram.configKey]) {
    return (config as any)[diagram.configKey]
  }
  return undefined
}

function prepareDiagramParse(text: string, onError?: (error: Error) => void, opts?: { requireTextArtist?: boolean }) {
  const preResult = preprocessExtractor.parse(text)
  const textToParse = preResult.content

  const diagram = diagramRegistry.detectDiagram(textToParse)
  if (!diagram) {
    const errMessage = `[pintora] no diagram detected with input: ${textToParse.slice(0, 30)}`
    logger.warn(errMessage)
    if (onError) {
      onError(new Error(errMessage))
    }
    return
  }

  if (opts?.requireTextArtist && !diagram.textArtist) {
    const errMessage = `[pintora] diagram does not register a textArtist for input: ${textToParse.slice(0, 30)}`
    logger.warn(errMessage)
    if (onError) {
      onError(new Error(errMessage))
    }
    return
  }

  diagram.clear()
  const diagramIR = diagram.parser.parse(textToParse, {
    preContent: preResult.hasPreBlock && preResult.preContent ? preResult.preContent : undefined,
  })

  return {
    diagram,
    diagramIR,
  }
}

/**
 * Given input text, find diagram implementations in diagramRegistry,
 * parse to diagramIR, and call artist to generate graphicIR
 */
export function parseAndDraw(text: string, opts: DrawOptions) {
  const { onError, config } = opts
  const prepared = prepareDiagramParse(text, onError)
  if (!prepared) return
  const { diagram, diagramIR } = prepared

  const configForArtist = getConfigForDiagram(diagram, config)
  const graphicIR = diagram.artist.draw(diagramIR, configForArtist, opts)

  return {
    diagramIR,
    graphicIR,
  }
}

function parseAndDrawTextInternal(
  text: string,
  opts?: DrawTextOptions,
): { diagramIR: unknown; plan: TextDiagramPlan; resolvedTextConfig: TextRendererConfig } | undefined {
  const prepared = prepareDiagramParse(text, opts?.onError, { requireTextArtist: true })
  if (!prepared) return
  const { diagram, diagramIR } = prepared

  const configForArtist = getConfigForDiagram(diagram, opts?.config)
  const resolvedTextConfig = resolveTextRendererConfig(diagramIR, opts)
  const plan = diagram.textArtist!.drawText(diagramIR, configForArtist, resolvedTextConfig)

  if (resolvedTextConfig.maxWidth && plan.width > resolvedTextConfig.maxWidth) {
    logger.warn(`[pintora] text diagram width (${plan.width}) exceeds maxWidth (${resolvedTextConfig.maxWidth})`)
  }

  return {
    diagramIR,
    plan,
    resolvedTextConfig,
  }
}

/**
 * Zero-DOM entry point: parse input text and compile directly to a TextDiagramPlan.
 */
export function parseAndDrawText(
  text: string,
  opts?: DrawTextOptions,
): { diagramIR: unknown; plan: TextDiagramPlan } | undefined {
  const result = parseAndDrawTextInternal(text, opts)
  if (!result) return
  return {
    diagramIR: result.diagramIR,
    plan: result.plan,
  }
}

/**
 * Zero-DOM entry point: parse, plan, and render input DSL directly to a plain-text diagram string.
 */
export function renderToText(text: string, opts?: DrawTextOptions): string {
  const result = parseAndDrawTextInternal(text, opts)
  if (!result) return ''
  return renderTextDiagramPlan(result.plan, {
    charset: result.resolvedTextConfig.charset,
    colorMode: result.resolvedTextConfig.colorMode,
  })
}

export const util = {
  encodeForUrl,
  decodeCodeInUrl,
  makeMark,
  calculateTextDimensions,
  parseColor,
  tinycolor,
}

export {
  configApi,
  configEngine,
  DEFAULT_FONT_FAMILY,
  DiagramEvent,
  diagramEventMakerFactory,
  diagramEventManager,
  diagramRegistry,
  interpreteConfigs,
  logger,
  setLogLevel,
  symbolRegistry,
  themeRegistry,
  tinycolor,
}

export type {
  ConfigMeta,
  ConfigParam,
  DiagramArtistOptions,
  IDiagramEvent,
  IGraphicEvent,
  ITheme,
  PintoraConfig,
  SymbolDef,
  SymbolStyleAttrs,
}
