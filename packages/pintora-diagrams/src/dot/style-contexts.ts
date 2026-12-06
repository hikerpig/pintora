import { StyleContext } from './artist/style-context'
import type { AttrsCollection, EdgeAttrs, GraphAttrs, NodeAttrs } from './db'

export class StyleContexts {
  node = new StyleContext<NodeAttrs>()
  edge = new StyleContext<EdgeAttrs>()
  graph = new StyleContext<GraphAttrs>()

  spawn() {
    const childContexts = new StyleContexts()
    childContexts.node.setParent(this.node)
    childContexts.edge.setParent(this.edge)
    childContexts.graph.setParent(this.graph)
    return childContexts
  }

  update(input: AttrsCollection) {
    if (input.graph) this.graph.setValues(input.graph)
    if (input.node) this.node.setValues(input.node)
    if (input.edge) this.edge.setValues(input.edge)
  }
}
