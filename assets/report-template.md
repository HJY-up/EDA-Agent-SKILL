# 审查报告模板

> 本模板定义结构化报告字段，供 `scripts/audit.mjs` 与 `scripts/diff-report.mjs` 输出与人工复核使用。字段来源必须可追溯到运行时快照、参考依据或真实运行记录；未执行的检查不得填“通过”。

## 概览

| 字段 | 值 |
| --- | --- |
| 运行 ID | `<run-id>` |
| 生成时间 | `<ISO 8601>` |
| 宿主 | `<workbuddy / claude-code / opencode>` |
| 宿主/客户端版本 | `<version>` |
| 模型 | `<model-name>` / `<model-version>`（确定性步骤未用模型时标注“未使用模型”） |
| 工程匿名标识 | `<anonymous-id>` |
| 快照来源 | `<连接/桥接状态 + 生成时间>` |
| 官方 DRC 状态 | `<全绿 / 有错误 / 未知>` |

## 整体结论

| 字段 | 值 |
| --- | --- |
| status | `<passed / violations / degraded / stopped / insufficient_data>` |
| passed | `<true / false>` |
| exitCode | `<number>` |

`degraded`、`stopped`、`insufficient_data` 不得转换成 `passed=true`。

## 分层结果

### L1 确定性结构

| id | object | basis | severity | reasoning | confidence |
| --- | --- | --- | --- | --- | --- |
| `<violation-id>` | `<designator/net>` | `<判据>` | `<fatal/serious/info>` | `<推理>` | `<high/medium/low>` |

### L2 官方 DRC 归类

| source | officialCode | officialSeverity | 本项目归类 | message | unresolved |
| --- | --- | --- | --- | --- | --- |

### L3 跨手册语义

| id | object | 依据 | 推理链 | confidence | 建议 | 未决条件 |
| --- | --- | --- | --- | --- | --- | --- |

### L4 修复与复验（仅 --apply 时）

| 项 | 值 |
| --- | --- |
| 备份结果 | `<成功/失败 + 脱敏位置标识>` |
| 修改状态 | `<applied / not_implemented_local / failed>` |
| 复验结果 | `<passed / 失败阶段>` |

## 未执行范围与降级披露

| 未执行检查 | 原因 | 影响范围 |
| --- | --- | --- |

## 差异（仅 diff-report）

| 变化类型 | before | after |
| --- | --- | --- |
| added / removed / changed | ... | ... |

## 诚实声明

- 检查通过 ≠ 设计无任何风险；未执行的检查已在上表列出。
- 阻抗、自动布线、编程式 undo 等能力未承诺，已在 SKILL.md「明确不做的事」声明。
