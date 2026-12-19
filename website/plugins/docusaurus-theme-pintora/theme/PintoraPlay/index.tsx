import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react'
import { useColorMode } from '@docusaurus/theme-common'
import pintora from '@pintora/standalone'
import type { TextCharset } from '@pintora/standalone'
import { PINTORA_LIVE_EDITOR_URL } from '../../../../src/const'
import { startShiki, shikiLightTheme, shikiDarkTheme } from './highlight'
import './PintoraPlay.less'

type PlayRenderer = 'svg' | 'canvas' | 'ascii'

function parsePlayMeta(metastring?: string): {
  renderer: PlayRenderer
  charset: TextCharset
  maxWidth?: number
} {
  const meta = metastring || ''
  const rendererMatch = meta.match(/\brenderer=(svg|canvas|ascii)\b/)
  const charsetMatch = meta.match(/\bcharset=(unicode|ascii)\b/)
  const maxWidthMatch = meta.match(/\bmaxWidth=(\d+)\b/)
  return {
    renderer: (rendererMatch?.[1] as PlayRenderer) || 'svg',
    charset: (charsetMatch?.[1] as TextCharset) || 'unicode',
    maxWidth: maxWidthMatch ? parseInt(maxWidthMatch[1], 10) : undefined,
  }
}

const PintoraPlay = props => {
  // console.log('[PintoraPlay] props', props)
  const code = props.code
  const containerRef = useRef<HTMLDivElement>()
  const metaOptions = useMemo(() => parsePlayMeta(props.metastring), [props.metastring])
  const isAsciiMode = metaOptions.renderer === 'ascii'
  const [activeMode, setActiveMode] = useState<'unicode' | 'ascii' | 'svg'>(() =>
    isAsciiMode ? metaOptions.charset : 'svg',
  )
  const renderer: PlayRenderer = isAsciiMode ? (activeMode === 'svg' ? 'svg' : 'ascii') : metaOptions.renderer
  const charset: TextCharset = activeMode === 'ascii' ? 'ascii' : 'unicode'
  const [errorMessage, setErrorMessage] = useState('')
  const [highlightedCode, setHighlightedCode] = useState('')
  let isDarkTheme = false
  try {
    isDarkTheme = useColorMode().colorMode === 'dark'
  } catch (error) {
    // if this component is not child of <Layout>, useColorMode will throw error
    // https://docusaurus.io/docs/api/themes/configuration#use-color-mode
  }

  useEffect(() => {
    if (!containerRef.current) return

    pintora.setConfig({
      themeConfig: {
        theme: isDarkTheme ? 'dark' : 'default',
      },
    })

    const renderConfig =
      renderer === 'ascii'
        ? {
            core: {
              textRenderer: {
                charset,
                ...(metaOptions.maxWidth ? { maxWidth: metaOptions.maxWidth } : {}),
              },
            },
          }
        : undefined

    pintora.renderTo(code, {
      container: containerRef.current,
      renderer,
      config: renderConfig,
      onRender(rendererInstance: any) {
        if (renderer !== 'ascii') {
          try {
            const irWidth = rendererInstance.ir.width
            const containerWidth = containerRef.current.clientWidth
            if (irWidth > containerWidth) {
              const element: SVGSVGElement | HTMLCanvasElement = rendererInstance.gcvs.getCanvas().cfg.el
              if (element) {
                const scale = containerWidth / irWidth
                element.style.transform = `scale(${scale})`
                element.style.transformOrigin = 'top left'
              }
            }
          } catch (error) {
            console.error('error during resizing g canvas element', error)
          }
        }

        setErrorMessage(null)
      },
      onError(error) {
        console.error(error)
        setErrorMessage(error.stack || error.message)
      },
    })

    return () => {
      if (containerRef.current) containerRef.current.innerHTML = ''
    }
  }, [code, renderer, charset, metaOptions.maxWidth, isDarkTheme])

  const onOpenInEditorClick = useCallback(() => {
    // const encoded = encodeURIComponent(btoa(escape(code)))
    const encoded = pintora.util.encodeForUrl(code)
    const url = `${PINTORA_LIVE_EDITOR_URL}?code=${encoded}`
    window.open(url, '_blank')
  }, [code, isDarkTheme])

  useEffect(() => {
    startShiki({ isDarkMode: isDarkTheme }).then(({ highlighter }) => {
      try {
        const shikiTheme = isDarkTheme ? shikiDarkTheme : shikiLightTheme
        const html = highlighter.codeToHtml(code, { lang: 'pintora', theme: shikiTheme })
        setHighlightedCode(html)
      } catch (error) {
        console.warn('error in highlighting pintora DSL')
      }
    })
  }, [code, isDarkTheme])

  return (
    <div className="PintoraPlay">
      <div className="PintoraPlay__code-wrap">
        {highlightedCode ? <div dangerouslySetInnerHTML={{ __html: highlightedCode }}></div> : <pre>{code}</pre>}
        <button onClick={onOpenInEditorClick} className="PintoraPlay__float-button">
          Open in Live Editor
        </button>
      </div>
      {isAsciiMode && (
        <div className="PintoraPlay__toolbar" role="tablist" aria-label="Renderer mode">
          {(
            [
              ['unicode', 'Unicode'],
              ['ascii', 'ASCII'],
              ['svg', 'SVG'],
            ] as const
          ).map(([mode, label]) => (
            <button
              key={mode}
              type="button"
              role="tab"
              aria-selected={activeMode === mode}
              className={`PintoraPlay__mode-btn${activeMode === mode ? ' PintoraPlay__mode-btn--active' : ''}`}
              onClick={() => setActiveMode(mode)}
            >
              {label}
            </button>
          ))}
        </div>
      )}
      {errorMessage && (
        <div className="PintoraPreview__error">
          <pre>{errorMessage}</pre>
        </div>
      )}
      <div
        className={`PintoraPlay__preview${renderer === 'ascii' ? ' PintoraPlay__preview--ascii' : ''}`}
        ref={containerRef}
      ></div>
    </div>
  )
}

export default PintoraPlay
