export interface ITheme {
  /**
   * Indicate if this is a dark theme, if not specified, will be treat as a light theme
   */
  isDark?: boolean
  /**
   * While toggling between light/dark theme, will switch to this if this is specified
   * @deprecated Use `schemeOppositeTheme` instead (kept for backward compatibility)
   */
  schemeOppsiteTheme?: string
  /**
   * While toggling between light/dark theme, will switch to this if this is specified
   */
  schemeOppositeTheme?: string

  primaryColor: string
  secondaryColor: string
  /**
   * @deprecated Use `tertiaryColor` instead (kept for backward compatibility)
   */
  teritaryColor: string
  tertiaryColor?: string

  primaryLineColor: string
  secondaryLineColor: string

  primaryBorderColor: string
  secondaryBorderColor: string

  textColor: string
  primaryTextColor: string
  secondaryTextColor: string
  /**
   * @deprecated Use `tertiaryTextColor` instead (kept for backward compatibility)
   */
  teritaryTextColor: string
  tertiaryTextColor?: string

  /**
   * Background color for the canvas, by default, it will be transparent
   */
  canvasBackground?: string
  groupBackground: string
  background1: string
  /**
   * Used in area that needs to display dark text, like erDiagram's atrributes
   */
  lightestBackground?: string

  /**
   * Text color for note, by default, it will be the same with `textColor`
   */
  noteTextColor?: string
  /**
   * Background color for note, by default, it will be slightly light yellow
   */
  noteBackground?: string
}
