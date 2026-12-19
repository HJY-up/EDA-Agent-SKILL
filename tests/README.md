# cross-manual-audit tests

本目录是可运行测试契约，不包含真实运行记录。所有 fixture 均为虚构脱敏样例，
不出现真实客户名、项目名或本机路径；真实客户端会话结果另行写入 `runs/`。

## 运行方式
node --test tests/drc-green-semantic.test.mjs
node --test tests/can-missing-termination.test.mjs
node --test tests/bridge-unavailable-degrades.test.mjs

## 测试与隔离说明
| 测试 | 优先级 | 输入工程特征 | 预期 | 隔离方式 |
| --- | --- | --- | --- | --- |
| drc-green-semantic.test.mjs | P0 | 官方 DRC/ERC 全绿，MCU 电源脚缺近端去耦 | 1 项 L3-DECOUPLING，高等级，定位 U1/VCC | 注入 snapshot 调 runAudit()，不连接客户端 |
| can-missing-termination.test.mjs | P1 | 官方 DRC 全绿，CAN 物理两端缺 120Ω | 1 项 L3-BUS-TERM，高等级，定位物理两端 | 注入 snapshot 调 runAudit()，不连接客户端 |
| bridge-unavailable-degrades.test.mjs | P1 | 桥接未连接或工程未打开 | 0 条违规、stopped、非零退出码、无 passed=true | 注入 bridge unavailable 与纯逻辑 assessConnection() |

## 故意埋雷样例说明
- fixture 路径约定：tests/fixtures/can-no-termination/（当前不预置真实工程文件，
  测试内以虚构 JSON 表达同一雷点；真实工程样例待后续落盘时再放，当前不伪造）。
- 雷点：CAN 总线两端缺少 120Ω 终端电阻；拓扑连接本身正确。
- 预期审计结论：恰好 1 项 L3-BUS-TERM，高等级，定位到总线物理两端；不得把
  “连接正确”误报为“终端合理”，也不得按节点数复制终端电阻。
- 官方 DRC 核验方法：对同一工程运行 eda.sch_Drc 与 eda.pcb_Drc，预期官方结果为
  全绿（无 error/warning 项），以证明本雷点是官方盲区，只有跨手册语义层能发现。

## 状态约定
- 本目录测试通过只证明“纯逻辑判断”符合契约，不证明嘉立创客户端桥接可用，
  也不证明 L4 修改/复验能力可用。
- 任何真实客户端相关结论必须以 runs/ 记录为准；缺少记录时不宣称已通过。
- 桥接降级路径同时覆盖两种形态：显式 `bridge.available=false`，以及仅带
  `sourceIdentifiers.kind='bridge_unavailable'`（无 bridge 字段）的旧快照，
  二者都必须判 stopped 而非假通过。
