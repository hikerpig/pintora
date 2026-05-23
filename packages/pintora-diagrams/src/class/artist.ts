import {
  calculateTextDimensions,
  Group,
  ITheme,
  last,
  makeMark,
  movePointPosition,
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
import { calcBound, calcTextBound } from '../util/bound'
import type { EnhancedConf } from '../util/config'
import { DagreWrapper } from '../util/dagre-wrapper'
import { setDevGlobal } from '../util/env'
import { getFontConfig } from '../util/font-config'
import { BaseEdgeData, LayoutGraph, LayoutNode } from '../util/graph'
import { getPointsCurvePath, getPointsLinearPath } from '../util/line-util'
import { makeBounds, positionGroupContents, tryExpandBounds } from '../util/mark-positioner'
import { ClassConf, getConf } from './config'
import { ClassIR, ClassRelation, Note, Relation, TClass } from './db'
import { BaseArtist } from '../util/base-artist'
import { toClassTextDiagramPlan } from './ascii'
import { buildClassLayoutGraph } from './layout/graph-builder'
import { getClassRelationEndpoints } from './layout/relation'
import type { ClassLayoutAdapter, ClassLayoutEdgeSegment, ClassLayoutSize } from './layout/types'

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
      titleMark: titleResult.titleMark,
      titleSize: titleResult.titleSize,
    })

    return {
      mark: rootMark,
      width,
      height,
      rendererData: {
        ascii: {
          layout: ir,
          plan: toClassTextDiagramPlan(ir, { conf }),
        },
      },
    }
  }
}
const artist = new ClassArtist()

// Layout constants for relation edges
const DUMMY_NODE_PADDING = { width: 10, height: 4 }
const DUMMY_NODE_SIZE = 1
const ARROW_SIZE = 8
const DASH_PATTERN: number[] = [2, 2]

class ClassDiagramDraw {
  dagreWrapper: DagreWrapper
  rootMark: Group
  relationGroupMark = makeEmptyGroup()
  markBuilder: EntityMarkBuilder
  theme: ITheme
  fontConfig: IFont
  protected elementBounds = makeBounds()
  protected endpointLabelMarks = new Map<number, { start?: Text; end?: Text }>()

  constructor(
    public ir: ClassIR,
    public conf: EnhancedConf<ClassConf>,
  ) {
    this.theme = this.conf.themeConfig.themeVariables
    this.fontConfig = getFontConfig(this.conf)
  }

  drawTo(rootMark: Group) {
    this.rootMark = rootMark
    const { graph: g } = buildClassLayoutGraph(
      this.ir,
      {
        layoutDirection: this.conf.layoutDirection,
        nodesep: this.conf.nodesep,
        edgesep: this.conf.edgesep,
        ranksep: this.conf.ranksep,
        edgeType: this.conf.edgeType,
      },
      this.createSvgLayoutAdapter(),
    )
    this.dagreWrapper = new DagreWrapper(g)
    rootMark.children.push(this.relationGroupMark)

    for (const note of this.ir.notes) {
      this.drawNote(note)
    }

    this.dagreWrapper.doLayout()
    this.dagreWrapper.callNodeOnLayout()
    this.dagreWrapper.callEdgeOnLayout()

    return {
      /** graph bounds */
      gBounds: tryExpandBounds(this.dagreWrapper.getGraphBounds(), this.elementBounds),
    }
  }

  private textSize(text?: string): TSize | null {
    if (!text) return null
    return calculateTextDimensions(text, this.fontConfig)
  }

  private createSvgLayoutAdapter(): ClassLayoutAdapter {
    return {
      measureClass: classObj => this.measureSvgClass(classObj),
      measureRelationLabel: relation => this.textSize(relation.label),
      measureEndpointLabel: label => calculateTextDimensions(label, this.fontConfig),
      makeRelationDummyNode: (relation, input) => this.makeSvgRelationDummyNode(relation, input.labelSize),
      makeRelationEdge: (relation, input) => this.makeSvgRelationEdge(relation, input.index, input.segment),
    }
  }

