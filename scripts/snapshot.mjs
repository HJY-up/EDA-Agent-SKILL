#!/usr/bin/env node
/**
 * cross-manual-audit / scripts/snapshot.mjs
 *
 * 职责：生成运行时快照。读取网表/BOM/符号-封装对照/DRC 原始结果，并在运行时
 *       调用 LCSC/JLCPCB 补齐器件参数，写入本次快照 JSON。
 *
 * 依赖声明：工程数据读取依赖 easyeda 桥接；器件参数依赖 LCSC/JLCPCB 运行时接口。
 *       本脚本不自研桥接、不预置参数库。node 本地运行时若无注入数据或真实桥接，
 *       仅产出带 insufficient_data 标记的快照，不伪造工程事实。
 *
 * 快照是当次运行产物：含生成时间与数据来源标识，禁止作为静态参数库复用。
 * 工程路径避免中文和空格；PCB 坐标单位为 mil，原理图/符号为 0.01 inch；
 * 位号字段使用 designator；跨页使用整工程网表。
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

/**
 * 归一化入口。允许 raw 为已注入的工程原始数据（测试/离线用）或为空。
 * 真实桥接读取见 collectFromBridge（TODO，未核实的签名不写死）。
 */
export function normalizeRaw(raw) {
  return {
    netlist: raw?.netlist ?? { components: [], nets: [] },
    bom: raw?.bom ?? { components: [] },
    pcb: raw?.pcb ?? { components: [] },
    symbolFootprint: raw?.symbolFootprint ?? [],
    drc: raw?.drc ?? { sch: { items: [] }, pcb: { items: [] } },
    params: raw?.params ?? {},
  };
}

/**
 * 从真实桥接读取工程原始数据。
 * TODO：以下调用链待当前安装客户端 doc/help 与实测核实后实现：
 *   - 跨页整工程网表读取（待核验，勿视为已确认官方接口）
 *   - DRC：eda.sch_Drc / eda.pcb_Drc（异步，需 await，检查顶层 ok 与 value 业务结果）
 *   - BOM 与符号-封装对照字段
 * 在未接入真实客户端时返回 insufficient_data，不编造对象。
 */
export async function collectFromBridge() {
  // TODO: 接入依赖声明的 easyeda 桥接后填充；当前无法在本地 node 环境建立会话。
  return {
    available: false,
    reason: 'no_bridge_session',
    message: '本地 node 环境未接入 EDA 桥接；工程原始数据标记 insufficient_data。',
  };
}

/**
 * 运行时补齐器件参数。
 * TODO：LCSC/JLCPCB 查询接口与字段待核实（待核验，勿视为已确认官方接口）。
 *       失败或缺字段时标记 insufficient_data，不得用默认值或静态 JSON 参数库补齐。
 */
export async function fetchComponentParams(components = []) {
  const params = {};
  const missing = [];
  for (const c of components) {
    const designator = c?.designator ?? null;
    if (!designator) continue;
    params[designator] = { available: false, reason: 'param_fetch_not_implemented' };
    missing.push(designator);
  }
  return { params, missing };
}

/**
 * 生成本次快照。inputRaw 非空时走注入数据（测试/离线），否则走真实桥接占位。
 * 返回体固定带 bridge 字段，供 audit.mjs 在空数据时正确走降级而非假通过。
 */
export async function buildSnapshot({ projectPath = null, inputRaw = null } = {}) {
  const generatedAt = new Date().toISOString();
  let bridgeResult = null;
  let data;

  if (inputRaw) {
    data = normalizeRaw(inputRaw);
    bridgeResult = { available: true, source: 'injected' };
  } else {
    bridgeResult = await collectFromBridge();
    data = normalizeRaw(null);
  }

  const componentIds = [...new Set([
    ...(data.netlist.components ?? []).map((c) => c?.designator),
    ...(data.bom.components ?? []).map((c) => c?.designator),
  ])].filter(Boolean);

  const { params, missing } = await fetchComponentParams(componentIds);

  return {
    generatedAt,
    schemaVersion: '1.0.0-draft',
    sourceIdentifiers: {
      kind: bridgeResult.available ? bridgeResult.source : 'bridge_unavailable',
      projectPath: projectPath ?? null,
      // 运行时参数来源标识；该字符串是内部约定，接口名称待核验，勿视为已确认官方接口。
      paramsSource: 'runtime_lcsc_jlcpcb',
      note: '快照仅为当次运行产物，不作为长期事实或预置参数库。',
    },
    // 新增桥接状态字段，与 audit.mjs 的降级守卫对齐，避免空快照绕过检查。
    bridge: bridgeResult.available
      ? { available: true }
      : { available: false, targetProjectOpen: false, message: bridgeResult.message },
    data,
    params,
    missing,
    integrity: {
      designatorField: 'designator',
      pcbUnit: 'mil',
      schematicSymbolUnit: '0.01 inch',
      // 待核验，勿视为已确认官方接口；真实签名与返回结构以当前安装客户端为准。
      crossPageNetlist: 'sch_Netlist.getNetlist',
      warnings: bridgeResult.available ? [] : [bridgeResult.message],
    },
  };
}

function parseArgs(argv) {
  const out = {};
  const args = argv.slice(2);
  for (let i = 0; i < args.length; i += 1) {
    const a = args[i];
    if (a === '--out' || a === '--project' || a === '--input') {
      out[a.slice(2)] = args[++i];
    } else if (a.startsWith('--')) {
      out[a.slice(2).split('=')[0]] = a.includes('=') ? a.slice(a.indexOf('=') + 1) : true;
    }
  }
  return out;
}

async function main() {
  const opts = parseArgs(process.argv);
  const out = opts.out || 'runs/snapshot.json';

  let inputRaw = null;
  if (opts.input) {
    inputRaw = JSON.parse(readFileSync(resolve(opts.input), 'utf8'));
  }

  const snapshot = await buildSnapshot({
    projectPath: opts.project ?? null,
    inputRaw,
  });

  if (out !== '-') {
    mkdirSync(dirname(out), { recursive: true });
    writeFileSync(out, JSON.stringify(snapshot, null, 2), 'utf8');
  } else {
    process.stdout.write(JSON.stringify(snapshot, null, 2));
  }
  process.exitCode = 0;
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1].replace(/\\/g, '/')}`).href) {
  main().catch((err) => {
    process.stderr.write(`snapshot.mjs 异常: ${err && err.message ? err.message : String(err)}\n`);
    process.exitCode = 2;
  });
}
