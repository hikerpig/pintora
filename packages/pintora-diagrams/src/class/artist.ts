import {
  calculateTextDimensions,
  Group,
  ITheme,
  last,
  makeMark,
  movePointPosition,
  Point,
  Rect,
  safeAssign,
  Text,
  TSize,
  type IFont,
} from '@pintora/core'
import {
  adjustRootMarkBounds,
  ArrowType,
  calcDirection,
  DiagramTitleMaker,
  drawArrowTo,
  getBaseNote,
  makeEmptyGroup,
  makeLabelBg,
} from '../util/artist-util'
import { BaseArtist } from '../util/base-artist'
import { calcBound, calcTextBound, updateBoundsByPoints } from '../util/bound'
import type { EnhancedConf } from '../util/config'
import { setDevGlobal } from '../util/env'
import { getFontConfig } from '../util/font-config'
import { LayoutGraph, LayoutNode } from '../util/graph'
import {
  getLayoutSolver,
  type EdgeRoutingMode,
  type GraphLayoutInput,
  type LayoutAttachedNoteInput,
  type LayoutDirection,
  type LayoutEdgeInput,
  type LayoutNodeInput,
  type PositionedBox,
  type PositionedEdge,
} from '../util/graph-layout'
import { buildEdgePath } from '../util/line-util'
import { makeBounds, positionGroupContents, tryExpandBounds } from '../util/mark-positioner'
import { ClassConf, getConf } from './config'
import { ClassIR, ClassRelation, Note, Relation, TClass } from './db'
import { getClassRelationEndpoints } from './layout/relation'

class ClassArtist extends BaseArtist<ClassIR, ClassConf> {
  customDraw(ir, config, opts) {
    const rootMark = makeEmptyGroup()
    const conf = getConf(ir, config)

    const draw = new ClassDiagramDraw(ir, conf)
    setDevGlobal('classDraw', draw)

    const { gBounds } = draw.drawTo(rootMark)
    const titleMaker = new DiagramTitleMaker({
      title: ir.title,
      titleFont: draw.fontConfig,
      theme: conf.themeConfig.themeVariables,
      className: 'class__title',
    })
    const titleResult = titleMaker.appendTitleMark(rootMark)
    const { width, height } = adjustRootMarkBounds({
      rootMark,
      gBounds,
      padX: conf.diagramPadding,
      padY: conf.diagramPadding,
      useMaxWidth: (conf as any).useMaxWidth,
      containerSize: opts?.containerSize,
      titleMark: titleResult.titleMark,
      titleSize: titleResult.titleSize,
    })

    return {
      mark: rootMark,
      width,
      height,
    }
  }
}
const artist = new ClassArtist()

// Layout constants for relation edges
const DUMMY_NODE_PADDING = { width: 10, height: 4 }
const ARROW_SIZE = 8
const DASH_PATTERN: number[] = [2, 2]
const NAMESPACE_DASH_PATTERN: number[] = [4, 4]

function normalizeLayoutDirection(layoutDirection?: string): LayoutDirection {
  return layoutDirection === 'LR' || layoutDirection === 'RL' || layoutDirection === 'BT' ? layoutDirection : 'TB'
}

function mapNotePlacement(placement: string): LayoutAttachedNoteInput['placement'] {
  switch (placement) {
    case 'LEFT_OF':
      return 'left'
    case 'RIGHT_OF':
      return 'right'
    case 'TOP_OF':
      return 'top'
    case 'BOTTOM_OF':
      return 'bottom'
    default:
      return 'right'
  }
}

function getClassRelationTargetStub(relation: Relation): number {
  switch (relation) {
    case Relation.INHERITANCE:
    case Relation.COMPOSITION:
    case Relation.AGGREGATION:
      return 22
    case Relation.ASSOCIATION:
      return 18
    case Relation.LINK:
    default:
      return 12
  }
}

type PreparedNamespace = {
  id: string
  name: string
  headerDims: TSize
}

type PreparedClass = {
  classObj: TClass
  builder: EntityMarkBuilder
  size: TSize
  parentId?: string
}

type PreparedNote = {
  id: string
  note: Note
  textDims: TSize
  width: number
  height: number
  fontConfig: IFont
}