  private measureSvgClass(classObj: TClass) {
    const markBuilder = new EntityMarkBuilder(null, this.conf)
    markBuilder.addHeader(classObj.fullName, classObj.annotation)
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

    this.rootMark.children.push(markBuilder.group)

    const entitySize = markBuilder.getSize()
    return {
      id: classObj.fullName,
      ...entitySize,
      onLayout(data) {
        markBuilder.onLayout(data)
      },
    }
  }

  private makeSvgRelationDummyNode(relation: ClassRelation, labelSize: ClassLayoutSize | null) {
    return {
      width: labelSize ? labelSize.width + DUMMY_NODE_PADDING.width : DUMMY_NODE_SIZE,
      height: labelSize ? labelSize.height + DUMMY_NODE_PADDING.height : DUMMY_NODE_SIZE,
      isDummy: true,
      onLayout: (data: LayoutNode) => {
        if (!relation.label || !labelSize) return
        const relText = makeMark(
          'text',
          {
            text: relation.label,
            fill: this.conf.relationTextColor,
            textAlign: 'center',
            textBaseline: 'middle',
            x: data.x,
            y: data.y,
            ...this.fontConfig,
          },
          { class: 'class__rel-text' },
        )
        const relTextBg = makeLabelBg(labelSize, { x: data.x, y: data.y }, { fill: this.conf.labelBackground })
        const labelBounds = calcBound([relTextBg])
        tryExpandBounds(this.elementBounds, labelBounds)
        this.relationGroupMark.children.push(relTextBg, relText)
      },
    }
  }

  private makeSvgRelationEdge(relation: ClassRelation, index: number, segment: ClassLayoutEdgeSegment) {
    const endpoints = getClassRelationEndpoints(relation)
    const startLabelSize = this.textSize(endpoints.startLabel)
    const endLabelSize = this.textSize(endpoints.endLabel)
    const relationLabelSize = this.textSize(relation.label)
    const edgeSpaceWidth = Math.max(startLabelSize?.width || 0, endLabelSize?.width || 0, relationLabelSize?.width || 0)
    const endpointLabelSize = segment === 'start' ? startLabelSize : endLabelSize
    const minlen = endpointLabelSize ? 1 + Math.ceil(endpointLabelSize.height / this.conf.ranksep) : 1

    return {
      minlen,
      width: edgeSpaceWidth,
      onLayout: (data: BaseEdgeData) => {
        const lineMark = this.createEdgeLineMark(data, relation.dashed)
        this.relationGroupMark.children.push(lineMark)

        if (segment === 'end') {
          this.drawSvgRelationArrow(data, relation)
        }

        this.positionEndpointLabel(index, segment, data)
      },
    }
  }

  private getEndpointLabelMark(relationIndex: number, segment: ClassLayoutEdgeSegment, label?: string) {
    if (!label) return undefined
    const state = this.endpointLabelMarks.get(relationIndex) || {}
    const existing = state[segment]
    if (existing) return existing

    const mark = makeMark('text', {
      text: label,
      fill: this.conf.relationLineColor,
      class: 'class__label',
      ...this.fontConfig,
    })
    this.relationGroupMark.children.push(mark)
    state[segment] = mark
    this.endpointLabelMarks.set(relationIndex, state)
    return mark
  }

  private positionEndpointLabel(relationIndex: number, segment: ClassLayoutEdgeSegment, data: BaseEdgeData) {
    const relation = this.ir.relations[relationIndex]
    const endpoints = getClassRelationEndpoints(relation)
    const label = segment === 'start' ? endpoints.startLabel : endpoints.endLabel
    const labelMark = this.getEndpointLabelMark(relationIndex, segment, label)
    if (!labelMark || data.points.length < 2) return

    const pointIndex = segment === 'start' ? 2 : data.points.length - 2
    const anchor = data.points[pointIndex] || data.points[data.points.length - 1]
    safeAssign(labelMark.attrs, movePointPosition(anchor, { x: 5, y: 0 }))
    const labelBounds = calcTextBound(labelMark, this.fontConfig)
    tryExpandBounds(this.elementBounds, labelBounds)
  }

