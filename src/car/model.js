import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

// Low-poly cars. The model faces +z, with the driver on the RIGHT (local -x),
// as in Singapore's right-hand-drive cars.

function box(w, h, d, x, y, z) {
  return new THREE.BoxGeometry(w, h, d).translate(x, y, z);
}

function cabin(w, h, d, y, z, taper = 0.22) {
  const g = new THREE.BoxGeometry(w, h, d).translate(0, y, z);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    if (p.getY(i) > y) {
      p.setX(i, p.getX(i) * 0.86);
      p.setZ(i, z + (p.getZ(i) - z) * (1 - taper));
    }
  }
  g.computeVertexNormals();
  return g;
}

const shared = {};
function parts(kind) {
  if (shared[kind]) return shared[kind];
  let body, glass, dark, tail, head, roofSign = null;
  if (kind === 'van') {
    body = mergeGeometries([box(1.85, 0.75, 4.7, 0, 0.62, 0), cabin(1.8, 1.0, 3.6, 1.45, -0.45, 0.05)]);
    glass = mergeGeometries([cabin(1.83, 0.5, 3.3, 1.55, -0.4, 0.05).scale(1, 1, 1), box(1.5, 0.5, 0.05, 0, 1.55, 1.4)]);
  } else {
    body = mergeGeometries([box(1.78, 0.62, 4.5, 0, 0.58, 0), cabin(1.62, 0.6, 2.3, 1.18, -0.25)]);
    glass = mergeGeometries([
      cabin(1.64, 0.42, 2.2, 1.17, -0.25).scale(1.005, 1, 1.005),
    ]);
  }
  dark = mergeGeometries([
    box(1.82, 0.22, 0.25, 0, 0.36, 2.2), box(1.82, 0.22, 0.25, 0, 0.36, -2.2),
  ]);
  tail = mergeGeometries([box(0.42, 0.14, 0.05, 0.6, 0.72, -2.26), box(0.42, 0.14, 0.05, -0.6, 0.72, -2.26)]);
  head = mergeGeometries([box(0.4, 0.13, 0.05, 0.6, 0.7, 2.26), box(0.4, 0.13, 0.05, -0.6, 0.7, 2.26)]);
  if (kind === 'taxi') roofSign = box(0.6, 0.2, 0.25, 0, 1.6, -0.25);
  const wheel = new THREE.CylinderGeometry(0.31, 0.31, 0.22, 8).rotateZ(Math.PI / 2);
  shared[kind] = { body, glass, dark, tail, head, wheel, roofSign };
  return shared[kind];
}

const MATS = {
  glass: new THREE.MeshLambertMaterial({ color: 0x1d2a36, flatShading: true }),
  dark: new THREE.MeshLambertMaterial({ color: 0x202224 }),
  wheel: new THREE.MeshLambertMaterial({ color: 0x151515, flatShading: true }),
  head: new THREE.MeshBasicMaterial({ color: 0xfff6d5 }),
  sign: new THREE.MeshBasicMaterial({ color: 0xffffff }),
};
const bodyMats = new Map();
function bodyMat(color) {
  if (!bodyMats.has(color)) bodyMats.set(color, new THREE.MeshLambertMaterial({ color, flatShading: true }));
  return bodyMats.get(color);
}

const WHEEL_POS = [[0.78, 1.35], [-0.78, 1.35], [0.78, -1.4], [-0.78, -1.4]];

export function createCar({ color = 0xc8ccd2, kind = 'sedan', detailed = false } = {}) {
  const p = parts(kind);
  const g = new THREE.Group();
  g.add(new THREE.Mesh(p.body, bodyMat(color)));
  g.add(new THREE.Mesh(p.glass, MATS.glass));
  g.add(new THREE.Mesh(p.dark, MATS.dark));
  g.add(new THREE.Mesh(p.head, MATS.head));
  if (p.roofSign) g.add(new THREE.Mesh(p.roofSign, MATS.sign));
  const tailMat = new THREE.MeshBasicMaterial({ color: 0x5a0d0d });
  g.add(new THREE.Mesh(p.tail, tailMat));

  const wheels = [];
  if (detailed) {
    for (const [x, z] of WHEEL_POS) {
      const pivot = new THREE.Group();
      pivot.position.set(x, 0.31, z);
      const w = new THREE.Mesh(p.wheel, MATS.wheel);
      pivot.add(w);
      g.add(pivot);
      wheels.push({ pivot, w, front: z > 0 });
    }
  } else {
    const merged = mergeGeometries(WHEEL_POS.map(([x, z]) => p.wheel.clone().translate(x, 0.31, z)));
    g.add(new THREE.Mesh(merged, MATS.wheel));
  }

  // indicators: small amber blocks on each corner
  const indL = new THREE.MeshBasicMaterial({ color: 0x3a2a08 });
  const indR = new THREE.MeshBasicMaterial({ color: 0x3a2a08 });
  const ind = (mat, x) => {
    g.add(new THREE.Mesh(box(0.14, 0.1, 0.05, x, 0.72, 2.27), mat));
    g.add(new THREE.Mesh(box(0.14, 0.1, 0.05, x, 0.86, -2.27), mat));
  };
  ind(indL, 0.84);
  ind(indR, -0.84);

  // soft blob shadow
  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(2.2, 4.9).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.35, depthWrite: false }),
  );
  shadow.position.y = 0.02;
  shadow.renderOrder = -4;
  g.add(shadow);

  return {
    group: g,
    wheels,
    setBrake(on) { tailMat.color.setHex(on ? 0xff2020 : 0x5a0d0d); },
    setReverse(on) { if (on) tailMat.color.setHex(0xffd0d0); },
    setIndicators(left, right) {
      indL.color.setHex(left ? 0xffa500 : 0x3a2a08);
      indR.color.setHex(right ? 0xffa500 : 0x3a2a08);
    },
    setWheels(steer, spin) {
      for (const w of wheels) {
        w.pivot.rotation.y = w.front ? steer : 0;
        w.w.rotation.x = spin;
      }
    },
  };
}

export const CAR_COLOURS = [0xf2f2f2, 0x1b1b1b, 0xb8bcc2, 0x7d8288, 0x9e1b1b, 0x1e3f7a, 0xd6d0c4, 0x2f5d3a, 0x5b4636];
