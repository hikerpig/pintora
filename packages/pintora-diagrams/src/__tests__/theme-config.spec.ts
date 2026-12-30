import { themeRegistry, tinycolor } from '@pintora/core'
import { getConf as getActivityConf } from '../activity/config'
import { getConf as getClassConf } from '../class/config'
import { getConf as getComponentConf } from '../component/config'
import { getConf as getDotConf } from '../dot/config'
import { getConf as getErConf } from '../er/config'
import { getConf as getGanttConf } from '../gantt/config'
import { getConf as getMindmapConf } from '../mindmap/config'
import { getConf as getSequenceConf } from '../sequence/config'
import { PALETTE } from '../util/theme'

const BUILTIN_THEMES = ['default', 'dark', 'larkLight', 'larkDark'] as const

function makeContext(themeName: (typeof BUILTIN_THEMES)[number]) {
  return {
    configParams: [],
    overrideConfig: {
      themeConfig: {
        theme: themeName,
        themeVariables: themeRegistry.themes[themeName],
      },
    },
  }
}

describe('cross-theme diagram config mapping', () => {
  it('provides correctly spelled alias fields on all built-in themes', () => {
    for (const themeName of BUILTIN_THEMES) {
      const theme = themeRegistry.themes[themeName]
      expect(theme.schemeOppositeTheme).toBe(theme.schemeOppsiteTheme)
      expect(theme.tertiaryColor).toBe(theme.teritaryColor)
      expect(theme.tertiaryTextColor).toBe(theme.teritaryTextColor)
    }
  })

  it('keeps larkLight secondaryLineColor distinct from its canvasBackground', () => {
    const larkLight = themeRegistry.themes.larkLight
    expect(larkLight.secondaryLineColor).not.toBe(larkLight.canvasBackground)
  })

  it('maps class diagram colors from dark themes instead of leaking default light colors', () => {
    for (const themeName of ['dark', 'larkDark'] as const) {
      const theme = themeRegistry.themes[themeName]
      const conf = getClassConf(makeContext(themeName))

      expect(conf.entityBackground).toBe(theme.primaryColor)
      expect(conf.entityBorderColor).toBe(theme.primaryBorderColor)
      expect(conf.entityTextColor).toBe(theme.textColor)
      expect(conf.labelBackground).toBe(theme.canvasBackground || theme.background1)
      expect(conf.relationLineColor).toBe(theme.primaryLineColor)
      expect(conf.relationTextColor).toBe(theme.textColor)
      expect(conf.noteTextColor).toBe(theme.noteTextColor || theme.textColor)
      expect(tinycolor(conf.entityBodyBackground).isDark()).toBe(true)
    }
  })

  it('maps activity diagram noteTextColor from theme', () => {
    for (const themeName of BUILTIN_THEMES) {
      const theme = themeRegistry.themes[themeName]
      const conf = getActivityConf(makeContext(themeName))
      expect(conf.noteTextColor).toBe(theme.noteTextColor || theme.textColor)
      expect(conf.edgeColor).toBe(theme.primaryLineColor)
      expect(conf.swimlaneBorderColor).toBe(theme.primaryBorderColor)
      expect(conf.swimlaneHeaderBackground).toBe(theme.groupBackground || theme.background1)
      expect(conf.swimlaneTitleColor).toBe(theme.textColor)
      expect(conf.swimlaneBackground).toBe(theme.canvasBackground || theme.background1)
      expect(conf.swimlanePhaseBorderColor).toBe(theme.secondaryBorderColor || theme.primaryBorderColor)
      expect(conf.swimlanePhaseHeaderBackground).toBe(
        theme.secondaryColor || theme.groupBackground || theme.background1,
      )
      expect(conf.swimlanePhaseTitleColor).toBe(theme.textColor)
      if (themeName === 'dark' || themeName === 'larkDark') {
        expect(conf.swimlaneBorderColor).not.toBe(PALETTE.normalDark)
        expect(conf.swimlaneTitleColor).not.toBe(PALETTE.normalDark)
        expect(conf.swimlanePhaseBorderColor).not.toBe(PALETTE.normalDark)
        expect(conf.swimlanePhaseTitleColor).not.toBe(PALETTE.normalDark)
      }
    }
  })

  it('avoids leaking default PALETTE.normalDark into line/border/text colors on dark themes', () => {
    for (const themeName of ['dark', 'larkDark'] as const) {
      const ctx = makeContext(themeName)
      const theme = themeRegistry.themes[themeName]

      const activityConf = getActivityConf(ctx)
      const classConf = getClassConf(ctx)
      const componentConf = getComponentConf(ctx)
      const dotConf = getDotConf(ctx)
      const erConf = getErConf(ctx)
      const ganttConf = getGanttConf(ctx)
      const mindmapConf = getMindmapConf(ctx)
      const sequenceConf = getSequenceConf(ctx)

      expect(activityConf.edgeColor).toBe(theme.primaryLineColor)
      expect(activityConf.textColor).not.toBe(PALETTE.normalDark)

      expect(classConf.entityBorderColor).not.toBe(PALETTE.normalDark)
      expect(classConf.entityTextColor).not.toBe(PALETTE.normalDark)
      expect(classConf.relationLineColor).not.toBe(PALETTE.normalDark)
      expect(classConf.relationTextColor).not.toBe(PALETTE.normalDark)

      expect(componentConf.componentBorderColor).not.toBe(PALETTE.normalDark)
      expect(componentConf.relationLineColor).not.toBe(PALETTE.normalDark)
      expect(componentConf.textColor).not.toBe(PALETTE.normalDark)

      expect(dotConf.nodeBorderColor).not.toBe(PALETTE.normalDark)
      expect(dotConf.edgeColor).not.toBe(PALETTE.normalDark)
      expect(dotConf.labelTextColor).not.toBe(PALETTE.normalDark)

      expect(erConf.stroke).not.toBe(PALETTE.normalDark)
      expect(erConf.edgeColor).not.toBe(PALETTE.normalDark)
      expect(erConf.textColor).not.toBe(PALETTE.normalDark)

      expect(ganttConf.barBorderColor).not.toBe(PALETTE.normalDark)
      expect(ganttConf.fontColor).not.toBe(PALETTE.normalDark)
      expect(ganttConf.axisLabelColor).not.toBe(PALETTE.normalDark)
      expect(ganttConf.sectionLabelColor).not.toBe(PALETTE.normalDark)

      expect(mindmapConf.edgeColor).not.toBe(PALETTE.normalDark)
      expect(mindmapConf.l1NodeTextColor).not.toBe(PALETTE.normalDark)
      expect(mindmapConf.l2NodeTextColor).not.toBe(PALETTE.normalDark)

      expect(sequenceConf.actorBorderColor).not.toBe(PALETTE.normalDark)
      expect(sequenceConf.actorLineColor).not.toBe(PALETTE.normalDark)
      expect(sequenceConf.actorTextColor).not.toBe(PALETTE.normalDark)
      expect(sequenceConf.messageTextColor).not.toBe(PALETTE.normalDark)
    }
  })

  it('keeps gantt axis/section labels readable on light and dark themes', () => {
    for (const themeName of BUILTIN_THEMES) {
      const theme = themeRegistry.themes[themeName]
      const conf = getGanttConf(makeContext(themeName))
      const isCanvasLight = tinycolor(theme.canvasBackground || 'white').isLight()
      expect(tinycolor(conf.axisLabelColor).isLight()).toBe(!isCanvasLight)
      expect(tinycolor(conf.sectionLabelColor).isLight()).toBe(!isCanvasLight)
    }
  })
})
