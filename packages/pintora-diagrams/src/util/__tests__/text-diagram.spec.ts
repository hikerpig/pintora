import { boxOp, manhattanize, measureTextDiagramOps, textOp } from '../text-diagram'

describe('text-diagram helpers', () => {
  it('manhattanizes diagonal point lists without duplicate consecutive points', () => {
    const route = manhattanize([
      { x: 2, y: 2 },
      { x: 8, y: 5 },
    ])

    expect(route).toEqual([
      { x: 2, y: 2 },
      { x: 2, y: 5 },
      { x: 8, y: 5 },
    ])
  })

  it('measures text diagram ops with aligned text extents', () => {
    const size = measureTextDiagramOps([
      boxOp(0, 0, 4, 3),
      textOp(8, 1, 'abcd', 'center'),
      textOp(2, 5, '世界', 'right'),
    ])

    expect(size).toEqual({ width: 10, height: 6 })
  })
})
