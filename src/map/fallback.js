// A made-up town laid out like a Singapore new town. Used only when the real
// OpenStreetMap file is missing and the live download fails (for example, offline).

export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function buildFallbackMap() {
  const rand = mulberry32(3108);
  const step = 200;
  const xs = [];
  const zs = [];
  for (let x = -800; x <= 800; x += step) xs.push(x);
  for (let z = -600; z <= 600; z += step) zs.push(z);
  const arterialX = new Set([-800, 0, 800]);
  const arterialZ = new Set([-600, 0, 600]);
  const namesX = { '-800': 'Sengkang West Way', 0: 'Compassvale Road', 800: 'Sengkang East Way' };
  const namesZ = { '-600': 'Anchorvale Road', 0: 'Sengkang Square', 600: 'Rivervale Drive' };
  const streetNames = ['Compassvale Street', 'Rivervale Crescent', 'Anchorvale Lane', 'Fernvale Road',
    'Compassvale Bow', 'Rivervale Walk', 'Anchorvale Crescent', 'Sengkang Central', 'Compassvale Drive'];

  const nodes = [];
  const grid = new Map();
  const nodeAt = (x, z) => {
    const key = `${x},${z}`;
    if (!grid.has(key)) {
      grid.set(key, nodes.length);
      nodes.push([x, z]);
    }
    return grid.get(key);
  };

  const roads = [];
  let nameIndex = 0;
  for (const x of xs) {
    const art = arterialX.has(x);
    const n = [];
    for (const z of zs) {
      n.push(nodeAt(x, z));
      // a mid-block point with a gentle wobble so roads are not perfectly straight
      if (z !== zs[zs.length - 1]) n.push(nodeAt(x + (art ? 0 : Math.round((rand() - 0.5) * 6)), z + step / 2));
    }
    roads.push({ n, t: art ? 'primary' : 'residential', l: art ? 6 : 2, o: 0, s: art ? 60 : 50,
      nm: art ? namesX[x] : streetNames[nameIndex++ % streetNames.length] });
  }
  for (const z of zs) {
    const art = arterialZ.has(z);
    const n = [];
    for (const x of xs) {
      n.push(nodeAt(x, z));
      if (x !== xs[xs.length - 1]) n.push(nodeAt(x + step / 2, z + (art ? 0 : Math.round((rand() - 0.5) * 6))));
    }
    roads.push({ n, t: art ? 'secondary' : 'residential', l: art ? 4 : 2, o: 0, s: art ? 60 : 50,
      nm: art ? namesZ[z] : streetNames[nameIndex++ % streetNames.length] });
  }

  const signals = [];
  for (const x of xs) for (const z of zs) {
    if (arterialX.has(x) && arterialZ.has(z)) signals.push(grid.get(`${x},${z}`));
    else if ((arterialX.has(x) || arterialZ.has(z)) && rand() < 0.25) signals.push(grid.get(`${x},${z}`));
  }

  const buildings = [];
  const areas = [];
  const hdbColours = ['hdb'];
  for (let i = 0; i < xs.length - 1; i++) {
    for (let j = 0; j < zs.length - 1; j++) {
      const x0 = xs[i], z0 = zs[j];
      if (rand() < 0.12) {
        areas.push({ k: 'park', p: [[x0 + 22, z0 + 22], [x0 + step - 22, z0 + 22], [x0 + step - 22, z0 + step - 22], [x0 + 22, z0 + step - 22]] });
        continue;
      }
      // two to four slab blocks per quarter of the cell
      for (let qx = 0; qx < 2; qx++) for (let qz = 0; qz < 2; qz++) {
        const cx = x0 + 50 + qx * 100;
        const cz = z0 + 50 + qz * 100;
        if (rand() < 0.15) continue;
        const horizontal = rand() < 0.5;
        const len = 40 + rand() * 18;
        const wid = 12 + rand() * 3;
        const w = horizontal ? len : wid;
        const d = horizontal ? wid : len;
        const ox = (rand() - 0.5) * 12;
        const oz = (rand() - 0.5) * 12;
        const h = rand() < 0.2 ? 8 + rand() * 6 : 34 + Math.floor(rand() * 6) * 6;
        buildings.push({
          p: [[cx - w / 2 + ox, cz - d / 2 + oz], [cx + w / 2 + ox, cz - d / 2 + oz], [cx + w / 2 + ox, cz + d / 2 + oz], [cx - w / 2 + ox, cz + d / 2 + oz]],
          h, k: hdbColours[0],
        });
      }
    }
  }

  return {
    v: 1, id: 'sengkang', name: 'Sengkang (practice town)', source: 'fallback',
    attribution: 'Practice layout (real map data not loaded)',
    origin: { lat: 1.3897, lon: 103.8942 }, nodes, roads, signals, buildings, areas,
  };
}
