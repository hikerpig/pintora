import { GraphicsIR, renderTextDiagramPlan } from '@pintora/core'
import { IRenderer } from './type'
import { makeRenderer, RendererType, BaseRenderer, AsciiRenderer, mountAsciiText, rendererRegistry } from './renderers'
import { GraphicEvent } from './event'

export type RenderOptions = {
  container: HTMLElement
  renderer?: RendererType
  onRender?(renderer: IRenderer): void
}

export { BaseRenderer, AsciiRenderer, mountAsciiText, rendererRegistry, GraphicEvent, renderTextDiagramPlan }
export type { IRenderer }

export function render(ir: GraphicsIR, opts: RenderOptions) {
  // console.log('TBD, render', ir)
  const renderer = makeRenderer(ir, opts.renderer)
  renderer.setContainer(opts.container)

  renderer.render()

  if (opts.onRender) {
    opts.onRender(renderer)
  }
}
