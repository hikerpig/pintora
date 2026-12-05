# `SequenceSemanticModel` & Pure Grid Layout Design

Date: 2026-12-05
Parent Spec: [Dual-Target Text Architecture & Shared GraphScene Design](2026-12-05-dual-target-text-architecture-design.md)

## 1. Purpose

Eliminate `sequenceDiagram`'s runtime dependency on SVG pixel measurement (`captureSequenceLayoutSnapshot` + `makeSequenceAsciiProjection`) by defining:
1. A pure, DOM-free state machine `buildSequenceSemanticModel(ir, conf)` that parses `ir.messages` into structured actors, participant boxes, timeline slots, nested control blocks, and multi-level activations.
2. A deterministic 2D character-grid constraint solver for `SequenceTextArtist` that handles nested `loop/alt/opt/par` frames, self-messages, multi-actor notes, dividers, activations, `autonumber`, and `mirrorActors` without pixel projection.

---

## 2. Part 1: Pure `SequenceSemanticModel` State Machine

### 2.1 Data Structures (`packages/pintora-diagrams/src/sequence/semantic-model.ts`)

```ts
export type SequenceArrowSemantic = {
  stroke: 'solid' | 'dashed'
  endMarker: 'arrow' | 'open-arrow' | 'cross' | 'circle'
}

export type SequenceBlockKind = 'loop' | 'opt' | 'alt' | 'par' | 'rect'

export type SequenceParticipantModel = {
  id: string
  label: string
  classifier?: string
  order: number
  boxId?: string
}

export type SequenceParticipantBoxModel = {
  id: string
  label?: string
  actorIds: string[]
  startOrder: number
  endOrder: number
}

export type SequenceTimelineEvent =
  | {
      kind: 'message'
      slot: number
      fromActorId: string
      toActorId: string
      isSelf: boolean
      text: string
      sequenceNumber?: number // populated when ir.showSequenceNumbers === true
      arrow: SequenceArrowSemantic
    }
  | {
      kind: 'note'
      slot: number
      placement: 'left' | 'right' | 'over'
      actorIds: string[] // 1 actor for left/right/single-over, 2 actors for spanning over
      text: string
    }
  | {
      kind: 'divider'
      slot: number
      text: string
    }
  | {
      kind: 'empty-slot'
      slot: number // inserted inside empty blocks/sections so they never collapse or drop
    }

export type SequenceBlockSectionModel = {
  label: string
  startSlot: number
}

export type SequenceBlockModel = {
  id: string
  kind: SequenceBlockKind
  label: string
  depth: number           // 0 = outermost, increases with nesting; computed bottom-up as nesting level
  nestingPadLevel: number // 0 = innermost enclosed block, increases outward so outer frames wrap inner frames!
  startSlot: number
  endSlot: number
  involvedActorOrders: [minOrder: number, maxOrder: number]
  sections: SequenceBlockSectionModel[]
}

export type SequenceActivationModel = {
  actorId: string
  level: number // 0 = first activation on actor, 1 = nested recursive activation, ...
  startSlot: number
  endSlot: number
}

export type SequenceSemanticModel = {
  title?: string
  mirrorActors: boolean
  participants: SequenceParticipantModel[]
  participantBoxes: SequenceParticipantBoxModel[]
  events: SequenceTimelineEvent[] // indexed 0 .. totalSlots - 1 (1 event per slot)
  blocks: SequenceBlockModel[]
  activations: SequenceActivationModel[]
}
```

### 2.2 `ir.messages` Stack-Machine Transition Rules

Initialize:
- `slot = 0` (`events: SequenceTimelineEvent[] = []`)
- `sequenceNumber = 1`
- `openBlockStack: OpenBlockFrame[] = []`
- `openActivationsByActor = new Map<string, Array<{ startSlot: number; level: number }>>()`

Iterate `msg` in `ir.messages`:

