# Demo 演示

本文件展示两类核心流程。每段演示必须链接到 `runs/<run-id>/` 中可复核的真实脱敏记录；截图、终端文本与报告来自同一次可追踪运行，不用手工理想输出冒充实测。

## 说明：当前可复现范围

下列演示只覆盖「纯逻辑层」可脱离嘉立创客户端复现的部分；需要真实 `eda.*` 桥接、LCSC/JLCPCB 运行时参数、以及 L4 写入/复验的步骤仍为 TODO/未实现，不在此冒充已跑通。

---

## 1. 不可用时的诚实降级（当前可运行）

**场景**：本地 Node 环境未接入 EDA 桥接，或 EDA 中未打开目标工程。

**预期行为**：`snapshot.mjs`（无桥接）产出 `bridge_unavailable` 快照；`audit.mjs` 据此返回 `stopped`、非零退出码、`passed=false`，不伪造快照、违规清单或 `passed=true`。

```bash
# 生成快照（无桥接，输出到 stdout 便于观察）
node scripts/snapshot.mjs --out -

# 串联：snapshot → audit，验证降级与退出码
node scripts/snapshot.mjs --out runs/demo-degraded/snapshot.json
node scripts/audit.mjs --snapshot runs/demo-degraded/snapshot.json --out -
# 预期：{"status":"stopped","exitCode":3,"violations":[],"passed":false}
# 进程退出码应为 3（非零）
```

**预期结果摘要**：
- `snapshot.mjs` 输出 `sourceIdentifiers.kind = "bridge_unavailable"`，`bridge.available = false`；
- `audit.mjs` 返回 `status: "stopped"`、`exitCode: 3`、`passed: false`、`violations: []`；
- 不产生名为 `-` 的磁盘文件（`--out -` 正确走 stdout）。

这一条已通过 `tests/bridge-unavailable-degrades.test.mjs` 契约测试与本地端到端实跑验证。

---

## 2. 已知答案的语义审查（待真实工程样例）

**场景**：官方 `sch_Drc` 与 `pcb_Drc` 全绿，但设计中预埋了跨手册语义隐患（如 CAN 总线两端缺 120Ω 终端）。

**验收证据要求**（本工具唯一可宣称“完成验收”的核心证据）：

1. 先附官方 DRC 全绿的原始结果；
2. 再展示本工具报出的预埋隐患，含违规 ID、等级、定位、依据、置信度与建议；
3. 说明该雷点是官方规则的盲区，只有跨手册语义层能发现。

**当前状态**：真实工程样例（`tests/fixtures/can-no-termination/`）尚未制作，本段以契约方式保留，未用虚构终端输出冒充已实跑。

**契约预期**（`tests/can-missing-termination.test.mjs` 已覆盖纯逻辑部分）：

- 官方 DRC 全绿；
- 恰好报出 1 项 `L3-BUS-TERM`，等级 `serious`，定位到总线物理两端；
- 不把“连接正确”误报为“终端合理”，不按节点数复制终端电阻。

---

## 3. 运行留痕与演示材料一致性

- 每段演示的截图/终端文本/报告必须来自同一次可追踪运行，并落到 `runs/<run-id>/`。
- `runs/` 只保存脱敏结果；真实 `.eprj3` 工程及其备份不进入 `runs/`、Git 或赛事提交。
- 若演示 L4，只展示脱敏的备份结果与位置标识，不把完整设计数据纳入提交物。
