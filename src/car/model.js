import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

// Low-poly cars. The model faces +z, with the driver on the RIGHT (local -x),
// as in Singapore's right-hand-drive cars.

function box(w, h, d, x, y, z) {
  return new THREE.BoxGeometry(w, h, d).translate(x, y, z);
}

// Side profile (length along z, height y) extruded across the car's width, with
// rounded edges. Lower body, glass "greenhouse" and roof are separate pieces.
function profile(points, width, bevel = 0.05) {
  const shape = new THREE.Shape(points.map(([z, y]) => new THREE.Vector2(z, y)));
  const g = new THREE.ExtrudeGeometry(shape, {
    depth: width - bevel * 2, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel * 0.8, bevelSegments: 2, curveSegments: 4,
  });
  // shape x -> car z (forward), extrusion -> car x, centred
  g.rotateY(-Math.PI / 2);
  g.translate((width - bevel * 2) / 2, 0, 0);
  g.deleteAttribute('uv');
  g.computeVertexNormals();
  return g;
}

const SHAPES = {
  sedan: {
    body: [[-2.25, 0.32], [-2.3, 0.72], [-2.22, 0.97], [-1.35, 1.02], [1.1, 1.02], [2.12, 0.88], [2.29, 0.62], [2.22, 0.3]],
    glass: [[-1.4, 0.99], [-0.86, 1.38], [0.36, 1.41], [1.14, 0.99]],
    roof: [[-0.9, 1.37], [0.4, 1.4], [0.37, 1.46], [-0.88, 1.43]],
    width: 1.78, glassWidth: 1.58, len: 4.6,
  },
  van: {
    body: [[-2.35, 0.34], [-2.38, 1.0], [1.3, 1.05], [2.25, 0.92], [2.36, 0.6], [2.3, 0.32]],
    glass: [[-2.3, 1.0], [-2.3, 1.8], [0.9, 1.84], [1.55, 1.02]],
    roof: [[-2.32, 1.78], [0.95, 1.82], [0.93, 1.9], [-2.3, 1.87]],
    width: 1.85, glassWidth: 1.72, len: 4.8,
  },
};

const shared = {};
function parts(kind) {
  if (shared[kind]) return shared[kind];
  const sh = kind === 'van' ? SHAPES.van : SHAPES.sedan;
  const body = mergeGeometries([profile(sh.body, sh.width, 0.07), profile(sh.roof, sh.glassWidth + 0.04, 0.02)]);
  const glass = profile(sh.glass, sh.glassWidth, 0.03);
  const L = sh.len / 2;
  const dark = mergeGeometries([
    box(sh.width + 0.02, 0.2, 0.22, 0, 0.36, L - 0.12), box(sh.width + 0.02, 0.2, 0.22, 0, 0.36, -L + 0.12),
    box(0.16, 0.1, 0.2, sh.width / 2 + 0.06, 1.02, 0.95), box(0.16, 0.1, 0.2, -sh.width / 2 - 0.06, 1.02, 0.95), // mirrors
  ]);
  const tail = mergeGeometries([box(0.44, 0.14, 0.05, 0.6, 0.8, -L + 0.02), box(0.44, 0.14, 0.05, -0.6, 0.8, -L + 0.02)]);
  const head = mergeGeometries([box(0.42, 0.12, 0.05, 0.58, 0.74, L - 0.03), box(0.42, 0.12, 0.05, -0.58, 0.74, L - 0.03)]);
  const roofSign = kind === 'taxi' ? box(0.6, 0.2, 0.25, 0, 1.56, -0.25) : null;
  const wheel = new THREE.CylinderGeometry(0.31, 0.31, 0.22, 18).rotateZ(Math.PI / 2);
  shared[kind] = { body, glass, dark, tail, head, wheel, roofSign };
  return shared[kind];
}

const MATS = {
  glass: new THREE.MeshStandardMaterial({ color: 0x0e151d, metalness: 0.2, roughness: 0.05 }),
  dark: new THREE.MeshStandardMaterial({ color: 0x1b1c1e, roughness: 0.7 }),
  wheel: new THREE.MeshStandardMaterial({ color: 0x141414, roughness: 0.9 }),
  head: new THREE.MeshBasicMaterial({ color: 0xfff6d5 }),
  sign: new THREE.MeshBasicMaterial({ color: 0xffffff }),
};
const bodyMats = new Map();
let envMap = null;
export function setCarEnvironment(tex) {
  envMap = tex;
  MATS.glass.envMap = tex;
  MATS.glass.envMapIntensity = 0.9;
  for (const m of bodyMats.values()) m.envMap = tex;
}
function bodyMat(color) {
  if (!bodyMats.has(color)) bodyMats.set(color, new THREE.MeshPhysicalMaterial({ color, metalness: 0.4, roughness: 0.35, clearcoat: 1, clearcoatRoughness: 0.1, envMap, envMapIntensity: 1.0 }));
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
    g.add(new THREE.Mesh(box(0.14, 0.1, 0.05, x, 0.74, 2.28), mat));
    g.add(new THREE.Mesh(box(0.14, 0.1, 0.05, x, 0.92, -2.24), mat));
  };
  ind(indL, 0.84);
  ind(indR, -0.84);

  // soft blob shadow
  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(2.2, 4.9).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.22, depthWrite: false }),
  );
  shadow.position.y = 0.02;
  shadow.renderOrder = -4;
  g.add(shadow);

  g.traverse((o) => { if (o.isMesh && o !== shadow) o.castShadow = true; });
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
