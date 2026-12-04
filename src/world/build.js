import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { LANE_W } from './graph.js';
import { makeTextures, speedSignTexture, giveWayTexture } from './textures.js';
import { mulberry32 } from '../map/fallback.js';

const CHUNK = 300;
const WHITE = [0.93, 0.93, 0.9];
const YELLOW = [0.95, 0.78, 0.15];
const HDB_COLOURS = [
  [0.95, 0.92, 0.82], [0.78, 0.86, 0.93], [0.96, 0.82, 0.7], [0.78, 0.9, 0.8],
  [0.97, 0.93, 0.66], [0.92, 0.92, 0.92], [0.86, 0.8, 0.92], [0.93, 0.76, 0.74],
];

// Collects triangles into ~300 m square chunks so the renderer can skip chunks
// that are off-screen or hidden in the fog.
class Layer {
  constructor(material, renderOrder = 0, flat = false) {
    this.material = material;
    this.renderOrder = renderOrder;
    this.flat = flat;
    this.chunks = new Map();
  }
  chunk(x, z) {
    const key = `${Math.floor(x / CHUNK)},${Math.floor(z / CHUNK)}`;
    let c = this.chunks.get(key);
    if (!c) this.chunks.set(key, (c = { pos: [], uv: [], col: [] }));
    return c;
  }
  build(group) {
    for (const c of this.chunks.values()) {
      if (!c.pos.length) continue;
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(c.pos, 3));
      if (c.uv.length) g.setAttribute('uv', new THREE.Float32BufferAttribute(c.uv, 2));
      if (c.col.length) g.setAttribute('color', new THREE.Float32BufferAttribute(c.col, 3));
      if (!this.flat) g.computeVertexNormals();
      else {
        const n = new Float32Array(c.pos.length);
        for (let i = 1; i < n.length; i += 3) n[i] = 1;
        g.setAttribute('normal', new THREE.BufferAttribute(n, 3));
      }
      g.computeBoundingSphere();
      const m = new THREE.Mesh(g, this.material);
      m.renderOrder = this.renderOrder;
      m.matrixAutoUpdate = false;
      group.add(m);
    }
  }
}

function flatMaterial(opts) {
  // Ground-level layers do not write depth and are drawn bottom-up by renderOrder,
  // which avoids flicker between road, kerb and grass that are only centimetres apart.
  return new THREE.MeshLambertMaterial({ ...opts, depthWrite: false });
}

// Miter-joined normals for a polyline (left normals, scaled for the joint).
function polyNormals(pts) {
  const n = pts.length;
  const out = new Array(n);
  for (let i = 0; i < n; i++) {
    const p = pts[Math.max(0, i - 1)], q = pts[Math.min(n - 1, i + 1)];
    let ax = 0, az = 0;
    if (i > 0) {
      const dx = pts[i][0] - pts[i - 1][0], dz = pts[i][1] - pts[i - 1][1];
      const l = Math.hypot(dx, dz) || 1;
      ax += dz / l; az += -dx / l;
    }
    if (i < n - 1) {
      const dx = pts[i + 1][0] - pts[i][0], dz = pts[i + 1][1] - pts[i][1];
      const l = Math.hypot(dx, dz) || 1;
      ax += dz / l; az += -dx / l;
    }
    let l = Math.hypot(ax, az);
    if (l < 1e-6) {
      const dx = q[0] - p[0], dz = q[1] - p[1];
      const L = Math.hypot(dx, dz) || 1;
      out[i] = [dz / L, -dx / L];
      continue;
    }
    ax /= l; az /= l;
    // scale so the strip keeps its width round bends, capped at sharp corners
    let ref = [0, 0];
    if (i > 0) {
      const dx = pts[i][0] - pts[i - 1][0], dz = pts[i][1] - pts[i - 1][1];
      const L = Math.hypot(dx, dz) || 1;
      ref = [dz / L, -dx / L];
    } else ref = [ax, az];
    const cos = Math.max(0.5, ax * ref[0] + az * ref[1]);
    out[i] = [ax / cos, az / cos];
  }
  return out;
}

