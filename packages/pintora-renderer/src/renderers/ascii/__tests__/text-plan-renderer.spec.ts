import type { TextDiagramPlan } from '@pintora/core'
import { renderTextDiagramPlan } from '../text-plan-renderer'

describe('renderTextDiagramPlan', () => {
  it('renders text, rectangles, fills, dashed lines, and arrowheads from generic ops', () => {
    const plan: TextDiagramPlan = {
      width: 24,
      height: 8,
      ops: [
        { type: 'box', x: 0, y: 0, width: 10, height: 3 },
        { type: 'text', x: 5, y: 1, text: 'User', align: 'center' },
        { type: 'line', from: { x: 2, y: 5 }, to: { x: 16, y: 5 }, stroke: 'dashed', endMarker: 'open-arrow' },
        { type: 'line', from: { x: 18, y: 1 }, to: { x: 18, y: 5 }, stroke: 'solid', endMarker: 'arrow' },
        { type: 'fill', x: 20, y: 2, width: 1, height: 3, char: '|' },
      ],
    }

    const text = renderTextDiagramPlan(plan)

    expect(text).toContain('┌────────┐')
    expect(text).toContain('│  User  │')
    expect(text).toContain('╌')
    expect(text).toContain('▷')
    expect(text).toContain('▼')
    expect(text).toContain('|')
  })

  it('rejects non-axis-aligned lines because v1 only supports horizontal and vertical lines', () => {
    const plan: TextDiagramPlan = {
      width: 8,
      height: 4,
      ops: [{ type: 'line', from: { x: 0, y: 0 }, to: { x: 3, y: 2 } }],
    }

    expect(() => renderTextDiagramPlan(plan)).toThrow('TextDiagramPlan line ops must be axis-aligned')
  })

  it('merges solid horizontal and vertical line glyphs into readable junctions', () => {
    const plan: TextDiagramPlan = {
      width: 9,
      height: 5,
      ops: [
        { type: 'line', from: { x: 1, y: 2 }, to: { x: 7, y: 2 } },
        { type: 'line', from: { x: 4, y: 0 }, to: { x: 4, y: 4 } },
      ],
    }

    const text = renderTextDiagramPlan(plan)

    expect(text.split('\n')[2]).toBe(' ───┼───')
  })

  it('keeps endpoint direction when merging shared line pivots into corners', () => {
    const plan: TextDiagramPlan = {
      width: 8,
      height: 3,
      ops: [
        { type: 'line', from: { x: 1, y: 0 }, to: { x: 6, y: 0 } },
        { type: 'line', from: { x: 1, y: 0 }, to: { x: 1, y: 2 } },
        { type: 'line', from: { x: 6, y: 0 }, to: { x: 6, y: 2 } },
      ],
    }

    const text = renderTextDiagramPlan(plan)

    expect(text.split('\n')[0]).toBe(' ┌────┐')
  })

  it('joins dashed route corners at shared pivot cells', () => {
    const plan: TextDiagramPlan = {
      width: 5,
      height: 3,
      ops: [
        { type: 'line', from: { x: 0, y: 0 }, to: { x: 0, y: 2 }, stroke: 'dashed' },
        { type: 'line', from: { x: 0, y: 2 }, to: { x: 4, y: 2 }, stroke: 'dashed' },
      ],
    }

    const text = renderTextDiagramPlan(plan)

    expect(text.split('\n')).toEqual(['┆', '┆', '└╌╌╌╌'])
  })

  it('renders dashed rectangle borders when rect.stroke is dashed', () => {
    const plan: TextDiagramPlan = {
      width: 8,
      height: 4,
      ops: [{ type: 'box', x: 0, y: 0, width: 8, height: 4, stroke: 'dashed' }],
    }

    const text = renderTextDiagramPlan(plan)

    expect(text).toContain('┌╌╌╌╌╌╌┐')
    expect(text).toContain('┆      ┆')
  })

  it('advances text placement by display width for wide characters', () => {
    const plan: TextDiagramPlan = {
      width: 14,
      height: 3,
      ops: [
        { type: 'box', x: 0, y: 0, width: 14, height: 3 },
        { type: 'text', x: 7, y: 1, text: '客户', align: 'center' },
        { type: 'text', x: 9, y: 1, text: 'A' },
      ],
    }

    const text = renderTextDiagramPlan(plan)

    expect(text.split('\n')[1]).toBe('│    客户A   │')
  })
})
