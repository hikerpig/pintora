import type { PintoraConfig, TextCharset, TextColorMode } from '@pintora/standalone'
import consola from 'consola'
import * as fs from 'node:fs'
import * as mime from 'mime-types'
import * as path from 'node:path'
import yargs from 'yargs'
import { SUPPORTED_MIME_TYPES } from './const'
import { render } from './render'

const CWD = process.cwd()

type Config = {
  backgroundColor?: string
  theme: string
}

const defaultConfig: Config = {
  theme: 'default',
}

type CliRenderArgs = {
  input: string
  output?: string
  /** config file path */
  // config?: string
  pixelRatio?: string
  backgroundColor?: string
  theme?: string
  width?: number
  charset?: TextCharset
  textColor?: TextColorMode
}

const parser = yargs
  .exitProcess(false)
  .strictCommands()
  .command<CliRenderArgs>({
    command: 'render',
    describe: 'Render DSL to diagram image',
    builder: {
      input: {
        alias: 'i',
        describe: 'Input file path',
        required: true,
      },
      output: {
        alias: 'o',
        describe: 'Output file path',
      },
      'pixel-ratio': {
        alias: 'p',
        default: 2,
        describe: 'Pixel ratio',
      },
      'background-color': {
        alias: 'b',
        describe: 'Background color',
      },
      theme: {
        alias: 't',
        default: 'default',
        describe: 'Pintora theme',
      },
      width: {
        alias: 'w',
        describe: 'Width of output image',
      },
      charset: {
        choices: ['unicode', 'ascii'] as const,
        describe: 'Character set for plain-text (.txt) output',
      },
      'text-color': {
        choices: ['none', 'ansi16', 'ansi256', 'truecolor'] as const,
        describe: 'ANSI color mode for plain-text (.txt) output (honors NO_COLOR)',
      },
      // config: {
      //   alias: 'c',
      //   describe: 'Config file path',
      // },
    },
    handler: handleRenderCommand,
  })
  .fail((message, error) => {
    const output = message || error?.message
    if (output) consola.error(output)
    process.exitCode = 1
  })
  .help()
  .showHelpOnFail(true)
try {
  parser.parse()
} catch {
  process.exitCode = process.exitCode || 1
}

async function handleRenderCommand(args: CliRenderArgs) {
  // consola.log('args', args)
  if (!args.output) {
    const sourceBasename = path.basename(args.input)
    const nameWithoutExt = sourceBasename.slice(0, -path.extname(sourceBasename).length)
    args.output = `${nameWithoutExt}.png`
  }
  const devicePixelRatio = args.pixelRatio ? parseFloat(args.pixelRatio) : null
  const code = fs.readFileSync(path.resolve(CWD, args.input)).toString()

  const outputFilename = path.basename(args.output)
  const rawMimeType = mime.contentType(outputFilename)
  const mimeType = rawMimeType ? rawMimeType.split(';')[0].trim() : false
  if (!(mimeType && SUPPORTED_MIME_TYPES.includes(mimeType))) {
    const ext = path.extname(args.output)
    const supportedExts = SUPPORTED_MIME_TYPES.map(t => {
      return `.${mime.extension(t)}`
    })
    consola.error(`Error, output ext '${ext}' is not supported. Please try ${supportedExts.join('/')}`)
    return
  }
  const config = { ...defaultConfig }

  const pintoraConfig: Partial<PintoraConfig> = {}
  if (args.theme) {
    Object.assign(pintoraConfig, {
      themeConfig: {
        theme: args.theme,
      },
    } as Partial<PintoraConfig>)
  }

  try {
    const colorMode: TextColorMode | undefined = process.env.NO_COLOR ? 'none' : args.textColor
    const buf = await render({
      code,
      devicePixelRatio,
      mimeType,
      backgroundColor: args.backgroundColor || config.backgroundColor,
      pintoraConfig,
      width: args.width,
      charset: args.charset,
      colorMode,
      renderInSubprocess: false,
    })
    if (!buf) {
      consola.error(`Error during generating image`)
      return
    }
    fs.writeFileSync(args.output, buf as string | NodeJS.ArrayBufferView)
    consola.success(`Render success, saved to ${args.output}`)
  } catch (error) {
    console.error(error)
  }
}
