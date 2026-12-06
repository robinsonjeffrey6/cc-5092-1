// Requirement-level tests driven through the public engine API.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { TAU, norm } from '../src/math.js';
import { runSim } from '../src/engine.js';
import { configWith } from '../src/config.js';
import { recordedLightDuration, recordedLitIntervals } from '../src/wall.js';

const here = dirname(fileURLToPath(import.meta.url));
const saveDir = resolve(here, '..', 'saves');
const load = (n) => JSON.parse(readFileSync(resolve(saveDir, n), 'utf8'));

let passed = 0;
const test = (name, fn) => { fn(); passed++; console.log('ok -', name); };

const sprintActions = [
  { t: 0, type: 'move', dir: 1 },
  { t: 3.0, type: 'push', on: true },
  { t: 3.4, type: 'push', on: false },
  { t: 9.0, type: 'move', dir: 0 },
];
const circleDelta = (a, b) => {
  const d = Math.abs(norm(a) - norm(b));
  return Math.min(d, TAU - d);
};

test('two saves share sampled endpoint angles', () => {
  const a = load('save-a-adaptive.json').result;
  const b = load('save-b-fixed.json').result;
  assert.ok(circleDelta(a.towerThetaEnd, b.towerThetaEnd) < 1e-9);
  assert.ok(circleDelta(a.roomThetaEnd, b.roomThetaEnd) < 1e-9);
});

test('adaptive save has a brief interior slit intersection, fixed save none', () => {
  const a = load('save-a-adaptive.json');
  const b = load('save-b-fixed.json');
  const T = a.config.duration;
  const inner = (s) => s.result.slitCrossings.filter((c) => c.t > 1e-6 && c.t < T - 1e-6);
  const ca = inner(a);
  assert.ok(ca.length >= 2);
  // pair into dwell windows and confirm at least one short mid-run overlap
  const windows = [];
  for (let i = 0; i + 1 < ca.length; i += 2) windows.push(ca[i + 1].t - ca[i].t);
  assert.ok(windows.some((d) => d > 0 && d < 1.0));
  assert.equal(inner(b).length, 0);
});

test('light duration is recoverable from the recorded wall bands', () => {
  for (const name of ['save-a-adaptive.json', 'save-b-fixed.json']) {
    const r = load(name).result;
    const wall = { resolution: r.wall.resolution, bands: Uint8Array.from(r.wall.bands) };
    const d = recordedLightDuration(wall);
    assert.ok(Math.abs(d - r.wall.totalLitDuration) < 1e-9);
    assert.ok(Array.isArray(recordedLitIntervals(wall)));
  }
});

test('bolt drop outcome depends on which side the player occupies', () => {
  // Reachable threshold -> crossing counts as a pass even though bolt later shuts.
  const pass = runSim(configWith({}), sprintActions, { mode: 'adaptive' });
  assert.equal(pass.result.boltDrops.at(-1).crossed, true);
  assert.ok(pass.result.outcome.startsWith('passed'));
  assert.equal(pass.result.finalSide, 'far');

  // Push the threshold beyond reach so the same light window ends in lock-out.
  const fail = runSim(configWith({ thresholdX: 8.5, doorX: 9, roomLength: 10 }), sprintActions, { mode: 'adaptive' });
  assert.equal(fail.result.boltDrops.at(-1).crossed, false);
  assert.equal(fail.result.outcome, 'locked-out');
  assert.equal(fail.result.finalSide, 'room');
});

test('analytic and fine strategies bracket the same physical crossing', () => {
  const analytic = runSim(configWith({}), sprintActions, { mode: 'adaptive', strategy: 'analytic' });
  const fine = runSim(configWith({}), sprintActions, { mode: 'adaptive', strategy: 'fine' });
  assert.ok(analytic.result.solverLog.some((s) => s.choice === 'analytic-intersection'));
  assert.ok(fine.result.solverLog.some((s) => s.choice === 'shrink-step'));
  // Both resolve the same wall light duration within one band of quantization.
  assert.ok(Math.abs(analytic.result.wall.totalLitDuration - fine.result.wall.totalLitDuration) <= 0.02);
  assert.equal(analytic.result.outcome, fine.result.outcome);
});

test('fixed-step mode samples at uniform coarse intervals only', () => {
  const r = runSim(configWith({ gearRatio: 1 }), [{ t: 0, type: 'move', dir: 1 }], { mode: 'fixed' });
  assert.ok(r.result.solverLog.length > 0);
  assert.ok(r.result.solverLog.every((s) => s.choice === 'fixed-sample'));
  const steps = r.result.solverLog.map((s) => s.step);
  assert.ok(Math.max(...steps) <= 0.1 + 1e-9);
});

test('trajectory records the resting side for replay', () => {
  const r = runSim(configWith({}), sprintActions, { mode: 'adaptive' });
  const last = r.result.trajectory.at(-1);
  assert.ok(last.side === 'far' || last.side === 'room');
  assert.equal(last.side, r.result.finalSide);
  assert.ok(r.result.trajectory.every((s) => typeof s.lit === 'boolean'));
});

test('changing one gear ratio can make the door impossible', () => {
  const good = runSim(configWith({ gearRatio: 2 }), sprintActions, { mode: 'adaptive' });
  const bad = runSim(configWith({ gearRatio: 1 }), sprintActions, { mode: 'adaptive' });
  assert.ok(good.result.wall.totalLitDuration > 0);
  assert.equal(bad.result.wall.totalLitDuration, 0);
  assert.equal(bad.result.outcome, 'not-open');
});

console.log(`\n${passed} requirement tests passed`);
