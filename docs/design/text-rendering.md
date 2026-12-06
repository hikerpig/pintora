# 双目标文本渲染架构与管线

状态：现行工程合同（Living Design）；所有 8 类图表已落地并通过验证。

日期：2026-12-06

相关记录：[ADR-0001](../../.ai/docs/adr/0001-dual-target-text-compilation.md) · [作者速查](../../.ai/docs/ascii-text-plan-authoring.md) · [变更归档与收口](../changes/archive/dual-target-text-architecture/design.md#交付与收口)

---

## 1. 架构总览

Pintora 的 Graphic（SVG / Canvas）与 Text（Unicode / 7-bit ASCII）共享上游 `DiagramIR` 与语义/拓扑模型，但下游完全解耦：

```text
DSL Text
   │  Parser (@pintora/diagrams/<type>/parser)
   ▼
DiagramIR / Shared Topology / SemanticModel
   ├────────────────────────────────────┬──────────────────────────────────┐
   ▼ (Graphic target)                   ▼ (Text target — 100% zero DOM)
GraphicArtist.draw()                 TextArtist.drawText()
 - Canvas/font pixel metrics          - @pintora/core stringCellWidth()
 - Emits GraphicsIR (Mark tree)       - Graph family: GraphScene -> TextGraphBackend
                                      - Sequence: SequenceSemanticModel -> grid solver
                                      - Activity/Mindmap/Gantt: domain block/tree/timeline
                                      - Emits TextDiagramPlan v2
   │                                    │
   ▼                                    ▼
SvgRenderer / CanvasRenderer         renderTextDiagramPlan(plan, { charset }) -> string
                                        ├─► renderToText() / @pintora/cli .txt
                                        └─► AsciiRenderer / mountAsciiText (<pre>)
```

- `GraphicsIR` 不再携带任何 `rendererData`；SVG 渲染路径零文本开销，文本渲染路径零 DOM / Canvas 依赖。
- 8/8 图表（`sequence`, `er`, `component`, `activity`, `mindmap`, `gantt`, `dot`, `class`）全部注册 `textArtist: IDiagramTextArtist`。

---

## 2. `@pintora/core` 文本运行时契约

### 2.1 入口与 6 级配置优先级
- 入口：`parseAndDrawText(text, opts?)`、`renderToText(text, opts?)`（`packages/pintora-core/src/index.ts`）。
- 配置结构：`PintoraConfig.core.textRenderer: { charset: 'unicode' | 'ascii', maxWidth?: number }`，默认 `{ charset: 'unicode' }`。
- 统一 6 级优先级（Node / CLI / WinterCG / Browser 一致）：
  1. 显式调用参数 `opts.charset` / `opts.maxWidth`
  2. 图表内 `@param`（如 `@param textCharset ascii`、`@param textMaxWidth 80`）
  3. 预处理配置块 `%%{init: ...}%%`（`diagramIR.overrideConfig?.core?.textRenderer`）
  4. 单次调用 `opts.config?.core?.textRenderer`
  5. 全局 `configApi.getConfig().core.textRenderer`
  6. 内置默认 `{ charset: 'unicode' }`

### 2.2 单一字素簇宽度源
- `packages/pintora-core/src/util/text-grid-metric.ts` 导出 `splitGraphemes`、`graphemeCellWidth`、`stringCellWidth`。
- 基于 `Intl.Segmenter(undefined, { granularity: 'grapheme' })`（缺失时降级码位遍历）：组合符/控制符/ZWJ 为 `0`，东亚宽字符/全角/国旗/Emoji 呈现序列为 `2`，其余可打印字符为 `1`。

### 2.3 `TextDiagramPlan` v2 与宽字符安全 `TextCanvas`
- 算子集合（`packages/pintora-core/src/types/graphics.ts`）：`box`（支持 `stroke`、`cornerStyle: 'sharp' | 'round' | 'sloped'`、`opaque`、`dividers`、`layer`）、正交 `line`（`startMarker`、`endMarker`、`stroke`、`layer`）、`fill`、`text`。
- 确定性分层排序：`bg (0) -> edge (1) -> node (2) -> overlay (3)`，同层保序。
- 封闭 12 值 `TextEndpointMarker`：`none`、`arrow`、`open-arrow`、`triangle`、`diamond`、`open-diamond`、`cross`、`circle`、`er-one`、`er-zero-one`、`er-many`、`er-zero-many`；后续新图表必须映射到此封闭表，不再往 `@pintora/core` 扩充图表专用标记名。
- `TextCanvas`（`packages/pintora-core/src/util/text-canvas.ts`）以 `{ kind: 'single' | 'wide-head' | 'wide-tail' }` 维护宽字符配对，覆写任意半格时自动清空配对半格，防止行宽漂移。

### 2.4 `maxWidth` 策略
- `TextGraphBackend` 与 `SequenceTextArtist` 超宽时执行一次紧凑间距重试；所有图表在内容仍超宽时均**不裁切列**，仅通过 `logger.warn` 记录诊断信息。不自动翻转 `rankdir`。

---

## 3. 图表家族管线与不变量

### 3.1 Graph 家族：`GraphScene -> TextGraphBackend`（`class`, `er`, `component`, `dot`）
实现位于 `packages/pintora-diagrams/src/util/graph-scene/`，严格按 6 阶段纯函数串联：

1. `measureGraphScene`：计算 `box`、`compartments`（列对齐与分隔行）、`group`、`notes` 尺寸，并按总度数（`inDegree + outDegree`）预撑盒。
2. `solveEnvelopeDagre`：预留 Note 外包络、处理 compound group 代理边与祖先-后代延迟边，运行 Dagre。
3. `unpackEnvelopes`：从包络解包真实宿主 `GridBox` 与 Note 框，由内向外扩展父 group。
4. `routeSceneEdges`：按实际落墙分端口；若墙面外宽不足 `2k + 1` 则对称扩宽该面并由内向外重包父 group，强制端口步长 `>= 2` 且不占角；保留 1/2 格端点正交 stub，避让标记与盒边界放置标签。
5. `compactSceneGaps`：纯空横切片压缩；所有节点/Note、group 头尾、路由顶点 `p.y`、水平段与垂直端点 stub 区间均标为占用，保证压缩不改变盒高、不折叠拐点、不破坏 stub 长度。
6. `emitTextDiagramPlan`：平移至非负坐标，按 `bg -> edge(线先于标签) -> node -> overlay` 分层输出。

### 3.2 `sequence`：`SequenceSemanticModel` + 纯网格求解器
- `packages/pintora-diagrams/src/sequence/semantic-model.ts`：`buildSequenceSemanticModel` 纯状态机解析参与者、participantBox、autonumber、8 种信号线、note/divider、嵌套 `loop/alt/opt/par/rect`（含空块/空段保护）与激活栈。
- `packages/pintora-diagrams/src/sequence/text-artist.ts`：O(N²+M) 水平最长路列约束求解 + 垂直行游标分配 + `maxWidth` 紧凑重试。

### 3.3 `activity` / `mindmap` / `gantt`
- 各自保留专用零 DOM 规划器（`activity` 块树 + `sloped` 决策框、`mindmap` 双向树、`gantt` 时间轴 + 双字符集 `fill` 任务条/里程碑），全部输出纯 `TextDiagramPlan` v2。

### 3.4 渲染器、Standalone、CLI 与 Harness 接入
- `@pintora/renderer`：`AsciiRenderer` 与 `mountAsciiText(container, text)` 挂载 `<pre>`；re-export `@pintora/core` 的 `renderTextDiagramPlan`。
- `@pintora/standalone`：`renderTo({ renderer: 'ascii' })` 直接走 `renderToText` + `mountAsciiText`，绕过 `parseAndDraw`。
- `@pintora/cli`：支持 `text/plain`（`.txt`）与 `--charset unicode|ascii`，进程内零 DOM 直接调用 `pintoraStandalone.renderToText`。
- `@pintora/harness`：`renderHarnessAscii` 零 DOM 运行；`checkSvgTextLabelParity` 校验 8/8 图表的 SVG / Unicode / ASCII 标签齐套与双字符集洁净度。

---

## 4. 验证入口

```bash
pnpm compile                             # 全仓 11 包编译（含 Record 枚举穷举检查）
pnpm test                                # 根 Jest 套件（含 8/8 图表 @jest-environment node 零 DOM 单测）
pnpm --filter @pintora/harness test      # Harness 套件（含 8/8 图表 SVG/Unicode/ASCII 标签齐套）
pnpm ai:lint                             # .ai/ 与 AGENTS.md 断链检查
```

---

## 5. 已知边界与非目标

- **非目标**：不重写成熟 SVG `artist.ts`；不在 `TextPlanRenderer` 支持斜线/曲线栅格化；`maxWidth` 超宽时不自动翻转 `rankdir` 或裁切输出。
- **已知非阻塞边界**（来自 Phase 3–4 CR 记录）：
  1. `sequence/text-artist.ts` 中嵌套 `activate` 目前绘制在生命线列 `C[idx]`（未按 `activation.level` 偏列，以维持单列 `|` 不出现 `||`）。
  2. `@pintora/harness` 的 `label-parity.ts` 采用归一化子串匹配，对极短标签（如 `A` 命中 `API`）不够严格；`hasMalformedCorner` 按 `Array.from` 码位索引而非显示列宽，宽字符行可能导致上下列对齐误差。
  3. `extractExpectedDomainLabels` 暂未将 `class` 的 `namespace` 列入双端齐套校验（SVG 侧当前未绘制 namespace 分组框）。
