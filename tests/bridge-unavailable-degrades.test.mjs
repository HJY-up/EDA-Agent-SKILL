import test from 'node:test';
import assert from 'node:assert/strict';
import { runAudit } from '../scripts/audit.mjs';
import { assessConnection } from '../scripts/connect.mjs';

test('P1：audit 遇到桥接不可用时停止，0 条伪造违规，不产出 passed=true', () => {
  const result = runAudit({ bridge: { available: false, message: 'fixture: 桥接未连接' } });
  assert.equal(result.status, 'stopped');
  assert.equal(result.violations.length, 0, '不得伪造违规');
  assert.equal(result.passed, false, '不得产出 passed=true');
  assert.notEqual(result.exitCode, 0, '应返回非零退出码');
});

test('P1：audit 仅带 sourceIdentifiers.kind=bridge_unavailable（无 bridge 字段）也判 stopped', () => {
  const result = runAudit({ sourceIdentifiers: { kind: 'bridge_unavailable' } });
  assert.equal(result.status, 'stopped');
  assert.equal(result.violations.length, 0);
  assert.equal(result.passed, false, '不得产出 passed=true');
  assert.notEqual(result.exitCode, 0, '应返回非零退出码');
});

test('P1：connect 未发现桥接端口时返回 stopped 与非零退出码', () => {
  const result = assessConnection({ ports: [] });
  assert.equal(result.ok, false);
  assert.equal(result.status, 'stopped');
  assert.notEqual(result.exitCode, 0);
  assert.equal(result.passed === true, false, 'connect 不产出 passed=true');
});

test('P1：桥接可达但工程未打开时返回 stopped 与非零退出码', () => {
  const result = assessConnection({ ports: [49620] }, { projectOpen: false });
  assert.equal(result.status, 'stopped');
  assert.notEqual(result.exitCode, 0);
  assert.equal(result.targetProjectOpen, false);
});
