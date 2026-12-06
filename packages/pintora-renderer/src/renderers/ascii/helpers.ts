import { diagramRegistry, renderToText } from '@pintora/core'
import { DIAGRAMS } from '@pintora/diagrams'

Object.keys(DIAGRAMS).forEach(name => {
  diagramRegistry.registerDiagram(name, DIAGRAMS[name as keyof typeof DIAGRAMS])
})

export function renderToAscii(code: string) {
  return renderToText(code)
}
