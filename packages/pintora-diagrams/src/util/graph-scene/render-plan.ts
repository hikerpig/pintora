import { stringCellWidth } from '@pintora/core'
import type { TextDiagramOp, TextDiagramPlan } from '@pintora/core'
import type { CompactedGraphScene, CompartmentRow, MeasuredNode } from './types'

function formatColumnsRow(row: Extract<CompartmentRow, { kind: 'columns' }>, colWidths: number[]): string {
  const colGap = row.colGap ?? 2
  const parts: string[] = []
  row.cells.forEach((cell, idx) => {
    const targetW = colWidths[idx] ?? stringCellWidth(cell.text)
    const cellW = stringCellWidth(cell.text)
    const pad = Math.max(0, targetW - cellW)
    if (cell.align === 'right') {
      parts.push(' '.repeat(pad) + cell.text)
    } else if (cell.align === 'center') {
      const leftPad = Math.floor(pad / 2)
      parts.push(' '.repeat(leftPad) + cell.text + ' '.repeat(pad - leftPad))
    } else {
      parts.push(cell.text + ' '.repeat(pad))
    }
  })
  return parts.join(' '.repeat(colGap)).replace(/\s+$/g, '')
}

function alignedSpan(x: number, text: string, align?: 'left' | 'center' | 'right'): { left: number; right: number } {
  const w = stringCellWidth(text)
  let left = x
  if (align === 'center') left = x - Math.floor(w / 2)
  else if (align === 'right') left = x - w + 1
  return { left, right: left + Math.max(1, w) - 1 }
}

/**
 * Stage 6: Lower compacted GraphScene into a non-negative, layered TextDiagramPlan v2.
 */
