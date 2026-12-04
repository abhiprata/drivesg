// Turns raw OpenStreetMap (Overpass API) data into the compact map format the game uses.
// Shared by the browser (live download) and scripts/fetch-osm.mjs (baked file).

export const AREAS = {
  sengkang: {
    id: 'sengkang',
    name: 'Sengkang',
    south: 1.3755,
    west: 103.8805,
    north: 1.4040,
    east: 103.9080,
  },
};

export const OVERPASS_ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
];

const ROAD_TYPES =
  'motorway|trunk|primary|secondary|tertiary|unclassified|residential|living_street|' +
  'motorway_link|trunk_link|primary_link|secondary_link|tertiary_link';

export function overpassQuery(area) {
  const bb = `${area.south},${area.west},${area.north},${area.east}`;
  return `[out:json][timeout:120];
(
  way["highway"~"^(${ROAD_TYPES})$"](${bb});
  way["building"](${bb});
  way["leisure"="park"](${bb});
  way["natural"="water"](${bb});
  way["railway"~"^(light_rail|subway|rail)$"](${bb});
  node["highway"~"^(traffic_signals|stop|give_way|crossing|bus_stop)$"](${bb});
  node["railway"~"^(station|halt)$"](${bb});
);
out body;
>;
out skel qt;`;
}

export async function downloadOverpass(area, { headers = {}, retries = 1, log = () => {} } = {}) {
  const body = 'data=' + encodeURIComponent(overpassQuery(area));
  let lastError;
  for (let attempt = 0; attempt <= retries; attempt++) {
    for (const url of OVERPASS_ENDPOINTS) {
      try {
        const res = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded', ...headers },
          body,
        });
        if (!res.ok) throw new Error(`${url} answered ${res.status}`);
        return await res.json();
      } catch (err) {
        log(String(err.message || err));
        lastError = err;
      }
    }
    // busy servers: wait a little longer each round before trying again
    if (attempt < retries) await new Promise((r) => setTimeout(r, 20000 * (attempt + 1)));
  }
  throw lastError || new Error('No Overpass server answered');
}

const r1 = (v) => Math.round(v * 10) / 10;

function parseNumber(v) {
  if (v == null) return 0;
  const n = parseFloat(String(v).replace(',', '.'));
  return Number.isFinite(n) ? n : 0;
}