class ClassDiagramDraw {
  rootMark: Group
  namespaceGroupMark = makeEmptyGroup()
  relationGroupMark = makeEmptyGroup()
  markBuilder: EntityMarkBuilder
  theme: ITheme
  fontConfig: IFont
  protected elementBounds = makeBounds()

  constructor(
    public ir: ClassIR,
    public conf: EnhancedConf<ClassConf>,
  ) {
    this.theme = this.conf.themeConfig.themeVariables
    this.fontConfig = getFontConfig(this.conf)
  }

  drawTo(rootMark: Group) {
    this.rootMark = rootMark
    const isOrtho = this.conf.edgeType === 'ortho'

    const layoutNodes: LayoutNodeInput[] = []
    const layoutNotes: LayoutAttachedNoteInput[] = []
    const layoutEdges: LayoutEdgeInput[] = []

    const namespaces = new Map<string, PreparedNamespace>()
    const preparedClasses: PreparedClass[] = []

    // Stage A: Measure classes, compound namespace groups, notes, and relations
    for (const classObj of Object.values(this.ir.classes)) {
      let parentId: string | undefined
      if (classObj.namespace) {
        const nsId = `ns:${classObj.namespace}`
        if (!namespaces.has(nsId)) {
          const nsFont = getFontConfig(this.conf, { fontWeight: 'bold' })
          const headerDims = calculateTextDimensions(classObj.namespace, nsFont)
          namespaces.set(nsId, {
            id: nsId,
            name: classObj.namespace,
            headerDims,
          })
          layoutNodes.push({
            id: nsId,
            kind: 'group',
            width: headerDims.width + 28,
            height: headerDims.height + 24,
            minWidth: headerDims.width + 28,
            headerHeight: headerDims.height + 12,
            padding: {
              top: headerDims.height + 20,
              right: 16,
              bottom: 16,
              left: 16,
            },
          })
        }
        parentId = nsId
      }

      const prepared = this.measureSvgClass(classObj, parentId)
      preparedClasses.push(prepared)
      layoutNodes.push({
        id: classObj.fullName,
        kind: 'node',
        parentId,
        width: prepared.size.width,
        height: prepared.size.height,
      })
    }

    const preparedNotes: PreparedNote[] = []
    this.ir.notes.forEach((note, idx) => {
      if (!note.target || !this.ir.classes[note.target]) return
      const noteId = note.id || `class-note-${idx}`
      const noteFont: IFont = { fontSize: this.conf.fontSize, fontFamily: this.conf.fontFamily, fontWeight: 'normal' }
      const textDims = calculateTextDimensions(note.text, noteFont)
      const width = textDims.width + 2 * this.conf.noteMargin
      const height = textDims.height + 2 * this.conf.noteMargin
      preparedNotes.push({
        id: noteId,
        note,
        textDims,
        width,
        height,
        fontConfig: noteFont,
      })
      layoutNotes.push({
        id: noteId,
        targetId: note.target,
        placement: mapNotePlacement(note.placement),
        width,
        height,
        margin: this.conf.noteMargin,
      })
    })

    this.ir.relations.forEach((relation, index) => {
      const endpoints = getClassRelationEndpoints(relation)
      const labelSize = this.textSize(relation.label) ?? undefined
      const startLabelSize = this.textSize(endpoints.startLabel) ?? undefined
      const endLabelSize = this.textSize(endpoints.endLabel) ?? undefined

      const startStubLength = 12 + (startLabelSize ? 6 : 0)
      const endStubLength = getClassRelationTargetStub(relation.relation) + (endLabelSize ? 6 : 0)

      layoutEdges.push({
        id: `class-rel-${index}`,
        from: endpoints.sourceId,
        to: endpoints.targetId,
        labelSize,
        startLabelSize,
        endLabelSize,
        startStubLength,
        endStubLength,
        polylineSplitWithDummy: !isOrtho,
        dummyLabelPadding: DUMMY_NODE_PADDING,
      })
    })

    // Stage B: Solve pure-data layout
    const layoutInput: GraphLayoutInput = {
      direction: normalizeLayoutDirection(this.conf.layoutDirection),
      edgeRouting: this.conf.edgeType as EdgeRoutingMode,
      nodesep: this.conf.nodesep,
      edgesep: this.conf.edgesep,
      ranksep: this.conf.ranksep,
      orthoCornerRadius: this.conf.orthoCornerRadius,
      avoidLabelOnBorder: true,
      useDefaultRankdir: !isOrtho && (!this.conf.layoutDirection || this.conf.layoutDirection === 'TB'),
      nodes: layoutNodes,
      notes: layoutNotes,
      edges: layoutEdges,
    }
    const layout = getLayoutSolver('dagre').solve(layoutInput)

    // Stage C: Emit namespace frames, positioned classes, notes, and relation edges
    if (namespaces.size > 0) {
      rootMark.children.push(this.namespaceGroupMark)
      for (const ns of namespaces.values()) {
        const box = layout.nodes.get(ns.id)
        if (box) {
          this.emitNamespaceFrame(ns, box)
        }
      }
    }

    for (const pc of preparedClasses) {
      rootMark.children.push(pc.builder.group)
      const box = layout.nodes.get(pc.classObj.fullName)
      if (box) {
        pc.builder.onLayout({
          x: box.x,
          y: box.y,
          width: box.width,
          height: box.height,
        } as LayoutNode)
      }
    }

    rootMark.children.push(this.relationGroupMark)

    for (const pn of preparedNotes) {
      const box = layout.notes.get(pn.id)
      if (box) {
        this.emitNote(pn, box)
      }
    }

    this.ir.relations.forEach((relation, index) => {
      const edge = layout.edges.get(`class-rel-${index}`)
      if (!edge) return
      if (isOrtho || !edge.dummySegments) {
        this.emitOrthoRelation(relation, edge)
      } else {
        this.emitPolylineSplitRelation(relation, edge)
      }
    })

    return {
      gBounds: tryExpandBounds({ ...layout.bounds }, this.elementBounds),
    }
  }

