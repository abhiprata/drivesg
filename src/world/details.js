import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Layer, polyNormals, strip, slice } from './build.js';
import { LANE_W } from './graph.js';
import { getAtlas, pushText, textWidth } from './glyphs.js';
import { busStopTexture, stopSignTexture, giveWayTexture } from './textures.js';

// Street furniture that makes the town read as Sengkang: kerbs, street name signs,
// bus stops with their names, the elevated LRT, zebra crossings and mapped stop /
// give-way signs.

const WHITE = [0.95, 0.95, 0.92];
const BLACK = [0.08, 0.08, 0.09];

function place(geo, x, y, z, rotY) {
  return geo.clone().applyMatrix4(new THREE.Matrix4().makeRotationY(rotY).setPosition(x, y, z));
}

export function buildDetails(graph, signals, data, tex, group, markLayer) {
  const labels = new Layer(new THREE.MeshBasicMaterial({ map: getAtlas().tex, vertexColors: true, transparent: true, alphaTest: 0.4, side: THREE.FrontSide }), 1);
  const metal = [];   // grey poles and frames
  const plates = [];  // white sign plates
  const concrete = []; // LRT viaduct, shelters
  const blue = [];    // bus stop fascia
  const lrt = [], lrtBlue = []; // viaduct piers and stations
  const signFaces = { stop: [], giveway: [], bus: [] };

  // ---- kerbs: a 15 cm concrete edge along every road ----
  const kerbLayer = new Layer(new THREE.MeshLambertMaterial({ map: tex.kerb }), 0, false, true);
  for (const e of graph.edges) {
    const s0 = e.trimA, s1 = e.len - e.trimB;
    if (s1 - s0 < 1) continue;
    const line = slice(e.pts, e.cum, s0, s1);
    const mid = line[Math.floor(line.length / 2)];
    const c = kerbLayer.chunk(mid[0], mid[1]);
    const half = e.width / 2;
    kerbFace(c, line, half, 1);
    kerbFace(c, line, -half, -1);
  }
  kerbLayer.build(group);
  group.children.slice(-kerbLayer.chunks.size).forEach((m) => { m.userData.kind = 'kerb'; });

  // ---- street name signs at junction corners ----
  const plateBox = new THREE.BoxGeometry(1, 1, 0.04);
  const pole = new THREE.CylinderGeometry(0.045, 0.045, 2.9, 6).translate(0, 1.45, 0);
  const named = new Set();
  for (const n of graph.nodes) {
    if (n.degree < 3) continue;
    for (const eid of n.edges) {
      const e = graph.edges[eid];
      if (!e.name || e.len < 25) continue;
      const key = `${e.name}@${Math.round(n.x / 60)},${Math.round(n.z / 60)}`;
      if (named.has(key)) continue;
      named.add(key);
      const dir = e.a === n.id ? 1 : -1; // travelling away from the junction along this road
      const s = Math.min(e.len * 0.4, graph.trimStart(e, dir) + 2.5);
      const p = graph.pointAt(e, dir, s, e.width / 2 + 1.4);
      const rot = Math.atan2(-p.hz, p.hx); // plate's local x runs along the road it names
      const name = e.name.length > 30 ? e.name.slice(0, 30) : e.name;
      const th = 0.24;
      const w = textWidth(name, th) + 0.36;
      metal.push(place(pole, p.x, 0, p.z, 0));
      const plate = plateBox.clone().scale(w, 0.42, 1);
      plates.push(place(plate, p.x, 2.7, p.z, rot));
      // text on both faces
      const rx = p.hx, rz = p.hz;
      const nx = -p.hz, nz = p.hx;
      const lc = labels.chunk(p.x, p.z);
      pushText(lc, name, [p.x + nx * 0.025, 2.58, p.z + nz * 0.025], [rx, 0, rz], [0, 1, 0], th, BLACK);
      pushText(lc, name, [p.x - nx * 0.025, 2.58, p.z - nz * 0.025], [-rx, 0, -rz], [0, 1, 0], th, BLACK);
    }
  }

  // ---- points from the map: bus stops, crossings, stop / give-way signs, stations ----
  const roofGeo = new THREE.BoxGeometry(7, 0.18, 2.6);
  const backGeo = new THREE.BoxGeometry(6.6, 1.8, 0.06);
  const postGeo = new THREE.BoxGeometry(0.12, 2.6, 0.12);
  const benchGeo = new THREE.BoxGeometry(4, 0.08, 0.5);
  const fasciaGeo = new THREE.BoxGeometry(7.02, 0.34, 0.06);
  const signPole = new THREE.CylinderGeometry(0.045, 0.045, 2.3, 6).translate(0, 1.15, 0);
  let osmControls = 0;
  for (const pt of data.points || []) {
    if (pt.k === 'bus_stop') {
      const near = graph.nearest(pt.p[0], pt.p[1], 25);
      if (!near) continue;
      const e = near.edge;
      const side = near.lateral >= 0 ? 1 : -1; // which side of the road the stop is on
      const dir = side > 0 ? 1 : -1;          // traffic on that side travels this way (keep left)
      if (e.oneway && dir < 0) continue;
      const s = dir > 0 ? near.s : e.len - near.s;
      const off = graph.laneOffset(e, dir, 0) + LANE_W / 2 + 2.2;
      const p = graph.pointAt(e, dir, s, off);
      // shelter: local x runs along the road, local +z faces the road
      const rot = Math.atan2(-p.hz, p.hx);
      const lx = p.hx, lz = p.hz;     // along the road
      const fx = -p.hz, fz = p.hx;    // toward the road
      const m = (geo, ox, oy, oz) => place(geo, p.x + lx * ox + fx * oz, oy, p.z + lz * ox + fz * oz, rot);
      concrete.push(m(roofGeo, 0, 2.6, 0));
      concrete.push(m(backGeo, 0, 1.2, -1.15));
      for (const ox of [-3.2, 3.2]) { metal.push(m(postGeo, ox, 1.3, -1.1)); metal.push(m(postGeo, ox, 1.3, 1.1)); }
      metal.push(m(benchGeo, 0, 0.45, -0.85));
      blue.push(m(fasciaGeo, 0, 2.45, 1.32));
      const label = (pt.nm || 'Bus Stop').slice(0, 26);
      const lc = labels.chunk(p.x, p.z);
      const th = 0.2;
      if (textWidth(label, th) < 6.8) pushText(lc, label, [p.x + fx * 1.36, 2.36, p.z + fz * 1.36], [lx, 0, lz], [0, 1, 0], th, WHITE);
      // bus stop pole sign at the kerb end
      const sp = [p.x + lx * 3.8 + fx * 1.6, p.z + lz * 3.8 + fz * 1.6];
      metal.push(place(signPole, sp[0], 0, sp[1], 0));
      signFaces.bus.push([sp[0], sp[1], Math.atan2(-p.hx, -p.hz)]);
    } else if (pt.k === 'crossing' && pt.i !== undefined) {
      const c = pt.c || '';
      if (c === 'unmarked' || c === 'no' || c === 'informal') continue;
      const uses = graph.nodeUses.get(pt.i);
      if (!uses || !uses.length) continue;
      const { e, k } = uses[0];
      const s = e.cum[k];
      if (s < 3 || s > e.len - 3) continue;
      const half = e.width / 2 - 0.2;
      const mc = markLayer.chunk(e.pts[0][0], e.pts[0][1]);
      if (c === 'traffic_signals') {
        // signalised crossing: two dashed lines across the road
        for (const ds of [-1.6, 1.6]) {
          const a = graph.pointAt(e, 1, s + ds - 0.1, 0), b = graph.pointAt(e, 1, s + ds + 0.1, 0);
          for (let o = -half; o < half; o += 0.9) strip(mc, [[a.x, a.z], [b.x, b.z]], o, Math.min(o + 0.5, half), 0, WHITE);
        }
      } else {
        // zebra: stripes parallel to the road
        const a = graph.pointAt(e, 1, s - 1.5, 0), b = graph.pointAt(e, 1, s + 1.5, 0);
        for (let o = -half; o < half - 0.3; o += 1.0) strip(mc, [[a.x, a.z], [b.x, b.z]], o, o + 0.5, 0, WHITE);
      }
    } else if ((pt.k === 'stop' || pt.k === 'give_way') && pt.i !== undefined) {
      const uses = graph.nodeUses.get(pt.i);
      if (!uses || !uses.length) continue;
      osmControls++;
      const { e, k } = uses[0];
      let dirs = e.oneway ? [1] : pt.d === 'f' ? [1] : pt.d === 'b' ? [-1] : [];
      if (!dirs.length) {
        // no direction mapped: it faces traffic heading to the nearer junction
        const toB = e.len - e.cum[k], toA = e.cum[k];
        dirs = [toB < toA ? 1 : -1];
      }
      for (const dir of dirs) {
        const s = dir > 0 ? e.cum[k] : e.len - e.cum[k];
        const p = graph.pointAt(e, dir, Math.max(0, s - 1), graph.laneOffset(e, dir, 0) + LANE_W / 2 + 1.1);
        metal.push(place(signPole, p.x, 0, p.z, 0));
        signFaces[pt.k === 'stop' ? 'stop' : 'giveway'].push([p.x, p.z, Math.atan2(-p.hx, -p.hz)]);
        // the matching line across the lanes
        const nl = graph.lanesFor(e, dir);
        const o0 = graph.laneOffset(e, dir, nl - 1) - LANE_W / 2, o1 = graph.laneOffset(e, dir, 0) + LANE_W / 2 - 0.3;
        const a = graph.pointAt(e, dir, s - 0.2, 0), b = graph.pointAt(e, dir, s + 0.2, 0);
        const mc = markLayer.chunk(p.x, p.z);
        if (pt.k === 'stop') strip(mc, [[a.x, a.z], [b.x, b.z]], o0, o1, 0, WHITE);
        else for (let o = o0; o < o1; o += 1.2) strip(mc, [[a.x, a.z], [b.x, b.z]], o, Math.min(o + 0.6, o1), 0, WHITE);
      }
    }
  }

  // ---- elevated LRT viaduct and stations ----
  const DECK = 9;
  const deckLayer = new Layer(new THREE.MeshLambertMaterial({ color: 0xc9c6bf }), 0, false, true);
  const pier = new THREE.CylinderGeometry(0.7, 0.8, DECK - 0.6, 10).translate(0, (DECK - 0.6) / 2, 0);
  const lrtLines = [];
  for (const r of data.rail || []) {
    if (r.t !== 'light_rail' || r.p.length < 2) continue;
    lrtLines.push(r.p);
    const mid = r.p[Math.floor(r.p.length / 2)];
    const c = deckLayer.chunk(mid[0], mid[1]);
    viaduct(c, r.p, 1.6, DECK);
    let acc = 0;
    for (let i = 1; i < r.p.length; i++) {
      const a = r.p[i - 1], b = r.p[i];
      const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
      for (let d = (30 - acc) % 30; d < L; d += 30) {
        const t = d / L;
        lrt.push(place(pier, a[0] + (b[0] - a[0]) * t, 0, a[1] + (b[1] - a[1]) * t, 0));
      }
      acc = (acc + L) % 30;
    }
  }
  for (const pt of data.points || []) {
    if (pt.k !== 'station' || !lrtLines.length) continue;
    // stations on the LRT sit on the viaduct; find its direction there
    let best = null, bestD = 60;
    for (const line of lrtLines) for (let i = 1; i < line.length; i++) {
      const a = line[i - 1], b = line[i];
      const dx = b[0] - a[0], dz = b[1] - a[1], L2 = dx * dx + dz * dz || 1;
      const t = Math.max(0, Math.min(1, ((pt.p[0] - a[0]) * dx + (pt.p[1] - a[1]) * dz) / L2));
      const x = a[0] + dx * t, z = a[1] + dz * t, d = Math.hypot(pt.p[0] - x, pt.p[1] - z);
      if (d < bestD) { bestD = d; best = { x, z, rot: Math.atan2(dx, dz) }; }
    }
    if (!best) continue;
    const st = new THREE.BoxGeometry(12, 5, 50);
    lrt.push(place(st, best.x, DECK + 2.3, best.z, best.rot));
    const roof = new THREE.BoxGeometry(14, 0.4, 54);
    lrtBlue.push(place(roof, best.x, DECK + 5.0, best.z, best.rot));
    if (pt.nm) {
      const lx = Math.cos(best.rot), lz = -Math.sin(best.rot); // station side normal
      const ax = Math.sin(best.rot), az = Math.cos(best.rot);
      const lc = labels.chunk(best.x, best.z);
      for (const side of [1, -1]) {
        pushText(lc, pt.nm.slice(0, 24), [best.x + lx * 6.05 * side, DECK + 2.6, best.z + lz * 6.05 * side], [ax * -side, 0, az * -side], [0, 1, 0], 1.1, [0.15, 0.25, 0.45]);
      }
    }
  }
  deckLayer.build(group);
  group.children.slice(-deckLayer.chunks.size).forEach((m) => { m.userData.kind = 'lrt'; });

  // ---- merge and add everything ----
  const addMerged = (geos, mat, kind) => {
    if (!geos.length) return;
    for (let i = 0; i < geos.length; i += 2000) {
      const m = new THREE.Mesh(mergeGeometries(geos.slice(i, i + 2000)), mat);
      if (kind) m.userData.kind = kind;
      m.castShadow = true;
      m.receiveShadow = true;
      group.add(m);
    }
  };
  addMerged(metal, new THREE.MeshLambertMaterial({ color: 0x8c9196 }));
  addMerged(plates, new THREE.MeshLambertMaterial({ color: 0xf6f6f2 }));
  addMerged(concrete, new THREE.MeshLambertMaterial({ color: 0xcfccc4 }));
  addMerged(blue, new THREE.MeshLambertMaterial({ color: 0x1d5ea8 }));
  addMerged(lrt, new THREE.MeshLambertMaterial({ color: 0xcfccc4 }), 'lrt');
  addMerged(lrtBlue, new THREE.MeshLambertMaterial({ color: 0x1d5ea8 }), 'lrt');
  labels.build(group);

  const faceGeo = new THREE.PlaneGeometry(0.75, 0.75).translate(0, 2.3, 0.06);
  const busGeo = new THREE.PlaneGeometry(0.5, 1).translate(0, 2.1, 0.06);
  const mk = (items, geo, t) => {
    if (!items.length) return;
    const mat = new THREE.MeshBasicMaterial({ map: t, transparent: true, alphaTest: 0.5, side: THREE.DoubleSide });
    const im = new THREE.InstancedMesh(geo, mat, items.length);
    const m = new THREE.Matrix4();
    items.forEach(([x, z, rot], i) => { m.makeRotationY(rot); m.setPosition(x, 0, z); im.setMatrixAt(i, m); });
    im.computeBoundingSphere();
    group.add(im);
  };
  mk(signFaces.stop, faceGeo, stopSignTexture());
  mk(signFaces.giveway, faceGeo, giveWayTexture());
  mk(signFaces.bus, busGeo, busStopTexture());
  return { osmControls };
}

