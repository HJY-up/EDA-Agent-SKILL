import test from 'node:test';
import assert from 'node:assert/strict';
import { runAudit } from '../scripts/audit.mjs';

function buildCanMissingTerminationSnapshot() {
  return {
    generatedAt: 'fixture',
    sourceIdentifiers: { kind: 'fixture', note: '虚构脱敏样例，非真实运行记录' },
    data: {
      netlist: { components: [{ designator: 'U1', pins: [{ pinId: '1', net: 'CANH', pinType: 'signal' }] }], nets: [] },
      bom: { components: [{ designator: 'U1', footprint: 'SOIC-8', quantity: 1, dnp: false }] },
      pcb: { components: [{ designator: 'U1', pads: [{ padId: '1' }] }] },
      symbolFootprint: [{ designator: 'U1', symbolPinCount: 1, padCount: 1 }],
      drc: { sch: { items: [] }, pcb: { items: [] } },
      semantic: {
        decoupling: [],
        buses: [ { type: 'CAN', nodes: [ { id: 'A', isPhysicalEnd: true }, { id: 'B', isPhysicalEnd: true }, { id: 'C', isPhysicalEnd: false } ], terminationResistors: [], physicalTopologyVerified: true } ],
        crystals: [],
        levelDomains: [],
        currentPaths: [],
        thermal: [],
      },
    },
  };
}

test('P1：CAN 总线物理两端缺 120Ω 终端，报 1 项 L3 高等级', () => {
  const result = runAudit(buildCanMissingTerminationSnapshot());
  const l3 = result.violations.filter((v) => v.id === 'L3-BUS-TERM');
  assert.equal(l3.length, 1, '应恰好报出 1 项终端缺失');
  assert.equal(l3[0].severity, 'serious', '应为高等级（serious）');
  assert.deepEqual(l3[0].object.missingPhysicalEnds, ['A', 'B'], '应定位到物理两端 A、B');
});

test('P1 附带：拓扑连接正确不等于终端合理，且 L1 不误报', () => {
  const result = runAudit(buildCanMissingTerminationSnapshot());
  const l1 = result.violations.filter((v) => v.layer === 'L1');
  assert.equal(l1.length, 0, 'L1 确定性检查不应误报');
  assert.equal(result.violations.filter((v) => v.id === 'L3-DECOUPLING').length, 0);
});
