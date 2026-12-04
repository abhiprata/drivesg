import * as THREE from 'three';
import './style.css';
import { loadMap } from './map/loader.js';
import { RoadGraph, LANE_W } from './world/graph.js';
import { SignalSystem } from './world/signals.js';
import { buildWorld } from './world/build.js';
import { CarPhysics } from './car/physics.js';
import { createCar } from './car/model.js';
import { Traffic } from './traffic/ai.js';
import { Input } from './input.js';
import { RuleMonitor } from './rules.js';
import { SIGNS } from './lessons/signs.js';
import { makeQuiz } from './lessons/quiz.js';
import { Sound } from './sound.js';

const $ = (id) => document.getElementById(id);

// ---------- settings (kept on this device) ----------
const DEFAULTS = { graphics: 'retro', traffic: 'normal', touch: 'auto', sound: 'on', camera: 'chase' };
function loadSettings() {
  try { return { ...DEFAULTS, ...JSON.parse(localStorage.getItem('drivesg-settings') || '{}') }; } catch { return { ...DEFAULTS }; }
}
function saveSettings() {
  try { localStorage.setItem('drivesg-settings', JSON.stringify(settings)); } catch { /* private mode */ }
}
const settings = loadSettings();
const isTouchDevice = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
const useTouch = () => settings.touch === 'on' || (settings.touch === 'auto' && isTouchDevice);
const TRAFFIC = { off: 0, low: 14, normal: isTouchDevice ? 24 : 36, busy: isTouchDevice ? 36 : 60 };

// ---------- renderer ----------
const canvas = $('view');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
renderer.outputColorSpace = THREE.SRGBColorSpace;
const scene = new THREE.Scene();
const SKY = new THREE.Color(0xa9c8e6);
scene.background = SKY;
scene.fog = new THREE.Fog(SKY, 120, 420);
const camera = new THREE.PerspectiveCamera(62, 1, 0.3, 700);
scene.add(new THREE.HemisphereLight(0xdfefff, 0x5d6b4a, 1.6));
const sun = new THREE.DirectionalLight(0xfff1d6, 1.9);
sun.position.set(0.5, 1, 0.35);
scene.add(sun);
scene.add(makeSky());
scene.add(camera);
const cockpit = makeCockpit();
camera.add(cockpit.group);

// A simple dashboard and steering wheel for the driver's-seat camera.
function makeCockpit() {
  const group = new THREE.Group();
  const dark = new THREE.MeshLambertMaterial({ color: 0x23262a, flatShading: true });
  const dash = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.5, 0.6), dark);
  dash.position.set(-0.45, -0.8, -0.95);
  group.add(dash);
  const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.4, 0.08), dark);
  pillar.position.set(0.62, 0.05, -0.9);
  pillar.rotation.z = -0.35;
  group.add(pillar);
  const wheel = new THREE.Group();
  wheel.add(new THREE.Mesh(new THREE.TorusGeometry(0.19, 0.025, 5, 14), dark));
  const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.035, 0.02), dark);
  wheel.add(spoke);
  const mark = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.05, 0.03), new THREE.MeshBasicMaterial({ color: 0xe8413c }));
  mark.position.y = 0.19;
  wheel.add(mark);
  wheel.position.set(0, -0.46, -0.55);
  wheel.rotation.x = -0.35;
  group.add(wheel);
  group.visible = false;
  return { group, wheel };
}

function makeSky() {
  const geo = new THREE.SphereGeometry(650, 16, 8);
  const colors = [];
  const top = new THREE.Color(0x4f86c6), hor = SKY.clone();
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const t = Math.max(0, p.getY(i) / 650);
    const c = hor.clone().lerp(top, Math.pow(t, 0.6));
    colors.push(c.r, c.g, c.b);
  }
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  const sky = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false }));
  sky.renderOrder = -20;
  sky.name = 'sky';
  return sky;
}

function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  // The retro look renders at a low resolution and lets the browser scale it up with hard pixels.
  const scale = settings.graphics === 'retro' ? Math.max(0.35, Math.min(0.55, 480 / h)) : Math.min(window.devicePixelRatio, 2);
  renderer.setPixelRatio(scale);
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.fov = w < h ? 75 : 62;
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);
resize();

