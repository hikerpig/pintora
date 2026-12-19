import { tinycolor } from '@pintora/core'
import { EdgeType, getParamRulesFromConfig, interpreteConfigs, makeConfigurator } from '../util/config'
import { PALETTE } from '../util/theme'
import { BaseFontConfig, defaultFontConfig, getFontConfigRules } from '../util/font-config'

export type ClassConf = BaseFontConfig & {
  diagramPadding: number

  layoutDirection: string
  ranksep: number
  nodesep: number
  edgesep: number
  edgeType: EdgeType
  orthoCornerRadius: number

  entityBackground: string
  entityBorderColor: string
  entityBodyBackground: string
  entityTextColor: string
  labelBackground: string
  relationLineColor: string
  relationTextColor: string

  entityRadius: number

  noteMargin: number
  noteTextColor: string
}

export const defaultConfig: ClassConf = {
  ...defaultFontConfig,
  diagramPadding: 15,

  layoutDirection: 'TB',
  ranksep: 10,
  nodesep: 20,
  edgesep: 10,
  edgeType: 'polyline',
  orthoCornerRadius: 6,

  entityBackground: PALETTE.orange,
  entityBorderColor: PALETTE.normalDark,
  entityBodyBackground: PALETTE.white,
  entityTextColor: PALETTE.normalDark,
  labelBackground: PALETTE.white,
  relationLineColor: PALETTE.normalDark,
  relationTextColor: PALETTE.normalDark,

  entityRadius: 2,

  noteMargin: 10,
  noteTextColor: PALETTE.normalDark,
} as const

export const CLASS_PARAM_DIRECTIVE_RULES = {
  ...getParamRulesFromConfig(defaultConfig),
  ...getFontConfigRules(),
} as const

export const configKey = 'class'

const configurator = makeConfigurator<ClassConf>({
  defaultConfig,
  configKey,
  getConfigFromParamDirectives(configParams) {
    return interpreteConfigs(CLASS_PARAM_DIRECTIVE_RULES, configParams)
  },
  getConfigFromTheme(t) {
    const primaryColorInstance = tinycolor(t.primaryColor)
    const entityBodyBackground = t.isDark
      ? t.groupBackground || t.canvasBackground || t.background1
      : primaryColorInstance.brighten(60).toHexString()
    return {
      entityBackground: t.primaryColor,
      entityBorderColor: t.primaryBorderColor,
      entityBodyBackground,
      entityTextColor: t.textColor,
      labelBackground: t.canvasBackground || t.background1,
      relationLineColor: t.primaryLineColor,
      relationTextColor: t.textColor,
      noteTextColor: t.noteTextColor || t.textColor,
    }
  },
})

export const getConf = configurator.getConfig
