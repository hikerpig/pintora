import type { Note, Relation, TClass } from '../db'

export type ClassAsciiPoint = { x: number; y: number }

export type ClassAsciiBoxRow = { kind: 'text'; text: string; align: 'center' | 'left' } | { kind: 'separator' }

export type ClassAsciiNodeBox = {
  id: string
  classObj: TClass
  rows: ClassAsciiBoxRow[]
  width: number
  height: number
  left: number
  top: number
  right: number
  bottom: number
  centerX: number
  centerY: number
}

export type ClassAsciiNoteBox = {
  id: string
  note: Note
  lines: string[]
  width: number
  height: number
  left: number
  top: number
  right: number
  bottom: number
  centerX: number
  centerY: number
}

export type ClassAsciiRelationEdge = {
  sourceId: string
  targetId: string
  relation: Relation
  dashed?: boolean
  label?: string
  startLabel?: string
  endLabel?: string
  route: ClassAsciiPoint[]
  labelPoint: ClassAsciiPoint
}

export type ClassAsciiLayout = {
  title?: string
  width: number
  height: number
  nodes: ClassAsciiNodeBox[]
  notes: ClassAsciiNoteBox[]
  relationships: ClassAsciiRelationEdge[]
}