// ---------- game state ----------
const input = new Input();
input.bindTouch($('touch'));
const sound = new Sound();
let game = null; // created on first drive
let running = false;
let paused = false;
let mapData = null;

const toasts = $('toasts');
function toast(text, kind = '', ms = 3200) {
  const el = document.createElement('div');
  el.className = 'toast ' + kind;
  el.textContent = text;
  toasts.prepend(el);
  while (toasts.children.length > 3) toasts.lastChild.remove();
  setTimeout(() => el.remove(), ms);
}

async function ensureGame() {
  if (game) return game;
  const status = $('load-status');
  mapData = await loadMap('sengkang', (s) => { status.textContent = s; });
  status.textContent = 'Building the town...';
  await new Promise((r) => setTimeout(r, 30));
  const graph = new RoadGraph(mapData);
  const signals = new SignalSystem(graph);
  const world = buildWorld(graph, signals, mapData, scene);
  const car = new CarPhysics();
  const view = createCar({ color: 0xe8413c, detailed: true });
  scene.add(view.group);
  const traffic = new Traffic(graph, signals, scene, TRAFFIC[settings.traffic] ?? 36);
  const rules = new RuleMonitor(graph, signals, (f) => {
    if (f.pts > 0) { toast(`${f.text}  −${f.pts}`, 'bad'); sound.beep(220, 0.18); } else toast(f.text, '');
  });
  game = { graph, signals, world, car, view, traffic, rules, indicator: null, hazard: false, blink: 0, camMode: settings.camera, camPos: new THREE.Vector3(), hudTimer: 0 };
  $('attribution').textContent = mapData.source === 'osm' ? '© OpenStreetMap contributors' : 'Practice town (real map not loaded)';
  if (mapData.source !== 'osm') toast('Real Sengkang map not loaded yet, so this is a practice town.', '', 6000);
  status.textContent = '';
  spawnPlayer(true);
  window.__drivesg = game; // handy for testing and debugging
  return game;
}

function spawnPlayer(first = false) {
  const { graph, car, rules } = game;
  let best = null, bestScore = -Infinity;
  const near = first ? null : graph.nearest(car.x, car.z, 400);
  if (near) best = { e: near.edge, s: near.s };
  else {
    for (const e of graph.edges) {
      if (e.len < 70 || e.type === 'motorway' || e.type === 'trunk') continue;
      const mid = e.pts[Math.floor(e.pts.length / 2)];
      const score = -Math.hypot(mid[0], mid[1]) + (e.type === 'residential' || e.type === 'tertiary' ? 300 : 0) + (e.oneway ? -100 : 0);
      if (score > bestScore) { bestScore = score; best = { e, s: e.len / 2 }; }
    }
  }
  if (!best) best = { e: graph.edges[0], s: 0 };
  const e = best.e;
  let dir = 1;
  if (near && !e.oneway) {
    const fx = Math.sin(car.h), fz = Math.cos(car.h);
    dir = fx * near.tx + fz * near.tz >= 0 ? 1 : -1;
  }
  const s = dir > 0 ? best.s : e.len - best.s;
  const clamped = Math.max(graph.trimStart(e, dir) + 3, Math.min(e.len - graph.trimEnd(e, dir) - 3, s));
  const p = graph.pointAt(e, dir, clamped, graph.laneOffset(e, dir, 0));
  car.reset(p.x, p.z, Math.atan2(p.hx, p.hz));
  game.indicator = null;
  if (first) rules.reset();
  game.camPos.set(p.x - p.hx * 8, 3, p.z - p.hz * 8);
}

