import { TAU, deg, shortestDelta } from './math.js';
import { DEFAULT_CONFIG, configWith } from './config.js';
import { runSim } from './engine.js';
import { recordedLitIntervals, recordedLightDuration } from './wall.js';

const $ = (id) => document.getElementById(id);
const scene = $('scene');
const wallCv = $('wall');
const ctx = scene.getContext('2d');
const wctx = wallCv.getContext('2d');

// Whole-number ratios return to identical endpoint angles; expose a range so
// the player can change ONE gear and immediately see the run become impossible.
const GEARS = [1, 2, 3, 4];
for (const g of GEARS) {
  const o = document.createElement('option');
  o.value = String(g);
  o.textContent = `${g}:1`;
  $('gear').appendChild(o);
}
$('gear').value = String(DEFAULT_CONFIG.gearRatio);

let live = null; // current run result
let liveConfig = DEFAULT_CONFIG;
let liveActions = [];
let replayIdx = 0;
let replayTimer = null;

function buildActions() {
  // Default reproducible sprint: run for the door, add one full-turn disc push,
  // then stop. Key presses append to a copy of this list before re-running.
  return [
    { t: 0, type: 'move', dir: 1 },
    { t: 3.0, type: 'push', on: true },
    { t: 3.4, type: 'push', on: false },
    { t: 9.0, type: 'move', dir: 0 },
  ];
}

function run(actions, cfgOverrides = {}) {
  stopReplay();
  liveConfig = configWith({ ...cfgOverrides, gearRatio: Number($('gear').value) });
  liveActions = actions;
  const mode = $('mode').value;
  const strategy = $('strategy').value;
  live = runSim(liveConfig, actions, { mode, strategy });
  replayIdx = live.result.trajectory.length - 1;
  render();
  showVerdict(live);
  fillLog(live);
  $('saveInfo').textContent = `端点 α=${live.result.towerThetaEnd.toFixed(4)} β=${live.result.roomThetaEnd.toFixed(4)} · 模式 ${mode}/${strategy}`;
}

function showVerdict(r) {
  const v = $('verdict');
  v.style.display = 'block';
  const ok = r.result.outcome.startsWith('passed');
  v.className = `verdict ${ok ? 'good' : 'bad'}`;
  const drop = r.result.boltDrops[r.result.boltDrops.length - 1];
  let detail = '';
  if (!ok) {
    // Explain concretely why this gear made the door impossible.
    const lit = r.result.wall.totalLitDuration;
    const need = r.config.openThreshold / r.config.chargeRate;
    detail = `<br>墙上实测通光 ${lit.toFixed(3)}s，开闩至少需要 ${need.toFixed(3)}s 连续亮。`;
    if (drop && !drop.crossed) {
      detail += `<br>门闩于 ${drop.t.toFixed(2)}s 落下时角色在 x=${drop.playerX.toFixed(2)}，未过门槛 x=${drop.thresholdX}。`;
    } else if (lit <= 0) {
      detail += '<br>两缝从不在锁点重合，锁芯始终无光照。';
    }
  }
  v.innerHTML = `<b>${ok ? '穿门成功' : '这一局来不及过门'}</b> · ${r.result.reason}${detail}`;
}

function fillLog(r) {
  const lines = [];
  for (const s of r.result.solverLog) {
    if (s.choice === 'jump') continue;
    if (s.choice === 'fixed-sample') { lines.push(`t=${s.t.toFixed(3)} 固定采样步 ${s.step.toFixed(3)}s`); continue; }
    lines.push(`t=${s.t.toFixed(3)} ${s.choice === 'analytic-intersection' ? '解析跳到相交' : '缩短步长'} → ${s.step.toFixed(4)}s`);
  }
  for (const e of r.result.events) {
    if (e.kind === 'bolt') lines.push(`t=${e.t.toFixed(3)} 门闩 ${e.detail.action === 'rise' ? '抬起' : '落下'}`);
    if (e.kind === 'end') lines.push(`t=${e.t.toFixed(3)} 结束：${e.detail.outcome}`);
  }
  $('log').innerHTML = lines.map((l) => `<div>${l}</div>`).join('') || '<div>（无近交会事件，全部空白跳算）</div>';
}

function xToPx(x, w) {
  return 24 + (x / liveConfig.roomLength) * (w - 48);
}

function drawDisc(cx, cy, radius, angle, half, color) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.beginPath();
  ctx.arc(0, 0, radius, 0, TAU);
  ctx.fillStyle = '#141a21';
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#46525f';
  ctx.stroke();
  // slit: an arc wedge pointing at `angle`, width 2*half
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.arc(0, 0, radius, angle - half, angle + half);
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
  // reference tick toward wall point 0 (up)
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(0, -radius);
  ctx.strokeStyle = '#5b6773';
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.restore();
}

