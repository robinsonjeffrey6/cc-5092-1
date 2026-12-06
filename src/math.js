// Circular / angular primitives used by the world-clock shadow door.
// All angles are radians unless a name says "Deg". The reference point on the
// wall (the lock core) sits at angle 0.

export const TAU = Math.PI * 2;

export function deg(x) {
  return (x * 180) / Math.PI;
}

export function rad(x) {
  return (x * Math.PI) / 180;
}

export function norm(a) {
  a = a % TAU;
  if (a < 0) a += TAU;
  return a;
}

// Signed shortest difference from a to b, in (-PI, PI].
export function shortestDelta(a, b) {
  let d = (b - a) % TAU;
  if (d > Math.PI) d -= TAU;
  if (d <= -Math.PI) d += TAU;
  return d;
}

// Is point p inside the circular arc [center - half, center + half]?
// Arcs are always narrower than PI here, which keeps this test unambiguous.
export function arcContains(center, half, p) {
  return Math.abs(shortestDelta(center, p)) <= half + 1e-12;
}

// Merge a sorted list of [start, end] intervals, merging overlaps/touches.
export function mergeIntervals(intervals) {
  const sorted = intervals
    .filter(([s, e]) => e > s)
    .sort((a, b) => a[0] - b[0]);
  const out = [];
  for (const iv of sorted) {
    const last = out[out.length - 1];
    if (last && iv[0] <= last[1] + 1e-12) {
      if (iv[1] > last[1]) last[1] = iv[1];
    } else {
      out.push([iv[0], iv[1]]);
    }
  }
  return out;
}

export function clamp(x, lo, hi) {
  return Math.min(hi, Math.max(lo, x));
}
