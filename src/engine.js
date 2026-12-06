// Simulation engine for the shadow door.
//
// Two integrators share the same physics:
//   mode 'adaptive' — empty time is jumped analytically. When a light/slit
//     event is near, the player picks solver strategy:
//       'analytic' jump straight to the exact intersection time, or
//       'fine'     shrink the step until it is <= config.fineDt.
//   mode 'fixed'    — constant coarse steps (the sampling-endpoint save).
//
// Actions are issued ahead of time:
//   {t, type:'move', dir:-1|0|1}
//   {t, type:'push', on:true|false}
// Every action closes the current uniform segment and opens a new one, so
// inside each segment both clock angles rotate uniformly.

import { norm, clamp } from './math.js';
import {
  makeMotion,
  angleAt,
  lightIntervals,
  slitIntersectionEvents,
} from './clocks.js';
import { makeLock, advanceLock } from './lock.js';
import { makeWall, markSample, wallSummary } from './wall.js';

export function createState(config) {
  return {
    t: 0,
    towerTheta: config.towerTheta0,
    roomTheta: config.roomTheta0,
    playerX: config.startX,
    moveDir: 0,
    pushing: false,
    lock: makeLock(config),
    wall: makeWall(config.duration, 0.01),
    events: [],
    solverLog: [],
    slitCrossings: [],
    boltDrops: [],
    trajectory: [],
    ended: null,
    finalSide: null,
  };
}

export function snapshot(state, config, lit) {
  return {
    t: state.t,
    towerTheta: norm(state.towerTheta),
    roomTheta: norm(state.roomTheta),
    playerX: state.playerX,
    side: state.playerX >= config.thresholdX ? 'far' : 'room',
    energy: state.lock.energy,
    boltOpen: state.lock.open,
    pushing: state.pushing,
    lit: !!lit,
  };
}

function roomOmega(config, state) {
  return (
    config.worldOmega * config.gearRatio +
    (state.pushing ? config.pushRate : 0)
  );
}

function speedAt(config, x) {
  for (const [a, b] of config.slowTiles) {
    if (x >= a && x <= b) return config.playerSpeed * config.slowFactor;
  }
  return config.playerSpeed;
}

// Integrate lock energy over [t0,t1] given the exact lit intervals inside it,
// recording every bolt movement.
function integrateLock(state, config, t0, t1, litIv) {
  let cursor = t0;
  let ivIdx = 0;
  while (cursor < t1 - 1e-12) {
    while (ivIdx < litIv.length && litIv[ivIdx][1] <= cursor + 1e-12) ivIdx++;
    const iv = ivIdx < litIv.length ? litIv[ivIdx] : null;
    const litNow = iv !== null && iv[0] <= cursor + 1e-12 && iv[1] > cursor;
    const nextSwitch = iv
      ? litNow
        ? iv[1]
        : Math.max(iv[0], cursor)
      : t1;
    const end = Math.min(nextSwitch, t1);
    let remain = end - cursor;
    while (remain > 1e-12) {
      const wasOpen = state.lock.open;
      const cross = advanceLock(state.lock, remain, litNow);
      if (cross === null) break;
      const crossT = cursor + cross;
      remain -= cross;
      cursor = crossT;
      if (state.lock.open && !wasOpen) {
        state.events.push({ t: crossT, kind: 'bolt', detail: { action: 'rise' } });
      } else if (!state.lock.open && wasOpen) {
        const crossed = state.playerX >= config.thresholdX;
        const detail = {
          action: 'drop',
          playerX: state.playerX,
          thresholdX: config.thresholdX,
          crossed,
        };
        state.boltDrops.push({ t: crossT, ...detail });
        state.events.push({ t: crossT, kind: 'bolt', detail });
        if (!crossed && state.ended === null) {
          state.ended = {
            t: crossT,
            outcome: 'locked-out',
            reason: 'bolt fell while the player was still on the room side',
          };
        } else if (crossed) {
          // Successful crossing: stop the run the instant the bolt lands.
          state.ended = {
            t: crossT,
            outcome: 'passed-before-shut',
            reason: 'cleared the threshold before the bolt dropped',
          };
        }
      }
      if (state.ended) return;
    }
    cursor = end;
  }
}