// ---------- gears, indicators, camera ----------
const GEARS = ['P', 'R', 'N', 'D'];
function shift(target) {
  if (!game) return;
  const res = game.car.shiftTo(target, input.brake);
  if (!res.ok) toast(res.why);
}
input.on('gearP', () => shift('P'));
input.on('gearR', () => shift('R'));
input.on('gearN', () => shift('N'));
input.on('gearD', () => shift('D'));
input.on('gearUp', () => game && shift(GEARS[Math.max(0, GEARS.indexOf(game.car.gear) - 1)]));
input.on('gearDown', () => game && shift(GEARS[Math.min(3, GEARS.indexOf(game.car.gear) + 1)]));
input.on('indicatorLeft', () => { if (game) { game.indicator = game.indicator === 'left' ? null : 'left'; sound.tick(); } });
input.on('indicatorRight', () => { if (game) { game.indicator = game.indicator === 'right' ? null : 'right'; sound.tick(); } });
input.on('hazard', () => { if (game) game.hazard = !game.hazard; });
input.on('horn', () => sound.horn());
const CAMS = ['chase', 'driver', 'top'];
input.on('camera', () => {
  if (!game) return;
  game.camMode = CAMS[(CAMS.indexOf(game.camMode) + 1) % CAMS.length];
  settings.camera = game.camMode; saveSettings();
  toast(`Camera: ${game.camMode === 'driver' ? "driver's seat" : game.camMode}`, '', 1500);
});
input.on('pause', () => { if (running) setPaused(!paused); });

function setPaused(p) {
  paused = p;
  $('pause').classList.toggle('hidden', !p);
  if (!p) closeSheet();
}

// ---------- main loop ----------
const STEP = 1 / 120;
let acc = 0;
let last = performance.now();
const tmpV = new THREE.Vector3();

function frame(now) {
  requestAnimationFrame(frame);
  let dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  if (!running || !game) { renderer.render(scene, camera); return; }
  if (paused) { renderer.render(scene, camera); return; }

  input.update(dt);
  const { car, traffic, rules, signals, world } = game;
  acc += dt;
  let steps = 0;
  while (acc >= STEP && steps < 12) {
    car.step(STEP, input);
    resolveCollisions();
    acc -= STEP;
    steps++;
  }
  if (steps === 12) acc = 0;

  signals.update(dt);
  if (world.lights) {
    game.lightTimer = (game.lightTimer || 0) + dt;
    if (game.lightTimer > 0.2) { game.lightTimer = 0; world.lights.update(); }
  }
  traffic.update(dt, car);
  const ind = game.hazard ? null : game.indicator;
  const ev = rules.update(dt, car, ind);
  if (ev === 'turned' && game.indicator) game.indicator = null; // self-cancelling indicator

  // car visuals
  const v = game.view;
  v.group.position.set(car.x, 0, car.z);
  v.group.rotation.y = car.h;
  v.setWheels(car.steer, car.wheelSpin);
  game.blink = (game.blink + dt) % 0.8;
  const on = game.blink < 0.4;
  const L = (game.hazard || game.indicator === 'left') && on;
  const R = (game.hazard || game.indicator === 'right') && on;
  v.setIndicators(L, R);
  v.setBrake(car.braking);
  if (car.gear === 'R') v.setReverse(true);
  if ((game.indicator || game.hazard) && game.lastBlink !== on) { if (on) sound.tick(); }
  game.lastBlink = on;
  sound.engine(car.rpm, input.throttle);

  updateCamera(dt);
  game.hudTimer -= dt;
  if (game.hudTimer <= 0) { game.hudTimer = 0.1; updateHud(L, R); }
  renderer.render(scene, camera);
}

function resolveCollisions() {
  const { car, world, traffic, rules } = game;
  const fx = Math.sin(car.h), fz = Math.cos(car.h);
  for (const off of [1.35, -1.35]) {
    const cx = car.x + fx * off, cz = car.z + fz * off;
    const push = world.collision.push(cx, cz, 0.95);
    if (push) {
      const d = Math.hypot(push.x, push.z);
      const impact = car.collide(push.x / d, push.z / d, d);
      if (impact > 2.5) { rules.fault('collision', 'hit a building'); sound.crash(); }
    }
  }
  const hit = traffic.hitPlayer(car.x, car.z, car.h);
  if (hit) {
    const impact = car.collide(hit.nx, hit.nz, hit.depth);
    if (impact > 1.2) { rules.fault('collision', 'hit another car'); sound.crash(); }
  }
}