  private textSize(text?: string): TSize | null {
    if (!text) return null
    return calculateTextDimensions(text, this.fontConfig)
  }

  private measureSvgClass(classObj: TClass, parentId?: string): PreparedClass {
    const markBuilder = new EntityMarkBuilder(null, this.conf)
    markBuilder.addHeader(classObj.label || classObj.name || classObj.fullName, classObj.annotation)
    this.markBuilder = markBuilder
    markBuilder.group.itemId = classObj.itemId

    const fields = classObj.members.filter(m => !m.isMethod)
    const methods = classObj.members.filter(m => m.isMethod)
    markBuilder.addMemberSections([
      fields.map(member => ({
        label: member.raw,
        italic: member.modifier === 'abstract',
        underline: member.modifier === 'static',
      })),
      methods.map(member => ({
        label: member.raw,
        italic: member.modifier === 'abstract',
        underline: member.modifier === 'static',
      })),
    ])

    return {
      classObj,
      builder: markBuilder,
      size: markBuilder.getSize(),
      parentId,
    }
  }

  private emitNamespaceFrame(ns: PreparedNamespace, box: PositionedBox) {
    const nsFont = getFontConfig(this.conf, { fontWeight: 'bold' })
    const frameRect = makeMark(
      'rect',
      {
        x: box.left,
        y: box.top,
        width: box.width,
        height: box.height,
        fill: this.theme.groupBackground || 'transparent',
        stroke: this.conf.entityBorderColor,
        radius: this.conf.entityRadius + 2,
        lineDash: NAMESPACE_DASH_PATTERN,
      },
      { class: 'class__namespace-rect' },
    )
    const headerText = makeMark(
      'text',
      {
        text: ns.name,
        x: box.left + 10,
        y: box.top + 8,
        fill: this.conf.entityTextColor,
        textAlign: 'left',
        textBaseline: 'hanging',
        ...nsFont,
      },
      { class: 'class__namespace-label' },
    )
    const group = makeMark(
      'group',
      {},
      {
        children: [frameRect, headerText],
        class: 'class__namespace',
      },
    )
    this.namespaceGroupMark.children.push(group)
    tryExpandBounds(this.elementBounds, {
      left: box.left,
      top: box.top,
      right: box.right,
      bottom: box.bottom,
      width: box.width,
      height: box.height,
    })
  }

