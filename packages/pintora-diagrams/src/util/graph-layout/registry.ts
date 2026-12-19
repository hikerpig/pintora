import type { GraphLayoutSolver } from './types'

class LayoutSolverRegistry {
  private solvers = new Map<string, GraphLayoutSolver>()

  register(name: string, solver: GraphLayoutSolver): void {
    this.solvers.set(name, solver)
  }

  get(name = 'dagre'): GraphLayoutSolver {
    const solver = this.solvers.get(name)
    if (!solver) {
      throw new Error(`[pintora] GraphLayoutSolver "${name}" is not registered`)
    }
    return solver
  }

  has(name: string): boolean {
    return this.solvers.has(name)
  }
}

export const layoutSolverRegistry = new LayoutSolverRegistry()

export function registerLayoutSolver(name: string, solver: GraphLayoutSolver): void {
  layoutSolverRegistry.register(name, solver)
}

export function getLayoutSolver(name = 'dagre'): GraphLayoutSolver {
  return layoutSolverRegistry.get(name)
}
