// The wall keeps its own physical record of the run: a strip of light/dark
// samples at fixed resolution, exactly as a real light-sensitive strip would
// see. The pass duration must be recoverable from THIS record alone, not from
// the analytic clock model — that is what makes the inverse calculation honest.

export function makeWall(duration, resolution = 0.01) {
  const n = Math.ceil(duration / resolution);
  return {
    resolution,
    // One sample per band; sample i covers [i*res, (i+1)*res).
    bands: new Uint8Array(n),
  };
}

// Record the lit state observed at sample time t (mid-band sampling).
export function markSample(wall, t, lit) {
  const i = Math.floor(t / wall.resolution);
  if (i >= 0 && i < wall.bands.length) wall.bands[i] = lit ? 1 : 0;
}

// Reconstruct lit intervals from the recorded bands. A run of 1s becomes an
// interval spanning those bands; adjacent runs stay separate so individual
// light pulses can be timed.
export function recordedLitIntervals(wall) {
  const out = [];
  let start = null;
  for (let i = 0; i < wall.bands.length; i++) {
    if (wall.bands[i] === 1 && start === null) start = i * wall.resolution;
    if (wall.bands[i] === 0 && start !== null) {
      out.push([start, i * wall.resolution]);
      start = null;
    }
  }
  if (start !== null) out.push([start, wall.bands.length * wall.resolution]);
  return out;
}

// Inverse calculation: total time the stone door actually admitted light,
// derived purely from the wall's recorded bands.
export function recordedLightDuration(wall) {
  return recordedLitIntervals(wall).reduce((s, [a, b]) => s + (b - a), 0);
}

export function wallSummary(wall) {
  const intervals = recordedLitIntervals(wall);
  return {
    resolution: wall.resolution,
    bandCount: wall.bands.length,
    // The physical light/dark strip itself, persisted so an external verifier
    // can invert the pass duration without trusting the clock model.
    bands: Array.from(wall.bands),
    litBands: wall.bands.reduce((s, b) => s + b, 0),
    intervals,
    totalLitDuration: recordedLightDuration(wall),
  };
}