function updateCamera(dt) {
  const { car, view } = game;
  const fx = Math.sin(car.h), fz = Math.cos(car.h);
  view.group.visible = game.camMode !== 'driver';
  cockpit.group.visible = game.camMode === 'driver';
  if (game.camMode === 'driver') {
    cockpit.wheel.rotation.z = car.steer / 0.62 * 2.4;
    // right-hand drive: the driver sits on the right (local -x)
    const rx = -Math.cos(car.h), rz = Math.sin(car.h);
    camera.position.set(car.x + rx * 0.38 + fx * 0.1, 1.22, car.z + rz * 0.38 + fz * 0.1);
    camera.lookAt(camera.position.x + fx * 10 + car.steer * 2 * Math.cos(car.h), 1.0, camera.position.z + fz * 10 - car.steer * 2 * Math.sin(car.h));
    return;
  }
  if (game.camMode === 'top') {
    tmpV.set(car.x - fx * 6, 55, car.z - fz * 6);
    game.camPos.lerp(tmpV, Math.min(1, dt * 4));
    camera.position.copy(game.camPos);
    camera.lookAt(car.x + fx * 6, 0, car.z + fz * 6);
    return;
  }
  const back = car.gear === 'R' && car.vx < -0.5 ? -1 : 1;
  tmpV.set(car.x - fx * 7.2 * back, 2.9, car.z - fz * 7.2 * back);
  game.camPos.lerp(tmpV, 1 - Math.exp(-dt * 5));
  camera.position.copy(game.camPos);
  camera.lookAt(car.x + fx * 3, 1.1, car.z + fz * 3);
}

// ---------- HUD ----------
const mini = $('minimap');
const mctx = mini.getContext('2d');
function updateHud(L, R) {
  const { car, rules, graph } = game;
  $('speed').textContent = Math.round(car.kmh);
  const road = rules.road;
  const limit = road ? road.edge.limit : 50;
  $('limit').textContent = limit;
  $('limit').parentElement.classList.toggle('over', car.kmh > limit + 2);
  $('road-name').textContent = road ? (road.edge.name || roadKind(road.edge.type)) : 'Off road';
  $('score').textContent = rules.score;
  $('fault-count').textContent = `${rules.faults.length} fault${rules.faults.length === 1 ? '' : 's'}`;
  for (const s of $('gear-display').children) s.classList.toggle('on', s.dataset.g === car.gear);
  const d = $('gear-display').querySelector('[data-g="D"]');
  d.textContent = car.gear === 'D' ? `D${car.gearIndex + 1}` : 'D';
  $('ind-left').classList.toggle('on', L);
  $('ind-right').classList.toggle('on', R);
  $('rpm-bar').style.width = `${Math.min(100, (car.rpm / 6500) * 100)}%`;
  drawMinimap(graph, car);
}

function roadKind(t) {
  return { residential: 'Estate road', service: 'Service road', tertiary: 'Road', motorway: 'Expressway' }[t] || 'Road';
}

function drawMinimap(graph, car) {
  const W = mini.width, H = mini.height, scale = 0.32; // px per metre
  mctx.clearRect(0, 0, W, H);
  mctx.save();
  mctx.beginPath(); mctx.arc(W / 2, H / 2, W / 2, 0, Math.PI * 2); mctx.clip();
  mctx.translate(W / 2, H / 2);
  mctx.rotate(car.h + Math.PI); // heading up
  mctx.scale(scale, scale);
  mctx.translate(-car.x, -car.z);
  mctx.lineCap = 'round';
  const edges = graph.edgesNear(car.x, car.z, 260);
  for (const e of edges) {
    mctx.strokeStyle = e.rank >= 3 ? '#e9d48a' : '#d7dde3';
    mctx.lineWidth = Math.max(4, e.width);
    mctx.beginPath();
    e.pts.forEach((p, i) => (i ? mctx.lineTo(p[0], p[1]) : mctx.moveTo(p[0], p[1])));
    mctx.stroke();
  }
  for (const c of game.traffic.cars) {
    mctx.fillStyle = '#7fb2ff';
    mctx.fillRect(c.x - 3, c.z - 3, 6, 6);
  }
  for (const ap of game.signals.list) {
    const n = graph.nodes[graph.endNode(ap.edge, ap.dir)];
    if (Math.abs(n.x - car.x) > 260 || Math.abs(n.z - car.z) > 260) continue;
    const st = game.signals.state(ap);
    if (ap.phase !== 0) continue;
    mctx.fillStyle = st === 'G' ? '#3ccf6e' : st === 'Y' ? '#ffb300' : '#e8413c';
    mctx.beginPath(); mctx.arc(n.x, n.z, 5, 0, Math.PI * 2); mctx.fill();
  }
  mctx.restore();
  // the player arrow, always pointing up
  mctx.fillStyle = '#e8413c';
  mctx.beginPath();
  mctx.moveTo(W / 2, H / 2 - 9); mctx.lineTo(W / 2 + 6, H / 2 + 6); mctx.lineTo(W / 2, H / 2 + 3); mctx.lineTo(W / 2 - 6, H / 2 + 6);
  mctx.closePath(); mctx.fill();
}