export function convertOverpass(json, area) {
  const lat0 = (area.south + area.north) / 2;
  const lon0 = (area.west + area.east) / 2;
  const kx = Math.cos((lat0 * Math.PI) / 180) * 111320;
  const kz = 110540;
  // x grows east, z grows south (so north is -z), in metres from the area centre.
  const project = (lat, lon) => [r1((lon - lon0) * kx), r1(-(lat - lat0) * kz)];

  const latlon = new Map();
  const signalIds = [];
  const pointIds = []; // stop / give-way / crossing / bus stop / station nodes
  const ways = [];
  for (const el of json.elements || []) {
    if (el.type === 'node') {
      latlon.set(el.id, [el.lat, el.lon]);
      if (el.tags && el.tags.highway === 'traffic_signals') signalIds.push(el);
      else if (el.tags && (el.tags.highway || el.tags.railway)) pointIds.push(el);
    } else if (el.type === 'way' && el.tags) {
      ways.push(el);
    }
  }

  const roadIndex = new Map();
  const nodes = [];
  const indexOf = (id) => {
    let i = roadIndex.get(id);
    if (i !== undefined) return i;
    const ll = latlon.get(id);
    if (!ll) return -1;
    i = nodes.length;
    roadIndex.set(id, i);
    nodes.push(project(ll[0], ll[1]));
    return i;
  };

  const roads = [];
  const rail = [];
  const buildings = [];
  const areas = [];

  for (const way of ways) {
    const t = way.tags;
    if (t.highway) {
      if (t.area === 'yes') continue;
      if (t.tunnel && t.tunnel !== 'no') continue; // underground roads would float on the surface
      if (t.access === 'private' || t.access === 'no') continue;
      let ids = way.nodes.slice();
      let oneway =
        t.oneway === 'yes' || t.oneway === '1' || t.oneway === 'true' ||
        t.junction === 'roundabout' || t.junction === 'circular' ||
        t.highway === 'motorway' || t.highway === 'motorway_link';
      if (t.oneway === '-1') {
        ids.reverse();
        oneway = true;
      }
      if (t.oneway === 'no') oneway = false;
      const n = [];
      for (const id of ids) {
        const i = indexOf(id);
        if (i >= 0 && n[n.length - 1] !== i) n.push(i);
      }
      if (n.length < 2) continue;
      roads.push({
        n,
        t: t.highway,
        l: Math.round(parseNumber(t.lanes)),
        o: oneway ? 1 : 0,
        s: Math.round(parseNumber(t.maxspeed)),
        nm: t.name || t.ref || '',
      });
    } else if (t.building) {
      const pts = [];
      for (const id of way.nodes) {
        const ll = latlon.get(id);
        if (ll) pts.push(project(ll[0], ll[1]));
      }
      if (pts.length < 4) continue;
      const a = pts[0], b = pts[pts.length - 1];
      if (a[0] === b[0] && a[1] === b[1]) pts.pop();
      if (pts.length < 3) continue;
      let h = parseNumber(t.height);
      if (!h) {
        const levels = parseNumber(t['building:levels']);
        if (levels) h = levels * 3 + 1;
      }
      const bld = { p: pts, h: r1(h), k: t.building };
      if (t['addr:housenumber']) bld.no = t['addr:housenumber'];
      if (t.name) bld.nm = t.name;
      buildings.push(bld);
    } else if (t.railway) {
      if (t.tunnel && t.tunnel !== 'no') continue;
      const pts = [];
      for (const id of way.nodes) {
        const ll = latlon.get(id);
        if (ll) pts.push(project(ll[0], ll[1]));
      }
      if (pts.length >= 2) rail.push({ t: t.railway, p: pts, up: t.bridge && t.bridge !== 'no' ? 1 : 0, nm: t.name || '' });
    } else if (t.leisure === 'park' || t.natural === 'water') {
      const pts = [];
      for (const id of way.nodes) {
        const ll = latlon.get(id);
        if (ll) pts.push(project(ll[0], ll[1]));
      }
      if (pts.length >= 4) areas.push({ k: t.natural === 'water' ? 'water' : 'park', p: pts });
    }
  }

  // Traffic lights stay exactly where they are mapped. d = which way of travel they face:
  // 'f' forward along the road, 'b' backward, '' both / at the junction itself.
  const signals = [];
  for (const el of signalIds) {
    const i = roadIndex.get(el.id);
    if (i === undefined) continue;
    const dirTag = el.tags['traffic_signals:direction'] || el.tags.direction || '';
    const d = dirTag === 'forward' ? 'f' : dirTag === 'backward' ? 'b' : '';
    signals.push({ i, d, x: el.tags.crossing === 'traffic_signals' || el.tags.traffic_signals === 'crossing' ? 1 : 0 });
  }
  const points = [];
  for (const el of pointIds) {
    const t = el.tags;
    const kind = t.railway ? 'station' : t.highway;
    const pt = { k: kind, p: project(el.lat, el.lon) };
    const i = roadIndex.get(el.id);
    if (i !== undefined) pt.i = i;
    if (t.name) pt.nm = t.name;
    if (kind === 'bus_stop' && t.ref) pt.ref = t.ref;
    if (kind === 'crossing' && t.crossing) pt.c = t.crossing;
    const dirTag = t.direction || '';
    if (dirTag === 'forward' || dirTag === 'backward') pt.d = dirTag[0];
    points.push(pt);
  }

  return {
    v: 2,
    id: area.id,
    name: area.name,
    source: 'osm',
    attribution: '© OpenStreetMap contributors (ODbL)',
    generated: new Date().toISOString(),
    origin: { lat: lat0, lon: lon0 },
    nodes,
    roads,
    signals,
    points,
    rail,
    buildings,
    areas,
  };
}
