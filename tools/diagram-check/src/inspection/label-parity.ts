import { buildDisplayGrid, getDisplayGlyph } from './display-grid'
import type { HarnessFinding } from './findings'

export type LabelParityResult = {
  ok: boolean
  expectedLabels: string[]
  missingInSvg: string[]
  missingInUnicode: string[]
  missingInAscii: string[]
  malformedUnicodeCorners: boolean
  nonAsciiGlyphsInAsciiOutput: boolean
}

const NON_ASCII_DIAGRAM_GLYPH_RE = /[┌┐└┘╭╮╰╯├┤┬┴┼─│╌┆▶◀▼▲▷◁▽△◆◇○╟╢╤╧█▓✕]/
const SHORT_ASCII_TOKEN_RE = /^[A-Za-z0-9_]{1,2}$/

const CONNECTS_DOWN = new Set(['│', '┆', '┌', '┐', '╭', '╮', '├', '┤', '┬', '┼'])
const CONNECTS_UP = new Set(['│', '┆', '└', '┘', '╰', '╯', '├', '┤', '┴', '┼'])

/**
 * Detect unmerged L-corners (`│──` or `──│` where the vertical glyph terminates on one side
 * instead of continuing as a full box wall), using display-column coordinates.
 */
function hasMalformedCorner(text: string): boolean {
  const grid = buildDisplayGrid(text)
  for (let y = 0; y < grid.height; y++) {
    for (let x = 0; x < grid.width; x++) {
      const ch = getDisplayGlyph(grid, x, y)
      if (ch !== '│' && ch !== '┆') continue
      const r1 = getDisplayGlyph(grid, x + 1, y)
      const r2 = getDisplayGlyph(grid, x + 2, y)
      const l1 = getDisplayGlyph(grid, x - 1, y)
      const l2 = getDisplayGlyph(grid, x - 2, y)
      const horizRight = (r1 === '─' && r2 === '─') || (r1 === '╌' && r2 === '╌')
      const horizLeft = (l1 === '─' && l2 === '─') || (l1 === '╌' && l2 === '╌')
      if (!horizRight && !horizLeft) continue
      const upGlyph = getDisplayGlyph(grid, x, y - 1)
      const downGlyph = getDisplayGlyph(grid, x, y + 1)
      const hasUp = CONNECTS_UP.has(upGlyph) || CONNECTS_DOWN.has(upGlyph)
      const hasDown = CONNECTS_DOWN.has(downGlyph) || CONNECTS_UP.has(downGlyph)
      // If it doesn't span both up and down as a continuous vertical wall, it's an unmerged corner
      if (!(hasUp && hasDown)) return true
    }
  }
  return false
}

function normalizeWs(s: string): string {
  return s.replace(/\s+/g, ' ').trim()
}