  private emitNote(pn: PreparedNote, box: PositionedBox) {
    const group = makeMark('group', { x: 0, y: 0 }, { children: [], class: 'class__note' })
    this.rootMark.children.push(group)

    const rectAttrs = getBaseNote(this.theme)
    safeAssign(rectAttrs, {
      x: box.left,
      y: box.top,
      width: box.width,
      height: box.height,
    })
    const noteRect: Rect = {
      type: 'rect',
      class: 'note__bg',
      attrs: rectAttrs,
    }

    const textMark: Text = {
      type: 'text',
      attrs: {
        fill: this.conf.noteTextColor,
        text: pn.note.text,
        textBaseline: 'middle',
        x: box.left + this.conf.noteMargin,
        y: box.top + pn.textDims.height / 2 + this.conf.noteMargin,
        width: box.width,
        ...pn.fontConfig,
      },
    }

    group.children.push(noteRect, textMark)
    tryExpandBounds(this.elementBounds, {
      left: box.left,
      top: box.top,
      right: box.right,
      bottom: box.bottom,
      width: box.width,
      height: box.height,
    })
  }

  private emitPolylineSplitRelation(relation: ClassRelation, edge: PositionedEdge) {
    const { startPoints, endPoints, dummyCenter } = edge.dummySegments!
    const endpoints = getClassRelationEndpoints(relation)

    const startLine = this.createEdgeLineMark(startPoints, relation.dashed)
    const endLine = this.createEdgeLineMark(endPoints, relation.dashed)
    this.relationGroupMark.children.push(startLine, endLine)

    if (relation.label) {
      const labelSize = this.textSize(relation.label)
      if (labelSize) {
        this.emitCenterLabel(relation.label, labelSize, dummyCenter)
      }
    }

    if (endPoints.length >= 2) {
      const lastPoint = endPoints[endPoints.length - 1]
      const arrowRad = calcDirection(endPoints[endPoints.length - 2], lastPoint)
      this.emitRelationArrow(lastPoint, arrowRad, relation)
    }

    if (endpoints.startLabel && startPoints.length >= 2) {
      const anchor = startPoints[2] || startPoints[startPoints.length - 1]
      this.emitLegacyEndpointLabel(endpoints.startLabel, anchor)
    }
    if (endpoints.endLabel && endPoints.length >= 2) {
      const anchor = endPoints[endPoints.length - 2] || endPoints[endPoints.length - 1]
      this.emitLegacyEndpointLabel(endpoints.endLabel, anchor)
    }
  }

  private emitOrthoRelation(relation: ClassRelation, edge: PositionedEdge) {
    if (edge.points.length < 2) return
    const endpoints = getClassRelationEndpoints(relation)
    const startClearance = 12 + (endpoints.startLabel ? 6 : 0)
    const endClearance = getClassRelationTargetStub(relation.relation) + (endpoints.endLabel ? 6 : 0)

    updateBoundsByPoints(this.elementBounds, edge.points)
    const lineMark = this.createEdgeLineMark(edge.points, relation.dashed, {
      startClearance,
      endClearance,
    })
    this.relationGroupMark.children.push(lineMark)

    const lastPoint = edge.points[edge.points.length - 1]
    const inwardArrowRad = edge.targetNormalRad + Math.PI
    this.emitRelationArrow(lastPoint, inwardArrowRad, relation)

    if (relation.label && edge.labelCenter) {
      const labelSize = this.textSize(relation.label)
      if (labelSize) {
        this.emitCenterLabel(relation.label, labelSize, edge.labelCenter)
      }
    }

    if (endpoints.startLabel && edge.startLabelAnchor) {
      const mark = makeMark('text', {
        text: endpoints.startLabel,
        x: edge.startLabelAnchor.point.x,
        y: edge.startLabelAnchor.point.y,
        textAlign: edge.startLabelAnchor.textAlign,
        textBaseline: edge.startLabelAnchor.textBaseline,
        fill: this.conf.relationLineColor,
        class: 'class__label',
        ...this.fontConfig,
      })
      this.relationGroupMark.children.push(mark)
      tryExpandBounds(this.elementBounds, calcTextBound(mark, this.fontConfig))
    }

    if (endpoints.endLabel && edge.endLabelAnchor) {
      const mark = makeMark('text', {
        text: endpoints.endLabel,
        x: edge.endLabelAnchor.point.x,
        y: edge.endLabelAnchor.point.y,
        textAlign: edge.endLabelAnchor.textAlign,
        textBaseline: edge.endLabelAnchor.textBaseline,
        fill: this.conf.relationLineColor,
        class: 'class__label',
        ...this.fontConfig,
      })
      this.relationGroupMark.children.push(mark)
      tryExpandBounds(this.elementBounds, calcTextBound(mark, this.fontConfig))
    }
  }