function recordWall(state, config, t0, t1, litIv) {
  const r = state.wall.resolution;
  const i0 = Math.floor(t0 / r);
  const i1 = Math.ceil(t1 / r);
  for (let i = i0; i <= i1; i++) {
    const mid = (i + 0.5) * r;
    if (mid < t0 - 1e-12 || mid > t1 + 1e-12) continue;
    const lit = litIv.some(([a, b]) => mid >= a && mid < b);
    markSample(state.wall, mid, lit);
  }
}

function movePlayer(state, config, dt) {
  if (state.moveDir === 0) return;
  let remain = dt;
  while (remain > 1e-12) {
    const v = speedAt(config, state.playerX) * state.moveDir;
    let boundary = null;
    for (const [a, b] of config.slowTiles) {
      for (const edge of [a, b]) {
        if (v > 0 && edge > state.playerX + 1e-12)
          boundary = boundary === null ? edge : Math.min(boundary, edge);
        if (v < 0 && edge < state.playerX - 1e-12)
          boundary = boundary === null ? edge : Math.max(boundary, edge);
      }
    }
    let stepDt = remain;
    if (boundary !== null)
      stepDt = Math.min(stepDt, Math.abs(boundary - state.playerX) / Math.abs(v));
    state.playerX = clamp(state.playerX + v * stepDt, 0, config.roomLength);
    remain -= stepDt;
    if (boundary !== null && remain > 1e-12 && Math.abs(state.playerX - boundary) < 1e-9) {
      state.playerX += Math.sign(v) * 1e-9;
    }
  }
}

function doAction(state, a) {
  if (a.type === 'move') state.moveDir = a.dir;
  if (a.type === 'push') state.pushing = a.on;
  state.events.push({ t: a.t, kind: 'action', detail: a });
}

// Advance one uniform room-clock segment until the next action or run end.
function runSegment(state, config, actions, mode, strategy) {
  const segStart = state.t;
  const nextAction = actions.find((a) => a.t > segStart + 1e-12);
  const segEnd = Math.min(config.duration, nextAction ? nextAction.t : config.duration);

  const tower = makeMotion(segStart, state.towerTheta, config.worldOmega);
  const room = makeMotion(segStart, state.roomTheta, roomOmega(config, state));

  const cross = slitIntersectionEvents(
    tower, room, config.towerHalf, config.roomHalf, segStart, segEnd
  );
  for (const e of cross.events) state.slitCrossings.push({ t: e.t, edge: e.edge });

  const litIv = lightIntervals(
    tower, room, config.towerHalf, config.roomHalf, segStart, segEnd
  );
  const eventTimes = [...new Set(litIv.flatMap(([a, b]) => [a, b]))].sort((a, b) => a - b);

  if (mode === 'fixed') {
    stepFixed(state, config, actions, segEnd, litIv);
  } else {
    stepAdaptive(state, config, actions, segEnd, litIv, eventTimes, strategy);
  }

  state.towerTheta = angleAt(tower, state.t);
  state.roomTheta = angleAt(room, state.t);
}

function popDue(actions, t1) {
  const due = actions.filter((a) => a.t <= t1 + 1e-12);
  for (const a of due) {
    const i = actions.indexOf(a);
    actions.splice(i, 1);
  }
  return due;
}

function subIntervals(litIv, t0, t1) {
  return litIv
    .filter(([a, b]) => b > t0 && a < t1)
    .map(([a, b]) => [Math.max(a, t0), Math.min(b, t1)]);
}

function stepFixed(state, config, actions, segEnd, litIv) {
  while (state.t < segEnd - 1e-12 && !state.ended) {
    const t0 = state.t;
    const pending = actions.filter((a) => a.t > t0 + 1e-12 && a.t <= segEnd + 1e-12);
    const t1 = Math.min(segEnd, t0 + config.coarseDt, ...(pending.length ? [pending[0].t] : []));
    state.solverLog.push({ t: t0, choice: 'fixed-sample', step: t1 - t0, nearEvent: null });
    const sub = subIntervals(litIv, t0, t1);
    movePlayer(state, config, t1 - t0);
    integrateLock(state, config, t0, t1, sub);
    recordWall(state, config, t0, t1, sub);
    state.t = t1;
    for (const a of popDue(actions, t1)) doAction(state, a);
    state.trajectory.push(snapshot(state, config, sub.length > 0));
  }
}

