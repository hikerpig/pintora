import { renderAsciiPreviewSvg } from '../rendering/ascii-preview-svg'

describe('renderAsciiPreviewSvg', () => {
  it('renders a deterministic svg preview from ascii text', () => {
    const svg = renderAsciiPreviewSvg(['┌───┐', '│ A │', '└───┘'].join('\n'))

    expect(svg).toContain('<svg')
    expect(svg).toContain('xml:space="preserve"')
    expect(svg).toContain('<tspan')
    expect(svg).toContain('┌───┐')
  })
})
