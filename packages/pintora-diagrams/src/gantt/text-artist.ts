import { logger } from '@pintora/core'
import type { IDiagramTextArtist, TextArtistOptions, TextDiagramPlan } from '@pintora/core'
import { toGanttTextDiagramPlan } from './ascii/text-plan'
import { getConf, type GanttConf } from './config'
import type { GanttIR } from './db'

export const ganttTextArtist: IDiagramTextArtist<GanttIR, GanttConf> = {
  drawText(ir: GanttIR, config?: GanttConf, opts?: TextArtistOptions): TextDiagramPlan {
    const conf = getConf(ir, config)
    const plan = toGanttTextDiagramPlan(ir, { conf, charset: opts?.charset })
    if (opts?.maxWidth && plan.width > opts.maxWidth) {
      logger.warn(`[pintora] text diagram width (${plan.width}) exceeds maxWidth (${opts.maxWidth})`)
    }
    return plan
  },
}

export default ganttTextArtist
