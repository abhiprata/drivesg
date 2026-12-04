import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { LANE_W } from './graph.js';
import { makeTextures, speedSignTexture, giveWayTexture } from './textures.js';
import { mulberry32 } from '../map/fallback.js';
import { getAtlas, pushText, textWidth } from './glyphs.js';
import { buildDetails } from './details.js';

const CHUNK = 300;
const WHITE = [0.93, 0.93, 0.9];
const YELLOW = [0.95, 0.78, 0.15];
// HDB blocks are mostly off-white with pale accents (converted from sRGB so they stay pale)
const HDB_COLOURS = ['#ffffff', '#f7f3ea', '#eef3f7', '#f8efe4', '#eef6ee', '#fbf6e2', '#f3eff8', '#f9ece9']
  .map((h) => { const c = new THREE.Color(h); return [c.r, c.g, c.b]; });

// Collects triangles into ~300 m square chunks so the renderer can skip chunks
// that are off-screen or hidden in the fog.
export class Layer {
  constructor(material, renderOrder = 0, flat = false, shadow = false) {
    this.material = material;
    this.shadow = shadow;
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
      if (this.shadow) { m.castShadow = true; m.receiveShadow = true; }
      if (this.flat) m.receiveShadow = true;
      group.add(m);
    }
  }
}

export function flatMaterial(opts) {
  // Ground-level layers do not write depth and are drawn bottom-up by renderOrder,
  // which avoids flicker between road, kerb and grass that are only centimetres apart.
  return new THREE.MeshLambertMaterial({ ...opts, depthWrite: false });
}

