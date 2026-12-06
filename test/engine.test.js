import assert from 'node:assert/strict';
import { TAU, norm, shortestDelta, arcContains, mergeIntervals } from '../src/math.js';
import { makeMotion, lightIntervals, slitIntersectionEvents, angleAt } from '../src/clocks.js';
import { makeLock, advanceLock } from '../src/lock.js';
import { makeWall, markSample, recordedLightDuration } from '../src/wall.js';
import { runSim } from '../src/engine.js';
import { DEFAULT_CONFIG, configWith } from '../src/config.js';

let passed = 0;
function test(name, fn) {
  fn();
  passed++;
  console.log('ok -', name);
}

test('angle normalization and shortest delta', () => {
  assert.ok(Math.abs(norm(3 * TAU + 0.5) - 0.5) < 1e-12);
  assert.ok(Math.abs(shortestDelta(0.1, TAU - 0.1) + 0.2) < 1e-12);
  assert.ok(Math.abs(shortestDelta(TAU - 0.1, 0.1) - 0.2) < 1e-12);
});

test('arc containment wraps the seam', () => {
  assert.equal(arcContains(0.05, 0.1, 0), true);
  assert.equal(arcContains(TAU - 0.05, 0.1, 0), true);
  assert.equal(arcContains(3, 0.1, 0), false);
});

test('merge intervals joins touching bands', () => {
  assert.deepEqual(
    mergeIntervals([[0, 1], [1, 2], [3, 4]]),
    [[0, 2], [3, 4]]
  );
});

test('light intervals require both slits over the lock point', () => {
  // tower crosses zero near t where theta = 0 mod TAU
  const tower = makeMotion(0, 0, 1);
  const room = makeMotion(0, Math.PI, 1); // half a turn out of phase
  const iv = lightIntervals(tower, room, 0.05, 0.05, 0, TAU);
  // Both cover zero only at t = 0 (tower) ... room covers zero at PI; never
  // simultaneously, so no positive-duration interval.
  assert.equal(iv.length, 0);

  const room2 = makeMotion(0, 0, 1);
  const iv2 = lightIntervals(tower, room2, 0.05, 0.08, 0, TAU);
  assert.ok(iv2.length >= 1);
  const [a, b] = iv2[0];
  assert.ok(Math.abs(a - 0) < 1e-9);
  // Tower slit is the narrower one, so it ends the common band at 0.05.
  assert.ok(Math.abs(b - 0.05) < 1e-9);
});

test('slit intersection events come in enter/exit pairs', () => {
  const tower = makeMotion(0, 0, 1);
  const room = makeMotion(0, 1.0, 0.5);
  const { events } = slitIntersectionEvents(tower, room, 0.05, 0.05, 0, TAU);
  const enters = events.filter((e) => e.edge === 'enter');
  const exits = events.filter((e) => e.edge === 'exit');
  assert.ok(enters.length >= 1);
  assert.equal(enters.length, exits.length);
  for (const e of events) {
    const rel = Math.abs(shortestDelta(angleAt(room, e.t), angleAt(tower, e.t)));
    assert.ok(Math.abs(rel - 0.1) < 1e-9);
  }
});

test('lock charges through threshold and leaks back with hysteresis', () => {
  const lock = makeLock(DEFAULT_CONFIG);
  const tCross = advanceLock(lock, 1, true);
  assert.ok(Math.abs(tCross - DEFAULT_CONFIG.openThreshold / DEFAULT_CONFIG.chargeRate) < 1e-9);
  assert.equal(lock.open, true);
  // continuing to charge just fills toward capacity, no more crossing
  assert.equal(advanceLock(lock, 0.01, true), null);
  const energyAfter = lock.energy;
  assert.ok(Math.abs(energyAfter - (DEFAULT_CONFIG.openThreshold + DEFAULT_CONFIG.chargeRate * 0.01)) < 1e-9);
  // leak down to the close threshold from the current energy
  const tLeak = advanceLock(lock, 5, false);
  assert.ok(Math.abs(tLeak - (energyAfter - DEFAULT_CONFIG.closeThreshold) / DEFAULT_CONFIG.leakRate) < 1e-9);
  assert.equal(lock.open, false);
});

test('wall inverse duration counts only recorded lit bands', () => {
  const wall = makeWall(1, 0.1);
  for (let t = 0.05; t < 1; t += 0.1) markSample(wall, t, t >= 0.25 && t < 0.55);
  const d = recordedLightDuration(wall);
  // lit midpoints 0.25, 0.35, 0.45, 0.55 -> four bands of width 0.1
  assert.ok(Math.abs(d - 0.4) < 1e-9);
});

test('engine smoke: fixed and adaptive both finish and record wall', () => {
  const actions = [
    { t: 0, type: 'move', dir: 1 },
    { t: 4, type: 'push', on: true },
    { t: 6, type: 'push', on: false },
  ];
  const fixed = runSim(DEFAULT_CONFIG, actions, { mode: 'fixed' });
  const adapt = runSim(DEFAULT_CONFIG, actions, { mode: 'adaptive', strategy: 'analytic' });
  for (const r of [fixed, adapt]) {
    assert.ok(r.result.endTime > 0);
    assert.ok(['far', 'room'].includes(r.result.finalSide));
    assert.ok(r.result.wall.resolution === 0.01);
    assert.ok(r.result.wall.totalLitDuration >= 0);
  }
  assert.ok(adapt.result.solverLog.some((s) => s.choice === 'analytic-intersection'));
});

test('slow tiles reduce travelled distance', () => {
  const cfg = configWith({ duration: 5, slowTiles: [[0, 5]] });
  const r = runSim(cfg, [{ t: 0, type: 'move', dir: 1 }], { mode: 'fixed' });
  const expected = 1 + 1.5 * 0.3 * 5;
  assert.ok(Math.abs(r.result.finalPlayerX - expected) < 0.05);
});

console.log(`\n${passed} tests passed`);
