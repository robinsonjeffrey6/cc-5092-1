// Refined search for the paired saves. Both clocks must make whole turns over
// the run so the sampled endpoint angles coincide regardless of gear ratio.
// With worldOmega = PI/6 and T = 12, room gear g must be a whole number.
// We vary initial phases on a fine grid to shape where the interior events land.

import { TAU, norm, shortestDelta } from '../src/math.js';
import { makeMotion, lightIntervals, slitIntersectionEvents } from '../src/clocks.js';

const DURATION = 12;
const WORLD_OMEGA = Math.PI / 6;
const TOWER_HALF = 0.05;
const ROOM_HALF = 0.08;
const COARSE = 0.1;

function analyze(g, towerTheta0, roomTheta0) {
  const roomOmega = WORLD_OMEGA * g;
  const tower = makeMotion(0, towerTheta0, WORLD_OMEGA);
  const room = makeMotion(0, roomTheta0, roomOmega);
  const lit = lightIntervals(tower, room, TOWER_HALF, ROOM_HALF, 0, DURATION);
  const cross = slitIntersectionEvents(tower, room, TOWER_HALF, ROOM_HALF, 0, DURATION);
  const interior = cross.events.filter((e) => e.t > 1e-6 && e.t < DURATION - 1e-6);
  // pair enter/exit to get overlap dwell windows
  const windows = [];
  for (let i = 0; i + 1 < interior.length; i += 2) {
    if (interior[i].edge === 'enter' && interior[i + 1].edge === 'exit') {
      windows.push([interior[i].t, interior[i + 1].t]);
    }
  }
  return {
    g,
    towerTheta0,
    roomTheta0,
    lit,
    lightDur: lit.reduce((s, [a, b]) => s + (b - a), 0),
    interior,
    windows,
    endTower: norm(towerTheta0 + WORLD_OMEGA * DURATION),
    endRoom: norm(roomTheta0 + roomOmega * DURATION),
  };
}

function onGrid(t) {
  return Math.abs(t / COARSE - Math.round(t / COARSE)) < 1e-6;
}

const grid = [];
for (let i = 0; i < 96; i++) grid.push((i / 96) * TAU);

let bestAdaptive = null;
let bestFixed = null;

for (const g of [1, 2, 3]) {
  for (const rt of grid) {
    for (const rr of grid) {
      const a = analyze(g, rt, rr);
      // adaptive: at least one short dwell fully inside the run, away from ends
      const midWindows = a.windows.filter(([s, e]) => s > 2 && e < DURATION - 2);
      const shortMid = midWindows.filter(([s, e]) => e - s < 0.6 && e - s > 0);
      if (shortMid.length && a.lightDur > 0.04 && (!bestAdaptive || shortMid.length > bestAdaptive._score)) {
        bestAdaptive = { ...a, _score: shortMid.length, shortMid };
      }
      // fixed: every interior crossing lands exactly on a coarse sample instant
      if (a.interior.length && a.interior.every((e) => onGrid(e.t)) && (!bestFixed || a.lightDur < bestFixed.lightDur)) {
        bestFixed = a;
      }
    }
  }
}

function show(label, p) {
  if (!p) return console.log(label, 'none');
  console.log(label, {
    gear: p.g,
    towerTheta0: +p.towerTheta0.toFixed(5),
    roomTheta0: +p.roomTheta0.toFixed(5),
    lightDur: +p.lightDur.toFixed(5),
    windows: p.windows.map(([s, e]) => [+s.toFixed(4), +e.toFixed(4)]),
    crossingTimes: p.interior.map((e) => +e.t.toFixed(4)),
    endTower: +p.endTower.toFixed(5),
    endRoom: +p.endRoom.toFixed(5),
    lit: p.lit.map(([s, e]) => [+s.toFixed(4), +e.toFixed(4)]),
  });
}
show('adaptive', bestAdaptive);
show('fixed', bestFixed);