  private emitCenterLabel(text: string, labelSize: TSize, center: Point) {
    const relText = makeMark(
      'text',
      {
        text,
        fill: this.conf.relationTextColor,
        textAlign: 'center',
        textBaseline: 'middle',
        x: center.x,
        y: center.y,
        ...this.fontConfig,
      },
      { class: 'class__rel-text' },
    )
    const relTextBg = makeLabelBg(labelSize, center, { fill: this.conf.labelBackground })
    tryExpandBounds(this.elementBounds, calcBound([relTextBg]))
    this.relationGroupMark.children.push(relTextBg, relText)
  }

  private emitLegacyEndpointLabel(label: string, anchor: Point) {
    const mark = makeMark('text', {
      text: label,
      fill: this.conf.relationLineColor,
      class: 'class__label',
      ...movePointPosition(anchor, { x: 5, y: 0 }),
      ...this.fontConfig,
    })
    this.relationGroupMark.children.push(mark)
    tryExpandBounds(this.elementBounds, calcTextBound(mark, this.fontConfig))
  }

  private emitRelationArrow(dest: Point, arrowRad: number, relation: ClassRelation) {
    const arrowHeadType: ArrowType | undefined = RELATION_TO_ARROW_TYPE[relation.relation]
    if (!arrowHeadType) return
    const arrowMark = drawArrowTo(dest, ARROW_SIZE, arrowRad, {
      color: this.conf.relationLineColor,
      type: arrowHeadType,
    })
    this.relationGroupMark.children.push(arrowMark)
  }

  private createEdgeLineMark(
    points: Point[],
    dashed?: boolean,
    clearances?: { startClearance?: number; endClearance?: number },
  ) {
    const { conf } = this
    const newPath = buildEdgePath(points, conf.edgeType, {
      cornerRadius: conf.orthoCornerRadius,
      startClearance: clearances?.startClearance,
      endClearance: clearances?.endClearance,
    })
    return makeMark(
      'path',
      {
        path: newPath,
        stroke: conf.relationLineColor,
        lineCap: 'round',
        lineDash: dashed ? DASH_PATTERN : null,
      },
      { class: 'class__rel-line' },
    )
  }
}

const RELATION_TO_ARROW_TYPE: Partial<Record<Relation, ArrowType>> = {
  [Relation.INHERITANCE]: 'etriangle',
  [Relation.ASSOCIATION]: 'default',
  [Relation.COMPOSITION]: 'diamond',
  [Relation.AGGREGATION]: 'ediamond',
}

export type RowConfig = {
  label: string
  italic?: boolean
  underline?: boolean
}

type RowInput = {
  labels: Array<string | RowConfig>
  isHeader?: boolean
}

type RowInputSection = {
  rows: RowInput[]
}

type MeasuredLabel = {
  label: string
  dims: TSize
  italic?: boolean
  underline?: boolean
  bold?: boolean
  localYOffset: number
}

type MeasuredRow = {
  labels: MeasuredLabel[]
  labelDims: TSize
  rowHeight: number
  yOffsetStart: number
  yOffsetEnd: number
  isHeader?: boolean
}

type SectionLayout = {
  rows: MeasuredRow[]
}

type EntityLayoutLabel = {
  text: string
  dims: TSize
  isHeader?: boolean
  italic?: boolean
  underline?: boolean
  bold?: boolean
  x: number
  y: number
  underlineY?: number
}

type EntityLayout = {
  size: TSize
  contentHeight: number
  sections: SectionLayout[]
  sectionSeparatorYs: number[]
  bodySectionBounds?: { y: number; height: number }
  labels: EntityLayoutLabel[]
}

type MeasuredSectionsResult = {
  sections: SectionLayout[]
  contentHeight: number
}

class EntityLayoutEngine {
  static build(sections: RowInputSection[], rowPadding: number, fontConfig: IFont): EntityLayout {
    return new EntityLayoutEngine(rowPadding, fontConfig).build(sections)
  }

  constructor(
    private readonly rowPadding: number,
    private readonly fontConfig: IFont,
  ) {}

