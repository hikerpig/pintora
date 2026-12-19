import * as fs from 'node:fs'
import * as path from 'node:path'
import type { CaseMeta } from '../contracts'

type RegistryFile = {
  cases: CaseMeta[]
}

const REGISTRY_REL_CANDIDATES = ['tools/diagram-check/cases/registry.json', 'cases/registry.json'] as const

const casesDirCache = new Map<string, string>()
const registryCache = new Map<string, Map<string, CaseMeta>>()

export function resolveCasesDir(cwd: string): string {
  const key = path.resolve(cwd)
  const cached = casesDirCache.get(key)
  if (cached) return cached

  let current = key
  while (true) {
    for (const rel of REGISTRY_REL_CANDIDATES) {
      const candidate = path.join(current, rel)
      if (fs.existsSync(candidate)) {
        const dir = path.dirname(candidate)
        casesDirCache.set(key, dir)
        return dir
      }
    }

    const parent = path.dirname(current)
    if (parent === current) {
      break
    }
    current = parent
  }

  // Fallback relative to the compiled/source module location
  const bundledCandidate = path.resolve(__dirname, '../../cases/registry.json')
  if (fs.existsSync(bundledCandidate)) {
    const dir = path.dirname(bundledCandidate)
    casesDirCache.set(key, dir)
    return dir
  }

  throw new Error(`Unable to locate tools/diagram-check/cases/registry.json from ${cwd}`)
}

export function getRegistryPath(cwd: string): string {
  return path.join(resolveCasesDir(cwd), 'registry.json')
}

export function loadCaseRegistry(cwd: string): Map<string, CaseMeta> {
  const registryPath = getRegistryPath(cwd)
  const cached = registryCache.get(registryPath)
  if (cached) return cached

  const parsed = JSON.parse(fs.readFileSync(registryPath, 'utf8')) as RegistryFile
  const map = new Map(parsed.cases.map(item => [item.id, item] as const))
  registryCache.set(registryPath, map)
  return map
}

export function resolveCaseInput(cwd: string, caseId: string): string {
  const item = loadCaseRegistry(cwd).get(caseId)
  if (!item) throw new Error(`Unknown diagram-check case: ${caseId}`)
  return path.join(resolveCasesDir(cwd), item.input_file)
}

export function resolveDiagramInput(opts: { cwd: string; caseId?: string; inputFile?: string }) {
  if (opts.caseId) {
    const item = loadCaseRegistry(opts.cwd).get(opts.caseId)
    if (!item) throw new Error(`Unknown diagram-check case: ${opts.caseId}`)
    return {
      caseMeta: item,
      inputFile: path.join(resolveCasesDir(opts.cwd), item.input_file),
    }
  }

  if (!opts.inputFile) throw new Error('Either --case or --input is required')
  return {
    caseMeta: null,
    inputFile: opts.inputFile,
  }
}

export function readDiagramSource(inputFile: string): string {
  return fs.readFileSync(inputFile, 'utf8')
}
