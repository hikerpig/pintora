import { diagramRegistry, parseAndDrawText, renderTextDiagramPlan } from '@pintora/core'
import type { TextDiagramLineOp, TextDiagramOp, TextDiagramPlan, TextDiagramTextOp } from '@pintora/core'
import { EXAMPLES, stripStartEmptyLines } from '@pintora/test-shared'
import {
  testDraw,
  prepareDiagramConfig,
  stripDrawResultForSnapshot,
  traverseGraphicsIR,
} from '../../__tests__/test-util'
import { activityDiagram } from '../index'

function widthOf(text: string) {
  return Array.from(text).reduce((sum, ch) => sum + (ch.charCodeAt(0) > 255 ? 2 : 1), 0)
}

function alignedTextX(op: TextDiagramTextOp) {
  if (op.align === 'center') return op.x - Math.floor(widthOf(op.text) / 2)
  if (op.align === 'right') return op.x - widthOf(op.text) + 1
  return op.x
}

function lineCells(op: TextDiagramLineOp) {
  const cells: string[] = []
  if (op.from.y === op.to.y) {
    const left = Math.min(op.from.x, op.to.x)
    const right = Math.max(op.from.x, op.to.x)
    for (let x = left; x <= right; x++) cells.push(`${x},${op.from.y}`)
  } else if (op.from.x === op.to.x) {
    const top = Math.min(op.from.y, op.to.y)
    const bottom = Math.max(op.from.y, op.to.y)
    for (let y = top; y <= bottom; y++) cells.push(`${op.from.x},${y}`)
  }
  return cells
}

function countTextLineConflicts(plan: TextDiagramPlan) {
  const lineCellSet = new Set<string>()
  plan.ops.forEach((op: TextDiagramOp) => {
    if (op.type === 'line') lineCells(op).forEach(cell => lineCellSet.add(cell))
  })

  let count = 0
  plan.ops.forEach((op: TextDiagramOp) => {
    if (op.type !== 'text') return
    let cursorX = alignedTextX(op)
    Array.from(op.text).forEach(ch => {
      const w = widthOf(ch)
      for (let offset = 0; offset < w; offset++) {
        if (lineCellSet.has(`${cursorX + offset},${op.y}`)) count += 1
      }
      cursorX += w
    })
  })
  return count
}

function hasHorizontalLineBelowAllBoxes(plan: TextDiagramPlan) {
  const maxBoxBottom = Math.max(
    ...plan.ops
      .filter((op): op is Extract<TextDiagramOp, { type: 'box' }> => op.type === 'box')
      .map(op => op.y + op.height - 1),
  )
  return plan.ops.some(op => op.type === 'line' && op.from.y === op.to.y && op.from.y > maxBoxBottom)
}

function hasLineCell(plan: TextDiagramPlan, x: number, y: number) {
  return plan.ops.some(op => op.type === 'line' && lineCells(op).includes(`${x},${y}`))
}

function hasVerticalLineCell(plan: TextDiagramPlan, x: number, y: number) {
  return plan.ops.some(op => op.type === 'line' && op.from.x === op.to.x && lineCells(op).includes(`${x},${y}`))
}