// Quad strip between left offsets o0 and o1 along pts.
function strip(c, pts, o0, o1, y, color, vScale = 0) {
  if (pts.length < 2) return;
  const nrm = polyNormals(pts);
  let v = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i];
    const na = nrm[i - 1], nb = nrm[i];
    const segLen = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const a0 = [a[0] + na[0] * o0, a[1] + na[1] * o0], a1 = [a[0] + na[0] * o1, a[1] + na[1] * o1];
    const b0 = [b[0] + nb[0] * o0, b[1] + nb[1] * o0], b1 = [b[0] + nb[0] * o1, b[1] + nb[1] * o1];
    // two triangles facing up (+y); o0 < o1 means a1 is left of a0
    const tri = [a0, b0, a1, a1, b0, b1];
    const vs = [v, v + segLen * vScale, v, v, v + segLen * vScale, v + segLen * vScale];
    const us = [0, 0, 1, 1, 0, 1];
    for (let k = 0; k < 6; k++) {
      c.pos.push(tri[k][0], y, tri[k][1]);
      if (vScale) c.uv.push(us[k] * Math.abs(o1 - o0) * vScale, vs[k]);
      if (color) c.col.push(color[0], color[1], color[2]);
    }
    v += segLen * vScale;
  }
}

function disc(c, x, z, r, y, segs = 14, color = null, uvScale = 0) {
  for (let i = 0; i < segs; i++) {
    const a0 = (i / segs) * Math.PI * 2, a1 = ((i + 1) / segs) * Math.PI * 2;
    const p = [[x, z], [x + Math.cos(a1) * r, z + Math.sin(a1) * r], [x + Math.cos(a0) * r, z + Math.sin(a0) * r]];
    for (const q of p) {
      c.pos.push(q[0], y, q[1]);
      if (uvScale) c.uv.push(q[0] * uvScale, q[1] * uvScale);
      if (color) c.col.push(color[0], color[1], color[2]);
    }
  }
}

function slice(pts, cum, s0, s1) {
  const out = [];
  const at = (s) => {
    let i = 1;
    while (i < cum.length - 1 && cum[i] < s) i++;
    const t = (s - cum[i - 1]) / (cum[i] - cum[i - 1] || 1);
    return [pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * t, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * t];
  };
  if (s1 - s0 < 0.05) return out;
  out.push(at(s0));
  for (let i = 1; i < pts.length - 1; i++) if (cum[i] > s0 && cum[i] < s1) out.push(pts[i]);
  out.push(at(s1));
  return out;
}

function polygonArea(p) {
  let a = 0;
  for (let i = 0; i < p.length; i++) {
    const q = p[i], r = p[(i + 1) % p.length];
    a += q[0] * r[1] - r[0] * q[1];
  }
  return a / 2;
}

function addPolygon(c, pts, y, color = null, uvScale = 0) {
  const contour = pts.map((p) => new THREE.Vector2(p[0], p[1]));
  let tris;
  try { tris = THREE.ShapeUtils.triangulateShape(contour, []); } catch { return; }
  for (const t of tris) {
    const a = pts[t[0]], b = pts[t[1]], d = pts[t[2]];
    // keep the face pointing up
    const cross = (b[0] - a[0]) * (d[1] - a[1]) - (b[1] - a[1]) * (d[0] - a[0]);
    const order = cross < 0 ? [a, b, d] : [a, d, b];
    for (const q of order) {
      c.pos.push(q[0], y, q[1]);
      if (uvScale) c.uv.push(q[0] * uvScale, q[1] * uvScale);
      if (color) c.col.push(color[0], color[1], color[2]);
    }
  }
}

