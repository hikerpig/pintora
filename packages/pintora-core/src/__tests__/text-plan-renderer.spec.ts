import {
  configApi,
  diagramRegistry,
  logger,
  parseAndDrawText,
  renderTextDiagramPlan,
  renderToText,
  resolveTextMarkerSpec,
  wrapTextByCellWidth,
} from '../index'
import type { IDiagram, TextDiagramPlan } from '../type'

describe('renderTextDiagramPlan v2', () => {
  it('sorts ops deterministically by layer (bg -> edge -> node -> overlay) and clears opaque boxes', () => {
    const plan: TextDiagramPlan = {
      width: 14,
      height: 7,
      ops: [
        { type: 'text', x: 7, y: 0, text: 'TITLE', align: 'center', layer: 'overlay' },
        { type: 'box', x: 2, y: 2, width: 10, height: 3, opaque: true, layer: 'node' },
        { type: 'text', x: 7, y: 3, text: 'NODE', align: 'center', layer: 'node' },
        { type: 'line', from: { x: 0, y: 3 }, to: { x: 13, y: 3 }, layer: 'edge' },
        { type: 'box', x: 0, y: 1, width: 14, height: 5, opaque: false, stroke: 'dashed', layer: 'bg' },
      ],
    }

    const out = renderTextDiagramPlan(plan)
    const lines = out.split('\n')
    expect(lines[0]).toBe('     TITLE')
    expect(lines[1]).toBe('┌╌╌╌╌╌╌╌╌╌╌╌╌┐')
    expect(lines[2]).toBe('┆ ┌────────┐ ┆')
    // Opaque box clears the horizontal edge passing behind it
    expect(lines[3]).toBe('├─│  NODE  │─┤')
    expect(lines[4]).toBe('┆ └────────┘ ┆')
    expect(lines[5]).toBe('└╌╌╌╌╌╌╌╌╌╌╌╌┘')
  })

  it('merges box dividers into left and right walls in unicode and ascii charsets', () => {
    const plan: TextDiagramPlan = {
      width: 10,
      height: 5,
      ops: [
        { type: 'box', x: 0, y: 0, width: 10, height: 5, dividers: [2] },
        { type: 'text', x: 5, y: 1, text: 'User', align: 'center' },
        { type: 'text', x: 5, y: 3, text: 'id', align: 'center' },
      ],
    }

    expect(renderTextDiagramPlan(plan, { charset: 'unicode' }).split('\n')).toEqual([
      '┌────────┐',
      '│  User  │',
      '├────────┤',
      '│   id   │',
      '└────────┘',
    ])

    expect(renderTextDiagramPlan(plan, { charset: 'ascii' }).split('\n')).toEqual([
      '+--------+',
      '|  User  |',
      '+--------+',
      '|   id   |',
      '+--------+',
    ])
  })

  it('renders round corners and sloped decision frames (3-row and 5-row)', () => {
    const roundPlan: TextDiagramPlan = {
      width: 8,
      height: 3,
      ops: [{ type: 'box', x: 0, y: 0, width: 8, height: 3, cornerStyle: 'round' }],
    }
    expect(renderTextDiagramPlan(roundPlan, { charset: 'unicode' }).split('\n')).toEqual([
      '╭──────╮',
      '│      │',
      '╰──────╯',
    ])
    expect(renderTextDiagramPlan(roundPlan, { charset: 'ascii' }).split('\n')).toEqual([
      '+------+',
      '|      |',
      '+------+',
    ])

    const sloped3: TextDiagramPlan = {
      width: 8,
      height: 3,
      ops: [
        { type: 'box', x: 0, y: 0, width: 8, height: 3, cornerStyle: 'sloped' },
        { type: 'text', x: 4, y: 1, text: 'ok?', align: 'center' },
      ],
    }
    expect(renderTextDiagramPlan(sloped3, { charset: 'unicode' }).split('\n')).toEqual([
      '/──────\\',
      '<  ok? >',
      '\\──────/',
    ])

    const sloped5: TextDiagramPlan = {
      width: 8,
      height: 5,
      ops: [{ type: 'box', x: 0, y: 0, width: 8, height: 5, cornerStyle: 'sloped' }],
    }
    expect(renderTextDiagramPlan(sloped5, { charset: 'unicode' }).split('\n')).toEqual([
      '/──────\\',
      '│      │',
      '<      >',
      '│      │',
      '\\──────/',
    ])
    expect(renderTextDiagramPlan(sloped5, { charset: 'ascii' }).split('\n')).toEqual([
      '/------\\',
      '|      |',
      '<      >',
      '|      |',
      '\\------/',
    ])
  })

  it('renders all TextEndpointMarkers in unicode and ascii charsets', () => {
    const plan: TextDiagramPlan = {
      width: 12,
      height: 11,
      ops: [
        { type: 'line', from: { x: 0, y: 0 }, to: { x: 5, y: 0 }, startMarker: 'diamond', endMarker: 'arrow' },
        {
          type: 'line',
          from: { x: 0, y: 1 },
          to: { x: 5, y: 1 },
          startMarker: 'open-diamond',
          endMarker: 'open-arrow',
        },
        { type: 'line', from: { x: 0, y: 2 }, to: { x: 5, y: 2 }, startMarker: 'cross', endMarker: 'triangle' },
        { type: 'line', from: { x: 0, y: 3 }, to: { x: 5, y: 3 }, startMarker: 'circle', endMarker: 'er-one' },
        { type: 'line', from: { x: 0, y: 4 }, to: { x: 5, y: 4 }, startMarker: 'er-many', endMarker: 'er-zero-one' },
        {
          type: 'line',
          from: { x: 0, y: 5 },
          to: { x: 5, y: 5 },
          startMarker: 'er-zero-many',
          endMarker: 'er-zero-many',
        },
        {
          type: 'line',
          from: { x: 0, y: 6 },
          to: { x: 5, y: 6 },
          startMarker: 'er-one-many',
          endMarker: 'er-one-many',
        },
        // vertical 2-cell ER markers
        {
          type: 'line',
          from: { x: 8, y: 0 },
          to: { x: 8, y: 5 },
          startMarker: 'er-zero-one',
          endMarker: 'er-zero-many',
        },
      ],
    }

    const uni = renderTextDiagramPlan(plan, { charset: 'unicode' }).split('\n')
    expect(uni[0]).toBe('◆────▶  ─')
    expect(uni[1]).toBe('◇────▷  ○')
    expect(uni[2]).toBe('✕────▷  │')
    expect(uni[3]).toBe('○────║  │')
    expect(uni[4]).toBe('╢───○│  ○')
    expect(uni[5]).toBe('╢○──○╟  ╤')
    expect(uni[6]).toBe('╢│──│╟')

    const asc = renderTextDiagramPlan(plan, { charset: 'ascii' }).split('\n')
    expect(asc[0]).toBe('*---->  -')
    expect(asc[1]).toBe('o----)  o')
    expect(asc[2]).toBe('x---|>  |')
    expect(asc[3]).toBe('o---||  |')
    expect(asc[4]).toBe('>---o|  o')
    expect(asc[5]).toBe('>o--o<  ^')
    expect(asc[6]).toBe('>|--|<')
  })

  it('cleans up wide-character half-cells when overwritten on left or right half', () => {
    const plan: TextDiagramPlan = {
      width: 10,
      height: 3,
      ops: [
        { type: 'text', x: 0, y: 0, text: '客户AB', layer: 'bg' },
        // Overwrite right half of '客' (col 1) and left half of '户' (col 2)
        { type: 'text', x: 1, y: 0, text: 'XX', layer: 'node' },
        { type: 'text', x: 0, y: 1, text: '客户AB', layer: 'bg' },
        // Overwrite only right half of '户' (col 3)
        { type: 'text', x: 3, y: 1, text: '!', layer: 'node' },
      ],
    }

    const lines = renderTextDiagramPlan(plan).split('\n')
    // Row 0: col 0 cleared to ' ', col 1-2 = 'XX', col 3 cleared to ' ', col 4-5 = 'AB'
    expect(lines[0]).toBe(' XX AB')
    // Row 1: col 0-1 = '客', col 2 cleared to ' ', col 3 = '!', col 4-5 = 'AB'
    expect(lines[1]).toBe('客 !AB')
  })

  it('preserves solid stroke over dashed when merging overlapping line cells in either order', () => {
    const planSolidFirst: TextDiagramPlan = {
      width: 7,
      height: 3,
      ops: [
        { type: 'line', from: { x: 0, y: 1 }, to: { x: 6, y: 1 }, stroke: 'solid' },
        { type: 'line', from: { x: 2, y: 1 }, to: { x: 4, y: 1 }, stroke: 'dashed' },
      ],
    }
    const planDashedFirst: TextDiagramPlan = {
      width: 7,
      height: 3,
      ops: [
        { type: 'line', from: { x: 2, y: 1 }, to: { x: 4, y: 1 }, stroke: 'dashed' },
        { type: 'line', from: { x: 0, y: 1 }, to: { x: 6, y: 1 }, stroke: 'solid' },
      ],
    }

    expect(renderTextDiagramPlan(planSolidFirst, { charset: 'unicode' }).split('\n')[1]).toBe('───────')
    expect(renderTextDiagramPlan(planDashedFirst, { charset: 'unicode' }).split('\n')[1]).toBe('───────')
    expect(renderTextDiagramPlan(planSolidFirst, { charset: 'ascii' }).split('\n')[1]).toBe('-------')
  })
})

