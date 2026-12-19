import { renderTextDiagramPlan } from '@pintora/core'
import type { GraphicsIR, TextCharset, TextDiagramPlan } from '@pintora/core'
import { IRenderer } from '../type'
import { noop } from '../util'

export type AsciiRendererInput = { text: string } | TextDiagramPlan | GraphicsIR

function isTextInput(input: AsciiRendererInput): input is { text: string } {
  return Boolean(input && typeof (input as any).text === 'string')
}

function isPlanInput(input: AsciiRendererInput): input is TextDiagramPlan {
  return Boolean(input && Array.isArray((input as any).ops))
}

export class AsciiRenderer implements IRenderer {
  protected container: HTMLElement | null = null
  protected rootElement: HTMLElement | null = null
  protected textContent = ''
  protected charset?: TextCharset

  constructor(
    protected input: AsciiRendererInput,
    opts?: { charset?: TextCharset },
  ) {
    this.charset = opts?.charset
  }

  setContainer(container: HTMLElement) {
    this.container = container
    const doc = container.ownerDocument || globalThis.document
    if (doc) this.rootElement = this.createRootElement(doc)
    return this
  }

  render() {
    if (isTextInput(this.input)) {
      this.textContent = this.input.text
    } else if (isPlanInput(this.input)) {
      this.textContent = renderTextDiagramPlan(this.input, { charset: this.charset })
    } else {
      this.textContent = ''
    }
    const root = this.getRootElement()
    root.textContent = this.textContent
    if (this.container) {
      this.container.innerHTML = ''
      this.container.appendChild(root)
    }
  }

  getRootElement() {
    if (this.rootElement) return this.rootElement
    const doc = globalThis.document
    if (!doc) throw new Error('AsciiRenderer requires a DOM-like document')
    this.rootElement = this.createRootElement(doc)
    return this.rootElement
  }

  getTextContent() {
    return this.textContent
  }

  on() {
    return noop
  }

  protected createRootElement(doc: Document) {
    const pre = doc.createElement('pre')
    pre.style.margin = '0'
    pre.style.whiteSpace = 'pre'
    pre.style.fontFamily = 'monospace'
    pre.style.lineHeight = '1'
    return pre
  }
}

export function mountAsciiText(container: HTMLElement, text: string): AsciiRenderer {
  const renderer = new AsciiRenderer({ text })
  renderer.setContainer(container)
  renderer.render()
  return renderer
}