// ---------- menus ----------
function showTouch(show) {
  $('touch').classList.toggle('hidden', !show);
  document.body.classList.toggle('touch-on', show);
}

async function startDrive() {
  $('btn-drive').disabled = true;
  sound.unlock(settings.sound === 'on');
  try {
    await ensureGame();
  } catch (err) {
    console.error(err);
    $('load-status').textContent = 'Something went wrong while loading: ' + err.message;
    $('btn-drive').disabled = false;
    return;
  }
  $('btn-drive').disabled = false;
  $('menu').classList.add('hidden');
  $('hud').classList.remove('hidden');
  showTouch(useTouch());
  running = true;
  setPaused(false);
  if (!game.welcomed) {
    game.welcomed = true;
    setTimeout(() => toast(useTouch() ? 'Hold BRAKE and tap D to drive. Signal with ◀ ▶.' : 'Hold S (brake) and press 4 for Drive. Q / E to signal.', 'good', 7000), 400);
  }
}

$('btn-drive').onclick = startDrive;
$('btn-resume').onclick = () => setPaused(false);
$('pause-btn').onclick = () => setPaused(true);
$('btn-respawn').onclick = () => { spawnPlayer(false); setPaused(false); };
$('btn-quit').onclick = () => {
  running = false; setPaused(false);
  $('hud').classList.add('hidden'); showTouch(false);
  $('menu').classList.remove('hidden');
};
$('btn-signs').onclick = $('btn-pause-signs').onclick = () => openSheet('Road signs', signsHtml());
$('btn-controls').onclick = $('btn-pause-controls').onclick = () => openSheet('Controls', controlsHtml());
$('btn-quiz').onclick = () => startQuiz();
$('btn-settings').onclick = () => openSettings();
$('btn-faults').onclick = () => openSheet('This drive', faultsHtml());
$('sheet-close').onclick = closeSheet;

function openSheet(title, html) {
  $('sheet-title').textContent = title;
  $('sheet-body').innerHTML = html;
  $('sheet').classList.remove('hidden');
}
function closeSheet() { $('sheet').classList.add('hidden'); }

function signsHtml() {
  return `<p class="fine">Red circles forbid, blue circles tell you what to do, triangles warn you.</p><div class="sign-grid">${SIGNS.map((s) => `<div class="sign-card">${s.svg}<b>${s.name}</b><p>${s.meaning}</p></div>`).join('')}</div>`;
}

function controlsHtml() {
  return `<table class="controls-table">
  <tr><td>Accelerate / brake</td><td><kbd>W</kbd> <kbd>S</kbd> or <kbd>↑</kbd> <kbd>↓</kbd> (hold <kbd>Shift</kbd> for gentle pedal)</td></tr>
  <tr><td>Steer</td><td><kbd>A</kbd> <kbd>D</kbd> or <kbd>←</kbd> <kbd>→</kbd></td></tr>
  <tr><td>Gears P R N D</td><td><kbd>1</kbd> <kbd>2</kbd> <kbd>3</kbd> <kbd>4</kbd>, or <kbd>Z</kbd> / <kbd>X</kbd>. Hold the brake to shift.</td></tr>
  <tr><td>Indicators</td><td><kbd>Q</kbd> left, <kbd>E</kbd> right, <kbd>F</kbd> hazard lights</td></tr>
  <tr><td>Handbrake</td><td><kbd>Space</kbd></td></tr>
  <tr><td>Camera</td><td><kbd>C</kbd> (behind, driver's seat, top)</td></tr>
  <tr><td>Horn / pause</td><td><kbd>H</kbd> / <kbd>Esc</kbd></td></tr>
  <tr><td>Phone or tablet</td><td>Steering wheel on the left (drag it round), pedals on the right (press higher for more), gear buttons P R N D.</td></tr>
  <tr><td>Game controller</td><td>Right trigger gas, left trigger brake, left stick steer, bumpers signal, D-pad gears.</td></tr>
  </table>
  <p class="fine">Like a real automatic: the car creeps forward in D, so keep your foot on the brake when you stop.</p>`;
}