// Miter-joined normals for a polyline (left normals, scaled for the joint).
export function polyNormals(pts) {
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
export function strip(c, pts, o0, o1, y, color, vScale = 0) {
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

export function disc(c, x, z, r, y, segs = 14, color = null, uvScale = 0) {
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

export function slice(pts, cum, s0, s1) {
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
  ground.userData.kind = 'ground';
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
  const osmHasControls = (data.points || []).some((p) => p.k === 'stop' || p.k === 'give_way');
  for (const e of osmHasControls ? [] : graph.edges) {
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

  // every mesh gets a kind, so the Google 3D city mode can hide what Google already shows
  const tag = (kind, fn) => {
    const n = group.children.length;
    fn();
    group.children.slice(n).forEach((o) => { if (!o.userData.kind) o.userData.kind = kind; });
  };
  tag('furniture', () => buildDetails(graph, signals, data, tex, group, markLayer));
  const kinds = ['park', 'water', 'pave', 'road', 'junction', 'mark'];
  [parkLayer, waterLayer, paveLayer, roadLayer, junctionLayer, markLayer].forEach((l, i) => tag(kinds[i], () => l.build(group)));

  // --- buildings ---
  const wallMat = new THREE.MeshStandardMaterial({ map: tex.hdb, roughnessMap: tex.hdbGloss, roughness: 1, metalness: 0, vertexColors: true, envMap: worldEnv, envMapIntensity: 0.8 });
  glassyMats.push(wallMat);
  const deckMat = new THREE.MeshLambertMaterial({ map: tex.voidDeck, vertexColors: true });
  const lowMat = new THREE.MeshStandardMaterial({ map: tex.shophouse, roughness: 0.85, metalness: 0, vertexColors: true });
  const roofMat = new THREE.MeshLambertMaterial({ map: tex.roof, vertexColors: true });
  const walls = new Layer(wallMat, 0, false, true);
  const decks = new Layer(deckMat, 0, false, true);
  const lows = new Layer(lowMat, 0, false, true);
  const roofs = new Layer(roofMat, 0, false, true);
  const labels = new Layer(new THREE.MeshBasicMaterial({ map: getAtlas().tex, vertexColors: true, transparent: true, alphaTest: 0.4, depthWrite: false }), 1);
  const colliders = [];
  const pushWall = (c, p, q, y0, y1, area, uScale, vScale, colour) => {
    const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
    const u1 = Math.max(1, Math.round(len / uScale)), v0 = y0 / vScale, v1 = y1 / vScale;
    const P0 = [p[0], y0, p[1]], P1 = [q[0], y0, q[1]], T0 = [p[0], y1, p[1]], T1 = [q[0], y1, q[1]];
    // winding depends on the footprint direction so walls always face outward
    const tris = area > 0 ? [P0, T1, P1, P0, T0, T1] : [P0, P1, T1, P0, T1, T0];
    const uvs = area > 0 ? [[0, v0], [u1, v1], [u1, v0], [0, v0], [0, v1], [u1, v1]] : [[0, v0], [u1, v0], [u1, v1], [0, v0], [u1, v1], [0, v1]];
    for (let k = 0; k < 6; k++) {
      c.pos.push(...tris[k]);
      c.uv.push(uvs[k][0], uvs[k][1]);
      // soft contact shadow where a wall meets the ground
      const ao = y0 === 0 && tris[k][1] === 0 ? 0.6 : 1;
      c.col.push(colour[0] * ao, colour[1] * ao, colour[2] * ao);
    }
  };
  const TEXT_DARK = [0.12, 0.12, 0.14];
  for (const bd of data.buildings || []) {
    const pts = bd.p;
    if (pts.length < 3) continue;
    const area = polygonArea(pts);
    const absArea = Math.abs(area);
    if (absArea < 8) continue;
    let h = bd.h;
    const hash = Math.abs(Math.sin(pts[0][0] * 12.9898 + pts[0][1] * 78.233)) % 1;
    const isCarpark = /MSCP/i.test(bd.nm || '') || bd.k === 'parking';
    if (!h) {
      if (bd.k === 'roof') h = 3.2;
      else if (isCarpark) h = 14;
      else if (absArea > 650 && bd.k !== 'industrial' && bd.k !== 'warehouse') h = 30 + Math.floor(hash * 7) * 2.8;
      else if (bd.k === 'school' || bd.k === 'commercial' || bd.k === 'retail') h = 14;
      else h = 6 + hash * 5;
    }
    const colour = HDB_COLOURS[Math.floor(hash * HDB_COLOURS.length)];
    const cx = pts[0][0], cz = pts[0][1];
    const roofColour = colour.map((v) => v * 0.72);
    const isBlock = h >= 18 && !isCarpark && bd.k !== 'commercial' && bd.k !== 'retail' && bd.k !== 'industrial';
    if (bd.k !== 'roof') {
      for (let i = 0; i < pts.length; i++) {
        const p = pts[i], q = pts[(i + 1) % pts.length];
        if (isBlock) {
          // HDB block: open void deck on the ground floor, flats above
          pushWall(decks.chunk(cx, cz), p, q, 0, 3.2, area, 4, 3.2, [1, 1, 1]);
          pushWall(walls.chunk(cx, cz), p, q, 3.2, h, area, tex.hdbTile[0], tex.hdbTile[1], colour);
        } else {
          pushWall(lows.chunk(cx, cz), p, q, 0, h, area, 4, isCarpark ? 2.8 : 4, isCarpark ? [0.82, 0.82, 0.8] : colour);
        }
      }
      colliders.push({ p: pts, minX: Math.min(...pts.map((q) => q[0])), maxX: Math.max(...pts.map((q) => q[0])),
        minZ: Math.min(...pts.map((q) => q[1])), maxZ: Math.max(...pts.map((q) => q[1])) });
      // block number (e.g. 286B) painted high on the end walls, and names on big buildings
      const label = bd.no ? String(bd.no).slice(0, 6) : (bd.nm && !isCarpark && bd.nm.length < 28 ? bd.nm : null);
      if (label) {
        const edges = pts.map((p, i) => {
          const q = pts[(i + 1) % pts.length];
          return { p, q, len: Math.hypot(q[0] - p[0], q[1] - p[1]) };
        }).filter((w) => w.len > 6);
        edges.sort((a, b2) => (bd.no ? a.len - b2.len : b2.len - a.len));
        const lc = labels.chunk(cx, cz);
        const size = bd.no ? Math.min(2.6, Math.max(1.2, h / 14)) : Math.min(3, Math.max(1.4, h / 8));
        for (const w of edges.slice(0, bd.no ? 2 : 1)) {
          if (textWidth(label, size) > w.len * 0.85) continue;
          const dx = (w.q[0] - w.p[0]) / w.len, dz = (w.q[1] - w.p[1]) / w.len;
          // outward normal for this winding; text reads left-to-right when facing the wall
          const nx = area > 0 ? dz : -dz, nz = area > 0 ? -dx : dx;
          const right = [nz, 0, -nx]; // viewer's right when looking at the wall
          const mid = [(w.p[0] + w.q[0]) / 2 + nx * 0.08, bd.no ? h - size - 1.2 : Math.min(h - size - 1, 6), (w.p[1] + w.q[1]) / 2 + nz * 0.08];
          pushText(lc, label, mid, right, [0, 1, 0], size, bd.no ? TEXT_DARK : [0.75, 0.1, 0.12]);
        }
      }
    }
    addPolygon(roofs.chunk(cx, cz), pts, h, roofColour, 0.25);
  }
  tag('building', () => {
  walls.build(group);
  decks.build(group);
  lows.build(group);
  roofs.build(group);
  });
  tag('label', () => labels.build(group));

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
    const { trunk, crown } = treeGeometry(rand);
    const barkMat = new THREE.MeshStandardMaterial({ map: tex.bark, roughness: 0.95 });
    const leafMat = new THREE.MeshStandardMaterial({ map: tex.leaves, alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.8 });
    const trunks = new THREE.InstancedMesh(trunk, barkMat, treeSpots.length);
    const crowns = new THREE.InstancedMesh(crown, leafMat, treeSpots.length);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const col = new THREE.Color();
    treeSpots.forEach(([x, z, s], i) => {
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rand() * 6.28);
      m.compose(new THREE.Vector3(x, 0, z), q, new THREE.Vector3(s, s * (0.9 + rand() * 0.25), s));
      trunks.setMatrixAt(i, m);
      crowns.setMatrixAt(i, m);
      col.setHSL(0.22 + rand() * 0.06, 0.25, 0.75 + rand() * 0.25);
      crowns.setColorAt(i, col);
    });
    trunks.computeBoundingSphere();
    crowns.computeBoundingSphere();
    trunks.castShadow = crowns.castShadow = true;
    trunks.userData.kind = crowns.userData.kind = 'tree';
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
  if (lights) { lights.group.userData.kind = 'signal'; group.add(lights.group); }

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
  const pole = new THREE.CylinderGeometry(0.09, 0.11, 6.0, 8).translate(0, 3.0, 0);
  const head = new THREE.BoxGeometry(0.38, 1.05, 0.26);
  const backplate = new THREE.BoxGeometry(0.62, 1.3, 0.04);
  const visor = new THREE.BoxGeometry(0.3, 0.04, 0.2);
  const addHead = (m, x, y) => {
    const t = new THREE.Matrix4().makeTranslation(x, y, 0);
    const mm = m.clone().multiply(t);
    poleGeos.push(head.clone().applyMatrix4(mm), backplate.clone().applyMatrix4(mm.clone().multiply(new THREE.Matrix4().makeTranslation(0, 0, -0.15))));
    for (let k = 0; k < 3; k++) {
      poleGeos.push(visor.clone().applyMatrix4(mm.clone().multiply(new THREE.Matrix4().makeTranslation(0, 0.47 - k * 0.32, 0.22))));
      lampPos.push({ k, mat: mm.clone().multiply(new THREE.Matrix4().makeTranslation(0, 0.32 - k * 0.32, 0.135)) });
    }
  };
  for (const ap of signals.list) {
    const n = graph.lanesFor(ap.edge, ap.dir);
    const kerbOff = graph.laneOffset(ap.edge, ap.dir, 0) + LANE_W / 2 + 0.9;
    const p = graph.pointAt(ap.edge, ap.dir, ap.stopS + 0.5, kerbOff);
    const rot = Math.atan2(-p.hx, -p.hz);
    const m = new THREE.Matrix4().makeRotationY(rot).setPosition(p.x, 0, p.z);
    poleGeos.push(pole.clone().applyMatrix4(m));
    const first = lampPos.length;
    addHead(m, 0, 2.9);
    // multi-lane roads also get a head on an arm reaching over the lanes
    if (n >= 2) {
      const reach = Math.min(n * LANE_W * 0.65, 7);
      // local +x points from the kerb pole out over the lanes
      const arm = new THREE.CylinderGeometry(0.06, 0.06, reach, 6).rotateZ(Math.PI / 2).translate(reach / 2, 5.8, 0);
      poleGeos.push(arm.applyMatrix4(m));
      addHead(m, reach - 0.3, 5.1);
    }
    for (let i = first; i < lampPos.length; i++) lampPos[i].ap = ap;
  }
  const group = new THREE.Group();
  const merged = mergeGeometries(poleGeos);
  const hardware = new THREE.Mesh(merged, new THREE.MeshLambertMaterial({ color: 0x3a3d40 }));
  hardware.castShadow = true;
  group.add(hardware);
  const lampGeo = new THREE.CircleGeometry(0.12, 12);
  const lamps = new THREE.InstancedMesh(lampGeo, new THREE.MeshBasicMaterial({ color: 0xffffff }), lampPos.length);
  const m = new THREE.Matrix4();
  lampPos.forEach((l, i) => {
    lamps.setMatrixAt(i, l.mat);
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

// A Singapore roadside tree (rain tree / angsana style): a trunk that forks into
// branches, and a wide umbrella crown made of leaf-clump cards with gaps between them.
function treeGeometry(rand) {
  const parts = [new THREE.CylinderGeometry(0.2, 0.32, 3.2, 8).translate(0, 1.6, 0)];
  const up = new THREE.Vector3(0, 1, 0);
  const branchTips = [];
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2 + rand() * 0.6;
    const len = 2.2 + rand() * 1.2;
    const dir = new THREE.Vector3(Math.cos(a) * 0.75, 0.8 + rand() * 0.3, Math.sin(a) * 0.75).normalize();
    const b = new THREE.CylinderGeometry(0.07, 0.15, len, 6).translate(0, len / 2, 0);
    b.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(up, dir));
    b.translate(0, 2.9, 0);
    parts.push(b);
    branchTips.push(dir.clone().multiplyScalar(len).add(new THREE.Vector3(0, 2.9, 0)));
  }
  const trunk = mergeGeometries(parts.map((g) => { g.deleteAttribute('uv'); return g; }).map((g) => g.toNonIndexed()));
  trunk.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(trunk.attributes.position.count * 2), 2));
  const pos = trunk.attributes.position, uv = trunk.attributes.uv;
  for (let i = 0; i < pos.count; i++) uv.setXY(i, Math.atan2(pos.getZ(i), pos.getX(i)) / Math.PI, pos.getY(i) / 2);

  // crown: cards scattered in a flattened dome, normals pointing out of the dome so it lights like a solid canopy
  const cards = [];
  const centre = new THREE.Vector3(0, 5.4, 0);
  for (let i = 0; i < 46; i++) {
    const a = rand() * Math.PI * 2, e = Math.acos(1 - rand() * 1.15);
    const p = new THREE.Vector3(Math.sin(e) * Math.cos(a) * 3.6, Math.cos(e) * 1.7 - 0.2, Math.sin(e) * Math.sin(a) * 3.6).add(centre);
    if (i < branchTips.length) p.lerp(branchTips[i], 0.5);
    const size = 2.2 + rand() * 1.2;
    const g = new THREE.PlaneGeometry(size, size);
    g.applyQuaternion(new THREE.Quaternion().setFromEuler(new THREE.Euler(rand() * 6.28, rand() * 6.28, rand() * 6.28)));
    g.translate(p.x, p.y, p.z);
    const n = g.attributes.normal;
    const out = p.clone().sub(centre).multiply(new THREE.Vector3(1, 1.8, 1)).normalize();
    for (let k = 0; k < n.count; k++) n.setXYZ(k, out.x, out.y, out.z);
    cards.push(g);
  }
  return { trunk, crown: mergeGeometries(cards) };
}

// Lets building windows reflect the sky.
const glassyMats = [];
let worldEnv = null;
export function setWorldEnvironment(tex) {
  worldEnv = tex;
  for (const m of glassyMats) { m.envMap = tex; m.needsUpdate = true; }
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