1. **Signal Messages (`SOLID`, `DOTTED`, `SOLID_OPEN`, `DOTTED_OPEN`, `SOLID_CROSS`, `DOTTED_CROSS`, `SOLID_POINT`, `DOTTED_POINT`)**:
   - Map `LINETYPE` exhaustively via `Record<SignalLineType, SequenceArrowSemantic>`:
     - `SOLID` -> `{ stroke: 'solid', endMarker: 'arrow' }`
     - `DOTTED` -> `{ stroke: 'dashed', endMarker: 'arrow' }`
     - `SOLID_OPEN` -> `{ stroke: 'solid', endMarker: 'open-arrow' }`
     - `DOTTED_OPEN` -> `{ stroke: 'dashed', endMarker: 'open-arrow' }`
     - `SOLID_CROSS` -> `{ stroke: 'solid', endMarker: 'cross' }`
     - `DOTTED_CROSS` -> `{ stroke: 'dashed', endMarker: 'cross' }`
     - `SOLID_POINT` -> `{ stroke: 'solid', endMarker: 'circle' }`
     - `DOTTED_POINT` -> `{ stroke: 'dashed', endMarker: 'circle' }`
   - Emit `{ kind: 'message', slot, ..., sequenceNumber: ir.showSequenceNumbers ? sequenceNumber : undefined }`.
   - Increment `sequenceNumber++` and `slot++`.

2. **Notes (`LINETYPE.NOTE`)**:
   - Resolve `actorIds = unique([msg.from, msg.to].filter(Boolean))`.
   - Emit `{ kind: 'note', slot, placement, actorIds, text: msg.text }`, increment `slot++`.

3. **Dividers (`LINETYPE.DIVIDER`)**:
   - Emit `{ kind: 'divider', slot, text: msg.text }`, increment `slot++`.

4. **Activations (`ACTIVE_START`, `ACTIVE_END`)**:
   - Actor id is `msg.from` (per `SequenceDB.addSignal` convention).
   - On `ACTIVE_START`:
     - Anchor slot is `anchorSlot = Math.max(0, slot - 1)` when immediately preceded by a signal involving `actorId`, or `slot` when `activate` appears before the first event.
     - Push `{ startSlot: anchorSlot, level: actorStack.length }` onto `openActivationsByActor.get(actorId)`.
   - On `ACTIVE_END`:
     - Pop top frame from `actorStack` (if empty, ignore safely).
     - Anchor end slot is `endSlot = Math.max(frame.startSlot, slot - 1)`.
     - Record `{ actorId, level: frame.level, startSlot: frame.startSlot, endSlot }`.

5. **Control Blocks (`LOOP_START`, `OPT_START`, `ALT_START`, `PAR_START`, `RECT_START` / `ALT_ELSE`, `PAR_AND` / `*_END`)**:
   - On `*_START`:
     - Push `{ kind, label: stripBrackets(msg.text), depth: openBlockStack.length, startSlot: slot, currentSectionStartSlot: slot, sections: [] }`.
   - On `ALT_ELSE` / `PAR_AND`:
     - Top `frame = openBlockStack[last]`.
     - **Empty-section guard**: if `slot === frame.currentSectionStartSlot`, emit `{ kind: 'empty-slot', slot }` and `slot++` so the previous section has at least 1 visible row!
     - Push `{ label: stripBrackets(msg.text), startSlot: slot }` to `frame.sections` and set `frame.currentSectionStartSlot = slot`.
   - On `*_END`:
     - Pop `frame = openBlockStack.pop()`.
     - **Empty-block / trailing-section guard**: if `slot === frame.currentSectionStartSlot`, emit `{ kind: 'empty-slot', slot }` and `slot++` (fixes the current bug where empty `loop/opt` blocks were silently dropped).
     - Record completed block over `[frame.startSlot .. slot - 1]`.

6. **End-of-Stream Cleanup**:
   - Auto-close any still-open activations at `endSlot = Math.max(0, slot - 1)`.
   - Auto-close any unclosed blocks safely.
   - Compute `involvedActorOrders` and `nestingPadLevel` for each `SequenceBlockModel`:
     - Leaf block (contains no child blocks): `nestingPadLevel = 0`, `involvedActorOrders` = `[minOrder, maxOrder]` of actors touched by messages/notes in `[startSlot..endSlot]` (fallback `[0, participants.length - 1]` if only dividers/empty-slots).
     - Parent block: `nestingPadLevel = 1 + max(child.nestingPadLevel)`, `involvedActorOrders` = union of own events and child blocks.

