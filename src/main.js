import * as THREE from 'three';
import './style.css';
import { loadMap } from './map/loader.js';
import { RoadGraph } from './world/graph.js';
import { SignalSystem } from './world/signals.js';
import { buildWorld, setWorldEnvironment } from './world/build.js';
import { setMaxAnisotropy } from './world/textures.js';
import { Sky } from 'three/examples/jsm/objects/Sky.js';
import { GoogleCity } from './world/googleTiles.js';
import { CarPhysics } from './car/physics.js';
import { createCar, setCarEnvironment } from './car/model.js';
import { Traffic } from './traffic/ai.js';
import { Input } from './input.js';
import { RuleMonitor } from './rules.js';
import { SIGNS } from './lessons/signs.js';
import { makeQuiz } from './lessons/quiz.js';
import { Sound } from './sound.js';

const $ = (id) => document.getElementById(id);

// Use Realtime Rounded when its licensed files are shipped in public/fonts/.
(async () => {
  try {
    const base = import.meta.env.BASE_URL + 'fonts/';
    const res = await fetch(base + 'realtime-rounded-regular.woff2', { method: 'HEAD' });
    if (!res.ok || !(res.headers.get('content-type') || '').includes('font')) return;
    for (const [file, weight] of [['realtime-rounded-regular.woff2', 400], ['realtime-rounded-bold.woff2', 700]]) {
      const face = new FontFace('Realtime Rounded', `url(${base}${file})`, { weight: String(weight) });
      document.fonts.add(await face.load());
    }
  } catch { /* stay on the free font */ }
})();

// ---------- settings (kept on this device) ----------
const isTouchDevice = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
const DEFAULTS = { graphics: isTouchDevice ? 'medium' : 'high', traffic: 'normal', touch: 'auto', sound: 'on', camera: 'chase', mirror: 'on', scenery: 'google' };
function loadSettings() {
  try {
    const saved = JSON.parse(localStorage.getItem('drivesg-settings') || '{}');
    if (saved.graphics === 'retro' || saved.graphics === 'sharp') delete saved.graphics; // old options
    return { ...DEFAULTS, ...saved };
  } catch { return { ...DEFAULTS }; }
}
function saveSettings() {
  try { localStorage.setItem('drivesg-settings', JSON.stringify(settings)); } catch { /* private mode */ }
}
const settings = loadSettings();

// Google Maps Platform key: one baked into the published site (VITE_GOOGLE_MAPS_KEY),
// or one pasted in Settings and kept only on this device.
function googleKey() {
  let k = '';
  try { k = localStorage.getItem('drivesg-google-key') || ''; } catch { /* blocked */ }
  return k || import.meta.env.VITE_GOOGLE_MAPS_KEY || '';
}
const useTouch = () => settings.touch === 'on' || (settings.touch === 'auto' && isTouchDevice);
const TRAFFIC = { off: 0, low: 14, normal: isTouchDevice ? 24 : 36, busy: isTouchDevice ? 36 : 60 };

// ---------- renderer, sky, sun ----------
const canvas = $('view');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.shadowMap.type = THREE.PCFShadowMap;
setMaxAnisotropy(Math.min(8, renderer.capabilities.getMaxAnisotropy()));
const scene = new THREE.Scene();
const HAZE = new THREE.Color(0xc4d3df);
scene.fog = new THREE.Fog(HAZE, 160, 820);
const camera = new THREE.PerspectiveCamera(60, 1, 0.12, 2400);
scene.add(new THREE.HemisphereLight(0xdbe8ff, 0x7a7262, 1.7));
const sun = new THREE.DirectionalLight(0xfff0d8, 3.0);
const SUN_DIR = new THREE.Vector3(0.45, 0.8, 0.38).normalize();
sun.shadow.camera.left = -70; sun.shadow.camera.right = 70;
sun.shadow.camera.top = 70; sun.shadow.camera.bottom = -70;
sun.shadow.camera.near = 10; sun.shadow.camera.far = 400;
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.4;
scene.add(sun, sun.target);

