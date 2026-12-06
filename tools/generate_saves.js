// Generate the two required saves.
//
// Both runs use the SAME initial phases, so after an integer number of turns
// their sampled endpoint angles are identical. They differ in gear ratio:
//   save A (adaptive): gear 2 -> the room clock laps the tower, and the two
//     narrow slits briefly intersect mid-run around t=6. The analytic solver
//     jumps to the exact intersection times; a fine-step solver can be used
//     instead.
//   save B (fixed):    gear 1 -> equal angular speeds, constant phase offset,
//     so the narrow slits never intersect in the interior. Coarse 0.1 s
//     sampling only ever sees the endpoints.
//
// The player sprints for the door, crossing slow tiles, while the lock charges
// during the single light pulse. Pushing the disc is exercised in save A to
// show how a player can manufacture extra phase offset.

import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { TAU, norm } from '../src/math.js';
import { runSim } from '../src/engine.js';
import { configWith } from '../src/config.js';

const here = dirname(fileURLToPath(import.meta.url));
const outDir = resolve(here, '..', 'saves');
mkdirSync(outDir, { recursive: true });

const TOWER_THETA0 = Math.PI; // tower slit faces away, reaches lock at t=6
const ROOM_THETA0 = 0;

const common = {
  towerTheta0: TOWER_THETA0,
  roomTheta0: ROOM_THETA0,
  gearRatio: 2,
};

// Save A: adaptive run with a real mid-run intersection.
const actionsA = [
  { t: 0, type: 'move', dir: 1 },
  // A short disc push adds room-clock offset, then release; the player keeps
  // running. The push segment still keeps its analytic events.
  { t: 3.0, type: 'push', on: true },
  { t: 3.4, type: 'push', on: false },
  { t: 9.0, type: 'move', dir: 0 },
];
const saveA = runSim(configWith(common), actionsA, {
  mode: 'adaptive',
  strategy: 'analytic',
});
saveA.label = 'save-adaptive-mid-intersection';

// Same run re-solved with shortened steps near the crossing, for comparison.
const saveAFine = runSim(configWith(common), actionsA, {
  mode: 'adaptive',
  strategy: 'fine',
});
saveAFine.label = 'save-adaptive-fine-step';

// Save B: fixed-step run, gear 1, no interior intersection.
const actionsB = [
  { t: 0, type: 'move', dir: 1 },
  { t: 9.0, type: 'move', dir: 0 },
];
const saveB = runSim(configWith({ ...common, gearRatio: 1 }), actionsB, {
  mode: 'fixed',
});
saveB.label = 'save-fixed-endpoint-only';

function write(name, data) {
  const path = resolve(outDir, name);
  writeFileSync(path, JSON.stringify(data, null, 2) + '\n');
  console.log('wrote', path);
}
write('save-a-adaptive.json', saveA);
write('save-a-fine-step.json', saveAFine);
write('save-b-fixed.json', saveB);

// Verification summary printed for the generator log.
const a = saveA.result;
const b = saveB.result;
const dTower = Math.abs(norm(a.towerThetaEnd) - norm(b.towerThetaEnd));
const dRoom = Math.abs(norm(a.roomThetaEnd) - norm(b.roomThetaEnd));
console.log('\n--- paired-save check ---');
console.log('endpoint tower angle delta:', dTower.toExponential(2));
console.log('endpoint room  angle delta:', dRoom.toExponential(2));
console.log('A interior slit crossings:', a.slitCrossings.filter((e) => e.t > 1e-6 && e.t < saveA.config.duration - 1e-6).length);
console.log('B interior slit crossings:', b.slitCrossings.length);
console.log('A wall recorded lit duration (s):', a.wall.totalLitDuration.toFixed(4));
console.log('B wall recorded lit duration (s):', b.wall.totalLitDuration.toFixed(4));
console.log('A analytic solver jumps:', a.solverLog.filter((s) => s.choice === 'analytic-intersection').length);
console.log('A fine solver shrinks:', saveAFine.result.solverLog.filter((s) => s.choice === 'shrink-step').length);
console.log('A outcome:', a.outcome, '| final side:', a.finalSide);
console.log('B outcome:', b.outcome, '| final side:', b.finalSide);
