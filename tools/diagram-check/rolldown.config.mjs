import { defineConfig } from 'rolldown'

const external = [
  /^node:/,
  'canvas',
  'consola',
  'jsdom',
  'playwright',
  'yargs',
  'yargs/helpers',
  '@pintora/standalone',
]

export default defineConfig({
  input: {
    cli: 'src/cli.ts',
    index: 'src/index.ts',
  },
  platform: 'node',
  external,
  output: {
    dir: 'lib',
    format: 'cjs',
    sourcemap: true,
    entryFileNames: '[name].js',
    chunkFileNames: 'chunks/[name]-[hash].js',
  },
})
