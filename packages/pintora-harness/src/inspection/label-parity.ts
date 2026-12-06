export type LabelParityResult = {
  ok: boolean
  expectedLabels: string[]
  missingInSvg: string[]
  missingInUnicode: string[]
  missingInAscii: string[]
  malformedUnicodeCorners: boolean
  nonAsciiGlyphsInAsciiOutput: boolean
}

const NON_ASCII_DIAGRAM_GLYPH_RE = /[┌┐└┘╭╮╰╯├┤┬┴┼─│╌┆▶◀▼▲▷◁▽△◆◇○╟╢╤╧█▓]/

const CONNECTS_DOWN = new Set(['│', '┆', '┌', '┐', '╭', '╮', '├', '┤', '┬', '┼'])
const CONNECTS_UP = new Set(['│', '┆', '└', '┘', '╰', '╯', '├', '┤', '┴', '┼'])

/**
 * Detect unmerged L-corners (`│──` or `──│` where the vertical glyph terminates on one side
 * instead of continuing as a full box wall).
 */
function hasMalformedCorner(text: string): boolean {
  const lines = text.split('\n')
  for (let y = 0; y < lines.length; y++) {
    const row = Array.from(lines[y])
    const prevRow = y > 0 ? Array.from(lines[y - 1]) : []
    const nextRow = y + 1 < lines.length ? Array.from(lines[y + 1]) : []
    for (let x = 0; x < row.length; x++) {
      const ch = row[x]
      if (ch !== '│' && ch !== '┆') continue
      const horizRight = (row[x + 1] === '─' && row[x + 2] === '─') || (row[x + 1] === '╌' && row[x + 2] === '╌')
      const horizLeft = (row[x - 1] === '─' && row[x - 2] === '─') || (row[x - 1] === '╌' && row[x - 2] === '╌')
      if (!horizRight && !horizLeft) continue
      const hasUp = CONNECTS_UP.has(prevRow[x] || '') || CONNECTS_DOWN.has(prevRow[x] || '')
      const hasDown = CONNECTS_DOWN.has(nextRow[x] || '') || CONNECTS_UP.has(nextRow[x] || '')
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
        if (cls.annotation) pushNonEmpty(labels, cls.annotation)
        for (const m of cls.members || []) {
          pushNonEmpty(labels, m.raw)
        }
      }
      for (const rel of ir.relations || []) {
        pushNonEmpty(labels, rel.label)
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
            walkSteps(v.then?.children || [])
            walkSteps(v.else?.children || [])
          } else if (step.type === 'while' || step.type === 'repeat') {
            pushNonEmpty(labels, v.message)
            walkSteps(v.children || [])
          } else if (step.type === 'switch') {
            pushNonEmpty(labels, v.message)
            walkSteps(v.children || [])
          } else if (step.type === 'case' || step.type === 'group' || step.type === 'forkBranch') {
            if (step.type === 'group') pushNonEmpty(labels, v.label || v.name)
            walkSteps(v.children || [])
          } else if (step.type === 'fork') {
            walkSteps(v.branches || [])
          }
        }
      }
      walkSteps(ir.steps || [])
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

  const missingInSvg = expectedLabels.filter(l => !normSvg.includes(l))
  const missingInUnicode = expectedLabels.filter(l => !normUnicode.includes(l))
  const missingInAscii = expectedLabels.filter(l => !normAscii.includes(l))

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
