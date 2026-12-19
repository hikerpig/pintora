import { IDiagram } from '@pintora/core'
import { db, SequenceDiagramIR } from './db'
import artist from './artist'
import textArtist from './text-artist'
import { parse } from './parser'
import { SequenceConf } from './config'
import { eventRecognizer, SequenceDiagramItemDatas } from './event-recognizer'
import { ParserWithPreprocessor } from '../util/preproccesor'

export type { SequenceDiagramIR, SequenceConf, SequenceDiagramItemDatas }
export { buildSequenceSemanticModel } from './semantic-model'
export type { SequenceSemanticModel } from './semantic-model'

export const sequenceDiagram: IDiagram<SequenceDiagramIR, SequenceConf> = {
  pattern: /^\s*sequenceDiagram/,
  parser: new ParserWithPreprocessor({
    db,
    parse,
  }),
  artist,
  textArtist,
  configKey: 'sequence',
  eventRecognizer,
  clear() {
    db.clear()
  },
}