function faultsHtml() {
  if (!game) return '<p>No drive yet.</p>';
  const r = game.rules;
  const km = (r.distance / 1000).toFixed(1);
  if (!r.faults.length) return `<p>No faults so far in ${km} km. Nice driving.</p>`;
  return `<p>Score <b>${r.score}</b> after ${km} km.</p><ul class="fault-list">${r.faults.map((f) => `<li><span>${f.text}</span><b>−${f.pts}</b></li>`).join('')}</ul>`;
}

function openSettings() {
  const sel = (key, label, opts) => `<div class="setting"><span>${label}</span><select data-key="${key}">${opts.map(([v, t]) => `<option value="${v}" ${settings[key] === v ? 'selected' : ''}>${t}</option>`).join('')}</select></div>`;
  openSheet('Settings', [
    sel('graphics', 'Graphics', [['retro', 'Retro (PS2 pixels)'], ['sharp', 'Sharp']]),
    sel('traffic', 'Traffic', [['off', 'None'], ['low', 'Light'], ['normal', 'Normal'], ['busy', 'Busy']]),
    sel('touch', 'Touch controls', [['auto', 'Automatic'], ['on', 'Always on'], ['off', 'Off']]),
    sel('sound', 'Sound', [['on', 'On'], ['off', 'Off']]),
  ].join(''));
  $('sheet-body').querySelectorAll('select').forEach((s) => {
    s.onchange = () => {
      settings[s.dataset.key] = s.value;
      saveSettings();
      resize();
      if (game) game.traffic.setDensity(TRAFFIC[settings.traffic] ?? 36);
      sound.setEnabled(settings.sound === 'on');
      if (running) showTouch(useTouch());
    };
  });
}

function startQuiz() {
  const qs = makeQuiz(10);
  let i = 0, score = 0;
  const render = () => {
    if (i >= qs.length) {
      openSheet('Theory quiz', `<p class="quiz-q">You scored ${score} / ${qs.length}.</p><p class="fine">The real Basic Theory Test needs a high pass mark, so keep practising until you get them all right.</p><div class="quiz-foot"><span></span><button id="quiz-again">Try again</button></div>`);
      $('quiz-again').onclick = startQuiz;
      return;
    }
    const q = qs[i];
    openSheet(`Theory quiz · ${i + 1} of ${qs.length}`, `<div class="quiz-q">${q.svg || ''}${q.q}</div><div class="quiz-opts">${q.options.map((o, k) => `<button data-k="${k}">${o}</button>`).join('')}</div><div class="explain" id="quiz-explain"></div><div class="quiz-foot"><span>Score ${score}</span><button id="quiz-next" class="hidden">Next</button></div>`);
    const buttons = [...$('sheet-body').querySelectorAll('.quiz-opts button')];
    buttons.forEach((b) => {
      b.onclick = () => {
        if (buttons.some((x) => x.classList.contains('right') || x.classList.contains('wrong'))) return;
        const chosen = q.options[+b.dataset.k];
        const right = chosen === q.a;
        if (right) score++;
        buttons.forEach((x) => { if (q.options[+x.dataset.k] === q.a) x.classList.add('right'); });
        if (!right) b.classList.add('wrong');
        $('quiz-explain').textContent = (right ? 'Correct. ' : `The answer is: ${q.a}. `) + (q.explain || '');
        $('quiz-next').classList.remove('hidden');
        $('quiz-next').onclick = () => { i++; render(); };
      };
    });
  };
  render();
}

// Show something nice behind the menu while nothing is loaded.
camera.position.set(0, 60, 120);
camera.lookAt(0, 0, 0);
requestAnimationFrame(frame);

