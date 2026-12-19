#!/usr/bin/env node
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

/**
 * 稳定业务键：不依赖对象字段顺序（区别于此前的 JSON.stringify(object)）。
 * 用 id + 已排序的 object 字段序列化，保证同一违规在 before/after 两侧键一致。
 */
function stableValue(x) {
  if (x === null || x === undefined) return 'null';
  if (Array.isArray(x)) return `[${x.map(stableValue).join(',')}]`;
  if (typeof x === 'object') {
    const keys = Object.keys(x).sort();
    return `{${keys.map((k) => `${k}:${stableValue(x[k])}`).join(',')}}`;
  }
  if (typeof x === 'number') return `n:${x}`;
  if (typeof x === 'boolean') return `b:${x}`;
  return `s:${String(x)}`;
}

function keyOf(v) {
  const obj = v?.object;
  const okey = obj && typeof obj === 'object' ? stableValue(obj) : stableValue(obj ?? '');
  return `${v?.id ?? 'unknown'}::${okey}`;
}

function indexViolations(list) {
  const map = new Map();
  for (const v of Array.isArray(list) ? list : []) { map.set(keyOf(v), v); }
  return map;
}

export function diffReports(before, after) {
  const b = indexViolations(before?.violations);
  const a = indexViolations(after?.violations);
  const added = [];
  const removed = [];
  const changed = [];
  for (const [k, v] of a) {
    if (!b.has(k)) { added.push(v); }
    else { const bv = b.get(k); if (bv?.severity !== v?.severity || bv?.confidence !== v?.confidence) { changed.push({ before: bv, after: v }); } }
  }
  for (const [k, v] of b) { if (!a.has(k)) removed.push(v); }
  // statusChanged 以“是否通过”的业务结论为准，而非 status 字符串字面量，
  // 避免 status 枚举（passed/violations/insufficient_data/stopped）变化造成的误报。
  const statusChanged = (before?.passed === true) !== (after?.passed === true);
  return {
    generatedAt: new Date().toISOString(),
    beforeStatus: before?.status ?? 'unknown',
    afterStatus: after?.status ?? 'unknown',
    beforePassed: before?.passed === true,
    afterPassed: after?.passed === true,
    statusChanged,
    added,
    removed,
    changed,
    recheck: { passed: after?.passed === true, note: '复验结论来自 audit.mjs；diff-report 仅做差异汇总。' },
  };
}

function parseArgs(argv) {
  const out = {};
  const args = argv.slice(2);
  for (let i = 0; i < args.length; i += 1) {
    const a = args[i];
    if (a === '--before' || a === '--after' || a === '--out') { out[a.slice(2)] = args[++i]; }
    else if (a.startsWith('--')) { out[a.slice(2).split('=')[0]] = a.includes('=') ? a.slice(a.indexOf('=') + 1) : true; }
  }
  return out;
}

function readJsonOrNull(p) {
  if (!p) return null;
  try { return JSON.parse(readFileSync(resolve(p), 'utf8')); } catch { return null; }
}

async function main() {
  const opts = parseArgs(process.argv);
  if (!opts.before || !opts.after) { process.stderr.write('diff-report.mjs: 需要 --before <file> 与 --after <file>\n'); process.exitCode = 2; return; }
  const before = readJsonOrNull(opts.before);
  const after = readJsonOrNull(opts.after);
  if (!before || !after) { process.stderr.write('diff-report.mjs: 输入缺失或 JSON 格式不符，无法生成报告。\n'); process.exitCode = 2; return; }
  const report = diffReports(before, after);
  if (opts.out && opts.out !== '-') { mkdirSync(dirname(opts.out), { recursive: true }); writeFileSync(opts.out, JSON.stringify(report, null, 2), 'utf8'); }
  else { process.stdout.write(JSON.stringify(report, null, 2)); }
  process.exitCode = 0;
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1].replace(/\\/g, '/')}`).href) {
  main().catch((err) => { process.stderr.write(`diff-report.mjs 异常: ${err && err.message ? err.message : String(err)}\n`); process.exitCode = 2; });
}
