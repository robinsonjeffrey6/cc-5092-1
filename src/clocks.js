// The two clock-driven pieces of the mechanism:
//   - the tower mirror (world clock): its narrow slit angle is alpha(t)
//   - the hollow stone disc in front of the door (room clock): beta(t)
// Light reaches the lock core only when BOTH slits cover the wall point at 0.
//
// A run is split into segments. Inside a segment the player is not actively
// pushing the disc, so both angles rotate uniformly and every light event has a
// closed-form time. Pushing the disc adds a constant angular offset to beta for
// all later segments (the disc is heavy and stays where it was pushed to).

import { TAU, norm, arcContains, mergeIntervals } from './math.js';

// Uniform motion description on a segment: angle(t) = theta0 + omega * (t-t0).
export function makeMotion(t0, theta0, omega) {
  return { t0, theta0, omega };
}

export function angleAt(m, t) {
  return m.theta0 + m.omega * (t - m.t0);
}

// True when the slit described by motion m with half-width half covers point 0.
export function slitCoversZero(m, half, t) {
  return arcContains(norm(angleAt(m, t)), half, 0);
}

// Times inside [t0, t1] when this slit starts/stops covering point 0.
// Returns events [{t, edge: 'enter'|'exit'}] sorted by time.
export function slitZeroEvents(m, half, t0, t1) {
  const events = [];
  // Slit boundary sweeps past point 0 at these target angles; expand the
  // arithmetic sequence to cover the whole query window.
  const all = (target, edge) => {
    if (Math.abs(m.omega) < 1e-15) return;
    const base = (target - (m.theta0 - m.omega * m.t0)) / m.omega;
    const period = TAU / Math.abs(m.omega);
    let k = Math.floor((t0 - base) / period) - 1;
    for (; k < Math.ceil((t1 - base) / period) + 2; k++) {
      const t = base + k * period;
      if (t >= t0 - 1e-12 && t <= t1 + 1e-12) {
        events.push({ t: Math.max(t0, Math.min(t1, t)), edge });
      }
    }
  };
  all(-half, 'enter');
  all(half, 'exit');
  // When omega is negative the naming flips: entering the arc happens at +half.
  if (m.omega < 0) {
    for (const e of events) e.edge = e.edge === 'enter' ? 'exit' : 'enter';
  }
  events.sort((a, b) => a.t - b.t);
  // Deduplicate events that landed on the same boundary.
  const out = [];
  for (const e of events) {
    const last = out[out.length - 1];
    if (last && Math.abs(last.t - e.t) < 1e-10) continue;
    out.push(e);
  }
  return out;
}

// Intervals inside [t0, t1] during which the lock core is lit: both slits
// cover point 0 at the same time.
export function lightIntervals(tower, room, towerHalf, roomHalf, t0, t1) {
  const ev = [
    ...slitZeroEvents(tower, towerHalf, t0, t1),
    ...slitZeroEvents(room, roomHalf, t0, t1),
  ];
  // Boundary times only; state on each open segment between boundaries is
  // constant, so sampling its midpoint is exact and immune to event ordering
  // when the two slits share a boundary instant.
  const bounds = [
    t0,
    ...[...new Set(ev.map((e) => +e.t.toFixed(12)))].sort((a, b) => a - b),
    t1,
  ];

  const intervals = [];
  let lit = false;
  let start = null;
  for (let i = 0; i < bounds.length - 1; i++) {
    const a = bounds[i];
    const b = bounds[i + 1];
    if (b - a <= 1e-12) continue;
    const mid = (a + b) / 2;
    const now =
      slitCoversZero(tower, towerHalf, mid) && slitCoversZero(room, roomHalf, mid);
    if (now && !lit) start = a;
    if (!now && lit) {
      intervals.push([start, a]);
      start = null;
    }
    lit = now;
  }
  if (lit) intervals.push([start, t1]);
  return mergeIntervals(intervals);
}

// Exact intersection times of the two NARROW slits with each other (not with
// point 0). The slits overlap whenever |shortestDelta(alpha, beta)| <=
// towerHalf + roomHalf. alpha-beta rotates uniformly at relative speed
// dOmega, so the entry/exit times are arithmetic sequences.
export function slitIntersectionEvents(tower, room, towerHalf, roomHalf, t0, t1) {
  const width = towerHalf + roomHalf;
  // Unwrapped relative angle r(t) = alpha(t) - beta(t), linear in t.
  const r0 = angleAt(tower, t0) - angleAt(room, t0);
  const dOmega = tower.omega - room.omega;
  const events = [];
  if (Math.abs(dOmega) < 1e-15) {
    const wrapped = ((r0 + Math.PI) % TAU + TAU) % TAU - Math.PI;
    const inside = Math.abs(wrapped) <= width + 1e-12;
    return { inside, events: inside ? [{ t: t0, edge: 'enter' }, { t: t1, edge: 'exit' }] : [] };
  }
  // |wrap(r)| = width at r = 2*PI*k +/- width. Generate each boundary's
  // arithmetic sequence and name enter/exit by direction of travel.
  const period = TAU / Math.abs(dOmega);
  const pushFamily = (sign, edgeIfPositive) => {
    // First time (relative to t0) solving r0 + dOmega*dt = sign*width.
    const base = (sign * width - r0) / dOmega;
    const edge = dOmega > 0 ? edgeIfPositive : edgeIfPositive === 'enter' ? 'exit' : 'enter';
    const k0 = Math.floor(-base / period) - 1;
    const k1 = Math.ceil((t1 - t0 - base) / period) + 1;
    for (let k = k0; k <= k1; k++) {
      const t = t0 + base + k * period;
      if (t >= t0 - 1e-12 && t <= t1 + 1e-12) {
        events.push({ t: Math.max(t0, Math.min(t1, t)), edge });
      }
    }
  };
  // With positive dOmega the relative angle grows into the arc at -width and
  // leaves it at +width.
  pushFamily(-1, 'enter');
  pushFamily(+1, 'exit');
  events.sort((a, b) => a.t - b.t);
  const wrapped = ((r0 + Math.PI) % TAU + TAU) % TAU - Math.PI;
  const inside = Math.abs(wrapped) <= width + 1e-12;
  return { inside, events };
}
