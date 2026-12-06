# Pintora 工程文档

状态：工程文档唯一索引；各专题的现行合同、验收范围与已知边界见正文。

日期：2026-12-06

## 维护入口与目录契约

- [文档维护纪律](guide/documentation-discipline.md)：事实分层、执行 Spec 与最终 Design 的升格规则、验证口径与评审关口。
- [术语表](../.ai/docs/glossary.md)：Pintora 核心领域术语。
- [Agent 地图](../AGENTS.md) 与 [架构总览](../.ai/docs/architecture/overview.md)：面向编码 Agent 的精简导航与包依赖图。
- [change-delivery skill](../.ai/skills/change-delivery/SKILL.md)：执行 Spec → 分 Phase 实施与 CR → 升格 Design 并归档的标准工作流。
- [add-new-diagram skill](../.ai/skills/add-new-diagram/SKILL.md)：新增图表类型（parser + artist + textArtist + config）的完整步骤。

| 位置 | 装什么 | 不装什么 |
| :--- | :--- | :--- |
| `docs/README.md` | 工程文档唯一索引与目录契约 | 专题规则正文 |
| `docs/design/<topic>.md` | **现行最终设计（Living Design / 工程合同）**、不变量与验证入口；按主题命名，不带日期或编号 | 实施进度、Phase 流水账、已被取代的草案 |
| `docs/changes/<slug>/` 与 `docs/changes/README.md` | 进行中变更的执行 Spec / 候选 Design / Plan 及变更台账 | 日常修 bug 流水、平行拆散的计划 |
| `docs/changes/archive/<slug>/` | 已结束变更的历史执行产物与「交付与收口」结论 | 当前行为的权威正文 |
| `docs/guide/` | 维护纪律、运行、排障与协作流程 | 具体功能设计正文 |
| `docs/archive/` | 已被整体取代的历史设计方案或复盘材料（文首标明取代去向） | 与现行方案并列的权威规则 |
| `.ai/docs/adr/NNNN-<topic>.md` | 需追溯先后关系的重大架构取舍（ADR） | 日常技术选择 |
| `.ai/docs/` | Agent 精简导航、写作速查与 Skill（引用 `docs/design/`，不复制长篇合同） | 重复维护的详细工程合同 |
| `website/docs/` | 面向外部用户的 DSL 语法与使用文档 | 内部实现与工程演进细节 |

按需建目录：仅在首次有实际内容时创建子目录并在本索引登记。

---

## 现行技术设计（Living Design）

- [双目标文本渲染架构与管线](design/text-rendering.md) · [ADR-0001](../.ai/docs/adr/0001-dual-target-text-compilation.md) · [作者速查](../.ai/docs/ascii-text-plan-authoring.md) · [变更收口](changes/archive/dual-target-text-architecture/design.md#交付与收口)：Graphic 与 Text 完全解耦的零 DOM 编译管道、`TextDiagramPlan` v2、`GraphScene -> TextGraphBackend` 6 阶段管线、`SequenceSemanticModel` 纯网格求解器、8/8 图表覆盖、CLI `.txt` 与 `@pintora/harness` 标签齐套校验（已合入 `feat-renderer-ascii-v3`）。

`design/` 按主题命名与维护，不加日期或顺序号；相关专题通过链接互引。

---

## 变更台账与归档

- [变更索引与归档台账](changes/README.md)

---

## 重大架构决策（ADR）

- [ADR 索引](../.ai/docs/adr/README.md)
- [ADR-0001：双目标文本编译架构](../.ai/docs/adr/0001-dual-target-text-compilation.md)

---

## 维护指南

- [文档维护纪律与评审关口](guide/documentation-discipline.md)

---

## 历史归档（已被取代）

以下文档仅作历史演进参考，不再代表现行行为：

- [2026-02-13 早期 ASCII Renderer 调研](archive/2026-02-13-ascii-renderer.md)（已被 [双目标文本渲染架构与管线](design/text-rendering.md) 取代）
- [2026-04-19 Sequence ASCII 渲染设计（像素快照版）](archive/2026-04-19-sequence-ascii-renderer-design.md)（已被 [双目标文本渲染架构与管线](design/text-rendering.md) 取代）
- [2026-05-10 TextDiagramPlan v1 边界设计](archive/2026-05-10-ascii-text-plan-boundary-design.md)（已被 [双目标文本渲染架构与管线](design/text-rendering.md) 取代）
- [2026-05-10 ASCII Harness 指标设计](archive/2026-05-10-ascii-harness-metrics.md)（部分指标已演进至 `@pintora/harness` v2 与 `label-parity`）
- [2026-05-23 Class ASCII 渲染与共享布局设计](archive/2026-05-23-class-diagram-ascii-render-design.md) · [共享布局](archive/2026-05-23-class-diagram-shared-layout-design.md)（已被 `GraphScene -> TextGraphBackend` 取代）
- [2026-05-23 DOT ASCII 渲染设计](archive/2026-05-23-dot-diagram-ascii-renderer-design.md)（已被 [双目标文本渲染架构与管线](design/text-rendering.md) 取代）
- [ASCII Renderer 演进复盘](archive/ascii-renderer-retrospective.md)（双目标架构重构前的历史复盘）
