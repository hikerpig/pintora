import { tinycolor } from '@pintora/core'
import { getParamRulesFromConfig, interpreteConfigs, makeConfigurator } from '../util/config'
import { PALETTE } from '../util/theme'
import { BaseFontConfig, defaultFontConfig, getFontConfigRules } from '../util/font-config'

export type GanttConf = BaseFontConfig & {
  barHeight: number
  barGap: number
  topPadding: number
  sidePadding: number
  gridLineStartPadding: number

  numberSectionStyles: number

  axisFormat: string
  axisLabelFontSize: number
  gridLineWidth: number
  gridLineColor: string
  axisLabelColor: string

  markLineColor: string

  barBackground: string
  barBorderColor: string
  barBorderRadius: number

  sectionBackgrounds: string[]
  sectionLabelColor: string

  fontColor: string
}

export const defaultConfig: GanttConf = {
  ...defaultFontConfig,
  barHeight: 20,
  barGap: 2,
  topPadding: 30,
  sidePadding: 20,
  gridLineStartPadding: 20,

  numberSectionStyles: 4,

  axisFormat: 'YY-MM-DD',
  axisLabelFontSize: 10,
  gridLineWidth: 2,
  gridLineColor: PALETTE.normalDark,
  axisLabelColor: PALETTE.normalDark,

  markLineColor: PALETTE.pink,

  barBackground: PALETTE.orange,
  barBorderColor: PALETTE.normalDark,
  barBorderRadius: 2,

  sectionBackgrounds: ['#fff0da', undefined], // will be infered from theme
  sectionLabelColor: PALETTE.normalDark,

  fontColor: PALETTE.normalDark,
}

export const GANTT_PARAM_DIRECTIVE_RULES = {
  ...getParamRulesFromConfig(defaultConfig),
  ...getFontConfigRules(),
  axisFormat: { valueType: 'string' },
} as const

export const configKey = 'gantt'

const configurator = makeConfigurator<GanttConf>({
  defaultConfig,
  configKey,
  getConfigFromParamDirectives(configParams) {
    return interpreteConfigs(GANTT_PARAM_DIRECTIVE_RULES, configParams)
  },
  getConfigFromTheme(t, conf) {
    const canvasBgInstance = tinycolor(t.canvasBackground || 'white')
    const isBgLight = canvasBgInstance.isLight()
    const isTextLight = tinycolor(t.textColor).isLight()

    const fontColorOverBackground =
      isBgLight !== isTextLight ? t.textColor : isBgLight ? PALETTE.normalDark : PALETTE.white
    const gridLineColor = isBgLight
      ? tinycolor(fontColorOverBackground).lighten(20).toHexString()
      : tinycolor(fontColorOverBackground).darken(20).toHexString()

    const primaryColorInstance = tinycolor(t.primaryColor)
    const sectionBackgrounds = [primaryColorInstance.brighten(20).desaturate(10).toHexString(), undefined]

    return {
      barBackground: t.primaryColor,
      barBorderColor: t.primaryBorderColor,
      fontColor: t.textColor,
      axisLabelColor: fontColorOverBackground,
      sectionLabelColor: fontColorOverBackground,
      sectionBackgrounds,
      gridLineColor,
    }
  },
})

export const getConf = configurator.getConfig