export function emitTextDiagramPlan(compacted: CompactedGraphScene): TextDiagramPlan {
  const { scene, measured, nodeBoxes, noteBoxes, routedEdges } = compacted
  const { nodes, notes } = measured

  const rawOps: TextDiagramOp[] = []

  // 1. Background layer: group frames and headers
  for (const m of nodes) {
    if (m.node.kind !== 'group') continue
    const box = nodeBoxes.get(m.node.id)
    if (!box) continue
    rawOps.push({
      type: 'box',
      x: box.left,
      y: box.top,
      width: box.width,
      height: box.height,
      stroke: m.node.stroke ?? 'solid',
      opaque: false,
      layer: 'bg',
    })
    if (m.node.label) {
      rawOps.push({
        type: 'text',
        x: box.left + 2,
        y: box.top + 1,
        text: m.node.label,
        align: 'left',
        layer: 'node',
      })
    }
    if (m.node.sublabel) {
      rawOps.push({
        type: 'text',
        x: box.left + 2,
        y: box.top + 2,
        text: m.node.sublabel,
        align: 'left',
        layer: 'node',
      })
    }
  }

  // 2. Edge layer: emit all routed line segments first, then all edge/endpoint labels
  // so no edge line can ever overwrite another edge's label.
  const edgeLabelOps: TextDiagramOp[] = []
  for (const re of routedEdges) {
    const { measuredEdge, route, labelPoint, startLabelPoint, startLabelAlign, endLabelPoint, endLabelAlign } = re
    const { edge } = measuredEdge
    const stroke = edge.stroke === 'invis' ? 'solid' : edge.stroke
    const junctionGroup = edge.bundleGroup ?? edge.id

    const segments: Array<{ from: { x: number; y: number }; to: { x: number; y: number } }> = []
    for (let i = 1; i < route.length; i++) {
      const a = route[i - 1]
      const b = route[i]
      if (a.x === b.x && a.y === b.y) continue
      if (a.x === b.x || a.y === b.y) {
        segments.push({ from: a, to: b })
      }
    }

    segments.forEach((seg, idx) => {
      rawOps.push({
        type: 'line',
        from: seg.from,
        to: seg.to,
        stroke,
        ...(idx === 0 && edge.startMarker && edge.startMarker !== 'none' ? { startMarker: edge.startMarker } : {}),
        ...(idx === segments.length - 1 && edge.endMarker && edge.endMarker !== 'none'
          ? { endMarker: edge.endMarker }
          : {}),
        layer: 'edge',
        role: 'edge',
        junctionGroup,
      })
    })

    if (edge.label && labelPoint) {
      edgeLabelOps.push({
        type: 'text',
        x: labelPoint.x,
        y: labelPoint.y,
        text: edge.label,
        align: 'center',
        layer: 'edge',
      })
    }
    if (edge.startLabel && startLabelPoint) {
      edgeLabelOps.push({
        type: 'text',
        x: startLabelPoint.x,
        y: startLabelPoint.y,
        text: edge.startLabel,
        align: startLabelAlign ?? 'left',
        layer: 'edge',
      })
    }
    if (edge.endLabel && endLabelPoint) {
      edgeLabelOps.push({
        type: 'text',
        x: endLabelPoint.x,
        y: endLabelPoint.y,
        text: edge.endLabel,
        align: endLabelAlign ?? 'left',
        layer: 'edge',
      })
    }
  }
  rawOps.push(...edgeLabelOps)

  // 3. Node layer: concrete boxes, compartments, and attached Notes
  const emitNode = (m: MeasuredNode) => {
    const box = nodeBoxes.get(m.node.id)
    if (!box) return

    if (m.node.kind === 'box') {
      if (!m.node.borderless) {
        rawOps.push({
          type: 'box',
          x: box.left,
          y: box.top,
          width: box.width,
          height: box.height,
          stroke: m.node.stroke ?? 'solid',
          cornerStyle: m.node.cornerStyle ?? 'sharp',
          opaque: true,
          layer: 'node',
        })
      }
      const startY = m.node.borderless
        ? box.top
        : box.top + 1 + Math.floor(Math.max(0, box.height - 2 - m.node.lines.length) / 2)
      m.node.lines.forEach((line, idx) => {
        rawOps.push({
          type: 'text',
          x: box.centerX,
          y: startY + idx,
          text: line,
          align: 'center',
          layer: 'node',
        })
      })
    } else if (m.node.kind === 'compartments') {
      const sections = m.nonEmptySections ?? []
      const colWidths = m.colWidths ?? []
      const dividers: number[] = []
      const textRows: Array<{ y: number; text: string; align: 'left' | 'center' | 'right' }> = []

      let curY = box.top + 1
      sections.forEach((section, sIdx) => {
        if (sIdx > 0) {
          dividers.push(curY)
          curY += 1
        }
        for (const row of section.rows) {
          if (row.kind === 'single') {
            textRows.push({
              y: curY,
              text: row.text,
              align: row.align ?? (sIdx === 0 ? 'center' : 'left'),
            })
          } else {
            textRows.push({
              y: curY,
              text: formatColumnsRow(row, colWidths),
              align: 'left',
            })
          }
          curY += 1
        }
      })

      rawOps.push({
        type: 'box',
        x: box.left,
        y: box.top,
        width: box.width,
        height: box.height,
        opaque: true,
        ...(dividers.length > 0 ? { dividers } : {}),
        layer: 'node',
      })

      for (const tr of textRows) {
        const tx = tr.align === 'center' ? box.centerX : tr.align === 'right' ? box.right - 2 : box.left + 2
        rawOps.push({
          type: 'text',
          x: tx,
          y: tr.y,
          text: tr.text,
          align: tr.align,
          layer: 'node',
        })
      }
    }
  }

  for (const m of nodes) {
    if (m.node.kind !== 'group') emitNode(m)
  }

  for (const mn of notes) {
    const box = noteBoxes.get(mn.note.id)
    if (!box) continue
    rawOps.push({
      type: 'box',
      x: box.left,
      y: box.top,
      width: box.width,
      height: box.height,
      cornerStyle: 'round',
      opaque: true,
      layer: 'node',
    })
    mn.note.lines.forEach((line, idx) => {
      rawOps.push({
        type: 'text',
        x: box.left + 2,
        y: box.top + 1 + idx,
        text: line,
        align: 'left',
        layer: 'node',
      })
    })
  }

  // 4. Compute global bounds and shift to non-negative coordinates
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity

  for (const op of rawOps) {
    if (op.type === 'box' || op.type === 'fill') {
      minX = Math.min(minX, op.x)
      minY = Math.min(minY, op.y)
      maxX = Math.max(maxX, op.x + op.width - 1)
      maxY = Math.max(maxY, op.y + op.height - 1)
    } else if (op.type === 'line') {
      minX = Math.min(minX, op.from.x, op.to.x)
      minY = Math.min(minY, op.from.y, op.to.y)
      maxX = Math.max(maxX, op.from.x, op.to.x)
      maxY = Math.max(maxY, op.from.y, op.to.y)
    } else if (op.type === 'text') {
      const span = alignedSpan(op.x, op.text, op.align)
      minX = Math.min(minX, span.left)
      minY = Math.min(minY, op.y)
      maxX = Math.max(maxX, span.right)
      maxY = Math.max(maxY, op.y)
    }
  }

  if (minX === Infinity) {
    if (scene.title) {
      const titleW = Math.max(1, stringCellWidth(scene.title))
      return {
        width: titleW,
        height: 1,
        ops: [
          {
            type: 'text',
            x: Math.floor(titleW / 2),
            y: 0,
            text: scene.title,
            align: 'center',
            layer: 'overlay',
            role: 'title',
          },
        ],
      }
    }
    return { width: 1, height: 1, ops: [] }
  }

  const titleOffsetY = scene.title ? 2 : 0
  const dx = -minX
  const dy = -minY + titleOffsetY

  const shiftedOps: TextDiagramOp[] = rawOps.map(op => {
    if (op.type === 'box') {
      return {
        ...op,
        x: op.x + dx,
        y: op.y + dy,
        ...(op.dividers ? { dividers: op.dividers.map(d => d + dy) } : {}),
      }
    }
    if (op.type === 'fill') {
      return { ...op, x: op.x + dx, y: op.y + dy }
    }
    if (op.type === 'line') {
      return {
        ...op,
        from: { x: op.from.x + dx, y: op.from.y + dy },
        to: { x: op.to.x + dx, y: op.to.y + dy },
      }
    }
    return { ...op, x: op.x + dx, y: op.y + dy }
  })

  let width = maxX - minX + 1
  const height = maxY - minY + 1 + titleOffsetY

  if (scene.title) {
    const titleW = stringCellWidth(scene.title)
    width = Math.max(width, titleW)
    shiftedOps.push({
      type: 'text',
      x: Math.floor(width / 2),
      y: 0,
      text: scene.title,
      align: 'center',
      layer: 'overlay',
      role: 'title',
    })
  }

  return {
    width: Math.max(1, width),
    height: Math.max(1, height),
    ops: shiftedOps,
  }
}
