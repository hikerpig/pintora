const ZERO_WIDTH_CLUSTER_RE = /^[\p{Mn}\p{Me}\p{Cf}\u0000-\u001f\u007f-\u009f]+$/u
const EXTENDED_PICTOGRAPHIC_RE = /\p{Extended_Pictographic}/u
const EMOJI_PRESENTATION_MODIFIER_RE = /[\u200d\ufe0f\u{1f3fb}-\u{1f3ff}]/u

type GraphemeSegmenter = {
  segment(input: string): Iterable<{ segment: string }>
}

let cachedSegmenter: GraphemeSegmenter | null | undefined

function getGraphemeSegmenter(): GraphemeSegmenter | null {
  if (cachedSegmenter !== undefined) return cachedSegmenter
  const SegmenterCtor = typeof Intl !== 'undefined' ? (Intl as any).Segmenter : undefined
  if (typeof SegmenterCtor === 'function') {
    cachedSegmenter = new SegmenterCtor(undefined, { granularity: 'grapheme' }) as GraphemeSegmenter
  } else {
    cachedSegmenter = null
  }
  return cachedSegmenter
}

function isWideCodePoint(cp: number): boolean {
  return (
    (cp >= 0x1100 && cp <= 0x115f) ||
    (cp >= 0x2e80 && cp <= 0xa4cf) ||
    (cp >= 0xac00 && cp <= 0xd7a3) ||
    (cp >= 0xf900 && cp <= 0xfaff) ||
    (cp >= 0xfe10 && cp <= 0xfe6f) ||
    (cp >= 0xff01 && cp <= 0xff60) ||
    (cp >= 0xffe0 && cp <= 0xffe6) ||
    (cp >= 0x1f1e6 && cp <= 0x1f1ff) ||
    (cp >= 0x1f300 && cp <= 0x1faff) ||
    (cp >= 0x20000 && cp <= 0x3fffd)
  )
}

/**
 * Split a string into Unicode grapheme clusters.
 */
export function splitGraphemes(text: string): string[] {
  if (!text) return []
  const segmenter = getGraphemeSegmenter()
  if (segmenter) {
    const out: string[] = []
    for (const seg of segmenter.segment(text)) {
      out.push(seg.segment)
    }
    return out
  }
  return Array.from(text)
}

/**
 * Compute terminal display width (0, 1, or 2 cells) for a single grapheme cluster.
 */
export function graphemeCellWidth(cluster: string): 0 | 1 | 2 {
  if (!cluster) return 0
  if (ZERO_WIDTH_CLUSTER_RE.test(cluster)) return 0

  for (const ch of cluster) {
    const cp = ch.codePointAt(0)
    if (cp !== undefined && isWideCodePoint(cp)) {
      return 2
    }
  }

  if (EXTENDED_PICTOGRAPHIC_RE.test(cluster) && EMOJI_PRESENTATION_MODIFIER_RE.test(cluster)) {
    return 2
  }

  return 1
}

/**
 * Compute total terminal display width in character cells for a string.
 */
export function stringCellWidth(text: string): number {
  if (!text) return 0
  let total = 0
  for (const cluster of splitGraphemes(text)) {
    total += graphemeCellWidth(cluster)
  }
  return total
}

type WrapToken = { kind: 'ascii' | 'space' | 'cluster'; text: string; width: number }

function tokenizeForWrap(line: string): WrapToken[] {
  const tokens: WrapToken[] = []
  const clusters = splitGraphemes(line)
  let i = 0
  while (i < clusters.length) {
    const c = clusters[i]
    if (/^\s+$/.test(c)) {
      let s = c
      i++
      while (i < clusters.length && /^\s+$/.test(clusters[i])) {
        s += clusters[i]
        i++
      }
      tokens.push({ kind: 'space', text: s, width: stringCellWidth(s) })
    } else if (/^[\x21-\x7e]+$/.test(c)) {
      let word = c
      i++
      while (i < clusters.length && /^[\x21-\x7e]+$/.test(clusters[i])) {
        word += clusters[i]
        i++
      }
      tokens.push({ kind: 'ascii', text: word, width: word.length })
    } else {
      tokens.push({ kind: 'cluster', text: c, width: graphemeCellWidth(c) })
      i++
    }
  }
  return tokens
}

/**
 * Soft-wrap text to at most `maxCols` display cells per line.
 * Preserves explicit line breaks, breaks at whitespace and CJK/non-ASCII grapheme boundaries,
 * and keeps contiguous ASCII tokens atomic (never splits identifiers mid-word).
 */
export function wrapTextByCellWidth(text: string, maxCols: number): string[] {
  if (!text) return ['']
  const rawLines = text.split(/\r?\n/)
  if (maxCols <= 0) return rawLines

  const result: string[] = []
  for (const rawLine of rawLines) {
    if (stringCellWidth(rawLine) <= maxCols) {
      result.push(rawLine)
      continue
    }

    const tokens = tokenizeForWrap(rawLine)
    let current = ''
    let currentW = 0
    let pendingSpace = ''
    let pendingSpaceW = 0

    const flush = () => {
      result.push(current)
      current = ''
      currentW = 0
      pendingSpace = ''
      pendingSpaceW = 0
    }

    for (const tok of tokens) {
      if (tok.kind === 'space') {
        if (currentW > 0) {
          pendingSpace += tok.text
          pendingSpaceW += tok.width
        }
        continue
      }

      if (currentW === 0) {
        current = tok.text
        currentW = tok.width
      } else if (currentW + pendingSpaceW + tok.width <= maxCols) {
        current += pendingSpace + tok.text
        currentW += pendingSpaceW + tok.width
        pendingSpace = ''
        pendingSpaceW = 0
      } else {
        flush()
        current = tok.text
        currentW = tok.width
      }
    }

    if (currentW > 0 || result.length === 0) {
      result.push(current)
    }
  }

  return result
}
