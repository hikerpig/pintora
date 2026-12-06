import { graphemeCellWidth, splitGraphemes, stringCellWidth } from '../util/text-grid-metric'

describe('text-grid-metric', () => {
  it('measures ASCII, Greek, Cyrillic, box-drawing, arrows, and guillemets as width 1', () => {
    expect(stringCellWidth('Hello')).toBe(5)
    expect(stringCellWidth('αβγ')).toBe(3)
    expect(stringCellWidth('БГД')).toBe(3)
    expect(stringCellWidth('─│┌┐')).toBe(4)
    expect(stringCellWidth('→▶▷«»')).toBe(5)
  })

  it('measures CJK and fullwidth characters as width 2', () => {
    expect(stringCellWidth('客户')).toBe(4)
    expect(stringCellWidth('客户A')).toBe(5)
    expect(stringCellWidth('ＡＢ')).toBe(4)
    expect(stringCellWidth('日本語')).toBe(6)
    expect(stringCellWidth('한글')).toBe(4)
  })

  it('measures emoji surrogate pairs, ZWJ sequences, and flags as single width-2 clusters', () => {
    expect(stringCellWidth('🚀')).toBe(2)
    expect(stringCellWidth('👩‍💻')).toBe(2)
    expect(stringCellWidth('👨‍👩‍👧‍👦')).toBe(2)
    expect(stringCellWidth('🇨🇳')).toBe(2)
    expect(splitGraphemes('A👩‍💻汉')).toEqual(['A', '👩‍💻', '汉'])
    expect(stringCellWidth('A👩‍💻汉')).toBe(5)
  })

  it('measures combining marks and zero-width characters as 0', () => {
    expect(graphemeCellWidth('\u200d')).toBe(0)
    expect(graphemeCellWidth('\ufe0f')).toBe(0)
    expect(graphemeCellWidth('\u0301')).toBe(0)
    expect(stringCellWidth('e\u0301')).toBe(1)
  })
})
