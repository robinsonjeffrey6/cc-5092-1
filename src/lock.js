// Lock core energy and the door bolt hysteresis.
//
// While the lock core is lit the core charges at rate `chargeRate`; otherwise
// it leaks at rate `leakRate`. The bolt only moves on thresholds:
//   - closed -> open  when energy rises to `openThreshold`
//   - open   -> closed when energy falls to `closeThreshold` (< open)
// This split threshold is what makes the player race against the dark band.

import { clamp } from './math.js';

export function makeLock(params) {
  return {
    energy: params.initialEnergy ?? 0,
    open: false,
    chargeRate: params.chargeRate,
    leakRate: params.leakRate,
    openThreshold: params.openThreshold,
    closeThreshold: params.closeThreshold,
    capacity: params.capacity,
  };
}

// Advance energy across a uniformly lit (or uniformly dark) interval [t, t+dt].
// Returns the exact time of the first threshold crossing inside it, or null.
export function advanceLock(lock, dt, lit) {
  if (dt <= 0) return null;
  const rate = lit ? lock.chargeRate : -lock.leakRate;
  const start = lock.energy;
  const target = lock.open ? lock.closeThreshold : lock.openThreshold;

  let cross = null;
  if (rate > 0 && !lock.open && start < target) {
    cross = (target - start) / rate;
  } else if (rate < 0 && lock.open && start > target) {
    cross = (start - target) / lock.leakRate;
  }
  if (cross !== null && cross <= dt + 1e-12) {
    lock.energy = target;
    lock.open = !lock.open;
    return Math.min(cross, dt);
  }
  lock.energy = clamp(start + rate * dt, 0, lock.capacity);
  return null;
}