  build(sections: RowInputSection[]): EntityLayout {
    const measured = this.measureSections(sections)
    return this.computeEntityLayout(measured)
  }

  private measureRow(row: RowInput): MeasuredRow {
    const labelDims = { width: 0, height: 0 }
    let labelYOffset = 0
    const labels = row.labels.map((_l, index) => {
      const labelConfig = typeof _l === 'string' ? { label: _l } : _l
      const dims = calculateTextDimensions(labelConfig.label, this.fontConfig)
      const localYOffset = labelYOffset
      const labelYDiff = dims.height + Math.floor(this.rowPadding / 2)
      labelYOffset += labelYDiff
      labelDims.width = Math.max(labelDims.width, dims.width)
      labelDims.height += labelYDiff
      return {
        label: labelConfig.label,
        dims,
        italic: labelConfig.italic,
        underline: labelConfig.underline,
        bold: row.isHeader && index === row.labels.length - 1,
        localYOffset,
      }
    })
    const rowHeight = labelDims.height + this.rowPadding
    return { labels, labelDims, rowHeight, yOffsetStart: 0, yOffsetEnd: 0, isHeader: row.isHeader }
  }

  private measureSections(sections: RowInputSection[]): MeasuredSectionsResult {
    let curY = 0
    const measuredSections: SectionLayout[] = []
    sections.forEach((section, sectionIndex) => {
      if (!section) {
        return
      }
      const rows: MeasuredRow[] = []
      for (const row of section.rows) {
        const measured = this.measureRow(row)
        measured.yOffsetStart = curY
        curY += measured.rowHeight
        measured.yOffsetEnd = curY
        rows.push(measured)
      }
      measuredSections[sectionIndex] = { rows }
    })
    return {
      sections: measuredSections,
      contentHeight: curY,
    }
  }

  private computeEntityLayout(measured: MeasuredSectionsResult): EntityLayout {
    const { sections, contentHeight } = measured
    let maxWidth = 0
    sections.forEach(section => {
      if (!section) {
        return
      }
      for (const row of section.rows) {
        maxWidth = Math.max(maxWidth, row.labelDims.width)
      }
    })
    const size = {
      width: maxWidth + this.rowPadding * 2,
      height: contentHeight + this.rowPadding,
    }
    const halfHeight = size.height / 2

    const sectionSeparatorYs: number[] = []
    let bodySectionYStart: number | undefined
    let bodySectionYEnd: number | undefined

    const labels: EntityLayoutLabel[] = []
    const lastSection = last(sections)
    sections.forEach((section, sectionIndex) => {
      if (!section || !section.rows.length) {
        return
      }
      const firstRow = section.rows[0]
      const lastRow = last(section.rows)

      if (sectionIndex === 1) {
        bodySectionYStart = firstRow.yOffsetStart - halfHeight + this.rowPadding
      }

      if (sectionIndex > 0) {
        sectionSeparatorYs.push(firstRow.yOffsetStart - halfHeight + this.rowPadding)
      }

      if (section === lastSection) {
        bodySectionYEnd = lastRow.yOffsetEnd + this.rowPadding - halfHeight
      }

      for (const row of section.rows) {
        for (const label of row.labels) {
          const baseX = row.isHeader ? 0 : (label.dims.width - size.width) / 2 + this.rowPadding
          const baseY = row.yOffsetStart + label.localYOffset + this.rowPadding - halfHeight + this.rowPadding / 2
          labels.push({
            text: label.label,
            dims: label.dims,
            isHeader: row.isHeader,
            italic: label.italic,
            underline: label.underline,
            bold: label.bold,
            x: baseX,
            y: baseY,
            underlineY: label.underline ? baseY + label.dims.height : undefined,
          })
        }
      }
    })

    const bodySectionBounds =
      typeof bodySectionYStart !== 'undefined' && typeof bodySectionYEnd !== 'undefined'
        ? { y: bodySectionYStart, height: bodySectionYEnd - bodySectionYStart }
        : undefined

    return { size, contentHeight, sections, sectionSeparatorYs, bodySectionBounds, labels }
  }
}

/**
 * Handles common logic of drawing an entity/class
 */
class EntityMarkBuilder {
  group: Group = Object.assign(makeEmptyGroup(), {
    class: 'class__entity',
  })
  rowPadding = 8

  sections: RowInputSection[] = []
  private layoutCache?: EntityLayout

