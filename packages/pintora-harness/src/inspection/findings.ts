export type HarnessFinding = {
  id: string
  severity: 'warning' | 'error'
  message: string
  cell?: { x: number; y: number }
  crop?: string[]
  ownerHint?: string
}
