// Default tuning for the world-clock shadow door room.
// Geometry is a top-down corridor measured in metres; the door/threshold run
// along the x axis, with the room on the left (-1 side) and the far side on the
// right (+1 side).

import { TAU } from './math.js';

export const DEFAULT_CONFIG = Object.freeze({
  duration: 12, // simulated seconds per run

  // Clockwork. World clock drives the tower mirror; room clock speed is
  // world speed * gearRatio. PI/6 rad/s gives exactly one tower turn per run,
  // so whole-number gear ratios return to identical sampled endpoint angles.
  worldOmega: Math.PI / 6, // rad/s, tower mirror
  gearRatio: 2, // room clock teeth ratio (replaceable between runs)
  towerTheta0: Math.PI,
  roomTheta0: 0,

  // Narrow slits carved into the two discs (half-widths, radians).
  towerHalf: 0.05,
  roomHalf: 0.08,

  // Lock core charge/leak model. A single 0.16 s pulse charges ~22 energy, so
  // the open threshold sits inside one pulse; the leak window is the crossing
  // race the player must win.
  capacity: 100,
  initialEnergy: 0,
  chargeRate: 140, // energy per lit second
  leakRate: 45, // energy per dark second
  openThreshold: 15,
  closeThreshold: 6,

  // Corridor. The threshold is close enough that a sprinting player can reach
  // it during the leak window after the single mid-run pulse.
  roomLength: 9,
  startX: 1,
  doorX: 7.5,
  thresholdX: 6,
  playerSpeed: 1.5,
  slowFactor: 0.3,
  slowTiles: [
    [3.2, 4.6],
    [5.0, 5.6],
  ],

  // Pushing the stone disc rotates it while the player holds it. Tuned so a
  // 0.4 s push adds exactly one full turn and leaves endpoint phases intact.
  pushRate: TAU / 0.4, // rad/s added to room angle while pushing

  // Adaptive solver: when a light event is closer than this, the player must
  // either take the analytic intersection time or shrink the step to <= fineDt.
  eventProximity: 0.15,
  fineDt: 0.005,
  coarseDt: 0.1,
});

export function configWith(overrides) {
  return Object.freeze({ ...DEFAULT_CONFIG, ...overrides });
}