const sky = new Sky();
sky.scale.setScalar(2000);
const skyU = sky.material.uniforms;
skyU.turbidity.value = 6;
skyU.rayleigh.value = 1.4;
skyU.mieCoefficient.value = 0.004;
skyU.mieDirectionalG.value = 0.8;
skyU.sunPosition.value.copy(SUN_DIR);
// drawn first: the ground layers don't write depth, so anything drawn before them would cover them
sky.renderOrder = -100;
scene.add(sky);
// reflections for car paint and glass, taken from the sky
{
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  // a soft sky gradient (the real sky shader is far too bright for reflections)
  const g = new THREE.SphereGeometry(100, 24, 12);
  const cols = [];
  const top = new THREE.Color(0x6f9ccc), hor = new THREE.Color(0xd8e2ea), low = new THREE.Color(0x4a4a46);
  for (let i = 0; i < g.attributes.position.count; i++) {
    const y = g.attributes.position.getY(i) / 100;
    const c = y >= 0 ? hor.clone().lerp(top, Math.pow(y, 0.7)) : hor.clone().lerp(low, Math.min(1, -y * 4));
    cols.push(c.r, c.g, c.b);
  }
  g.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
  envScene.add(new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })));
  const ground = new THREE.Mesh(new THREE.CircleGeometry(90, 16).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x55574f }));
  ground.position.y = -1;
  envScene.add(ground);
  // cars (paint and glass) and building windows reflect it
  const envTex = pmrem.fromScene(envScene, 0, 0.1, 500).texture;
  setCarEnvironment(envTex);
  setWorldEnvironment(envTex);
}

scene.add(camera);
const cockpit = makeCockpit();
camera.add(cockpit.group);

// Dashboard, steering wheel and pillars for the in-car cameras (right-hand drive).
function makeCockpit() {
  const group = new THREE.Group();
  const dark = new THREE.MeshStandardMaterial({ color: 0x1c1e21, roughness: 0.85 });
  const trim = new THREE.MeshStandardMaterial({ color: 0x2c2f33, roughness: 0.6 });
  const dash = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.32, 0.7), dark);
  dash.position.set(-0.4, -0.76, -0.98);
  dash.rotation.x = 0.12;
  group.add(dash);
  const hood = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.18, 0.25), dark);
  hood.position.set(0, -0.54, -0.74);
  group.add(hood);
  for (const [x, rz] of [[0.72, -0.42], [-1.42, 0.42]]) {
    const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.09, 1.6, 0.09), trim);
    pillar.position.set(x, 0.12, -0.92);
    pillar.rotation.z = rz;
    pillar.rotation.x = -0.25;
    group.add(pillar);
  }
  const roof = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.06, 0.4), trim);
  roof.position.set(-0.35, 0.56, -0.85);
  group.add(roof);
  const wheel = new THREE.Group();
  wheel.add(new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.022, 10, 32), dark));
  const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.04, 0.02), dark);
  wheel.add(spoke);
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.04, 16).rotateX(Math.PI / 2), trim);
  wheel.add(hub);
  wheel.position.set(0, -0.5, -0.56);
  wheel.rotation.x = -0.35;
  group.add(wheel);
  // speed readout on the dash
  const c = document.createElement('canvas');
  c.width = 256; c.height = 128;
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const cluster = new THREE.Mesh(new THREE.PlaneGeometry(0.24, 0.12), new THREE.MeshBasicMaterial({ map: tex, toneMapped: false }));
  cluster.position.set(0, -0.56, -0.82);
  cluster.rotation.x = -0.2;
  group.add(cluster);
  group.visible = false;
  return {
    group, wheel,
    setSpeed(kmh, gear) {
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#0b0c0e'; ctx.fillRect(0, 0, 256, 128);
      ctx.fillStyle = '#e8f1ff';
      ctx.font = '700 72px Nunito, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(String(Math.round(kmh)), 110, 88);
      ctx.font = '700 34px Nunito, sans-serif';
      ctx.fillStyle = '#8fb3ff';
      ctx.fillText(gear, 214, 86);
      tex.needsUpdate = true;
    },
  };
}

// Rear-view mirror: render behind the car into a small texture, then draw it flipped.
const mirror = (() => {
  const rt = new THREE.WebGLRenderTarget(512, 160, { samples: 2 });
  rt.texture.colorSpace = THREE.SRGBColorSpace;
  const cam = new THREE.PerspectiveCamera(36, 512 / 160, 0.3, 600);
  const overlay = new THREE.Scene();
  const ortho = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const mat = new THREE.MeshBasicMaterial({ map: rt.texture, toneMapped: false });
  rt.texture.wrapS = THREE.RepeatWrapping;
  rt.texture.repeat.x = -1; // mirror image
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
  overlay.add(quad);
  const frameMat = new THREE.MeshBasicMaterial({ color: 0x111214 });
  const border = new THREE.Mesh(new THREE.PlaneGeometry(2.08, 2.2), frameMat);
  border.position.z = -0.5;
  overlay.add(border);
  return { rt, cam, overlay, ortho };
})();