  constructor(
    public g: LayoutGraph | null,
    public conf: ClassConf,
  ) {}

  addHeader(label: string, annotation?: string) {
    const row = this.addRow(0, annotation ? [`<<${annotation}>>`, label] : [label])
    row.isHeader = true
    return row
  }

  addMemberSections(memberSections: Array<Array<string | RowConfig>>) {
    for (const memberList of memberSections) {
      const { index } = this.getCurrentSection()
      const nextSectionIndex = index + 1
      if (memberList.length) {
        for (const member of memberList) {
          this.addRow(nextSectionIndex, [member])
        }
        continue
      }
      this.addRow(nextSectionIndex, [''])
    }
  }

  addRow(sectionIndex: number, labels: Array<string | RowConfig>) {
    if (!this.sections[sectionIndex]) {
      this.sections[sectionIndex] = {
        rows: [],
      }
    }
    const section = this.sections[sectionIndex]
    const row: RowInput = { labels }
    section.rows.push(row)
    this.invalidateLayout()
    return row
  }

  getCurrentSection() {
    const currentIndex = this.sections.length - 1
    return {
      index: currentIndex,
      section: this.sections[currentIndex],
    }
  }

  getSize() {
    return this.getLayout().size
  }

  onLayout(data: LayoutNode) {
    const layout = this.getLayout()
    this.renderLayout(layout, data)
  }

  getFontConfig() {
    return getFontConfig(this.conf)
  }

  private invalidateLayout() {
    this.layoutCache = undefined
  }

  private getLayout() {
    if (!this.layoutCache) {
      this.layoutCache = EntityLayoutEngine.build(this.sections, this.rowPadding, this.getFontConfig())
    }
    return this.layoutCache
  }

  private renderLayout(layout: EntityLayout, data: LayoutNode) {
    const { size } = layout
    const fontConfig = this.getFontConfig()
    const bgRect = makeMark('rect', {
      ...size,
      x: -size.width / 2,
      y: -size.height / 2,
      fill: this.conf.entityBackground,
      radius: this.conf.entityRadius,
      stroke: this.conf.entityBorderColor,
    })

    const children: Group['children'] = [bgRect]

    if (layout.bodySectionBounds) {
      const sectionBg = makeMark(
        'rect',
        {
          width: size.width,
          height: layout.bodySectionBounds.height,
          x: -size.width / 2,
          y: layout.bodySectionBounds.y,
          fill: this.conf.entityBodyBackground,
          stroke: this.conf.entityBorderColor,
        },
        {
          class: 'class__section-bg',
        },
      )
      children.push(sectionBg)
    }

    for (const label of layout.labels) {
      const attrs: Text['attrs'] = {
        text: label.text,
        fill: this.conf.entityTextColor,
        x: label.x,
        y: label.y,
        textAlign: 'center',
        textBaseline: 'hanging',
        ...label.dims,
        ...fontConfig,
      }
      if (label.italic) {
        attrs.fontStyle = 'italic'
      }
      if (label.bold) {
        attrs.fontWeight = 'bold'
      }
      const labelMark = makeMark('text', attrs)
      children.push(labelMark)
      if (label.underline && label.underlineY !== undefined) {
        children.push(
          makeMark('line', {
            x1: -size.width / 2 + this.rowPadding / 2,
            x2: -size.width / 2 + this.rowPadding / 2 + label.dims.width,
            y1: label.underlineY,
            y2: label.underlineY,
            stroke: this.conf.entityTextColor,
            class: 'class-entity__underline',
          }),
        )
      }
    }

    const separatorYsToDraw =
      layout.bodySectionBounds && layout.sectionSeparatorYs.length > 0
        ? layout.sectionSeparatorYs.slice(1)
        : layout.sectionSeparatorYs

    for (const lineY of separatorYsToDraw) {
      children.push(
        makeMark(
          'line',
          {
            x1: -size.width / 2,
            x2: size.width / 2,
            y1: lineY,
            y2: lineY,
            stroke: this.conf.entityBorderColor,
          },
          { class: 'class-entity__sep-line' },
        ),
      )
    }

    this.group.children = children
    positionGroupContents(this.group, data)
  }
}

export const __testing = {
  EntityLayoutEngine,
  EntityMarkBuilder,
}

export default artist
