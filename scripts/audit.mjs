#!/usr/bin/env node
import { readFileSync, writeFileSync, mkdirSync, cpSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

export const LAYER = { L1: 'L1', L2: 'L2', L3: 'L3', L4: 'L4' };
export const SEVERITY = { FATAL: 'fatal', SERIOUS: 'serious', INFO: 'info' };

function asArray(v) { return Array.isArray(v) ? v : []; }
function pickData(snapshot) { return snapshot?.data ?? snapshot ?? {}; }
function v(id, layer, severity, object, basis, reasoning, confidence, suggestion, unresolved) {
  return { id, layer, severity, object: object ?? null, basis: basis ?? 'TODO', reasoning: reasoning ?? '', confidence: confidence ?? 'low', suggestion: suggestion ?? null, unresolved: asArray(unresolved) };
}
function designatorSet(list) { return new Set(asArray(list).map((x) => x?.designator).filter(Boolean)); }

function l1CountConsistency(data) {
  const net = designatorSet(data.netlist?.components);
  const pcb = designatorSet(data.pcb?.components);
  const bom = designatorSet(data.bom?.components);
  const out = [];
  const missingInPcb = [...net].filter((d) => !pcb.has(d));
  const missingInBom = [...net].filter((d) => !bom.has(d));
  const missingInNet = [...bom].filter((d) => !net.has(d));
  if (missingInPcb.length || missingInNet.length || missingInBom.length) {
    out.push(v('L1-COUNT-MISMATCH', LAYER.L1, SEVERITY.FATAL, { missingInPcb, missingInBom, missingInNet }, 'netlist/bom/pcb 器件集合不一致', `网表 ${net.size}、BOM ${bom.size}、PCB ${pcb.size}；差集见对象字段`, 'high', '核对三份来源的器件位号与数量，统一后再审查', []));
  }
  return out;
}

function l1SymbolPad(data) {
  const out = [];
  for (const item of asArray(data.symbolFootprint)) {
    const pin = Number(item?.symbolPinCount);
    const pad = Number(item?.padCount);
    if (!item?.designator || Number.isNaN(pin) || Number.isNaN(pad)) continue;
    if (pin !== pad) {
      out.push(v('L1-PIN-PAD-MISMATCH', LAYER.L1, SEVERITY.FATAL, { designator: item.designator, pin, pad }, '符号管脚数与封装焊盘数不一致', `designator=${item.designator}，符号管脚 ${pin}，封装焊盘 ${pad}`, 'high', '核对符号与封装映射，修正管脚/焊盘数量', []));
    }
  }
  return out;
}

function l1DanglingPins(data) {
  const out = [];
  for (const comp of asArray(data.netlist?.components)) {
    for (const pin of asArray(comp?.pins)) {
      const net = pin?.net;
      const dangling = net === null || net === undefined || net === '';
      if (dangling && !pin?.noConnect && pin?.pinType !== 'power') {
        out.push(v('L1-DANGLING-PIN', LAYER.L1, SEVERITY.SERIOUS, { designator: comp.designator, pinId: pin.pinId }, '引脚未连接且未标记 NC', `designator=${comp.designator}, pin=${pin.pinId}`, 'high', '确认该引脚是否应为 NC 或补充连接', []));
      }
    }
  }
  return out;
}

function l2OfficialDrc(data) {
  const items = [
    ...asArray(data.drc?.sch?.items).map((it) => ({ ...it, source: 'sch_Drc' })),
    ...asArray(data.drc?.pcb?.items).map((it) => ({ ...it, source: 'pcb_Drc' })),
  ];
  return items.map((it) => v('L2-OFFICIAL-DRC', LAYER.L2, it.severity === 'error' ? SEVERITY.FATAL : it.severity === 'warning' ? SEVERITY.SERIOUS : SEVERITY.INFO, { source: it.source, code: it.code ?? 'TODO', officialSeverity: it.severity ?? 'TODO' }, it.message ?? 'TODO', `官方 DRC 原始结果（code=${it.code ?? 'TODO'}）；映射见 references/drc-codes.md`, 'high', it.fix ?? null, ['官方码映射待核验']));
}

function l3Decoupling(data) {
  const out = [];
  for (const item of asArray(data.semantic?.decoupling)) {
    if (item?.requiresDecoupling && item?.decoupled !== true) {
      out.push(v('L3-DECOUPLING', LAYER.L3, SEVERITY.SERIOUS, { designator: item.designator, powerNet: item.powerNet ?? null }, '器件手册/电源完整性要求本地去耦，但未发现满足条件的去耦配置', `供电网络 ${item.powerNet ?? 'TODO'} 缺少有效去耦；仅凭电容总数不能判充分`, 'high', '按手册为该电源组补充并复核去耦电容的类型、连接与布局', item.capacitorRefs?.length ? [] : ['去耦电容参数与位置待运行时补齐']));
    }
  }
  return out;
}

function l3BusTermination(data) {
  const out = [];
  for (const bus of asArray(data.semantic?.buses)) {
    if (bus?.type !== 'CAN' && bus?.type !== 'RS485') continue;
    const ends = asArray(bus.nodes).filter((n) => n?.isPhysicalEnd);
    const term = asArray(bus.terminationResistors).filter((r) => Math.abs(Number(r?.valueOhm) - 120) < 0.5);
    const terminatedEnds = new Set(term.map((r) => r?.nodeId));
    const missingEnds = ends.filter((e) => !terminatedEnds.has(e?.id));
    if (missingEnds.length) {
      out.push(v('L3-BUS-TERM', LAYER.L3, SEVERITY.SERIOUS, { busType: bus.type, missingPhysicalEnds: missingEnds.map((e) => e?.id ?? null) }, `${bus.type} 总线物理两端缺少 120Ω 终端`, `物理两端 ${ends.map((e) => e?.id).join(', ') || 'TODO'} 中，${missingEnds.map((e) => e?.id ?? '?').join(', ')} 无终端电阻`, 'high', '在总线物理两端各补 120Ω 终端，而非向每个节点复制', bus.physicalTopologyVerified ? [] : ['物理端点顺序/拓扑待核实']));
    }
  }
  return out;
}

function l3CrystalLoad(data) {
  const out = [];
  for (const c of asArray(data.semantic?.crystals)) {
    if (c?.enabled !== true) continue;
    const c1 = Number(c?.c1);
    const c2 = Number(c?.c2);
    const clTarget = Number(c?.targetCL);
    if ([c1, c2, clTarget].some((x) => Number.isNaN(x))) {
      out.push(v('L3-CRYSTAL-LOAD', LAYER.L3, SEVERITY.INFO, { designator: c.designator }, '晶振负载匹配所需参数不足', 'C1/C2/目标 CL 未齐备，无法定量核对', 'insufficient_data', '补齐 C1、C2、目标 CL 与 Cstray 后再复核', ['目标 CL、电容值或寄生参数缺失']));
      continue;
    }
    const cstray = Number.isNaN(Number(c?.cstray)) ? 0 : Number(c.cstray);
    const cl = (c1 * c2) / (c1 + c2) + cstray;
    if (Math.abs(cl - clTarget) > (Number(c?.tolerance ?? 0) || 0)) {
      out.push(v('L3-CRYSTAL-LOAD', LAYER.L3, SEVERITY.SERIOUS, { designator: c.designator, cl, clTarget }, '负载电容组合与晶振目标负载不匹配', `CL≈(C1×C2)/(C1+C2)+Cstray = ${cl}，目标 ${clTarget}`, 'medium', '按手册重新选择 C1/C2 并标明 Cstray 假设', []));
    }
  }
  return out;
}

function l3LevelDomain(data) {
  const out = [];
  for (const item of asArray(data.semantic?.levelDomains)) {
    const voh = Number(item?.driverVohMin);
    const vih = Number(item?.receiverVihMin);
    if (!Number.isNaN(voh) && !Number.isNaN(vih) && voh < vih) {
      out.push(v('L3-LEVEL-DOMAIN', LAYER.L3, SEVERITY.SERIOUS, { net: item.net ?? null, from: item.from ?? null, to: item.to ?? null }, '驱动输出保证值与接收输入要求不兼容', `驱动 VOH(min)=${voh} < 接收 VIH(min)=${vih}`, 'medium', '核对信号方向与阈值，必要时增加电平转换', []));
    }
  }
  return out;
}

function l3CurrentWidth(data) {
  const out = [];
  for (const p of asArray(data.semantic?.currentPaths)) {
    if (p?.dfmLimitMil === undefined || p?.dfmLimitMil === null) {
      out.push(v('L3-CURRENT-WIDTH', LAYER.L3, SEVERITY.INFO, { designator: p.designator, net: p.net ?? null }, '载流线宽判据缺少已核验阈值', 'dfm-limits.md 对应阈值 TODO，无法完成定量比较', 'insufficient_data', '核实官网工艺参数并补齐阈值后再判', ['工艺阈值待核验']));
      continue;
    }
    if (Number(p?.widthMil) < Number(p?.dfmLimitMil)) {
      out.push(v('L3-CURRENT-WIDTH', LAYER.L3, SEVERITY.SERIOUS, { designator: p.designator, net: p.net ?? null, widthMil: p.widthMil }, '载流路径线宽低于已核验阈值', `width=${p.widthMil} mil < limit=${p.dfmLimitMil} mil`, 'medium', '复核完整路径瓶颈并按阈值调整', []));
    }
  }
  return out;
}

function l3Thermal(data) {
  const out = [];
  for (const t of asArray(data.semantic?.thermal)) {
    const power = Number(t?.powerW);
    const theta = Number(t?.thetaJA);
    const ta = Number(t?.ambientC);
    const tjMax = Number(t?.maxJunctionC);
    if ([power, theta, ta, tjMax].some((x) => Number.isNaN(x))) {
      out.push(v('L3-THERMAL', LAYER.L3, SEVERITY.INFO, { designator: t.designator }, '热降额所需参数不足', '功耗/热阻/环境温度/结温限制未齐备', 'insufficient_data', '补齐热参数后再复核', ['热参数缺失']));
      continue;
    }
    const tj = ta + power * theta;
    if (tj > tjMax) {
      out.push(v('L3-THERMAL', LAYER.L3, SEVERITY.SERIOUS, { designator: t.designator, tj, tjMax }, '估计结温超过允许上限', `Tj≈Ta+P×θJA = ${tj}°C > ${tjMax}°C`, 'medium', '改善散热或降低功耗，必要时进行热实测', []));
    }
  }
  return out;
}

export function runAudit(snapshot, options = {}) {
  // 守卫 1：桥接不可用或工程未打开 → stopped，绝不伪造通过。
  // 桥接状态可来自两种形态：显式 bridge 字段（snapshot.mjs 现行输出），
  // 或旧快照仅带 sourceIdentifiers.kind='bridge_unavailable'（无 bridge 字段）。
  const bridgeUnavailable =
    snapshot?.bridge?.available === false ||
    snapshot?.bridge?.targetProjectOpen === false ||
    snapshot?.sourceIdentifiers?.kind === 'bridge_unavailable';
  if (bridgeUnavailable) {
    return {
      status: 'stopped', exitCode: 3, violations: [], passed: false,
      layer: { l1: [], l2: [], l3: [], l4: null },
      message: snapshot?.bridge?.message ?? '桥接不可用或工程未打开；停止审查，不产出通过结论。',
    };
  }

  const data = pickData(snapshot);

  // 守卫 2：数据层不可用，或全是空容器（无 netlist/BOM/PCB/semantic 任何实体），
  // 判 insufficient_data，不得以“0 违规”假通过。
  const semantic = data?.semantic ?? {};
  const hasEntities =
    asArray(data?.netlist?.components).length > 0 ||
    asArray(data?.bom?.components).length > 0 ||
    asArray(data?.pcb?.components).length > 0 ||
    asArray(data?.symbolFootprint).length > 0 ||
    Object.values(semantic).some((arr) => asArray(arr).length > 0);
  if (!data || data.available === false || !hasEntities) {
    return {
      status: 'insufficient_data', exitCode: 1, violations: [], passed: false,
      layer: { l1: [], l2: [], l3: [], l4: null },
      message: '快照数据不足或不可用（无网表/BOM/PCB/语义判据实体），无法执行审查，不得宣称通过。',
    };
  }

  const l1 = [...l1CountConsistency(data), ...l1SymbolPad(data), ...l1DanglingPins(data)];
  const l2 = l2OfficialDrc(data);
  const l3 = [...l3Decoupling(data), ...l3BusTermination(data), ...l3CrystalLoad(data), ...l3LevelDomain(data), ...l3CurrentWidth(data), ...l3Thermal(data)];

  const result = {
    status: 'pending', exitCode: 0, violations: [...l1, ...l2, ...l3], passed: false,
    layer: { l1, l2, l3, l4: null },
    l3: {
      modelAssisted: options.llmDirect ? false : 'host',
      note: options.llmDirect
        ? '--llm-direct 未实现，已停止，不提供完整 L3 通过结论。'
        : 'L3 语义推理默认由宿主已连接模型完成；本地确定性规则仅覆盖可表达判据。',
    },
  };

  if (options.llmDirect) {
    return {
      status: 'stopped', exitCode: 2, violations: [], passed: false,
      layer: { l1: [], l2: [], l3: [], l4: null },
      message: '--llm-direct 尚未实现/未配置；不得静默省略 L3 后宣称完整通过。',
    };
  }

  const hasInsufficient = result.violations.some((x) => x.confidence === 'insufficient_data');
  if (result.violations.length === 0) {
    result.status = 'passed';
    result.passed = true;
  } else if (hasInsufficient) {
    result.status = 'insufficient_data';
    result.exitCode = 1;
  } else {
    // 有违规且无数据缺口：明确标记“存在违规”，不以 status='passed' 与 passed=false 自相矛盾。
    result.status = 'violations';
    result.passed = false;
    result.exitCode = 1;
  }
  if (options.apply) { return l4Apply(result, options); }
  return result;
}

function l4Apply(beforeResult, options) {
  const backupDir = options.backupDir;
  const projectPath = options.projectPath;
  if (!backupDir || !projectPath) {
    return { ...beforeResult, status: 'stopped', exitCode: 2, passed: false, message: 'L4 需要显式 --apply、--backup-dir 与 --project；备份失败不得写入。' };
  }
  let backupOk = false;
  try {
    if (!existsSync(projectPath)) {
      return { ...beforeResult, status: 'stopped', exitCode: 3, passed: false, message: '.eprj3 工程目录不存在，备份失败，停止修改。' };
    }
    mkdirSync(backupDir, { recursive: true });
    cpSync(projectPath, backupDir, { recursive: true });
    backupOk = true;
  } catch (err) {
    return { ...beforeResult, status: 'stopped', exitCode: 3, passed: false, message: `备份失败：${err?.message ?? String(err)}` };
  }
  return { ...beforeResult, status: 'stopped', exitCode: 2, passed: false, layer: { ...beforeResult.layer, l4: { backupOk, apply: 'not_implemented_local' } }, message: '备份已完成，但本地 node 环境未接入写入会话；toAsync/done/复验待真实客户端，当前不宣称通过。' };
}

function parseArgs(argv) {
  const out = {};
  const args = argv.slice(2);
  for (let i = 0; i < args.length; i += 1) {
    const a = args[i];
    if (a === '--snapshot' || a === '--out' || a === '--backup-dir' || a === '--project') { out[a.slice(2)] = args[++i]; }
    else if (a === '--apply' || a === '--llm-direct') { out[a.slice(2)] = true; }
    else if (a.startsWith('--')) { out[a.slice(2).split('=')[0]] = a.includes('=') ? a.slice(a.indexOf('=') + 1) : true; }
  }
  return out;
}

async function main() {
  const opts = parseArgs(process.argv);
  if (!opts.snapshot) { process.stderr.write('audit.mjs: 缺少 --snapshot <file>\n'); process.exitCode = 2; return; }
  const snapshot = JSON.parse(readFileSync(resolve(opts.snapshot), 'utf8'));
  const result = runAudit(snapshot, { apply: Boolean(opts.apply), llmDirect: Boolean(opts['llm-direct']), backupDir: opts['backup-dir'], projectPath: opts.project });
  if (opts.out && opts.out !== '-') { mkdirSync(dirname(opts.out), { recursive: true }); writeFileSync(opts.out, JSON.stringify(result, null, 2), 'utf8'); }
  else { process.stdout.write(JSON.stringify(result, null, 2)); }
  process.exitCode = result.exitCode;
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1].replace(/\\/g, '/')}`).href) {
  main().catch((err) => { process.stderr.write(`audit.mjs 异常: ${err && err.message ? err.message : String(err)}\n`); process.exitCode = 2; });
}
