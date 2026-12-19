import test from 'node:test';
import assert from 'node:assert/strict';
import { runAudit } from '../scripts/audit.mjs';

function buildGreenDecouplingSnapshot() {
  return {
    generatedAt: 'fixture',
    sourceIdentifiers: { kind: 'fixture', note: '虚构脱敏样例，非真实运行记录' },
    data: {
      netlist: {
        components: [
          { designator: 'U1', pins: [
            { pinId: '1', net: 'VCC', pinType: 'power' },
            { pinId: '2', net: 'GND', pinType: 'power' },
            { pinId: '3', net: 'GPIO1', pinType: 'signal' },
          ] },
        ],
        nets: [],
      },
      bom: { components: [{ designator: 'U1', footprint: 'SOT-23-5', quantity: 1, dnp: false }] },
      pcb: { components: [{ designator: 'U1', pads: [{ padId: '1' }, { padId: '2' }, { padId: '3' }] }] },
      symbolFootprint: [{ designator: 'U1', symbolPinCount: 3, padCount: 3 }],
      drc: { sch: { items: [] }, pcb: { items: [] } },
      semantic: {
        decoupling: [ { designator: 'U1', powerNet: 'VCC', requiresDecoupling: true, decoupled: false, capacitorRefs: [] } ],
        buses: [],
        crystals: [],
        levelDomains: [],
        currentPaths: [],
        thermal: [],
      },
    },
  };
}

test('P0：官方 DRC 全绿仍报出 1 项 L3 去耦隐患', () => {
  const result = runAudit(buildGreenDecouplingSnapshot());
  const l3 = result.violations.filter((v) => v.id === 'L3-DECOUPLING');
  assert.equal(l3.length, 1, '应恰好报出 1 项去耦隐患');
  assert.equal(l3[0].severity, 'serious', '应为高等级（serious）');
  assert.equal(l3[0].object.designator, 'U1', '应定位到 U1');
  assert.equal(l3[0].object.powerNet, 'VCC', '应定位到电源网络 VCC');
  const l1 = result.violations.filter((v) => v.layer === 'L1');
  assert.equal(l1.length, 0, 'L1 确定性检查不应误报');
});

test('P0 附带：L1 数量一致时不产生误报', () => {
  const result = runAudit(buildGreenDecouplingSnapshot());
  const countMismatch = result.violations.filter((v) => v.id === 'L1-COUNT-MISMATCH');
  assert.equal(countMismatch.length, 0, '网表/BOM/PCB 位号一致，不应有数量不一致');
});