---

## 3. Part 2: Pure Character-Grid Solver (`SequenceTextArtist`)

### 3.1 Horizontal Column Constraint System

Let $N$ be the number of ordered participants $P_0 \dots P_{N-1}$, with lifeline center columns $C_0 < C_1 < \dots < C_{N-1}$.

1. **Actor Header Width**:
   - Display label: `headerLabel(P_i) = P_i.label` (single or multiline).
   - `actorWidth[i] = max(10, maxLineWidth(P_i.label) + 4)`.
   - Half-widths: `halfLeft[i] = Math.floor(actorWidth[i] / 2)`, `halfRight[i] = actorWidth[i] - 1 - halfLeft[i]`.

2. **Pairwise Minimum Span Constraints ($C_j - C_i \ge D_{i,j}$ for $i < j$)**:
   - **Adjacent Actor Headers & `participantBox` Gaps ($j = i + 1$)**:
     - Base header gap: `halfRight[i] + halfLeft[i + 1] + 4`.
     - If $P_i$ and $P_{i+1}$ belong to different `participantBox` status (one boxed, or two distinct boxes), add `+ 4` cells for box borders.
   - **Self-Messages on $P_i$ ($j = i + 1$)**:
     - Every self-message on $P_i$ extends right of $C_i$ by `selfExtent = max(6, stringCellWidth(formattedMsgLabel) + 4)`.
     - If $i + 1 < N$, enforce $C_{i+1} - C_i \ge \text{selfExtent} + \text{halfLeft}[i+1] + 2$.
   - **Cross-Actor Messages ($i = \min(u, v), j = \max(u, v)$)**:
     - Formatted label: `seqNum ? "${seqNum}. ${text}" : text`.
     - Enforce $C_j - C_i \ge \maxLineWidth(\text{label}) + 4$.
   - **Notes (`left`, `right`, `over`)**:
     - `noteBoxWidth = max(8, maxLineWidth(note.text) + 4)`.
     - `right` of $P_i$ (when $i + 1 < N$): enforce $C_{i+1} - C_i \ge \text{noteBoxWidth} + 4$.
     - `left` of $P_j$ (when $j > 0$): enforce $C_j - C_{j-1} \ge \text{noteBoxWidth} + 4$.
     - Spanning `over` $P_i \dots P_j$ ($i < j$): enforce $C_j - C_i \ge \max(0, \text{noteBoxWidth} - \text{halfLeft}[i] - \text{halfRight}[j])$.
   - **Control Block Header Labels ($i = \text{minOrder}, j = \text{maxOrder}$)**:
     - Header text: `"${block.kind} ${block.label}".trim()`, section labels: `"[${section.label}]"`.
     - Enforce block outer width $(C_j + \text{rightPad}) - (C_i - \text{leftPad}) + 1 \ge \maxLabelWidth + 6$.

3. **Forward-Pass Longest-Path Solution ($O(N^2 + M)$)**:
   - Compute `leftMargin` required to keep $x \ge 0$ for:
     - `C_0 - halfLeft[0]`
     - `Note left of P_0` (`C_0 - 2 - noteBoxWidth`)
     - Nested `block` left borders anchored at $P_0$: `blockLeft(b) = minContentLeft(b) - 2 * (b.nestingPadLevel + 1)`
     - `participantBox` wrapping $P_0$: `C_0 - halfLeft[0] - 2`.
   - Set $C_0 = \text{leftMargin}$, then for $j = 1 \dots N - 1$:
     $$C_j = \max_{0 \le i < j} (C_i + D_{i, j})$$
   - Compute `canvasWidth` from the rightmost occupied element (`C_{N-1} + halfRight[N-1]`, self-messages on $P_{N-1}$, `Note right of P_{N-1}`, outer `block` right borders, and `divider` labels).
   - **`maxWidth` compact retry**: If `opts.maxWidth` is set and `canvasWidth > opts.maxWidth`, re-solve once with tightened horizontal padding (`actorPad = 2` instead of `4`, `baseHeaderGap = +2` instead of `+4`, `nestingStep = 1` instead of `2` where labels fit). Never crop columns; if `canvasWidth` still exceeds `opts.maxWidth`, emit `logger.warn(...)` and return the intact plan.