describe('parseAndDrawText and renderToText config precedence', () => {
  const MOCK_NAME = '__mock_text_diagram__'
  let receivedOpts: any

  const mockDiagram: IDiagram<any> = {
    pattern: /^\s*mockTextDiagram/,
    parser: {
      parse(text: string) {
        const configParams: Array<{ key: string; value: string }> = []
        let overrideConfig: any
        if (text.includes('@param textCharset ascii')) {
          configParams.push({ key: 'textCharset', value: 'ascii' })
        }
        if (text.includes('%%init:ascii%%')) {
          overrideConfig = { core: { textRenderer: { charset: 'ascii' } } }
        }
        return { configParams, overrideConfig }
      },
    },
    artist: {
      draw() {
        throw new Error('graphic artist must not be called by parseAndDrawText')
      },
    },
    textArtist: {
      drawText(_ir, _config, opts) {
        receivedOpts = opts
        return {
          width: 6,
          height: 3,
          ops: [{ type: 'box', x: 0, y: 0, width: 6, height: 3 }],
        }
      },
    },
    clear() {},
  }

  beforeAll(() => {
    diagramRegistry.registerDiagram(MOCK_NAME, mockDiagram)
  })

  afterEach(() => {
    configApi.setConfig({ core: { textRenderer: { charset: 'unicode', maxWidth: undefined } } })
    receivedOpts = undefined
  })

  it('resolves charset through all 6 precedence levels without calling graphic artist', () => {
    // 6. built-in default -> unicode
    expect(renderToText('mockTextDiagram')).toContain('┌────┐')
    expect(receivedOpts.charset).toBe('unicode')

    // 5. global config -> ascii
    configApi.setConfig({ core: { textRenderer: { charset: 'ascii' } } })
    expect(renderToText('mockTextDiagram')).toContain('+----+')

    // 4. per-call config overrides global
    expect(renderToText('mockTextDiagram', { config: { core: { textRenderer: { charset: 'unicode' } } } })).toContain(
      '┌────┐',
    )

    // 3. init block overrides per-call config
    expect(
      renderToText('mockTextDiagram\n%%init:ascii%%', {
        config: { core: { textRenderer: { charset: 'unicode' } } },
      }),
    ).toContain('+----+')

    // 2. @param overrides init block
    expect(
      renderToText('mockTextDiagram\n@param textCharset ascii', {
        config: { core: { textRenderer: { charset: 'unicode' } } },
      }),
    ).toContain('+----+')

    // 1. explicit call option overrides @param
    expect(renderToText('mockTextDiagram\n@param textCharset ascii', { charset: 'unicode' })).toContain('┌────┐')

    // parseAndDrawText returns plan without invoking artist.draw
    const res = parseAndDrawText('mockTextDiagram', { maxWidth: 80 })
    expect(res?.plan.width).toBe(6)
    expect(receivedOpts.maxWidth).toBe(80)
  })

  it('logs centralized maxWidth warning once in parseAndDrawText when plan.width exceeds maxWidth', () => {
    const warnSpy = jest.spyOn(logger, 'warn').mockImplementation(() => {})
    try {
      const res = parseAndDrawText('mockTextDiagram', { maxWidth: 4 })
      expect(res?.plan.width).toBe(6)
      expect(warnSpy).toHaveBeenCalledTimes(1)
      expect(warnSpy).toHaveBeenCalledWith('[pintora] text diagram width (6) exceeds maxWidth (4)')
    } finally {
      warnSpy.mockRestore()
    }
  })

  it('renders heavy and double strokes with precedence (double > heavy > solid > dashed) in unicode and ascii', () => {
    const plan: TextDiagramPlan = {
      width: 14,
      height: 5,
      ops: [
        { type: 'box', x: 0, y: 0, width: 6, height: 3, stroke: 'heavy', layer: 'node' },
        { type: 'box', x: 7, y: 0, width: 6, height: 3, stroke: 'double', layer: 'node' },
        { type: 'line', from: { x: 0, y: 4 }, to: { x: 6, y: 4 }, stroke: 'dashed', layer: 'edge' },
        { type: 'line', from: { x: 2, y: 4 }, to: { x: 6, y: 4 }, stroke: 'heavy', layer: 'edge' },
        { type: 'line', from: { x: 4, y: 4 }, to: { x: 6, y: 4 }, stroke: 'double', layer: 'edge' },
      ],
    }

    const uni = renderTextDiagramPlan(plan, { charset: 'unicode' }).split('\n')
    expect(uni[0]).toBe('┏━━━━┓ ╔════╗')
    expect(uni[1]).toBe('┃    ┃ ║    ║')
    expect(uni[2]).toBe('┗━━━━┛ ╚════╝')
    expect(uni[4]).toBe('╌╌━━═══')

    const asc = renderTextDiagramPlan(plan, { charset: 'ascii' }).split('\n')
    expect(asc[0]).toBe('+====+ +====+')
    expect(asc[1]).toBe('|    | |    |')
    expect(asc[2]).toBe('+====+ +====+')
    expect(asc[4]).toBe('..=====')
  })

  it('wraps text safely with wrapTextByCellWidth preserving atomic ASCII tokens and breaking CJK', () => {
    expect(wrapTextByCellWidth('hello world from pintora', 12)).toEqual(['hello world', 'from pintora'])
    expect(wrapTextByCellWidth('AlphaService handles requests', 10)).toEqual(['AlphaService', 'handles', 'requests'])
    expect(wrapTextByCellWidth('中文文本自动换行测试', 8)).toEqual(['中文文本', '自动换行', '测试'])
    expect(wrapTextByCellWidth('line1\nline2', 20)).toEqual(['line1', 'line2'])
  })

  it('supports opt-in ANSI colorMode while keeping colorMode none free of escape sequences', () => {
    const plan: TextDiagramPlan = {
      width: 10,
      height: 3,
      ops: [
        { type: 'box', x: 0, y: 0, width: 8, height: 3, layer: 'node' },
        { type: 'text', x: 4, y: 1, text: 'Hello', align: 'center', role: 'label', layer: 'node' },
      ],
    }

    const plain = renderTextDiagramPlan(plan, { charset: 'unicode', colorMode: 'none' })
    expect(plain).not.toContain('\x1b[')

    const ansi16 = renderTextDiagramPlan(plan, { charset: 'unicode', colorMode: 'ansi16' })
    expect(ansi16).toContain('\x1b[2m')
    expect(ansi16).toContain('\x1b[0m')
    expect(ansi16).toContain('Hello')

    const truecolor = renderTextDiagramPlan(plan, { charset: 'unicode', colorMode: 'truecolor' })
    expect(truecolor).toContain('\x1b[38;2;107;114;128m')
  })

  it('exports resolveTextMarkerSpec as single-source marker lookup', () => {
    expect(resolveTextMarkerSpec('er-one-many', 'R', 'unicode')).toEqual({ outer: '│', inner: '╟' })
    expect(resolveTextMarkerSpec('triangle', 'R', 'ascii')).toEqual({ outer: '|', inner: '>' })
  })
})