export function buildWorld(graph, signals, data, scene) {
  const tex = makeTextures();
  const group = new THREE.Group();
  group.name = 'world';
  const rand = mulberry32(42);

  // --- ground ---
  const b = graph.bounds;
  const size = Math.max(b.maxX - b.minX, b.maxZ - b.minZ) + 3000;
  tex.grass.repeat.set(size / 8, size / 8);
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(size, size).rotateX(-Math.PI / 2),
    flatMaterial({ map: tex.grass }),
  );
  ground.position.set((b.minX + b.maxX) / 2, -0.02, (b.minZ + b.maxZ) / 2);
  ground.renderOrder = -10;
  group.add(ground);

  const parkLayer = new Layer(flatMaterial({ map: tex.park }), -9, true);
  const waterLayer = new Layer(flatMaterial({ color: 0x3f7fa8 }), -9, true);
  const paveLayer = new Layer(flatMaterial({ map: tex.pavement }), -8, true);
  const roadLayer = new Layer(flatMaterial({ map: tex.asphalt }), -7, true);
  const junctionLayer = new Layer(flatMaterial({ map: tex.asphalt }), -6, true);
  const markLayer = new Layer(new THREE.MeshBasicMaterial({ vertexColors: true, depthWrite: false }), -5, true);

  for (const a of data.areas || []) {
    const pts = a.p.slice();
    const f = pts[0], l = pts[pts.length - 1];
    if (f[0] === l[0] && f[1] === l[1]) pts.pop();
    if (pts.length < 3) continue;
    const layer = a.k === 'water' ? waterLayer : parkLayer;
    addPolygon(layer.chunk(pts[0][0], pts[0][1]), pts, 0, null, 0.125);
  }

  // --- roads, kerbs and markings ---
  for (const e of graph.edges) {
    const mid = e.pts[Math.floor(e.pts.length / 2)];
    const half = e.width / 2;
    strip(paveLayer.chunk(mid[0], mid[1]), e.pts, -half - 3, half + 3, 0, null, 0.25);
    strip(roadLayer.chunk(mid[0], mid[1]), e.pts, -half, half, 0, null, 0.125);
    addMarkings(graph, e, markLayer.chunk(mid[0], mid[1]));
  }
  for (const n of graph.nodes) {
    if (n.degree >= 2) {
      let r = n.radius;
      if (!r) for (const eid of n.edges) r = Math.max(r, graph.edges[eid].width / 2);
      disc(junctionLayer.chunk(n.x, n.z), n.x, n.z, r, 0, 16, null, 0.125);
      disc(paveLayer.chunk(n.x, n.z), n.x, n.z, r + 3, 0, 16, null, 0.25);
    }
  }

  // stop lines at traffic lights
  for (const ap of signals.list) {
    const n = graph.lanesFor(ap.edge, ap.dir);
    const c = markLayer.chunk(ap.edge.pts[0][0], ap.edge.pts[0][1]);
    const p0 = graph.pointAt(ap.edge, ap.dir, ap.stopS - 0.25, 0);
    const p1 = graph.pointAt(ap.edge, ap.dir, ap.stopS + 0.25, 0);
    const o0 = graph.laneOffset(ap.edge, ap.dir, n - 1) - LANE_W / 2;
    const o1 = graph.laneOffset(ap.edge, ap.dir, 0) + LANE_W / 2 - 0.3;
    strip(c, [[p0.x, p0.z], [p1.x, p1.z]], o0, o1, 0, WHITE);
  }

  // give-way markings where a smaller road meets a bigger one without lights
  const giveWays = [];
  for (const e of graph.edges) {
    for (const dir of [1, -1]) {
      if (dir < 0 && e.oneway) continue;
      const nodeId = graph.endNode(e, dir);
      const node = graph.nodes[nodeId];
      if (node.degree < 3 || node.signal || e.rank >= node.rank) continue;
      const s = Math.max(e.len * 0.3, e.len - graph.trimEnd(e, dir) - 1);
      const nl = graph.lanesFor(e, dir);
      const o0 = graph.laneOffset(e, dir, nl - 1) - LANE_W / 2;
      const o1 = graph.laneOffset(e, dir, 0) + LANE_W / 2 - 0.3;
      const c = markLayer.chunk(node.x, node.z);
      const p0 = graph.pointAt(e, dir, s - 0.2, 0), p1 = graph.pointAt(e, dir, s + 0.2, 0);
      for (let o = o0; o < o1; o += 1.2) {
        strip(c, [[p0.x, p0.z], [p1.x, p1.z]], o, Math.min(o + 0.6, o1), 0, WHITE);
      }
      giveWays.push({ e, dir, s, off: graph.laneOffset(e, dir, 0) + LANE_W / 2 + 1.2 });
    }
  }

  for (const l of [parkLayer, waterLayer, paveLayer, roadLayer, junctionLayer, markLayer]) l.build(group);

  // --- buildings ---
  const wallMat = new THREE.MeshLambertMaterial({ map: tex.windows, vertexColors: true, flatShading: true });
  const roofMat = new THREE.MeshLambertMaterial({ map: tex.roof, vertexColors: true, flatShading: true });
  const walls = new Layer(wallMat);
  const roofs = new Layer(roofMat);
  const colliders = [];
  for (const bd of data.buildings || []) {
    const pts = bd.p;
    if (pts.length < 3) continue;
    const area = polygonArea(pts);
    const absArea = Math.abs(area);
    if (absArea < 8) continue;
    let h = bd.h;
    const hash = Math.abs(Math.sin(pts[0][0] * 12.9898 + pts[0][1] * 78.233)) % 1;
    if (!h) {
      if (bd.k === 'roof') h = 3.2;
      else if (absArea > 650 && bd.k !== 'industrial' && bd.k !== 'warehouse') h = 30 + Math.floor(hash * 7) * 3;
      else if (bd.k === 'school' || bd.k === 'commercial' || bd.k === 'retail') h = 14;
      else h = 6 + hash * 5;
    }
    const colour = HDB_COLOURS[Math.floor(hash * HDB_COLOURS.length)];
    const cx = pts[0][0], cz = pts[0][1];
    const roofColour = colour.map((v) => v * 0.75);
    if (bd.k !== 'roof') {
      const c = walls.chunk(cx, cz);
      for (let i = 0; i < pts.length; i++) {
        const p = pts[i], q = pts[(i + 1) % pts.length];
        const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
        const u1 = Math.max(1, Math.round(len / 4)), v1 = Math.max(1, Math.round(h / 3));
        const P0 = [p[0], 0, p[1]], P1 = [q[0], 0, q[1]], T0 = [p[0], h, p[1]], T1 = [q[0], h, q[1]];
        // winding depends on the footprint direction so walls always face outward
        const tris = area > 0 ? [P0, T1, P1, P0, T0, T1] : [P0, P1, T1, P0, T1, T0];
        const uvs = area > 0 ? [[0, 0], [u1, v1], [u1, 0], [0, 0], [0, v1], [u1, v1]] : [[0, 0], [u1, 0], [u1, v1], [0, 0], [u1, v1], [0, v1]];
        for (let k = 0; k < 6; k++) {
          c.pos.push(...tris[k]);
          c.uv.push(uvs[k][0], uvs[k][1]);
          c.col.push(colour[0], colour[1], colour[2]);
        }
      }
      colliders.push({ p: pts, minX: Math.min(...pts.map((q) => q[0])), maxX: Math.max(...pts.map((q) => q[0])),
        minZ: Math.min(...pts.map((q) => q[1])), maxZ: Math.max(...pts.map((q) => q[1])) });
    }
    addPolygon(roofs.chunk(cx, cz), pts, h, roofColour, 0.25);
  }
  walls.build(group);
  roofs.build(group);

  // --- trees along the bigger roads ---
  const treeSpots = [];
  for (const e of graph.edges) {
    if (e.rank < 1 || treeSpots.length > 3500) continue;
    const spacing = e.rank >= 2 ? 14 : 22;
    for (const side of [1, -1]) {
      for (let s = e.trimA + 8; s < e.len - e.trimB - 8; s += spacing) {
        const p = graph.pointAt(e, 1, s, side * (e.width / 2 + 2.2));
        const near = graph.nearest(p.x, p.z, 3);
        if (near && near.dist < 1.2) continue;
        treeSpots.push([p.x, p.z, 0.8 + rand() * 0.5]);
      }
    }
  }
  if (treeSpots.length) {
    const trunkGeo = new THREE.CylinderGeometry(0.18, 0.25, 2.4, 5).translate(0, 1.2, 0);
    const crownGeo = new THREE.IcosahedronGeometry(2.2, 0).translate(0, 3.8, 0);
    const trunks = new THREE.InstancedMesh(trunkGeo, new THREE.MeshLambertMaterial({ color: 0x6b4f35 }), treeSpots.length);
    const crowns = new THREE.InstancedMesh(crownGeo, new THREE.MeshLambertMaterial({ color: 0x3d7a34, flatShading: true }), treeSpots.length);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const col = new THREE.Color();
    treeSpots.forEach(([x, z, s], i) => {
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rand() * 6.28);
      m.compose(new THREE.Vector3(x, 0, z), q, new THREE.Vector3(s, s, s));
      trunks.setMatrixAt(i, m);
      crowns.setMatrixAt(i, m);
      col.setHSL(0.27 + rand() * 0.06, 0.45, 0.28 + rand() * 0.1);
      crowns.setColorAt(i, col);
    });
    trunks.computeBoundingSphere();
    crowns.computeBoundingSphere();
    group.add(trunks, crowns);
  }

  // --- road signs (speed limits and give way) ---
  const signPosts = [];
  const signFaces = new Map();
  const addSign = (key, x, z, hx, hz, makeTex) => {
    signPosts.push([x, z]);
    if (!signFaces.has(key)) signFaces.set(key, { tex: makeTex(), items: [] });
    signFaces.get(key).items.push([x, z, Math.atan2(-hx, -hz)]);
  };
  let lastLimitCount = 0;
  for (const e of graph.edges) {
    if (e.len < 90 || lastLimitCount > 400) continue;
    for (const dir of [1, -1]) {
      if (dir < 0 && e.oneway) continue;
      const startNode = graph.nodes[graph.startNode(e, dir)];
      if (startNode.degree < 3 && e.len < 250) continue;
      const s = graph.trimStart(e, dir) + 10;
      const off = graph.laneOffset(e, dir, 0) + LANE_W / 2 + 1.2;
      const p = graph.pointAt(e, dir, s, off);
      addSign(`limit${e.limit}`, p.x, p.z, p.hx, p.hz, () => speedSignTexture(e.limit));
      lastLimitCount++;
    }
  }
  for (const gw of giveWays) {
    const p = graph.pointAt(gw.e, gw.dir, gw.s - 1.5, gw.off);
    addSign('giveway', p.x, p.z, p.hx, p.hz, giveWayTexture);
  }
  if (signPosts.length) {
    const poleGeo = new THREE.CylinderGeometry(0.05, 0.05, 2.4, 4).translate(0, 1.2, 0);
    const poles = new THREE.InstancedMesh(poleGeo, new THREE.MeshLambertMaterial({ color: 0x9aa0a6 }), signPosts.length);
    const m = new THREE.Matrix4();
    signPosts.forEach(([x, z], i) => { m.makeTranslation(x, 0, z); poles.setMatrixAt(i, m); });
    poles.computeBoundingSphere();
    group.add(poles);
    const faceGeo = new THREE.PlaneGeometry(0.75, 0.75).translate(0, 2.55, 0.06);
    for (const { tex: t, items } of signFaces.values()) {
      const mat = new THREE.MeshBasicMaterial({ map: t, transparent: true, alphaTest: 0.5, side: THREE.DoubleSide });
      const faces = new THREE.InstancedMesh(faceGeo, mat, items.length);
      items.forEach(([x, z, rot], i) => {
        m.makeRotationY(rot);
        m.setPosition(x, 0, z);
        faces.setMatrixAt(i, m);
      });
      faces.computeBoundingSphere();
      group.add(faces);
    }
  }

  // --- traffic light hardware ---
  const lights = buildSignalHardware(graph, signals);
  if (lights) group.add(lights.group);

  scene.add(group);
  const collision = new BuildingCollider(colliders);
  return { group, collision, lights };
}

