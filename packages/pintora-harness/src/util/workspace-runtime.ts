import * as fs from 'node:fs'
import * as path from 'node:path'
import * as ts from 'typescript'

export type PintoraCoreRuntime = typeof import('@pintora/core')
export type PintoraDiagramsRuntime = typeof import('@pintora/diagrams')
export type PintoraRendererRuntime = typeof import('@pintora/renderer')
type CommonJsModuleWithCompile = NodeJS.Module & { _compile(code: string, filename: string): void }

let workspaceEsmHookInstalled = false
let workspacePackageLibDirs: string[] | undefined

export function installWorkspaceEsmRequireHook() {
  if (workspaceEsmHookInstalled) return

  const defaultJsLoader = require.extensions['.js']
  workspacePackageLibDirs = ['@pintora/core', '@pintora/diagrams', '@pintora/renderer'].map(packageName => {
    return path.dirname(require.resolve(packageName))
  })

  require.extensions['.js'] = (module, filename) => {
    if (workspacePackageLibDirs?.some(dir => filename.startsWith(dir + path.sep))) {
      const source = fs.readFileSync(filename, 'utf8')
      const output = ts.transpileModule(source, {
        compilerOptions: {
          target: ts.ScriptTarget.ES2019,
          module: ts.ModuleKind.CommonJS,
          esModuleInterop: true,
          sourceMap: false,
        },
        fileName: filename,
      }).outputText
      ;(module as CommonJsModuleWithCompile)._compile(output, filename)
      return
    }

    defaultJsLoader(module, filename)
  }

  workspaceEsmHookInstalled = true
}

export function loadCoreRuntime(): PintoraCoreRuntime {
  installWorkspaceEsmRequireHook()

  return require('@pintora/core') as PintoraCoreRuntime
}

export function loadPintoraWorkspaceRuntime() {
  const core = loadCoreRuntime()

  const diagrams = require('@pintora/diagrams') as PintoraDiagramsRuntime

  const renderer = require('@pintora/renderer') as PintoraRendererRuntime
  return { core, diagrams, renderer }
}
