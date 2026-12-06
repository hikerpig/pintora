import { wrapTextByCellWidth } from '@pintora/core'
import type { TextArtistOptions, TextDiagramPlan } from '@pintora/core'
import { compactSceneGaps } from './compact'
import { solveEnvelopeDagre, unpackEnvelopes } from './layout'
import { measureGraphScene } from './measure'
import { emitTextDiagramPlan } from './render-plan'
import { routeSceneEdges } from './routing'
import type { GraphScene } from './types'

export * from './types'
export { endpointMarkerSpan, measureGraphScene, minWallSpan, normalizeGraphDirection } from './measure'
export { expandGroupsBottomUp, solveEnvelopeDagre, unpackEnvelopes } from './layout'
export { routeSceneEdges, simplifyRoute } from './routing'
export { compactSceneGaps } from './compact'
export { emitTextDiagramPlan } from './render-plan'

function wrapSceneForMaxWidth(scene: GraphScene, maxWidth: number): GraphScene {
  const wrapCols = Math.max(16, Math.min(36, Math.floor(maxWidth * 0.45)))
  return {
    ...scene,
    nodes: scene.nodes.map(node => {
      if (node.kind !== 'box') return node
      return {
        ...node,
        lines: node.lines.flatMap(line => wrapTextByCellWidth(line, wrapCols)),
      }
    }),
    notes: scene.notes.map(note => ({
      ...note,
      lines: note.lines.flatMap(line => wrapTextByCellWidth(line, wrapCols)),
    })),
  }
}

function runPipeline(
  scene: GraphScene,
  spacing: { noteGap: number; nodesep: number; edgesep: number; ranksep: number },
): TextDiagramPlan {
  const measured = measureGraphScene(scene)
  const solved = solveEnvelopeDagre(measured, spacing)
  const unpacked = unpackEnvelopes(solved)
  const routed = routeSceneEdges(unpacked)
  const compacted = compactSceneGaps(routed)
  return emitTextDiagramPlan(compacted)
}

/**
 * Compile a GraphScene through the 6-stage TextGraphBackend into a TextDiagramPlan v2.
 */
export function compileGraphSceneToTextPlan(scene: GraphScene, opts?: TextArtistOptions): TextDiagramPlan {
  const measured = measureGraphScene(scene)
  const baseRanksep = Math.max(3, measured.maxMarkerSpan * 2 + 1)

  let plan = runPipeline(scene, {
    ranksep: baseRanksep,
    nodesep: 4,
    edgesep: 2,
    noteGap: 2,
  })

  if (opts?.maxWidth && plan.width > opts.maxWidth) {
    const wrappedScene = wrapSceneForMaxWidth(scene, opts.maxWidth)
    const compactPlan = runPipeline(wrappedScene, {
      ranksep: baseRanksep,
      nodesep: 2,
      edgesep: 1,
      noteGap: 1,
    })
    if (compactPlan.width < plan.width) {
      plan = compactPlan
    }
  }

  return plan
}
