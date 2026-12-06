import { logger } from '@pintora/core'
import type { IDiagramTextArtist, TextArtistOptions, TextDiagramPlan } from '@pintora/core'
import { toMindmapTextDiagramPlan } from './ascii/text-plan'
import type { MindmapConf } from './config'
import type { MindmapIR } from './db'

export const mindmapTextArtist: IDiagramTextArtist<MindmapIR, MindmapConf> = {
  drawText(ir: MindmapIR, _config?: MindmapConf, opts?: TextArtistOptions): TextDiagramPlan {
    const plan = toMindmapTextDiagramPlan(ir)
    if (opts?.maxWidth && plan.width > opts.maxWidth) {
      logger.warn(`[pintora] text diagram width (${plan.width}) exceeds maxWidth (${opts.maxWidth})`)
    }
    return plan
  },
}

export default mindmapTextArtist