  private drawSvgRelationArrow(data: BaseEdgeData, relation: ClassRelation) {
    const lastPoint = data.points[data.points.length - 1]
    const pointsForDirection = data.points.slice(-2)
    const arrowRad = calcDirection.apply(null, pointsForDirection)
    const arrowHeadType: ArrowType = RELATION_TO_ARROW_TYPE[relation.relation]
    if (!arrowHeadType) return
    const arrowMark = drawArrowTo(lastPoint, ARROW_SIZE, arrowRad, {
      color: this.conf.relationLineColor,
      type: arrowHeadType,
    })
    this.relationGroupMark.children.push(arrowMark)
  }

  /** Creates a line mark for an edge segment */
  private createEdgeLineMark(data: BaseEdgeData, dashed: boolean) {
    const { conf } = this
    const newPath = conf.edgeType === 'curved' ? getPointsCurvePath(data.points) : getPointsLinearPath(data.points)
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

  protected drawNote(note: Note) {
    const { id, text } = note
    const g = this.dagreWrapper.g

    const targetNodeOption = g.node(note.target)
    if (!targetNodeOption) {
      return
    }

    const group = makeMark(
      'group',
      {
        x: 0,
        y: 0,
      },
      { children: [], class: 'class__note' },
    )
    const { rootMark, conf, theme } = this
    rootMark.children.push(group)

    const fontConfig = { fontSize: conf.fontSize, fontFamily: conf.fontFamily }
    const textDims = calculateTextDimensions(text, fontConfig)
    const rectAttrs = getBaseNote(theme)
    const noteModel = {
      width: textDims.width + 2 * conf.noteMargin,
      height: textDims.height + 2 * conf.noteMargin,
    }
    const noteRect: Rect = {
      type: 'rect',
      class: 'note__bg',
      attrs: rectAttrs,
    }

    const textMark: Text = {
      type: 'text',
      attrs: { fill: conf.noteTextColor, text, textBaseline: 'middle', ...fontConfig },
    }

    let isHorizontal = false
    if (note.placement === 'LEFT_OF') {
      isHorizontal = true
      targetNodeOption.marginl = noteModel.width
    } else if (note.placement === 'RIGHT_OF') {
      isHorizontal = true
      targetNodeOption.marginr = noteModel.width
    }
    if (note.placement === 'TOP_OF') {
      targetNodeOption.margint = noteModel.height
    } else if (note.placement === 'BOTTOM_OF') {
      targetNodeOption.marginb = noteModel.height
    }
    if (isHorizontal) {
      if (targetNodeOption.height! < noteModel.height) {
        targetNodeOption.height = noteModel.height
      }
    } else {
      if (targetNodeOption.width! < noteModel.width) {
        targetNodeOption.width = noteModel.width
      }
    }

    g.setNode(id, {
      mark: group,
      width: noteModel.width,
      height: noteModel.height,

      onLayout: () => {
        const targetNodeData = targetNodeOption as LayoutNode
        const targetNodeStartX = targetNodeData.x - targetNodeData.width / 2
        const targetNodeStartY = targetNodeData.y - targetNodeData.height / 2
        let x = targetNodeStartX
        let y = targetNodeStartY
        if (note.placement === 'LEFT_OF') {
          x = targetNodeStartX - noteModel.width - conf.noteMargin
        } else if (note.placement === 'RIGHT_OF') {
          x = targetNodeData.x + targetNodeData.width / 2 + conf.noteMargin
        }
        if (note.placement === 'TOP_OF') {
          y = targetNodeStartY - noteModel.height - conf.noteMargin
        } else if (note.placement === 'BOTTOM_OF') {
          y = targetNodeStartY + targetNodeData.height + noteModel.height + conf.noteMargin
        }

        safeAssign(textMark.attrs, {
          x: x + conf.noteMargin,
          y: y + textDims.height / 2 + conf.noteMargin,
          width: noteModel.width,
        })

        safeAssign(rectAttrs, {
          x,
          y,
          width: noteModel.width,
          height: noteModel.height,
        })

        const node = g.node(id)
        if (isHorizontal) {
          node.outerLeft = x
          node.outerRight = x + noteModel.width
        } else {
          node.outerTop = y
          node.outerBottom = y + noteModel.height
        }
      },
    })
    group.children.push(noteRect, textMark)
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
          // opacity: 0.4, // for layout debug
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