// Vertical kerb face plus a narrow top, on the road's left (side 1) or right (side -1).
function kerbFace(c, pts, off, side) {
  const nrm = polyNormals(pts);
  const H = 0.15, T = 0.3;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i], na = nrm[i - 1], nb = nrm[i];
    const A = [a[0] + na[0] * off, a[1] + na[1] * off], B = [b[0] + nb[0] * off, b[1] + nb[1] * off];
    const A2 = [a[0] + na[0] * (off + side * T), a[1] + na[1] * (off + side * T)];
    const B2 = [b[0] + nb[0] * (off + side * T), b[1] + nb[1] * (off + side * T)];
    const L = Math.hypot(B[0] - A[0], B[1] - A[1]);
    // face toward the road
    const face = side > 0
      ? [[A, 0], [B, 0], [B, H], [A, 0], [B, H], [A, H]]
      : [[A, 0], [B, H], [B, 0], [A, 0], [A, H], [B, H]];
    const top = side > 0
      ? [[A, H], [B, H], [B2, H], [A, H], [B2, H], [A2, H]]
      : [[A, H], [B2, H], [B, H], [A, H], [A2, H], [B2, H]];
    for (const tri of [face, top]) for (const [p, y] of tri) {
      c.pos.push(p[0], y, p[1]);
      c.uv.push((p === B || p === B2 ? L : 0) / 2, y * 2);
    }
  }
}