function pushNonEmpty(set: Set<string>, raw?: string | null) {
  if (!raw) return
  for (const line of String(raw).split('\n')) {
    const norm = normalizeWs(line)
    if (norm) set.add(norm)
  }
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

export function containsExpectedLabel(haystack: string, label: string): boolean {
  if (SHORT_ASCII_TOKEN_RE.test(label)) {
    const re = new RegExp(`(^|[^A-Za-z0-9_])${escapeRegExp(label)}($|[^A-Za-z0-9_])`)
    return re.test(haystack)
  }
  return haystack.includes(label)
}

/**
 * Model-driven expected domain label extraction from DiagramIR (Section 8.3).
 * Avoids false positives from dynamic SVG axis ticks or <tspan> wrapping splits.
 */
export function extractExpectedDomainLabels(diagramType: string, ir: any): string[] {
  const labels = new Set<string>()
  if (!ir) return []

  pushNonEmpty(labels, ir.title)

  switch (diagramType) {
    case 'class': {
      for (const cls of Object.values<any>(ir.classes || {})) {
        pushNonEmpty(labels, cls.label || cls.name)
        if (cls.namespace) pushNonEmpty(labels, cls.namespace)
        if (cls.annotation) pushNonEmpty(labels, cls.annotation)
        for (const m of cls.members || []) {
          pushNonEmpty(labels, m.raw)
        }
      }
      for (const rel of ir.relations || []) {
        pushNonEmpty(labels, rel.label)
        pushNonEmpty(labels, rel.labelLeft)
        pushNonEmpty(labels, rel.labelRight)
      }
      for (const note of ir.notes || []) {
        pushNonEmpty(labels, note.text)
      }
      break
    }
    case 'er': {
      for (const ent of Object.values<any>(ir.entities || {})) {
        pushNonEmpty(labels, ent.name)
        for (const attr of ent.attributes || []) {
          pushNonEmpty(labels, attr.attributeType)
          pushNonEmpty(labels, attr.attributeName)
          if (attr.attributeKey) pushNonEmpty(labels, attr.attributeKey)
          if (attr.comment) pushNonEmpty(labels, attr.comment)
        }
      }
      for (const rel of ir.relationships || []) {
        pushNonEmpty(labels, rel.roleA)
      }
      if ((ir.inheritances || []).length > 0) {
        labels.add('ISA')
      }
      break
    }
    case 'component': {
      for (const g of Object.values<any>(ir.groups || {})) {
        pushNonEmpty(labels, g.label || g.name)
        if (g.groupType) pushNonEmpty(labels, g.groupType)
      }
      for (const c of Object.values<any>(ir.components || {})) {
        pushNonEmpty(labels, c.label || c.name)
      }
      for (const i of Object.values<any>(ir.interfaces || {})) {
        pushNonEmpty(labels, i.label || i.name)
      }
      for (const r of ir.relationships || []) {
        pushNonEmpty(labels, r.message)
      }
      break
    }
    case 'dot': {
      const walk = (children: any[]) => {
        for (const child of children || []) {
          if (child.type === 'node_stmt') {
            pushNonEmpty(labels, child.attrs?.label || child.nodeId?.id)
          } else if (child.type === 'subgraph') {
            pushNonEmpty(labels, child.attrs?.graph?.label)
            walk(child.children || [])
          } else if (child.type === 'edge_stmt') {
            if (child.attrs?.style !== 'invis') {
              pushNonEmpty(labels, child.attrs?.label)
            }
            for (const item of child.edge_list || []) {
              if (item.type === 'subgraph') {
                pushNonEmpty(labels, item.attrs?.graph?.label)
                walk(item.children || [])
              }
            }
          }
        }
      }
      if (ir.graph) {
        pushNonEmpty(labels, ir.graph.attrs?.graph?.label)
        walk(ir.graph.children || [])
      }
      break
    }
    case 'sequence': {
      for (const actor of Object.values<any>(ir.actors || {})) {
        pushNonEmpty(labels, actor.description || actor.name)
      }
      for (const msg of ir.messages || []) {
        if (msg.text) {
          const stripped = String(msg.text)
            .trim()
            .replace(/^\[|\]$/g, '')
            .trim()
          pushNonEmpty(labels, stripped)
        }
      }
      break
    }
    case 'activity': {
      const walkSteps = (steps: any[]) => {
        for (const step of steps || []) {
          const v = step.value || {}
          if (step.type === 'action') pushNonEmpty(labels, v.message)
          else if (step.type === 'condition') {
            pushNonEmpty(labels, v.message)
            pushNonEmpty(labels, v.then?.label)
            pushNonEmpty(labels, v.else?.label)
            walkSteps(v.then?.children || [])
            walkSteps(v.else?.children || [])
          } else if (step.type === 'while') {
            pushNonEmpty(labels, v.message)
            pushNonEmpty(labels, v.confirmLabel)
            pushNonEmpty(labels, v.denyLabel)
            walkSteps(v.children || [])
          } else if (step.type === 'repeat') {
            pushNonEmpty(labels, v.message)
            pushNonEmpty(labels, v.confirmLabel)
            if (v.firstAction?.message) pushNonEmpty(labels, v.firstAction.message)
            walkSteps(v.children || [])
          } else if (step.type === 'switch') {
            pushNonEmpty(labels, v.message)
            walkSteps(v.children || [])
          } else if (step.type === 'case') {
            pushNonEmpty(labels, v.confirmLabel)
            walkSteps(v.children || [])
          } else if (step.type === 'group' || step.type === 'forkBranch') {
            if (step.type === 'group') pushNonEmpty(labels, v.label || v.name)
            walkSteps(v.children || [])
          } else if (step.type === 'fork') {
            walkSteps(v.branches || [])
          }
        }
      }
      walkSteps(ir.steps || [])
      for (const arrowLabel of ir.arrowLabels || []) {
        pushNonEmpty(labels, arrowLabel.text)
      }
      for (const note of ir.notes || []) {
        pushNonEmpty(labels, note.text)
      }
      break
    }
    case 'mindmap': {
      for (const tree of ir.trees || []) {
        for (const node of Object.values<any>(tree.nodes || {})) {
          pushNonEmpty(labels, node.label)
        }
      }
      break
    }
    case 'gantt': {
      pushNonEmpty(labels, ir.attrs?.title)
      for (const task of Object.values<any>(ir.tasks || {})) {
        pushNonEmpty(labels, task.label)
        pushNonEmpty(labels, task.section)
      }
      break
    }
  }

  return Array.from(labels)
}

function extractNormalizedSvgText(svg: string): string {
  const chunks: string[] = []
  const textTagRe = /<text\b[^>]*>([\s\S]*?)<\/text>/gi
  let match: RegExpExecArray | null
  while ((match = textTagRe.exec(svg)) !== null) {
    const inner = match[1].replace(/<[^>]+>/g, ' ')
    const decoded = inner
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&amp;/g, '&')
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
    const norm = normalizeWs(decoded)
    if (norm) chunks.push(norm)
  }
  return normalizeWs(chunks.join(' '))
}