function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  const q = settings.graphics;
  const ratio = q === 'high' ? Math.min(window.devicePixelRatio, 2) : q === 'medium' ? Math.min(window.devicePixelRatio, 1.25) : 0.75;
  renderer.setPixelRatio(ratio);
  renderer.setSize(w, h, false);
  renderer.shadowMap.enabled = q !== 'low';
  sun.castShadow = q !== 'low';
  const size = q === 'high' ? 2048 : 1024;
  if (sun.shadow.mapSize.x !== size) {
    sun.shadow.mapSize.set(size, size);
    if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; }
  }
  scene.traverse((o) => { if (o.material) o.material.needsUpdate = true; });
  camera.aspect = w / h;
  camera.fov = w < h ? 72 : 58;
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
    if (f.pts > 0) { toast(`${f.text} · −${f.pts}`, 'bad'); sound.beep(220, 0.18); } else toast(f.text, '');
  });
  game = { graph, signals, world, car, view, traffic, rules, indicator: null, hazard: false, blink: 0, camMode: settings.camera, camPos: new THREE.Vector3(), hudTimer: 0 };
  $('attribution').textContent = mapData.source === 'osm' ? '© OpenStreetMap contributors' : 'Practice town (real map not loaded)';
  if (mapData.source !== 'osm') toast('Real Sengkang map not loaded yet, so this is a practice town.', '', 6000);
  status.textContent = '';
  spawnPlayer(true);
  applyScenery();
  window.__drivesg = game; // handy for testing and debugging
  window.__three = { scene, renderer, sun, camera };
  return game;
}