// Box-section guideway: top and both sides.
function viaduct(c, pts, half, y) {
  const nrm = polyNormals(pts);
  const D = 1.3;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i], na = nrm[i - 1], nb = nrm[i];
    const L = (o, p, n) => [p[0] + n[0] * o, p[1] + n[1] * o];
    const aL = L(half, a, na), bL = L(half, b, nb), aR = L(-half, a, na), bR = L(-half, b, nb);
    const quad = (p0, p1, p2, p3) => {
      for (const p of [p0, p1, p2, p0, p2, p3]) c.pos.push(p[0], p[1], p[2]);
    };
    // top (facing up): aR, bR, bL, aL ordered so the normal points up
    quad([aR[0], y, aR[1]], [bR[0], y, bR[1]], [bL[0], y, bL[1]], [aL[0], y, aL[1]]);
    // underside
    quad([aR[0], y - D, aR[1]], [aL[0], y - D, aL[1]], [bL[0], y - D, bL[1]], [bR[0], y - D, bR[1]]);
    // sides (double sided by drawing both windings)
    for (const [p, q] of [[aL, bL], [aR, bR]]) {
      quad([p[0], y - D, p[1]], [q[0], y - D, q[1]], [q[0], y + 0.5, q[1]], [p[0], y + 0.5, p[1]]);
      quad([p[0], y - D, p[1]], [p[0], y + 0.5, p[1]], [q[0], y + 0.5, q[1]], [q[0], y - D, q[1]]);
    }
  }
}