function render() {
  const W = scene.width, H = scene.height;
  ctx.clearRect(0, 0, W, H);
  const traj = live ? live.result.trajectory : [];
  const snap = traj[Math.min(replayIdx, traj.length - 1)];

  // corridor
  const floorY = H - 70;
  ctx.fillStyle = '#0a0d11';
  ctx.fillRect(0, floorY, W, H - floorY);
  ctx.strokeStyle = '#2b333d';
  ctx.beginPath();
  ctx.moveTo(0, floorY);
  ctx.lineTo(W, floorY);
  ctx.stroke();

  // slow tiles
  for (const [a, b] of liveConfig.slowTiles) {
    ctx.fillStyle = 'rgba(58,110,165,.35)';
    ctx.fillRect(xToPx(a, W), floorY, xToPx(b, W) - xToPx(a, W), H - floorY);
    ctx.fillStyle = '#7fb0dd';
    ctx.font = '10px monospace';
    ctx.fillText('减速砖', xToPx(a, W) + 4, floorY + 14);
  }

  // threshold and door
  const thPx = xToPx(liveConfig.thresholdX, W);
  const doorPx = xToPx(liveConfig.doorX, W);
  ctx.strokeStyle = '#e0b341';
  ctx.setLineDash([5, 4]);
  ctx.beginPath();
  ctx.moveTo(thPx, floorY - 90);
  ctx.lineTo(thPx, H);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.fillStyle = '#e0b341';
  ctx.font = '11px monospace';
  ctx.fillText('门槛', thPx - 12, floorY - 96);

  // door slab + bolt
  const boltOpen = snap ? snap.boltOpen : false;
  ctx.fillStyle = boltOpen ? 'rgba(76,175,125,.25)' : '#26303a';
  ctx.fillRect(doorPx - 6, floorY - 96, 12, 96);
  ctx.strokeStyle = boltOpen ? '#4caf7d' : '#e0604f';
  ctx.strokeRect(doorPx - 6, floorY - 96, 12, 96);
  ctx.fillStyle = boltOpen ? '#4caf7d' : '#e0604f';
  ctx.fillText(boltOpen ? '门闩抬起' : '门闩落下', doorPx - 28, floorY - 104);

  // lock core on the wall above the door, lit when both slits align
  const lit = snap ? snap.lit : false;
  ctx.beginPath();
  ctx.arc(doorPx, floorY - 118, 9, 0, TAU);
  ctx.fillStyle = lit ? '#ffd76a' : '#3a2f16';
  ctx.fill();
  ctx.strokeStyle = '#e0b341';
  ctx.stroke();

  // two clocked discs: tower mirror (top-left) and door disc (near door)
  drawDisc(90, 90, 52, snap ? snap.towerTheta : liveConfig.towerTheta0, liveConfig.towerHalf, '#7fb0dd');
  drawDisc(doorPx - 70, 90, 46, snap ? snap.roomTheta : liveConfig.roomTheta0, liveConfig.roomHalf, '#e0b341');
  ctx.fillStyle = '#8a94a0';
  ctx.font = '11px monospace';
  ctx.fillText('塔顶转镜 α', 50, 158);
  ctx.fillText('门前石盘 β', doorPx - 110, 150);

  // light beam when lit
  if (lit) {
    ctx.strokeStyle = 'rgba(255,215,106,.7)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(90, 90);
    ctx.lineTo(doorPx, floorY - 118);
    ctx.stroke();
    ctx.lineWidth = 1;
  }

  // player
  if (snap) {
    const px = xToPx(snap.playerX, W);
    ctx.beginPath();
    ctx.arc(px, floorY - 12, 9, 0, TAU);
    ctx.fillStyle = snap.side === 'far' ? '#4caf7d' : '#d8dee6';
    ctx.fill();
    ctx.fillStyle = '#0a0d11';
    ctx.font = 'bold 10px monospace';
    ctx.fillText(snap.side === 'far' ? '远' : '室', px - 4, floorY - 8);
  }

  updateStats(snap);
  drawWall();
}