function spawnPlayer(first = false) {
  const { graph, car, rules } = game;
  let best = null, bestScore = -Infinity;
  const near = first ? null : graph.nearest(car.x, car.z, 400);
  if (near) best = { e: near.edge, s: near.s };
  else {
    // start near Compass One / Sengkang MRT, the heart of the town, when we know where it is
    const landmark = (mapData.buildings || []).find((bd) => bd.nm === 'Compass One');
    const tx = landmark ? landmark.p.reduce((a, p) => a + p[0], 0) / landmark.p.length : 0;
    const tz = landmark ? landmark.p.reduce((a, p) => a + p[1], 0) / landmark.p.length : 0;
    for (const e of graph.edges) {
      if (e.len < 60 || e.type === 'motorway' || e.type === 'trunk') continue;
      const mid = e.pts[Math.floor(e.pts.length / 2)];
      const score = -Math.hypot(mid[0] - tx, mid[1] - tz) + (e.name ? 60 : 0) + (e.rank >= 2 ? 40 : 0);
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
const CAMS = [
  ['chase', 'Behind'], ['far', 'Behind, far'], ['driver', "Driver's seat"], ['bonnet', 'Bonnet'],
  ['bumper', 'Bumper'], ['side', 'Side'], ['top', 'Top-down'], ['orbit', 'Cinematic'],
];
let camLabelTimer = null;
function nextCamera() {
  if (!game) return;
  const i = CAMS.findIndex((c) => c[0] === game.camMode);
  const [mode, label] = CAMS[(i + 1) % CAMS.length];
  game.camMode = mode;
  game.look = 0;
  settings.camera = mode; saveSettings();
  const el = $('cam-label');
  el.textContent = label;
  el.classList.add('show');
  clearTimeout(camLabelTimer);
  camLabelTimer = setTimeout(() => el.classList.remove('show'), 1400);
}
input.on('camera', nextCamera);
$('cam-btn').onclick = nextCamera;

// Look around: drag on the open screen (mouse or finger). It eases back when you let go.
{
  let dragging = null, lastX = 0;
  canvas.addEventListener('pointerdown', (e) => { dragging = e.pointerId; lastX = e.clientX; });
  canvas.addEventListener('pointermove', (e) => {
    if (dragging !== e.pointerId || !game) return;
    game.look = Math.max(-2.6, Math.min(2.6, (game.look || 0) - (e.clientX - lastX) * 0.006));
    lastX = e.clientX;
  });
  const up = (e) => { if (dragging === e.pointerId) dragging = null; };
  canvas.addEventListener('pointerup', up);
  canvas.addEventListener('pointercancel', up);
  window.__lookDragging = () => dragging !== null;
}
input.on('pause', () => { if (running) setPaused(!paused); });

function setPaused(p) {
  paused = p;
  $('pause').classList.toggle('hidden', !p);
  if (!p) closeSheet();
}

// ---------- scenery: Google 3D city or our own buildings ----------
const GOOGLE_HIDES = new Set(['ground', 'park', 'water', 'pave', 'building', 'label', 'tree', 'kerb', 'lrt']);
const ON_TOP = { road: 5, junction: 6, mark: 7 };
let google = null;
let googleFailed = false;
function applyScenery() {
  if (!game) return;
  const want = settings.scenery === 'google' && googleKey() && !googleFailed;
  if (want && !google) {
    try {
      google = new GoogleCity({
        apiKey: googleKey(), origin: mapData.origin, renderer, camera, scene,
        onError: (err) => {
          console.warn('Google 3D tiles error', err);
          if (google && !google.ready) {
            googleFailed = true;
            toast("Google 3D city couldn't load. Check the API key in Settings.", 'bad', 6000);
            applyScenery();
          }
        },
      });
    } catch (err) {
      console.warn(err);
      googleFailed = true;
    }
  }
  const on = !!(want && google);
  if (google) google.setVisible(on);
  game.world.group.children.forEach((o) => {
    const k = o.userData.kind;
    if (GOOGLE_HIDES.has(k)) o.visible = !on;
    if (ON_TOP[k] !== undefined) {
      // over the photo-real city, our road layers are drawn after it (still depth-tested)
      if (o.userData.baseOrder === undefined) o.userData.baseOrder = o.renderOrder;
      o.renderOrder = on ? ON_TOP[k] : o.userData.baseOrder;
    }
  });
  game.googleOn = on;
  if (!on) $('attribution').textContent = mapData.source === 'osm' ? '© OpenStreetMap contributors' : 'Practice town (real map not loaded)';
  if (!on && google) { google.dispose(); google = null; }
}

function roadSamples(car) {
  const pts = [[car.x, car.z]];
  for (const e of game.graph.edgesNear(car.x, car.z, 90).slice(0, 10)) {
    const m = e.pts[Math.floor(e.pts.length / 2)];
    pts.push([m[0], m[1]]);
  }
  return pts;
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
  if (!running || !game) { renderFrame(); return; }
  if (paused) { renderFrame(); return; }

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
  if (google && game.googleOn) {
    google.update(dt, roadSamples(car));
    game.attrTimer = (game.attrTimer || 0) - dt;
    if (game.attrTimer <= 0) { game.attrTimer = 1; $('attribution').textContent = `${google.attributionText()} · © OpenStreetMap contributors`; }
  }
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
  renderFrame();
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
  const rx = -Math.cos(car.h), rz = Math.sin(car.h); // car's right side
  const mode = game.camMode;
  if (!window.__lookDragging()) game.look = (game.look || 0) * Math.exp(-dt * 2.5);
  const look = game.look || 0;
  const inCar = mode === 'driver';
  view.group.visible = !inCar;
  cockpit.group.visible = inCar;
  camera.fov = mode === 'driver' || mode === 'bonnet' || mode === 'bumper' ? (camera.aspect < 1 ? 78 : 66) : camera.aspect < 1 ? 72 : 58;
  camera.updateProjectionMatrix();
  const lookDir = (yaw) => [Math.sin(car.h + yaw), Math.cos(car.h + yaw)];

  if (mode === 'driver' || mode === 'bonnet' || mode === 'bumper') {
    let p;
    if (mode === 'driver') {
      cockpit.wheel.rotation.z = (car.steer / 0.62) * 2.4;
      p = [car.x + rx * 0.37 + fx * 0.05, 1.2, car.z + rz * 0.37 + fz * 0.05]; // right-hand drive
    } else if (mode === 'bonnet') p = [car.x + fx * 0.9, 1.25, car.z + fz * 0.9];
    else p = [car.x + fx * 2.4, 0.55, car.z + fz * 2.4];
    camera.position.set(...p);
    const [lx, lz] = lookDir(look + car.steer * 0.25);
    camera.lookAt(p[0] + lx * 10, p[1] - 0.25, p[2] + lz * 10);
    return;
  }
  if (mode === 'top') {
    tmpV.set(car.x - fx * 8, 70, car.z - fz * 8);
    game.camPos.lerp(tmpV, Math.min(1, dt * 4));
    camera.position.copy(game.camPos);
    camera.lookAt(car.x + fx * 8, 0, car.z + fz * 8);
    return;
  }
  if (mode === 'side') {
    const [lx, lz] = lookDir(-Math.PI / 2 + look);
    tmpV.set(car.x - lx * 6, 1.6, car.z - lz * 6);
    game.camPos.lerp(tmpV, 1 - Math.exp(-dt * 6));
    camera.position.copy(game.camPos);
    camera.lookAt(car.x, 0.9, car.z);
    return;
  }
  if (mode === 'orbit') {
    game.orbit = (game.orbit || 0) + dt * 0.25;
    const a = car.h + game.orbit + look;
    tmpV.set(car.x + Math.sin(a) * 9, 2.2 + Math.sin(game.orbit * 0.7) * 1.2, car.z + Math.cos(a) * 9);
    game.camPos.lerp(tmpV, 1 - Math.exp(-dt * 3));
    camera.position.copy(game.camPos);
    camera.lookAt(car.x, 0.8, car.z);
    return;
  }
  const far = mode === 'far';
  const back = car.gear === 'R' && car.vx < -0.5 ? -1 : 1;
  const [lx, lz] = lookDir(look + (back < 0 ? Math.PI : 0));
  const dist = far ? 11 : 6.4, height = far ? 4.2 : 2.4;
  tmpV.set(car.x - lx * dist, height, car.z - lz * dist);
  game.camPos.lerp(tmpV, 1 - Math.exp(-dt * (far ? 4 : 6)));
  camera.position.copy(game.camPos);
  camera.lookAt(car.x + fx * 3, 1.0, car.z + fz * 3);
}

function renderFrame() {
  if (game && sun.castShadow) {
    // the shadow box follows the car so shadows stay sharp nearby
    const { car } = game;
    sun.target.position.set(car.x, 0, car.z);
    sun.position.set(car.x + SUN_DIR.x * 200, SUN_DIR.y * 200, car.z + SUN_DIR.z * 200);
  }
  sky.position.copy(camera.position);
  renderer.setRenderTarget(null);
  renderer.render(scene, camera);
  const wantMirror = running && !paused && game && settings.mirror === 'on' && ['driver', 'bonnet', 'bumper'].includes(game.camMode);
  if (wantMirror) {
    const { car } = game;
    const fx = Math.sin(car.h), fz = Math.cos(car.h);
    mirror.cam.position.set(car.x - fx * 0.2, 1.3, car.z - fz * 0.2);
    mirror.cam.lookAt(car.x - fx * 20, 1.0, car.z - fz * 20);
    game.view.group.visible = false;
    cockpit.group.visible = false;
    renderer.setRenderTarget(mirror.rt);
    renderer.render(scene, mirror.cam);
    renderer.setRenderTarget(null);
    cockpit.group.visible = game.camMode === 'driver';
    // draw the mirror at the top centre of the screen
    const W = renderer.domElement.clientWidth, H = renderer.domElement.clientHeight;
    const mw = Math.min(340, W * 0.34), mh = mw * (160 / 512);
    const x = (W - mw) / 2, y = H - mh - 10;
    renderer.autoClear = false;
    renderer.setViewport(x, y, mw, mh);
    renderer.setScissor(x, y, mw, mh);
    renderer.setScissorTest(true);
    renderer.render(mirror.overlay, mirror.ortho);
    renderer.setScissorTest(false);
    renderer.setViewport(0, 0, W, H);
    renderer.autoClear = true;
  }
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
  $('limit-badge').classList.toggle('over', car.kmh > limit + 2);
  $('road-name').textContent = road ? (road.edge.name || roadKind(road.edge.type)) : 'Off road';
  $('score-line').textContent = rules.faults.length ? `${rules.score} · ${rules.faults.length} fault${rules.faults.length === 1 ? '' : 's'}` : `${rules.score}`;
  $('gear').textContent = car.gear === 'D' ? `D${car.gearIndex + 1}` : car.gear;
  for (const b of document.querySelectorAll('#touch-gears button')) b.classList.toggle('on', b.dataset.g === car.gear);
  $('ind-left').classList.toggle('on', L);
  $('ind-right').classList.toggle('on', R);
  if (game.camMode === 'driver') cockpit.setSpeed(car.kmh, car.gear === 'D' ? 'D' : car.gear);
  if (!useTouch() || window.innerWidth > 700) drawMinimap(graph, car);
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
    mctx.strokeStyle = e.rank >= 3 ? 'rgba(255,255,255,0.95)' : 'rgba(255,255,255,0.55)';
    mctx.lineWidth = Math.max(4, e.width);
    mctx.beginPath();
    e.pts.forEach((p, i) => (i ? mctx.lineTo(p[0], p[1]) : mctx.moveTo(p[0], p[1])));
    mctx.stroke();
  }
  for (const c of game.traffic.cars) {
    mctx.fillStyle = 'rgba(140,180,255,0.9)';
    mctx.fillRect(c.x - 3, c.z - 3, 6, 6);
  }
  for (const ap of game.signals.list) {
    const n = graph.pointAt(ap.edge, ap.dir, ap.stopS, 0, {});
    if (Math.abs(n.x - car.x) > 260 || Math.abs(n.z - car.z) > 260) continue;
    const st = game.signals.state(ap);
    mctx.fillStyle = st === 'G' ? '#3ccf6e' : st === 'Y' ? '#ffb300' : '#e8413c';
    mctx.beginPath(); mctx.arc(n.x, n.z, 5, 0, Math.PI * 2); mctx.fill();
  }
  mctx.restore();
  // the player arrow, always pointing up
  mctx.fillStyle = '#ff4d4f';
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
    setTimeout(() => toast(useTouch() ? 'Hold Brake and tap D to drive' : 'Hold S (brake) and press 4 for Drive', 'good', 6000), 400);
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
$('btn-settings').onclick = $('btn-pause-settings').onclick = () => openSettings();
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
  <tr><td>Camera</td><td><kbd>C</kbd> or the camera button: behind, far, driver's seat, bonnet, bumper, side, top-down, cinematic</td></tr>
  <tr><td>Look around</td><td>Drag on the screen</td></tr>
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
    sel('graphics', 'Graphics', [['high', 'High (sharp, soft shadows)'], ['medium', 'Medium'], ['low', 'Low (fastest)']]),
    sel('mirror', 'Rear-view mirror', [['on', 'On'], ['off', 'Off']]),
    sel('scenery', 'Buildings and scenery', [['google', 'Google 3D city (needs a key)'], ['drivesg', 'DriveSG 3D (offline)']]),
    `<div class="setting col"><span>Google Maps API key</span><input id="gkey" type="password" autocomplete="off" spellcheck="false" placeholder="Paste key (kept on this device only)" value="${(() => { try { return localStorage.getItem('drivesg-google-key') || ''; } catch { return ''; } })()}"><small class="fine">${import.meta.env.VITE_GOOGLE_MAPS_KEY ? 'This site already has a key built in. A key pasted here replaces it on this device.' : 'Needed for the Google 3D city. Make one in Google Cloud with the Map Tiles API turned on.'}</small></div>`,
    sel('traffic', 'Traffic', [['off', 'None'], ['low', 'Light'], ['normal', 'Normal'], ['busy', 'Busy']]),
    sel('touch', 'Touch controls', [['auto', 'Automatic'], ['on', 'Always on'], ['off', 'Off']]),
    sel('sound', 'Sound', [['on', 'On'], ['off', 'Off']]),
  ].join(''));
  const gk = $('gkey');
  gk.onchange = () => {
    try { localStorage.setItem('drivesg-google-key', gk.value.trim()); } catch { /* blocked */ }
    googleFailed = false;
    if (google) { google.dispose(); google = null; }
    applyScenery();
  };
  $('sheet-body').querySelectorAll('select').forEach((s) => {
    s.onchange = () => {
      settings[s.dataset.key] = s.value;
      saveSettings();
      resize();
      if (game) game.traffic.setDensity(TRAFFIC[settings.traffic] ?? 36);
      sound.setEnabled(settings.sound === 'on');
      if (running) showTouch(useTouch());
      if (s.dataset.key === 'scenery') { googleFailed = false; applyScenery(); }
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

