import { PALETTE } from '../util/theme'
import { EdgeType, getParamRulesFromConfig, interpreteConfigs, makeConfigurator } from '../util/config'
import { defaultFontConfig, getFontConfigRules, type BaseFontConfig } from '../util/font-config'

export type ActivityConf = BaseFontConfig & {
  diagramPadding: number

  edgesep: number
  edgeType: EdgeType
  useMaxWidth: boolean

  actionPaddingX: number
  actionPaddingY: number

  actionBackground: string
  actionBorderColor: string

  groupBackground: string
  groupBorderColor: string

  textColor: string
  edgeColor: string

  keywordBackground: string

  noteTextColor: string
  noteMargin: number

  labelTextColor: string
  labelBackground: string

  swimlaneBorderColor: string
  swimlaneHeaderBackground: string
  swimlaneTitleColor: string
  swimlaneBackground: string
  swimlanePhaseBorderColor: string
  swimlanePhaseHeaderBackground: string
  swimlanePhaseTitleColor: string
  swimlaneMinWidth: number
  swimlaneWidth: 'auto' | 'same'
  layoutDirection: 'TB' | 'LR'
}

export const defaultConfig: ActivityConf = {
  ...defaultFontConfig,
  diagramPadding: 15,

  edgesep: 30,
  edgeType: 'polyline',
  useMaxWidth: false,

  actionPaddingX: 10,
  actionPaddingY: 10,
  actionBackground: PALETTE.orange,
  actionBorderColor: PALETTE.normalDark,

  groupBackground: PALETTE.white,
  groupBorderColor: PALETTE.normalDark,

  textColor: PALETTE.normalDark,
  edgeColor: PALETTE.normalDark,

  keywordBackground: PALETTE.normalDark,

  noteTextColor: PALETTE.normalDark,
  noteMargin: 10,

  labelTextColor: PALETTE.normalDark,
  labelBackground: PALETTE.white,

  swimlaneBorderColor: PALETTE.normalDark,
  swimlaneHeaderBackground: PALETTE.white,
  swimlaneTitleColor: PALETTE.normalDark,
  swimlaneBackground: 'transparent',
  swimlanePhaseBorderColor: PALETTE.normalDark,
  swimlanePhaseHeaderBackground: PALETTE.white,
  swimlanePhaseTitleColor: PALETTE.normalDark,
  swimlaneMinWidth: 160,
  swimlaneWidth: 'auto',
  layoutDirection: 'TB',
} as const

export const ACTIVITY_PARAM_DIRECTIVE_RULES = {
  ...getParamRulesFromConfig(defaultConfig),
  ...getFontConfigRules(),

  actionPaddingX: { valueType: 'size' },
  actionPaddingY: { valueType: 'size' },
  actionBackground: { valueType: 'color' },
  actionBorderColor: { valueType: 'color' },

  groupBackground: { valueType: 'color' },
  groupBorderColor: { valueType: 'color' },

  textColor: { valueType: 'color' },
  edgeColor: { valueType: 'color' },

  keywordBackground: { valueType: 'color' },

  noteTextColor: { valueType: 'color' },
  noteMargin: { valueType: 'size' },

  labelBackground: { valueType: 'color' },
  labelTextColor: { valueType: 'color' },

  swimlaneBorderColor: { valueType: 'color' },
  swimlaneHeaderBackground: { valueType: 'color' },
  swimlaneTitleColor: { valueType: 'color' },
  swimlaneBackground: { valueType: 'color' },
  swimlanePhaseBorderColor: { valueType: 'color' },
  swimlanePhaseHeaderBackground: { valueType: 'color' },
  swimlanePhaseTitleColor: { valueType: 'color' },
  swimlaneMinWidth: { valueType: 'size' },
  swimlaneWidth: { valueType: 'string' },
  layoutDirection: { valueType: 'string' },
} as const

export const configKey = 'activity'

const configurator = makeConfigurator<ActivityConf>({
  defaultConfig,
  configKey,
  getConfigFromParamDirectives(configParams) {
    const out = interpreteConfigs(ACTIVITY_PARAM_DIRECTIVE_RULES, configParams)
    const { swimlaneWidth, layoutDirection, ...rest } = out
    return {
      ...rest,
      ...(swimlaneWidth === 'auto' || swimlaneWidth === 'same' ? { swimlaneWidth } : {}),
      ...(layoutDirection === 'TB' || layoutDirection === 'LR' ? { layoutDirection } : {}),
    } as Partial<ActivityConf>
  },
  getConfigFromTheme(t) {
    return {
      actionBackground: t.primaryColor,
      actionBorderColor: t.primaryBorderColor,
      groupBackground: t.groupBackground,
      groupBorderColor: t.primaryBorderColor,
      textColor: t.textColor,
      edgeColor: t.primaryLineColor,
      keywordBackground: t.textColor,
      noteTextColor: t.noteTextColor || t.textColor,
      labelBackground: t.canvasBackground || t.background1,
      labelTextColor: t.textColor,
      swimlaneBorderColor: t.primaryBorderColor,
      swimlaneHeaderBackground: t.groupBackground || t.background1,
      swimlaneTitleColor: t.textColor,
      swimlaneBackground: t.canvasBackground || t.background1,
      swimlanePhaseBorderColor: t.secondaryBorderColor || t.primaryBorderColor,
      swimlanePhaseHeaderBackground: t.secondaryColor || t.groupBackground || t.background1,
      swimlanePhaseTitleColor: t.textColor,
    }
  },
})

export const getConf = configurator.getConfig