function updateStats(snap) {
  if (!snap) return;
  $('clock').textContent = `${snap.t.toFixed(2)} s`;
  $('aAng').textContent = `${deg(snap.towerTheta).toFixed(1)}°`;
  $('bAng').textContent = `${deg(snap.roomTheta).toFixed(1)}°`;
  const rel = Math.abs(deg(shortestDelta(snap.roomTheta, snap.towerTheta)));
  $('rel').textContent = `${rel.toFixed(1)}° ${rel <= deg(liveConfig.towerHalf + liveConfig.roomHalf) ? '（缝相交）' : ''}`;
  const pct = (snap.energy / liveConfig.capacity) * 100;
  $('energyBar').style.width = `${pct}%`;
  $('energy').textContent = `${snap.energy.toFixed(1)} / ${liveConfig.capacity}`;
  $('bolt').textContent = snap.boltOpen ? '抬起（可穿）' : '落下';
  $('pos').textContent = `x=${snap.playerX.toFixed(2)} · ${snap.side === 'far' ? '远侧' : '房间侧'}`;
  const pill = $('pushState');
  pill.textContent = snap.pushing ? '推盘中' : '未推';
  pill.className = `pill ${snap.pushing ? 'on' : ''}`;
}

function drawWall() {
  const W = wallCv.width, H = wallCv.height;
  wctx.clearRect(0, 0, W, H);
  if (!live) return;
  const wall = live.result.wall;
  const n = wall.bandCount;
  const bw = W / n;
  for (let i = 0; i < n; i++) {
    wctx.fillStyle = wall.bands[i] ? '#ffd76a' : '#1a2129';
    wctx.fillRect(i * bw, 8, Math.ceil(bw), H - 16);
  }
  wctx.strokeStyle = '#2b333d';
  wctx.strokeRect(0, 8, W, H - 16);
  wctx.fillStyle = '#8a94a0';
  wctx.font = '11px monospace';
  const iv = recordedLitIntervals({ resolution: wall.resolution, bands: Uint8Array.from(wall.bands) });
  const dur = recordedLightDuration({ resolution: wall.resolution, bands: Uint8Array.from(wall.bands) });
  $('litDur').textContent = `${dur.toFixed(3)} s（由 ${wall.litBands} 条亮带反算）`;
  $('bandInfo').textContent = `${iv.length} 个亮脉冲 · 每条 ${wall.resolution}s · 共 ${n} 带`;
}

function stopReplay() {
  if (replayTimer) clearInterval(replayTimer);
  replayTimer = null;
}

function startReplay() {
  if (!live) return;
  stopReplay();
  replayIdx = 0;
  replayTimer = setInterval(() => {
    replayIdx++;
    if (replayIdx >= live.result.trajectory.length) {
      stopReplay();
      replayIdx = live.result.trajectory.length - 1;
    }
    render();
  }, 120);
}

// A diagnostic runner that explains a failed gear without drawing a player.
function explainGear() {
  run(buildActions());
}

$('run').onclick = () => run(buildActions());
$('reset').onclick = () => { stopReplay(); live = null; replayIdx = 0; render(); $('verdict').style.display = 'none'; $('log').innerHTML = ''; };
$('replay').onclick = startReplay;
$('step').onclick = () => {
  if (!live) run(buildActions());
  else { replayIdx = Math.min(replayIdx + 1, live.result.trajectory.length - 1); render(); }
};
$('retryGear').onclick = explainGear;
$('mode').onchange = () => live && run(buildActions());
$('strategy').onchange = () => live && run(buildActions());
$('gear').onchange = () => live && run(buildActions());

$('loadA').onclick = async () => {
  const r = await (await fetch('./saves/save-a-adaptive.json')).json();
  live = r; liveConfig = configWith(r.config); replayIdx = r.result.trajectory.length - 1;
  $('gear').value = String(r.config.gearRatio);
  render(); showVerdict(r); fillLog(r);
};
$('loadB').onclick = async () => {
  const r = await (await fetch('./saves/save-b-fixed.json')).json();
  live = r; liveConfig = configWith(r.config); replayIdx = r.result.trajectory.length - 1;
  $('gear').value = String(r.config.gearRatio);
  render(); showVerdict(r); fillLog(r);
};
$('export').onclick = () => {
  if (!live) return;
  const blob = new Blob([JSON.stringify(live, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'shadow-door-run.json';
  a.click();
};

// Live controls append timestamped actions to the default script, then re-run
// immediately so the player sees the changed outcome.
function withExtraAction(action) {
  const actions = buildActions();
  actions.push({ t: 2.0, ...action });
  run(actions.sort((a, b) => a.t - b.t));
}

window.addEventListener('keydown', (e) => {
  if (e.repeat) return;
  if (e.key === 'ArrowRight') withExtraAction({ type: 'move', dir: 1 });
  else if (e.key === 'ArrowLeft') withExtraAction({ type: 'move', dir: -1 });
  else if (e.key === ' ') { e.preventDefault(); withExtraAction({ type: 'push', on: true }); }
  else if (e.key.toLowerCase() === 's') $('step').click();
});
window.addEventListener('keyup', (e) => {
  if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') withExtraAction({ type: 'move', dir: 0 });
  if (e.key === ' ') withExtraAction({ type: 'push', on: false });
});

// initial paint with an example run
run(buildActions());