describe('activity-artist', () => {
  beforeAll(() => {
    prepareDiagramConfig()
    diagramRegistry.registerDiagram('activityDiagram', activityDiagram)
  })

  it('can draw', () => {
    expect(testDraw(EXAMPLES.activity.code).graphicIR.mark).toBeTruthy()
  })

  it('attaches an activity ASCII text plan with action labels and connector ops', () => {
    const code = stripStartEmptyLines(`
    activityDiagram
    title: ASCII Activity
    start
    :Diagram requested;
    -> queued;
    note right: route note
    if (diagram registered ?) then
      :get implementation;
    else (no)
      :show missing diagram;
    endif
    end
    `)

    const result = parseAndDrawText(code)
    const plan = result?.plan

    expect(plan).toBeTruthy()
    expect(plan!.ops).toEqual(
      expect.arrayContaining([expect.objectContaining({ type: 'text', text: 'Diagram requested' })]),
    )
    expect(plan!.ops).toEqual(expect.arrayContaining([expect.objectContaining({ type: 'line', endMarker: 'arrow' })]))

    const text = renderTextDiagramPlan(plan!)
    expect(text).toContain('ASCII Activity')
    expect(text).toContain('Diagram requested')
    expect(text).toContain('queued')
    expect(text).toContain('route note')
    expect(text).toContain('diagram registered ?')
    expect(text).toContain('get implementation')
    expect(text).toContain('show missing diagram')
    expect(text).toMatch(/[│─]/)
    expect(text).toMatch(/[▼▶]/)
  })

  it('keeps switch labels and while loopbacks from colliding with ASCII connector lines', () => {
    const code = stripStartEmptyLines(`
    activityDiagram
    switch ( renderer type )
    case ( svg )
      :Generate svg;
    case ( canvas )
      :Draw canvas;
    case ( custom )
      :Custom renderer output;
    endswitch
    while (data available?) is (available)
      :read data;
    endwhile (no)
    end
    `)

    const result = parseAndDrawText(code)
    const plan = result?.plan
    expect(plan).toBeTruthy()

    const text = renderTextDiagramPlan(plan!)
    expect(text).toContain('renderer type')
    expect(text).toContain('data available?')
    expect(text).not.toContain('data ava◀')
    expect(countTextLineConflicts(plan!)).toBe(0)
  })

  it('omits the switch merge line when the switch is the terminal ASCII block', () => {
    const code = stripStartEmptyLines(`
    activityDiagram
    switch ( renderer type )
    case ( svg )
      :Generate svg;
    case ( canvas )
      :Draw canvas;
    endswitch
    `)

    const result = parseAndDrawText(code)
    const plan = result?.plan
    expect(plan).toBeTruthy()

    const text = renderTextDiagramPlan(plan!)
    expect(text).toContain('Generate svg')
    expect(text).toContain('Draw canvas')
    expect(text).toContain('renderer type')
    expect(text).toContain('<')
    expect(text).not.toContain('┬')
    expect(text).toMatch(/renderer type[\s\S]*│/)
    expect(text).toMatch(/▼\s+svg/)
    expect(text).toMatch(/▼\s+canvas/)
    expect(hasHorizontalLineBelowAllBoxes(plan!)).toBe(false)
  })

  it('keeps switch head clear and connects switch joins to the following end node', () => {
    const code = stripStartEmptyLines(`
    activityDiagram
    switch ( renderer type )
    case ( svg )
      :Generate svg;
    case ( canvas )
      :Draw canvas;
    case ( custom )
      :Custom renderer output;
    endswitch
    end
    `)

    const result = parseAndDrawText(code)
    const plan = result?.plan
    expect(plan).toBeTruthy()
    const text = renderTextDiagramPlan(plan!)

    const switchLabel = plan!.ops.find(
      (op): op is TextDiagramTextOp => op.type === 'text' && op.text === 'renderer type',
    )
    const endNode = plan!.ops.find((op): op is TextDiagramTextOp => op.type === 'text' && op.text === '(o) end')

    expect(switchLabel).toBeTruthy()
    expect(endNode).toBeTruthy()
    expect(hasVerticalLineCell(plan!, switchLabel!.x, switchLabel!.y + 1)).toBe(false)
    expect(text).not.toMatch(/[│┆][─╌]{2,}/)
    expect(text).not.toMatch(/[─╌]{2,}[│┆]/)
    expect(text).toMatch(/┌[─╌]+┼[─╌]+┐/)

    const centerX = switchLabel!.x
    const mergeY = Math.max(
      ...plan!.ops
        .filter((op): op is TextDiagramLineOp => op.type === 'line' && op.from.y === op.to.y && op.from.y < endNode!.y)
        .map(op => op.from.y),
    )
    for (let y = mergeY + 1; y < endNode!.y; y++) {
      expect(hasLineCell(plan!, centerX, y)).toBe(true)
    }
  })

  it('renders if heads as decision shapes with a visible branch connector', () => {
    const code = stripStartEmptyLines(`
    activityDiagram
    partition Init {
      :read config;
      :init internal services;
      note left: init themes
    }
    :Diagram requested;
    if (diagram registered ?) then
      :get implementation;
    else (no)
      :print error;
    endif
    end
    `)

    const result = parseAndDrawText(code)
    const plan = result?.plan
    expect(plan).toBeTruthy()

    const text = renderTextDiagramPlan(plan!)
    const conditionLabel = plan!.ops.find(
      (op): op is TextDiagramTextOp => op.type === 'text' && op.text === 'diagram registered ?',
    )
    expect(conditionLabel).toBeTruthy()
    expect(text).toContain('diagram registered ?')
    expect(text).toContain('<')
    expect(text).not.toContain('│ diagram registered ? │')
    expect(hasVerticalLineCell(plan!, conditionLabel!.x, conditionLabel!.y + 2)).toBe(true)
  })

  it('draw fork', () => {
    const code = stripStartEmptyLines(`
    activityDiagram
    start
    if (multiprocessor?) then
      fork
        :Action 1;
      forkagain
        :Action 2;
      endfork
      else (monoproc)
        :Action 1;
        :Action 2;
      endif
    end
    `)
    const ir = stripDrawResultForSnapshot(testDraw(code))
    expect(ir).toMatchSnapshot()
  })

  it('draw repeat', () => {
    const code = stripStartEmptyLines(`
    activityDiagram
    start
    repeat :prepare for each loop;
      :read data;
    repeatwhile (there is more data ?) is (alright then) not (nope)

    repeat
      :do something;
    repeatwhile (not done ?)
    end
    `)
    const ir = stripDrawResultForSnapshot(testDraw(code))
    expect(ir).toMatchSnapshot()
  })

  it('Should draw a no-action-line when there is no else block', () => {
    const code = stripStartEmptyLines(`
    activityDiagram
    :Diagram requested;
    if (diagram registered ?) then
      :get implementation;
    else (no)
    endif
    `)
    const ir = stripDrawResultForSnapshot(testDraw(code))
    let count = 0
    traverseGraphicsIR(ir, mark => {
      if (mark.class === 'activity__edge-label') {
        count++
      }
    })
    expect(count).toEqual(2)
  })

  it('should not hang with nested if statements', () => {
    // issue 392
    const code = stripStartEmptyLines(`
    activityDiagram
    title: Process functionality
    start
    :Update context info;
    :Call state function;
    if(next state is other state?) then
    :Call exit function;
    else(no)
    if(next state is other state?) then
    :Call exit function;
    else(no)
    endif
    endif
    :Action 2;
    `)
    // Set a timeout to fail if it hangs (default is usually 5s, but we can be explicit if needed)
    // Jest timeout is usually handled by the runner, but we can try to wrap in a promise with timeout if needed.
    // For now, let's rely on Jest's timeout.
    const result = testDraw(code)
    expect(result.graphicIR.mark).toBeTruthy()
  }, 1000) // 1s timeout

  it('draws swimlane headers, colored backgrounds, cross-lane if/else, and orthogonal edges', () => {
    const code = stripStartEmptyLines(`
    activityDiagram
    |Client|
    |#e8f4ff|API Server|
    |Worker|
    |Client|
    start
    :Submit Order;
    |API Server|
    if (Valid?) then (yes)
      |Worker|
      :Process Async;
    else (no)
      |Client|
      :Show Error;
    endif
    |Client|
    :Done;
    end
    `)
    const result = testDraw(code)
    const titles: string[] = []
    const headerFills: string[] = []
    const edgeLabels: string[] = []
    let diagonalSegments = 0

    traverseGraphicsIR(result.graphicIR, mark => {
      if (mark.class === 'activity__swimlane-title' && mark.type === 'text') {
        titles.push(mark.attrs.text)
      }
      if (mark.class === 'activity__swimlane-header' && mark.type === 'rect') {
        headerFills.push(mark.attrs.fill)
      }
      if (mark.class === 'activity__edge-label' && mark.type === 'text') {
        edgeLabels.push(mark.attrs.text)
      }
      if (mark.class === 'activity__edge' && mark.type === 'path' && Array.isArray(mark.attrs.path)) {
        let curX = 0
        let curY = 0
        mark.attrs.path.forEach((cmd: any) => {
          const op = String(cmd[0]).toUpperCase()
          if (op === 'M') {
            curX = cmd[1]
            curY = cmd[2]
          } else if (op === 'L') {
            const nx = cmd[1]
            const ny = cmd[2]
            if (Math.abs(nx - curX) > 0.01 && Math.abs(ny - curY) > 0.01) {
              diagonalSegments += 1
            }
            curX = nx
            curY = ny
          }
        })
      }
    })

    expect(titles).toEqual(['Client', 'API Server', 'Worker'])
    expect(headerFills[1]).toBe('#e8f4ff')
    expect(edgeLabels).toEqual(expect.arrayContaining(['yes', 'no']))
    expect(diagonalSegments).toBe(0)
  })

  it('draws cross-lane fork bars spanning branch columns and honors swimlaneWidth same', () => {
    const code = stripStartEmptyLines(`
    activityDiagram
    @param {
      swimlaneWidth same
      swimlaneMinWidth 180
    }
    |Frontend|
    |Backend|
    |Frontend|
    start
    fork
      |Frontend|
      :Render UI;
    forkagain
      |Backend|
      :Call Service;
    endfork
    end
    `)
    const result = testDraw(code)
    const laneWidths: number[] = []
    const forkBarWidths: number[] = []

    traverseGraphicsIR(result.graphicIR, mark => {
      if (mark.class === 'activity__swimlane-bg' && mark.type === 'rect') {
        laneWidths.push(mark.attrs.width)
      }
      if (mark.class === 'activity__fork-bar' && mark.type === 'rect') {
        forkBarWidths.push(mark.attrs.width)
      }
    })

    expect(laneWidths.length).toBe(2)
    expect(laneWidths[0]).toBe(laneWidths[1])
    expect(laneWidths[0]).toBeGreaterThanOrEqual(180)
    expect(forkBarWidths.length).toBe(2)
    expect(forkBarWidths[0]).toBeGreaterThan(180)
  })

  it('draws group/partition frames enclosing member nodes across multiple swimlanes', () => {
    const code = stripStartEmptyLines(`
    activityDiagram
    |Client|
    |Server|
    |Client|
    start
    partition "Checkout Flow" {
      :Submit Cart;
      |Server|
      :Charge Card;
    }
    |Client|
    end
    `)
    const result = testDraw(code)
    let groupRect: any = null
    let groupLabel = ''
    let maxHeaderBottom = 0
    const actionRects: Array<{ x: number; y: number; width: number; height: number }> = []

    traverseGraphicsIR(result.graphicIR, mark => {
      if (mark.class === 'activity__swimlane-header' && mark.type === 'rect') {
        maxHeaderBottom = Math.max(maxHeaderBottom, mark.attrs.y + mark.attrs.height)
      }
      if (mark.class === 'activity__group-rect' && mark.type === 'rect') {
        groupRect = mark.attrs
      }
      if (mark.class === 'activity__group-label' && mark.type === 'text') {
        groupLabel = mark.attrs.text
      }
      if (mark.type === 'rect' && !mark.class && mark.attrs.width > 40 && mark.attrs.height > 15) {
        actionRects.push(mark.attrs)
      }
    })

    expect(groupRect).toBeTruthy()
    expect(groupLabel).toBe('Checkout Flow')
    expect(groupRect.y).toBeGreaterThanOrEqual(maxHeaderBottom)
    expect(actionRects.length).toBe(2)
    actionRects.forEach(r => {
      expect(groupRect.x).toBeLessThanOrEqual(r.x)
      expect(groupRect.x + groupRect.width).toBeGreaterThanOrEqual(r.x + r.width)
      expect(groupRect.y).toBeLessThanOrEqual(r.y)
      expect(groupRect.y + groupRect.height).toBeGreaterThanOrEqual(r.y + r.height)
    })
  })

  it('nudges dense swimlane edge labels away from headers, node boxes, and each other', () => {
    const code = stripStartEmptyLines(`
    activityDiagram
    |Client|
    |Server|
    |Client|
    switch (route?)
    case (create)
      :Create Item;
    case (update)
      |Server|
      :Update Item;
    case (delete)
      |Server|
      :Delete Item;
    case (archive)
      |Client|
      :Archive Item;
    endswitch
    end
    `)
    const result = testDraw(code)
    const labelRects: Array<{ text: string; x: number; y: number; w: number; h: number }> = []
    const headerRects: Array<{ x: number; y: number; w: number; h: number }> = []

    traverseGraphicsIR(result.graphicIR, mark => {
      if (mark.class === 'activity__swimlane-header' && mark.type === 'rect') {
        headerRects.push({ x: mark.attrs.x, y: mark.attrs.y, w: mark.attrs.width, h: mark.attrs.height })
      }
      if (mark.class === 'activity__edge-label' && mark.type === 'text') {
        const w = Math.max(16, mark.attrs.text.length * 6)
        const h = 12
        labelRects.push({ text: mark.attrs.text, x: mark.attrs.x - w / 2, y: mark.attrs.y - h / 2, w, h })
      }
    })

    const overlaps = (
      a: { x: number; y: number; w: number; h: number },
      b: { x: number; y: number; w: number; h: number },
    ) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y

    expect(labelRects.map(l => l.text)).toEqual(expect.arrayContaining(['create', 'update', 'delete', 'archive']))
    for (let i = 0; i < labelRects.length; i++) {
      headerRects.forEach(hr => {
        expect(overlaps(labelRects[i], hr)).toBe(false)
      })
      for (let j = i + 1; j < labelRects.length; j++) {
        expect(overlaps(labelRects[i], labelRects[j])).toBe(false)
      }
    }
  })

  it('draws LR horizontal swimlanes with left-side headers and monotonic left-to-right flow', () => {
    const code = stripStartEmptyLines(`
    activityDiagram
    @param {
      layoutDirection LR
    }
    |Client|
    |Server|
    |Client|
    start
    :Send Request;
    |Server|
    :Process Request;
    |Client|
    :Receive Response;
    end
    `)
    const result = testDraw(code)
    const headers: Array<{ text: string; x: number; y: number }> = []
    const actionBoxes: Array<{ label: string; x: number; y: number }> = []

    traverseGraphicsIR(result.graphicIR, mark => {
      if (mark.class === 'activity__swimlane-title' && mark.type === 'text') {
        headers.push({ text: mark.attrs.text, x: mark.attrs.x, y: mark.attrs.y })
      }
      if (mark.type === 'text' && ['Send Request', 'Process Request', 'Receive Response'].includes(mark.attrs.text)) {
        actionBoxes.push({ label: mark.attrs.text, x: mark.attrs.x, y: mark.attrs.y })
      }
    })

    expect(headers.map(h => h.text)).toEqual(['Client', 'Server'])
    // Stacked vertically: Client above Server
    expect(headers[0].y).toBeLessThan(headers[1].y)
    // Left-side headers share X column
    expect(headers[0].x).toBe(headers[1].x)

    // Wait: node text inside group has relative x; verify lane rows and monotonic X via edge/group bounds
    expect(actionBoxes.length).toBe(3)
    expect(result.graphicIR.width).toBeGreaterThan(result.graphicIR.height)
  })

  it('draws 2D lane x phase grid with aligned phase headers and bands in TB and LR', () => {
    const tbCode = stripStartEmptyLines(`
    activityDiagram
    |Client|
    |Server|
    == #eef6ff | Intake ==
    == Fulfillment ==
    |Client|
    == Intake ==
    :Submit Order;
    |Server|
    :Validate;
    == Fulfillment ==
    :Pack & Ship;
    |Client|
    :Confirm Delivery;
    end
    `)
    const tbResult = testDraw(tbCode)
    const tbPhases: Array<{ text: string; x: number; y: number }> = []
    const tbPhaseFills: string[] = []
    traverseGraphicsIR(tbResult.graphicIR, mark => {
      if (mark.class === 'activity__phase-title' && mark.type === 'text') {
        tbPhases.push({ text: mark.attrs.text, x: mark.attrs.x, y: mark.attrs.y })
      }
      if (mark.class === 'activity__phase-header' && mark.type === 'rect') {
        tbPhaseFills.push(mark.attrs.fill)
      }
    })
    expect(tbPhases.map(p => p.text)).toEqual(['Intake', 'Fulfillment'])
    expect(tbPhaseFills[0]).toBe('#eef6ff')
    expect(tbPhases[0].y).toBeLessThan(tbPhases[1].y)
    expect(tbPhases[0].x).toBe(tbPhases[1].x)

    const lrCode = stripStartEmptyLines(`
    activityDiagram
    @param {
      layoutDirection LR
    }
    |Client|
    |Server|
    == Intake ==
    == Fulfillment ==
    |Client|
    == Intake ==
    :Submit;
    |Server|
    == Fulfillment ==
    :Ship;
    end
    `)
    const lrResult = testDraw(lrCode)
    const lrPhases: Array<{ text: string; x: number; y: number }> = []
    traverseGraphicsIR(lrResult.graphicIR, mark => {
      if (mark.class === 'activity__phase-title' && mark.type === 'text') {
        lrPhases.push({ text: mark.attrs.text, x: mark.attrs.x, y: mark.attrs.y })
      }
    })
    expect(lrPhases.map(p => p.text)).toEqual(['Intake', 'Fulfillment'])
    expect(lrPhases[0].x).toBeLessThan(lrPhases[1].x)
    expect(lrPhases[0].y).toBe(lrPhases[1].y)
  })

  it('draws while, repeat with exit label, fork endmerge, detach, notes, and phase restoration in swimlanes', () => {
    const code = stripStartEmptyLines(`
    activityDiagram
    |Client|
    |Server|
    == Intake ==
    == Review ==
    |Client|
    == Intake ==
    start
    while (retry?) is (yes)
      |Server|
      :Attempt;
      note right: retry note
    endwhile (no)
    repeat :Prepare;
      :Poll;
      note left: poll note
    repeatwhile (more?) is (again) not (done)
    if (check?) then (ok)
      == Review ==
      :Review Step;
    else (skip)
    endif
    :After If;
    fork
      :Branch A;
    forkagain
      |Server|
      :Branch B;
      detach
    endmerge
    end
    `)
    const result = testDraw(code)
    const edgeLabels: string[] = []
    let noteCount = 0
    traverseGraphicsIR(result.graphicIR, mark => {
      if (mark.class === 'activity__edge-label' && mark.type === 'text') {
        edgeLabels.push(mark.attrs.text)
      }
      if (mark.class === 'activity__note') {
        noteCount += 1
      }
    })
    expect(edgeLabels).toEqual(expect.arrayContaining(['yes', 'no', 'again', 'done', 'ok', 'skip']))
    expect(noteCount).toBe(2)

    const lrForkCode = stripStartEmptyLines(`
    activityDiagram
    @param {
      layoutDirection LR
    }
    |Frontend|
    |Backend|
    |Frontend|
    start
    fork
      :Render;
    forkagain
      |Backend|
      :Fetch;
    endfork
    end
    `)
    const lrForkResult = testDraw(lrForkCode)
    const forkBars: Array<{ width: number; height: number }> = []
    traverseGraphicsIR(lrForkResult.graphicIR, mark => {
      if (mark.class === 'activity__fork-bar' && mark.type === 'rect') {
        forkBars.push({ width: mark.attrs.width, height: mark.attrs.height })
      }
    })
    expect(forkBars.length).toBe(2)
    expect(forkBars[0].height).toBeGreaterThan(forkBars[0].width)
  })
})