/**
 * Verify SVG vs Unicode Text vs ASCII Text label parity and structural cleanliness.
 */
export function checkSvgTextLabelParity(opts: {
  diagramType: string
  diagramIR: any
  svg: string
  unicodeText: string
  asciiText: string
}): LabelParityResult {
  const expectedLabels = extractExpectedDomainLabels(opts.diagramType, opts.diagramIR)
  const normSvg = extractNormalizedSvgText(opts.svg)
  const normUnicode = normalizeWs(opts.unicodeText)
  const normAscii = normalizeWs(opts.asciiText)

  const missingInSvg = expectedLabels.filter(l => !containsExpectedLabel(normSvg, l))
  const missingInUnicode = expectedLabels.filter(l => !containsExpectedLabel(normUnicode, l))
  const missingInAscii = expectedLabels.filter(l => !containsExpectedLabel(normAscii, l))

  const malformedUnicodeCorners = hasMalformedCorner(opts.unicodeText)
  const nonAsciiGlyphsInAsciiOutput = NON_ASCII_DIAGRAM_GLYPH_RE.test(opts.asciiText)

  const ok =
    missingInSvg.length === 0 &&
    missingInUnicode.length === 0 &&
    missingInAscii.length === 0 &&
    !malformedUnicodeCorners &&
    !nonAsciiGlyphsInAsciiOutput

  return {
    ok,
    expectedLabels,
    missingInSvg,
    missingInUnicode,
    missingInAscii,
    malformedUnicodeCorners,
    nonAsciiGlyphsInAsciiOutput,
  }
}

export function parityResultToFindings(parity: Partial<LabelParityResult>): HarnessFinding[] {
  const findings: HarnessFinding[] = []
  if (parity.missingInSvg && parity.missingInSvg.length > 0) {
    findings.push({
      id: 'label-parity-missing-svg',
      severity: 'warning',
      message: `Missing labels in SVG: ${parity.missingInSvg.join(', ')}`,
      ownerHint: 'diagram-svg-artist',
    })
  }
  if (parity.missingInUnicode && parity.missingInUnicode.length > 0) {
    findings.push({
      id: 'label-parity-missing-unicode',
      severity: 'warning',
      message: `Missing labels in unicode text: ${parity.missingInUnicode.join(', ')}`,
      ownerHint: 'diagram-text-artist',
    })
  }
  if (parity.missingInAscii && parity.missingInAscii.length > 0) {
    findings.push({
      id: 'label-parity-missing-ascii',
      severity: 'warning',
      message: `Missing labels in ascii text: ${parity.missingInAscii.join(', ')}`,
      ownerHint: 'diagram-text-artist',
    })
  }
  if (parity.malformedUnicodeCorners) {
    findings.push({
      id: 'label-parity-malformed-corners',
      severity: 'error',
      message: 'Unicode output contains malformed corner glyphs',
      ownerHint: 'text-plan-renderer',
    })
  }
  if (parity.nonAsciiGlyphsInAsciiOutput) {
    findings.push({
      id: 'label-parity-non-ascii',
      severity: 'error',
      message: 'ASCII output contains non-ASCII diagram glyphs',
      ownerHint: 'text-plan-renderer',
    })
  }
  return findings
}