function addMarkings(graph, e, c) {
  const s0 = e.trimA, s1 = e.len - e.trimB;
  if (s1 - s0 < 2) return;
  const line = slice(e.pts, e.cum, s0, s1);
  const total = s1 - s0;
  const hw = 0.07;
  const dashed = (off, color, dash = 3, gap = 6) => {
    const cum = [0];
    for (let i = 1; i < line.length; i++) cum.push(cum[i - 1] + Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]));
    for (let s = gap / 2; s < total - 0.5; s += dash + gap) {
      const seg = slice(line, cum, s, Math.min(total, s + dash));
      strip(c, seg, off - hw, off + hw, 0, color);
    }
  };
  const solid = (off, color, w = hw) => strip(c, line, off - w, off + w, 0, color);

  if (e.oneway) {
    const n = e.lanesF;
    solid(n / 2 * LANE_W - 0.3, YELLOW, 0.08);
    solid(-n / 2 * LANE_W + 0.3, WHITE);
    for (let i = 0; i < n - 1; i++) dashed((graph.laneOffset(e, 1, i) + graph.laneOffset(e, 1, i + 1)) / 2, WHITE);
  } else {
    // centre line: double white on wide roads, a broken white line on narrow ones
    if (e.lanesF + e.lanesB >= 4) { solid(0.15, WHITE); solid(-0.15, WHITE); } else dashed(0, WHITE, 3, 4);
    solid(e.lanesF * LANE_W - 0.3, YELLOW, 0.08);
    solid(-e.lanesB * LANE_W + 0.3, YELLOW, 0.08);
    for (let i = 0; i < e.lanesF - 1; i++) dashed((graph.laneOffset(e, 1, i) + graph.laneOffset(e, 1, i + 1)) / 2, WHITE);
    for (let i = 0; i < e.lanesB - 1; i++) dashed(-(graph.laneOffset(e, -1, i) + graph.laneOffset(e, -1, i + 1)) / 2, WHITE);
  }
}

