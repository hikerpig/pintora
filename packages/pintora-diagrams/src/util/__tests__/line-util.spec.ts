import { buildEdgePath, getPointsLinearPath, getPointsOrthoPath, simplifyOrthoPoints } from '../line-util'

describe('line-util orthogonal path helpers', () => {
  it('simplifies duplicate and collinear waypoints', () => {
    const pts = [
      { x: 10, y: 10 },
      { x: 10, y: 10 },
      { x: 10, y: 40 },
      { x: 10, y: 80 },
      { x: 60, y: 80 },
      { x: 100, y: 80 },
    ]
    expect(simplifyOrthoPoints(pts)).toEqual([
      { x: 10, y: 10 },
      { x: 10, y: 80 },
      { x: 100, y: 80 },
    ])
  })

  it('emits quadratic Q corner fillets with default cornerRadius = 6', () => {
    const cmds = getPointsOrthoPath([
      { x: 0, y: 0 },
      { x: 0, y: 50 },
      { x: 80, y: 50 },
    ])
    expect(cmds).toEqual([
      ['M', 0, 0],
      ['L', 0, 44],
      ['Q', 0, 50, 6, 50],
      ['L', 80, 50],
    ])
  })

  it('disables rounding when cornerRadius is 0', () => {
    const pts = [
      { x: 0, y: 0 },
      { x: 0, y: 50 },
      { x: 80, y: 50 },
    ]
    expect(getPointsOrthoPath(pts, { cornerRadius: 0 })).toEqual(getPointsLinearPath(pts))
  })

  it('clamps fillet radius to preserve 36px ER startClearance and 18px endClearance', () => {
    const cmds = getPointsOrthoPath(
      [
        { x: 100, y: 0 },
        { x: 100, y: 39 }, // 39 - 36 = 3px max fillet at first turn
        { x: 200, y: 39 },
        { x: 200, y: 59 }, // 20 - 18 = 2px max fillet at second turn
      ],
      { cornerRadius: 8, startClearance: 36, endClearance: 18 },
    )

    // First straight segment from (100, 0) reaches y = 36 (>= 36px straight shaft for ER crow's-foot)
    expect(cmds[0]).toEqual(['M', 100, 0])
    expect(cmds[1]).toEqual(['L', 100, 36])
    expect(cmds[2]).toEqual(['Q', 100, 39, 103, 39])

    // Final straight segment into (200, 59) starts at y = 41 (>= 18px straight shaft for arrowhead)
    expect(cmds[4]).toEqual(['Q', 200, 39, 200, 41])
    expect(cmds[5]).toEqual(['L', 200, 59])
  })

  it('clamps adjacent interior bends to half of short interior segment length', () => {
    const cmds = getPointsOrthoPath(
      [
        { x: 0, y: 0 },
        { x: 50, y: 0 },
        { x: 50, y: 8 },
        { x: 100, y: 8 },
      ],
      { cornerRadius: 10 },
    )

    // 8px vertical interior segment clamps both fillets to r = 4 so they meet cleanly at (50, 4)
    expect(cmds).toEqual([
      ['M', 0, 0],
      ['L', 46, 0],
      ['Q', 50, 0, 50, 4],
      ['L', 50, 4],
      ['Q', 50, 8, 54, 8],
      ['L', 100, 8],
    ])
  })

  it('dispatches buildEdgePath across polyline, ortho, and curved', () => {
    const pts = [
      { x: 0, y: 0 },
      { x: 0, y: 40 },
      { x: 40, y: 40 },
    ]
    expect(buildEdgePath(pts, 'polyline')).toEqual(getPointsLinearPath(pts))
    expect(buildEdgePath(pts, 'ortho', { cornerRadius: 6 })).toEqual(getPointsOrthoPath(pts, { cornerRadius: 6 }))
    expect(typeof buildEdgePath(pts, 'curved')).toBe('string')
  })
})
