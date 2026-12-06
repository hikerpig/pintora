import { configApi } from '@pintora/core'
import { AsciiRenderer, mountAsciiText } from '../../AsciiRenderer'

describe('AsciiRenderer', () => {
  const originalConfig = configApi.cloneConfig()

  afterEach(() => {
    configApi.replaceConfig(originalConfig)
  })

  it('renders a PRE root from a TextDiagramPlan v2', () => {
    const container = document.createElement('div')
    const renderer = new AsciiRenderer({
      width: 16,
      height: 4,
      ops: [
        { type: 'box', x: 0, y: 0, width: 14, height: 3 },
        { type: 'text', x: 7, y: 1, text: 'render this', align: 'center' },
      ],
    })

    renderer.setContainer(container)
    renderer.render()

    expect(renderer.getRootElement().tagName).toBe('PRE')
    expect(renderer.getTextContent?.()).toContain('render this')
    expect(container.textContent).toContain('render this')
  })

  it('mounts pre-rendered text via mountAsciiText', () => {
    const container = document.createElement('div')
    const renderer = mountAsciiText(container, 'hello ascii')
    expect(renderer.getRootElement().tagName).toBe('PRE')
    expect(renderer.getTextContent()).toBe('hello ascii')
    expect(container.textContent).toBe('hello ascii')
  })

  it('renders an empty string when given empty input', () => {
    const renderer = new AsciiRenderer({
      width: 120,
      height: 80,
      mark: { type: 'group', children: [] },
    })

    renderer.setContainer(document.createElement('div'))
    renderer.render()

    expect(renderer.getTextContent?.()).toBe('')
  })
})