function buildSignalHardware(graph, signals) {
  if (!signals.list.length) return null;
  const poleGeos = [];
  const lampPos = [];
  const pole = new THREE.CylinderGeometry(0.08, 0.1, 3.4, 5).translate(0, 1.7, 0);
  const box = new THREE.BoxGeometry(0.42, 1.15, 0.3).translate(0, 3.0, 0);
  for (const ap of signals.list) {
    const off = graph.laneOffset(ap.edge, ap.dir, 0) + LANE_W / 2 + 0.9;
    const p = graph.pointAt(ap.edge, ap.dir, ap.stopS + 0.5, off);
    const rot = Math.atan2(-p.hx, -p.hz);
    const m = new THREE.Matrix4().makeRotationY(rot).setPosition(p.x, 0, p.z);
    poleGeos.push(pole.clone().applyMatrix4(m), box.clone().applyMatrix4(m));
    // lamps face drivers waiting at the line: red on top, amber, green
    for (let k = 0; k < 3; k++) {
      const lm = new THREE.Matrix4().makeRotationY(rot).setPosition(p.x, 0, p.z);
      const local = new THREE.Vector3(0, 3.36 - k * 0.36, 0.16).applyMatrix4(lm);
      lampPos.push({ ap, k, pos: local, rot });
    }
  }
  const group = new THREE.Group();
  const merged = mergeGeometries(poleGeos);
  const hardware = new THREE.Mesh(merged, new THREE.MeshLambertMaterial({ color: 0x2d3033 }));
  group.add(hardware);
  const lampGeo = new THREE.CircleGeometry(0.14, 8);
  const lamps = new THREE.InstancedMesh(lampGeo, new THREE.MeshBasicMaterial({ color: 0xffffff }), lampPos.length);
  const m = new THREE.Matrix4();
  lampPos.forEach((l, i) => {
    m.makeRotationY(l.rot);
    m.setPosition(l.pos);
    lamps.setMatrixAt(i, m);
  });
  lamps.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(lampPos.length * 3), 3);
  lamps.computeBoundingSphere();
  group.add(lamps);

  const on = [new THREE.Color(0xff2a1a), new THREE.Color(0xffb300), new THREE.Color(0x2bff6a)];
  const off = [new THREE.Color(0x3a1210), new THREE.Color(0x3a2a08), new THREE.Color(0x0d2a14)];
  const update = () => {
    lampPos.forEach((l, i) => {
      const st = signals.state(l.ap);
      const lit = (st === 'R' && l.k === 0) || (st === 'Y' && l.k === 1) || (st === 'G' && l.k === 2);
      lamps.setColorAt(i, lit ? on[l.k] : off[l.k]);
    });
    lamps.instanceColor.needsUpdate = true;
  };
  update();
  return { group, update };
}

