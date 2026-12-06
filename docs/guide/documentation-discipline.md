# 文档维护纪律

状态：现行维护规则。

日期：2026-12-06

## 入口与单一权威

[docs/README.md](../README.md) 是工程文档唯一索引。

- **同一主题只有一处现行权威正文**：现行工程合同、架构不变量与验证入口维护在 `docs/design/<topic>.md`；`.ai/docs/` 只保留面向 Agent 的精简导航、速查约束与 Skill，通过链接引用 `docs/design/`，不复制长篇合同。
- **执行产物与现行设计分离**：进行中的变更方案放在 `docs/changes/<slug>/`，不在 `docs/design/` 中写 Phase 进度或临时计划；变更收口后再将定型内容升格（Promote）到 `docs/design/<topic>.md`，并将原执行产物归档到 `docs/changes/archive/<slug>/`。
- **文档头标明状态与日期**：修订日期不代表重新执行过验证；历史取证保留原日期、范围和命令。
- **不静默偏离**：实施中若发现代码需要偏离已确认的 `spec.md` / `design.md`，先同步修订文档再继续实施，或在收口时如实记录偏差与非目标。

---

## Pintora 事实边界与验证陈述

写设计、收口记录或 CR 汇报时，严格区分不同类别的验证证据，未执行写「未执行」：

| 类别 | 必须说明 | 不得混同 |
| :--- | :--- | :--- |
| 构建编译 | `pnpm compile` 覆盖的包数量与结果 | 仅单包 `tsc` 通过 ≠ 全仓构建通过 |
| 零 DOM 文本测试 | `@jest-environment node` 用例数与覆盖的图表类型 | jsdom 环境下跑通 ≠ 真正零 DOM 可运行 |
| SVG 回归快照 | 是否改动快照文件、diff 性质（例如仅清理废弃字段 vs SVG Mark 变化） | 未人工核对 diff 就 `--updateSnapshot` |
| `@pintora/harness` 齐套 | 覆盖的图表集合、`unicode` / `ascii` 双字符集与已知检测边界 | 有限样例通过 ≠ 对任意输入证明无反例 |
| 文档与导航校验 | `pnpm ai:lint` 结果 | 文档改写 ≠ 链接已校验 |

---

## 何时使用 `docs/changes/<slug>/`

- **免走 `changes/`（直接原地更新）**：修 bug、补单测、文档纠错或微调，且不改变跨包接口、公开配置或核心架构不变量时，直接更新受影响的 `docs/design/<topic>.md`。
- **走 `docs/changes/<slug>/`**：涉及新图表类型、跨包契约变更、新渲染目标、核心管线重构或分 Phase 执行时，按复杂度分流：
  - **简单变更**：`spec.md`（合并背景、目标、非目标、契约与 `S-1...` 验收项）+ `plan.md`（分步实施与验证命令）。
  - **复杂变更**：`spec.md` + 候选 `design.md`（技术方案、不变量与取舍，可附子专题文档）+ `plan.md`。
- 目录名使用主题 `<slug>`（小写连字符，不带日期和阶段号），同步在 [docs/changes/README.md](../changes/README.md) 登记状态、分支、未决项与长期文档去向。
- `plan.md` 是待执行的方法与验证入口，不写逐条聊天流水账；执行记录留在 commit、PR 与最终的「交付与收口」节。

---

## 重大架构决策（ADR）

沿用 [`.ai/docs/adr/NNNN-<topic>.md`](../../.ai/docs/adr/README.md) 顺序编号。仅当存在重大取舍、需要长期追溯「为什么选 A 不选 B」以及演进代价时新建 ADR；被替代的 ADR 保留原文并在文首注明取代它的后续记录。

---

## 收口、升格与归档流程

每个 `docs/changes/<slug>/` 结束时按以下顺序收尾：

1. **核对验收证据**：跑完 `pnpm compile`、`pnpm test`、`pnpm --filter @pintora/harness test`（若涉及）、`pnpm ai:lint`，核对快照 diff。
2. **升格最终设计（Promote）**：将定型的架构、类型契约、不变量、配置优先级与已知边界提炼/合入 `docs/design/<topic>.md`（不整份复制执行流水账）。
3. **同步 Agent 导航**：按需更新 `.ai/docs/`、`AGENTS.md`、包级 `AGENTS.md` 与相关 Skill。
4. **写收口并归档**：在变更主文档（`plan.md` 或 `design.md`）末尾追加 `## 交付与收口`（记录 commit 范围、验证命令与结果、CR 留下的非阻塞遗留项、现行长期文档链接），将目录移入 `docs/changes/archive/<slug>/`。
5. **更新索引**：更新 `docs/changes/README.md` 与 `docs/README.md`，将已被取代的旧文档移入 `docs/archive/`。

---

## 评审关口清单

合并或归档前逐项核对：

- [ ] `docs/README.md` 与 `docs/changes/README.md` 登记完整，相对链接有效，无重复权威正文。
- [ ] 状态、日期、确认范围和已知非阻塞遗留项诚实记录，未把未实现或未验证内容写成已证明。
- [ ] SVG 快照变更经过人工 diff 审阅；零 DOM 能力有 `@jest-environment node` 实测证据。
- [ ] 被取代的旧设计已移入 `docs/archive/` 或 `docs/changes/archive/` 并标明取代去向。
- [ ] `pnpm compile`、`pnpm test`、`pnpm ai:lint` 通过。
