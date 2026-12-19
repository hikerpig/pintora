import path from 'node:path'
import { loadCaseRegistry, resolveCaseInput, resolveCasesDir } from '../cases/registry'

describe('diagram-check case registry', () => {
  it('loads a case by id from tools/diagram-check/cases/registry.json', () => {
    const registry = loadCaseRegistry(process.cwd())
    const item = registry.get('er.relationship-spacing-01')

    expect(item?.diagram_type).toBe('er')
    expect(item?.checks).toContain('svg-structure')
  })

  it('resolves the input file to an absolute .pintora path', () => {
    const absPath = resolveCaseInput(process.cwd(), 'er.relationship-spacing-01')
    expect(absPath).toBe(path.join(resolveCasesDir(process.cwd()), 'er/relationship-spacing-01.pintora'))
  })

  it('loads the class ascii fixture from the registry', () => {
    const registry = loadCaseRegistry(process.cwd())
    const item = registry.get('class.relationship-layout-ascii-01')

    expect(item?.diagram_type).toBe('class')
    expect(item?.tags).toContain('ascii')
    expect(item?.checks).toContain('ascii-structure')
    expect(resolveCaseInput(process.cwd(), 'class.relationship-layout-ascii-01')).toBe(
      path.join(resolveCasesDir(process.cwd()), 'class/relationship-layout-ascii-01.pintora'),
    )
  })

  it('loads the class dashed corner ascii fixture from the registry', () => {
    const registry = loadCaseRegistry(process.cwd())
    const item = registry.get('class.dashed-corner-ascii-01')

    expect(item?.diagram_type).toBe('class')
    expect(item?.tags).toContain('dashed')
    expect(item?.checks).toContain('ascii-connector-layout')
    expect(resolveCaseInput(process.cwd(), 'class.dashed-corner-ascii-01')).toBe(
      path.join(resolveCasesDir(process.cwd()), 'class/dashed-corner-ascii-01.pintora'),
    )
  })

  it('covers all 8 diagram types in the registry', () => {
    const registry = loadCaseRegistry(process.cwd())
    const types = new Set(Array.from(registry.values()).map(item => item.diagram_type))
    expect(types).toEqual(new Set(['er', 'sequence', 'class', 'component', 'dot', 'activity', 'mindmap', 'gantt']))
  })
})
