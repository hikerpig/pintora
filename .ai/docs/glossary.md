# Glossary

Pintora's canonical domain language across parsing, semantic modeling, graphic compilation, and character-grid text compilation.

## Parsing & Domain Model

**Parser**:
The grammar-based component that parses raw DSL text into a `DiagramIR`.

**DiagramIR**:
The diagram-specific syntax structure produced by a `Parser` before any measurement or coordinate calculation.
_Avoid_: bare `IR`, `AST`

**Topology**:
Normalized, unit-agnostic node and relationship metadata extracted from a `DiagramIR` (such as resolved endpoint directions, implicit nodes, and parent-child memberships) shared by both `GraphicArtist` and `TextArtist` in graph-family diagrams.

**SemanticModel**:
A unit-agnostic representation of normalized diagram entities, timeline slots, spans, and groupings derived from a `DiagramIR` and resolved configuration.
_Avoid_: `LayoutSnapshot`, `AsciiIR`

**GraphScene**:
The cross-diagram text-degradation scene model for node-edge diagrams, describing boxes, compartment tables, nested groups, attached notes, and semantic edges consumed by `TextGraphBackend` (not consumed by `GraphicArtist`).

## Graphic Target (Vector)

**GraphicArtist**:
The diagram compiler (`artist`) that measures text in pixels, solves continuous geometry, and produces a `GraphicsIR`.
_Avoid_: `SvgArtist`

**GraphicsIR**:
A continuous 2D vector figure consisting of a root `Mark` tree and pixel dimensions, consumed by vector/raster renderers (`svg`, `canvas`).
_Avoid_: bare `IR`

**Mark**:
A single vector drawing primitive (such as group, rect, text, path, or symbol) inside a `GraphicsIR`.

## Text Target (Character Grid)

**TextArtist**:
The diagram compiler (`textArtist`) that measures text in character cells, solves discrete grid geometry, and produces a `TextDiagramPlan`.
_Avoid_: `AsciiArtist`, `AsciiPlanner`

**TextGraphBackend**:
The shared character-grid layout and orthogonal routing engine that compiles a `GraphScene` into a `TextDiagramPlan`.

**TextDiagramPlan**:
A positioned, axis-aligned drawing plan on an integer character grid, composed of layered box, line, fill, and text operations.
_Avoid_: `AsciiDiagramPlan`, `DrawOp[]`

**TextPlanRenderer**:
The pure, DOM-free rasterizer that turns a `TextDiagramPlan` into a multiline string under a selected `TextCharset` (`unicode` or `ascii`).

**AsciiRenderer**:
The browser/DOM renderer registered under key `'ascii'` that mounts rendered text output into a `<pre>` container.

## Configuration & Packaging

**ConfigKey**:
A diagram's namespace inside the global Pintora configuration.

**themeConfig**:
Visual theme tokens (colors, borders, font metrics) consumed by the graphic target.

**Standalone**:
The aggregate distribution package usable directly in browsers or JavaScript runtimes with built-in diagrams pre-registered.
