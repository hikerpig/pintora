import consola from 'consola'
import yargs from 'yargs'
import { hideBin } from 'yargs/helpers'
import type { CaptureViewport, CheckTarget } from './contracts'
import { statusToExitCode } from './exit-codes'

const CWD = process.cwd()

type CheckArgs = {
  target: CheckTarget
  case?: string
  input?: string
  suite?: string
  'out-dir'?: string
  ortho?: boolean
}

type CompareArgs = {
  case?: string
  input?: string
  'artifacts-dir'?: string
  'out-dir': string
}

type CaptureArgs = {
  case?: string
  input?: string
  'out-dir': string
  'base-url'?: string
  viewport?: string
}

function parseViewport(raw?: string): CaptureViewport | undefined {
  if (!raw) return undefined
  const match = raw.match(/^(\d+)x(\d+)$/)
  if (!match) throw new Error(`Invalid viewport format: ${raw}. Expected WIDTHxHEIGHT`)
  return {
    width: Number(match[1]),
    height: Number(match[2]),
  }
}

async function handleCheck(args: CheckArgs) {
  const { runCheck } = require('./commands/check') as typeof import('./commands/check')
  const result = await runCheck({
    cwd: CWD,
    target: args.target,
    caseId: args.case,
    inputFile: args.input,
    suite: args.suite,
    outDir: args['out-dir'],
    ortho: args.ortho,
  })
  console.log(JSON.stringify(result))
  process.exitCode = statusToExitCode(result.status)
}

async function handleCompare(args: CompareArgs) {
  const { runCompare } = require('./commands/compare') as typeof import('./commands/compare')
  const result = await runCompare({
    cwd: CWD,
    caseId: args.case,
    inputFile: args.input,
    artifactsDir: args['artifacts-dir'],
    outDir: args['out-dir'],
  })
  console.log(JSON.stringify(result))
  process.exitCode = statusToExitCode(result.status)
}

async function handleCapture(args: CaptureArgs) {
  const { runCapture } = require('./commands/capture') as typeof import('./commands/capture')
  const result = await runCapture({
    cwd: CWD,
    caseId: args.case,
    inputFile: args.input,
    outDir: args['out-dir'],
    baseUrl: args['base-url'],
    viewport: parseViewport(args.viewport),
  })
  console.log(JSON.stringify(result))
  process.exitCode = 0
}

export async function runCli(argv: string[]) {
  await yargs(argv)
    .scriptName('diagram-check')
    .command<CheckArgs>(
      'check',
      'Check diagram output (default zero-DOM text; supports svg and both)',
      builder =>
        builder
          .option('target', {
            type: 'string',
            choices: ['text', 'svg', 'both'] as const,
            default: 'text' as const,
            describe: 'Target output to inspect',
          })
          .option('case', { type: 'string', describe: 'Registry case id' })
          .option('input', { type: 'string', describe: 'Path to a .pintora input file' })
          .option('suite', { type: 'string', describe: 'Named suite (smoke | all)' })
          .option('out-dir', { type: 'string', describe: 'Optional directory to write inspection artifacts' })
          .option('ortho', { type: 'boolean', describe: 'Force-enable or disable SVG ortho rules' }),
      handleCheck,
    )
    .command<CompareArgs>(
      'compare',
      'Generate a side-by-side HTML comparison pack (SVG + text preview + findings)',
      builder =>
        builder
          .option('case', { type: 'string', describe: 'Registry case id' })
          .option('input', { type: 'string', describe: 'Path to a .pintora input file' })
          .option('artifacts-dir', { type: 'string', describe: 'Build comparison from existing artifact directory' })
          .option('out-dir', { type: 'string', demandOption: true, describe: 'Output directory for comparison pack' }),
      handleCompare,
    )
    .command<CaptureArgs>(
      'capture',
      'Capture a browser screenshot and DOM snapshot via Playwright',
      builder =>
        builder
          .option('case', { type: 'string', describe: 'Registry case id' })
          .option('input', { type: 'string', describe: 'Path to a .pintora input file' })
          .option('out-dir', {
            type: 'string',
            demandOption: true,
            describe: 'Output directory for browser.png & dom.html',
          })
          .option('base-url', { type: 'string', describe: 'Preview server base URL' })
          .option('viewport', { type: 'string', describe: 'Viewport size as WIDTHxHEIGHT' }),
      handleCapture,
    )
    .demandCommand(1)
    .strict()
    .help()
    .fail((message, error) => {
      const err = error || new Error(message || 'Unknown error')
      consola.error(err)
      process.exitCode = 1
    })
    .parseAsync()
}

export function startCli() {
  runCli(hideBin(process.argv)).catch(error => {
    consola.error(error)
    process.exitCode = 1
  })
}

if (require.main === module) {
  startCli()
}