// Keeps cars out of buildings. Each car is tested as a couple of circles.
export class BuildingCollider {
  constructor(list) {
    this.list = list;
    this.grid = new Map();
    const C = 50;
    this.C = C;
    list.forEach((b, i) => {
      for (let x = Math.floor(b.minX / C); x <= Math.floor(b.maxX / C); x++)
        for (let z = Math.floor(b.minZ / C); z <= Math.floor(b.maxZ / C); z++) {
          const k = x * 100003 + z;
          if (!this.grid.has(k)) this.grid.set(k, []);
          this.grid.get(k).push(i);
        }
    });
  }

  // Returns a push-out vector {x, z} for a circle, or null when clear.
  push(x, z, r) {
    const ids = this.grid.get(Math.floor(x / this.C) * 100003 + Math.floor(z / this.C));
    if (!ids) return null;
    let px = 0, pz = 0, hit = false;
    for (const id of ids) {
      const b = this.list[id];
      if (x < b.minX - r || x > b.maxX + r || z < b.minZ - r || z > b.maxZ + r) continue;
      const p = b.p;
      let inside = false;
      let bestD = Infinity, bx = 0, bz = 0;
      for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
        const [xi, zi] = p[i], [xj, zj] = p[j];
        if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi || 1e-9) + xi) inside = !inside;
        const dx = xi - xj, dz = zi - zj;
        const L2 = dx * dx + dz * dz || 1;
        let t = ((x - xj) * dx + (z - zj) * dz) / L2;
        t = Math.max(0, Math.min(1, t));
        const qx = xj + dx * t, qz = zj + dz * t;
        const d = Math.hypot(x - qx, z - qz);
        if (d < bestD) { bestD = d; bx = qx; bz = qz; }
      }
      if (inside) {
        const dx = bx - x, dz = bz - z, l = Math.hypot(dx, dz) || 1;
        px += (dx / l) * (bestD + r); pz += (dz / l) * (bestD + r); hit = true;
      } else if (bestD < r) {
        const dx = x - bx, dz = z - bz, l = Math.hypot(dx, dz) || 1;
        px += (dx / l) * (r - bestD); pz += (dz / l) * (r - bestD); hit = true;
      }
    }
    return hit ? { x: px, z: pz } : null;
  }
}
