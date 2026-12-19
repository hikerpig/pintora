import { diagramRegistry } from '@pintora/core'
import { EXAMPLES } from '@pintora/test-shared'
import {
  testDraw,
  prepareDiagramConfig,
  stripDrawResultForSnapshot,
  traverseGraphicsIR,
} from '../../__tests__/test-util'
import { dotDiagram } from '../index'
import '../../util/symbols'

describe('dot-artist', () => {
  beforeAll(() => {
    prepareDiagramConfig()
    diagramRegistry.registerDiagram('dotDiagram', dotDiagram)
  })

  it('match example snapshot', () => {
    expect(stripDrawResultForSnapshot(testDraw(EXAMPLES.dot.code))).toMatchSnapshot()
  })

  it('renders different arrow type', () => {
    const code = `
    dotDiagram
    digraph Test {
      bgcolor="lightyellow";
      label="Graph Label";

      a1 -> b1 [arrowhead="box"];
      n1 -> end [arrowhead="odot"];
      a2 -> end [arrowhead="open"];
    }
    `
    expect(stripDrawResultForSnapshot(testDraw(code))).toMatchSnapshot()
  })

  it('renders different node type', () => {
    const code = `
    dotDiagram
    @param fontWeight bold
    digraph {
      ellipse [shape="ellipse"];
      circle [shape="circle"];
      diamond [shape="diamond"];
      plaintext [shape="plaintext"];
    }
    `
    expect(stripDrawResultForSnapshot(testDraw(code))).toMatchSnapshot()
  })

  describe('edgeType: ortho (Manhattan routing)', () => {
    it('routes subgraphs, diamond/ellipse nodes, and multi-rank detours orthogonally while skipping invis edges', () => {
      const code = `
      dotDiagram
      @param edgeType ortho
      digraph OrthoTest {
        subgraph cluster_a {
          label="Cluster A";
          start [shape="ellipse"];
          gate [shape="diamond"];
        }
        worker [shape="box"];
        done [shape="circle"];

        start -> gate [label="check"];
        gate -> worker [label="pass"];
        worker -> done;
        start -> done [label="fast-path"];
        gate -> done [style="invis"];
      }
      `
      const result = testDraw(code)
      const edgePaths = []
      traverseGraphicsIR(result.graphicIR, mark => {
        // Edge paths have array PathCommand[] with M and L/Q, excluding closed Z polygon arrowheads/diamonds
        if (
          mark.type === 'path' &&
          Array.isArray(mark.attrs?.path) &&
          mark.attrs.path.length >= 2 &&
          !mark.attrs.path.some(c => c[0] === 'Z') &&
          !mark.matrix
        ) {
          edgePaths.push(mark.attrs.path)
        }
      })

      // 4 visible edges (the 5th style="invis" edge is omitted)
      expect(edgePaths.length).toBe(4)
      for (const cmds of edgePaths) {
        let cx = 0
        let cy = 0
        for (const cmd of cmds) {
          if (cmd[0] === 'M') {
            cx = cmd[1]
            cy = cmd[2]
          } else if (cmd[0] === 'L') {
            const dx = Math.abs(cmd[1] - cx)
            const dy = Math.abs(cmd[2] - cy)
            expect(dx <= 0.5 || dy <= 0.5).toBe(true)
            cx = cmd[1]
            cy = cmd[2]
          } else if (cmd[0] === 'Q') {
            cx = cmd[3]
            cy = cmd[4]
          }
        }
      }
    })
  })
})