---

### 3.2 Vertical Row Cursor Allocation

Walk slots $s = 0 \dots \text{totalSlots} - 1$ sequentially with an integer row cursor `cursorY`:

1. **Top Header Region**:
   - Optional `title` row (`y = 0`, blank `y = 1`).
   - If `participantBoxes.length > 0`, reserve `2` top rows (`box` border + box label row) above actor header boxes, and `1` bottom border row below actor headers (or wrap full height).
   - Actor header `box`es (`height = max(3, maxActorLabelLines + 2)`).
   - `lifelineStartY = actorHeaderBottom + 1`; `cursorY = lifelineStartY + 1`.
2. **Per-Slot Pre-Hooks (Block Starts & Section Dividers)**:
   - For blocks with `startSlot === s` (sorted outer `depth` -> inner `depth`):
     - Record `blockTopY[b.id] = cursorY`, place header text on `cursorY` (inset `+2` from `blockLeft`), advance `cursorY += 2`.
   - For block sections (`else` / `and`) with `section.startSlot === s`:
     - Record `sectionDividerY = cursorY`, advance `cursorY += 1` (for `[sectionLabel]` row if non-empty) + `1`.
3. **Slot Event Body**:
   - **Normal message**: `L` label lines at `cursorY .. cursorY + L - 1`, horizontal `line` op at `shaftY = cursorY + L`, advance `cursorY = shaftY + 2`.
   - **Self-message**: `L` label lines at `cursorY .. cursorY + L - 1`, 3-segment loop `[shaftY -> shaftY + 2]`, advance `cursorY = shaftY + 3`.
   - **Note**: `box` (`opaque: true`, `cornerStyle: 'round'`, `height = lines.length + 2`) at `cursorY`, advance `cursorY += height + 1`.
   - **Divider**: full-width split horizontal `line` ops + centered `[ text ]` at `cursorY`, advance `cursorY += 2`.
   - **Empty-slot**: advance `cursorY += 1`.
4. **Per-Slot Post-Hooks (Block Ends)**:
   - For blocks with `endSlot === s` (sorted inner `depth` -> outer `depth`):
     - Record `blockBottomY[b.id] = cursorY`, advance `cursorY += 1`.
5. **Bottom Footer Region**:
   - `lifelineEndY = cursorY`.
   - If `mirrorActors === true`: draw mirrored actor `box`es at `y = lifelineEndY + 1`.

---

### 3.3 Layered `TextDiagramPlan` v2 Emission

- **`layer: 'bg'`**:
  - `participantBox` outer frames (`opaque: false`).
  - Control `blocks`: `box` (`opaque: false`, `dividers: []`) + dashed horizontal `line` ops for `alt/par` sections (`stroke: 'dashed'`) + block/section header `text` ops.
- **`layer: 'edge'`**:
  - Actor lifelines: vertical `line` ops from `lifelineStartY` to `lifelineEndY`.
  - Message lines (`stroke`, `endMarker`) and self-message 3-segment loops.
  - Divider horizontal lines.
- **`layer: 'node'`**:
  - Activations: `fill` op (`x = C_actor + activation.level`, `width = 1`, `char: '║'` in `unicode` / `'#'` in `ascii` — selected via `charset` option passed into `TextArtistOptions` or rendered as a 1-wide vertical bar).
  - Actor header (and optional mirrored footer) `box`es (`opaque: true`) + centered labels.
  - `Note` `box`es (`opaque: true`, `cornerStyle: 'round'`) + note lines.
  - Message labels and divider text.
- **`layer: 'overlay'`**:
  - Optional diagram `title`.
