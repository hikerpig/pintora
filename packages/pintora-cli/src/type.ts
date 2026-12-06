import { PintoraConfig, DeepPartial, TextCharset, TextColorMode } from '@pintora/standalone'

export type CLIRenderOptions = {
  /**
   * pintora DSL to render
   */
  code: string
  devicePixelRatio?: number | null
  mimeType?: string
  /**
   * Assign extra background color
   */
  backgroundColor?: string
  pintoraConfig?: DeepPartial<PintoraConfig>
  /**
   * width of the output, height will be calculated according to the diagram content ratio
   */
  width?: number
  /**
   * Character set for plain-text ('text/plain') output: 'unicode' (default) or 'ascii'
   */
  charset?: TextCharset
  /**
   * Optional maximum character width for plain-text output
   */
  maxWidth?: number
  /**
   * Optional ANSI color mode for plain-text output: 'none' (default), 'ansi16', 'ansi256', or 'truecolor'
   */
  colorMode?: TextColorMode
  /**
   * Whether we should run render in a subprocess rather in current process.
   * If you call the `render` function, by default this is true, to avoid polluting the global environment.
   */
  renderInSubprocess?: boolean
}
