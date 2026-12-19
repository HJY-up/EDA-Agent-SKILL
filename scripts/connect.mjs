#!/usr/bin/env node
/**
 * cross-manual-audit / scripts/connect.mjs
 *
 * 职责：握手与可用性检查。判断 EDA 桥接是否可达、目标工程是否已打开，
 *       读取客户端/运行时版本信息，并输出 connection.json。
 *
 * 依赖声明：本脚本复用 WebSocket 49620–49629 区间做本机 EDA 窗口发现，
 *       不自研桥接，也不声称能与嘉立创客户端建立应用级会话。真实的
 *       WebSocket 握手路径、消息协议与字段以当前安装客户端实测和文档为准，
 *       未核实处一律用 TODO 标注，不写死伪造的握手细节。
 *
 * 边界：本脚本在本地 Node 环境只做“发现 + 状态编排”，不在 node 里假装能
 *       连上嘉立创。桥接不可用、工程未打开时输出 stopped/错误并返回非零退出码，
 *       绝不伪造成功。
 */
import { createConnection } from 'node:net';
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

export const WS_PORT_MIN = 49620;
export const WS_PORT_MAX = 49629;

/**
 * 用 TCP connect 探测候选端口是否监听。
 * 注意：这只是“端口可达性”探测，不等于完成 WebSocket 握手；
 * 应用层握手与字段仍待 TODO 核实。
 */
export function probeTcpPort(port, timeoutMs = 800) {
  return new Promise((resolve) => {
    const sock = createConnection({ host: '127.0.0.1', port });
    let settled = false;
    const finish = (listening) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(listening);
    };
    const timer = setTimeout(() => {
      sock.destroy();
      finish(false);
    }, timeoutMs);
    sock.once('connect', () => {
      sock.destroy();
      finish(true);
    });
    sock.once('error', () => {
      finish(false);
    });
  });
}

/**
 * 在 WebSocket 49620–49629 区间自动发现监听端口。
 * 返回 { ports, websocketHandshake, endpointPath }；后两项未核实保持 TODO。
 */
export async function discoverBridge({ min = WS_PORT_MIN, max = WS_PORT_MAX } = {}) {
  const ports = [];
  for (let port = min; port <= max; port += 1) {
    if (await probeTcpPort(port)) ports.push(port);
  }
  return {
    ports,
    protocol: 'ws',
    // TODO: 真实握手路径、鉴权头、请求字段与消息 schema 待当前安装客户端实测核实。
    websocketHandshake: 'TODO',
    endpointPath: 'TODO',
  };
}

/**
 * 依据发现结果与工程状态做可用性判定，返回 connection 结果对象。
 * 结果不含“passed”，只有 reachable/available/degraded/stopped 与 exitCode。
 */
export function assessConnection(discovery, opts = {}) {
  const targetProjectOpen = opts.projectOpen === true;
  const clientVersion = opts.clientVersion ?? null;   // 未实测则 null，不编造版本
  const runtimeVersion = opts.runtimeVersion ?? null; // 未实测则 null，不编造版本

  if (!Array.isArray(discovery?.ports) || discovery.ports.length === 0) {
    return {
      ok: false,
      status: 'stopped',
      exitCode: 2,
      bridgeReachable: false,
      targetProjectOpen: false,
      clientVersion,
      runtimeVersion,
      degraded: true,
      message: '未发现可用 EDA 桥接端口；不伪造连接成功。',
      missing: ['bridge_ports'],
    };
  }

  if (!targetProjectOpen) {
    return {
      ok: false,
      status: 'stopped',
      exitCode: 3,
      bridgeReachable: true,
      targetProjectOpen: false,
      clientVersion,
      runtimeVersion,
      degraded: true,
      message: '桥接可达但目标工程未打开；停止，不生成后续审查结果。',
      missing: ['project_open'],
    };
  }

  return {
    ok: true,
    status: 'available',
    exitCode: 0,
    bridgeReachable: true,
    targetProjectOpen: true,
    clientVersion,
    runtimeVersion,
    degraded: false,
    // TODO: 应用层握手与版本读取的签名/字段待当前安装客户端 doc/help 与实测核实。
    versionsVerified: false,
  };
}

function parseArgs(argv) {
  const out = {};
  const args = argv.slice(2);
  for (let i = 0; i < args.length; i += 1) {
    const a = args[i];
    if (a === '--out' || a === '--project') {
      out[a.slice(2)] = args[++i];
    } else if (a.startsWith('--out=')) {
      out.out = a.slice('--out='.length);
    } else if (a.startsWith('--project=')) {
      out.project = a.slice('--project='.length);
    }
  }
  return out;
}

async function main() {
  const { out = 'runs/connection.json', project } = parseArgs(process.argv);
  const discovery = await discoverBridge();
  // 本地 node 节点只做端口发现，工程打开确认与写入未实现；
  // 真实状态需桥接返回后替换，这里不臆断为 true。
  const result = assessConnection(discovery, {
    projectOpen: false,
    projectPath: project,
  });

  const payload = {
    generatedAt: new Date().toISOString(),
    projectPath: project ?? null,
    discovery,
    ...result,
  };

  if (out !== '-') {
    mkdirSync(dirname(out), { recursive: true });
    writeFileSync(out, JSON.stringify(payload, null, 2), 'utf8');
  } else {
    process.stdout.write(JSON.stringify(payload, null, 2));
  }
  process.exitCode = result.exitCode;
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1].replace(/\\/g, '/')}`).href) {
  main().catch((err) => {
    process.stderr.write(`connect.mjs 异常: ${err && err.message ? err.message : String(err)}\n`);
    process.exitCode = 2;
  });
}