function stepAdaptive(state, config, actions, segEnd, litIv, eventTimes, strategy) {
  while (state.t < segEnd - 1e-12 && !state.ended) {
    const t0 = state.t;
    const pending = actions.filter((a) => a.t > t0 + 1e-12 && a.t <= segEnd + 1e-12);
    const actionT = pending.length ? pending[0].t : Infinity;
    const nearEvent = eventTimes.find((et) => et > t0 + 1e-12 && et - t0 <= config.eventProximity);

    let dt = config.coarseDt;
    let choice = 'jump';
    if (nearEvent !== undefined) {
      if (strategy === 'analytic') {
        dt = Math.min(nearEvent - t0);
        choice = 'analytic-intersection';
      } else {
        dt = config.fineDt;
        choice = 'shrink-step';
      }
    }
    const t1 = Math.min(segEnd, t0 + dt, actionT === Infinity ? segEnd : actionT);
    state.solverLog.push({ t: t0, choice, step: t1 - t0, nearEvent: nearEvent ?? null });

    const sub = subIntervals(litIv, t0, t1);
    movePlayer(state, config, t1 - t0);
    integrateLock(state, config, t0, t1, sub);
    recordWall(state, config, t0, t1, sub);
    state.t = t1;
    for (const a of popDue(actions, t1)) doAction(state, a);
    state.trajectory.push(snapshot(state, config, sub.length > 0));
  }
}

export function runSim(config, actions, { mode = 'adaptive', strategy = 'analytic' } = {}) {
  const state = createState(config);
  const queue = [...actions].sort((a, b) => a.t - b.t);
  for (const a of popDue(queue, 0)) doAction(state, a);
  state.trajectory.push(snapshot(state, config, false));

  let guard = 0;
  while (state.t < config.duration - 1e-12 && !state.ended && guard++ < 100000) {
    runSegment(state, config, queue, mode, strategy);
  }

  state.finalSide = state.playerX >= config.thresholdX ? 'far' : 'room';
  if (!state.ended) {
    state.ended = state.lock.open
      ? {
          t: config.duration,
          outcome: state.finalSide === 'far' ? 'passed' : 'open-but-left-behind',
          reason: 'run ended with the bolt still up',
        }
      : {
          t: config.duration,
          outcome: 'not-open',
          reason: 'the lock never stayed open long enough',
        };
  }
  state.events.push({ t: state.t, kind: 'end', detail: state.ended });

  // Endpoint angles are always sampled at the full window (t=duration). After
  // the outcome is decided the clockwork keeps turning, so extrapolate both
  // angles forward; this keeps paired saves comparable at the same endpoint.
  const baseRoomOmega = config.worldOmega * config.gearRatio;
  const towerAtEnd = state.towerTheta + config.worldOmega * (config.duration - state.t);
  const roomAtEnd = state.roomTheta + baseRoomOmega * (config.duration - state.t);

  return {
    schema: 'shadow-door-save/1',
    config: { ...config },
    mode,
    strategy,
    actions: [...actions].sort((a, b) => a.t - b.t),
    result: {
      endTime: state.t,
      outcome: state.ended.outcome,
      reason: state.ended.reason,
      finalSide: state.finalSide,
      finalPlayerX: state.playerX,
      towerThetaEnd: norm(towerAtEnd),
      roomThetaEnd: norm(roomAtEnd),
      towerThetaAtOutcome: norm(state.towerTheta),
      roomThetaAtOutcome: norm(state.roomTheta),
      towerTurns: towerAtEnd,
      roomTurns: roomAtEnd,
      boltOpen: state.lock.open,
      energyEnd: state.lock.energy,
      boltDrops: state.boltDrops,
      slitCrossings: state.slitCrossings,
      solverLog: state.solverLog,
      events: state.events,
      trajectory: state.trajectory,
      wall: wallSummary(state.wall),
    },
  };
}
