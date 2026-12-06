import { logger } from '@pintora/core'
import type { IDiagramTextArtist, TextArtistOptions, TextDiagramPlan } from '@pintora/core'
import { toActivityTextDiagramPlan } from './ascii/text-plan'
import type { ActivityConf } from './config'
import type { ActivityDiagramIR } from './db'

export const activityTextArtist: IDiagramTextArtist<ActivityDiagramIR, ActivityConf> = {
  drawText(ir: ActivityDiagramIR, _config?: ActivityConf, opts?: TextArtistOptions): TextDiagramPlan {
    const plan = toActivityTextDiagramPlan(ir)
    if (opts?.maxWidth && plan.width > opts.maxWidth) {
      logger.warn(`[pintora] text diagram width (${plan.width}) exceeds maxWidth (${opts.maxWidth})`)
    }
    return plan
  },
}

export default activityTextArtist
