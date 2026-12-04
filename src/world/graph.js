// Road network: junctions (nodes) joined by road pieces (edges), plus fast
// "what road am I on?" lookups. Singapore drives on the LEFT, so lanes for a
// direction of travel sit to the left of the road's centre line.

export const LANE_W = 3.4;

const ONEWAY_LANES = { motorway: 3, trunk: 3, primary: 3, secondary: 2, tertiary: 2 };
const TWOWAY_LANES = { motorway: 3, trunk: 3, primary: 2, secondary: 2, tertiary: 1 };
const SPEED_KMH = {
  motorway: 90, trunk: 70, primary: 60, secondary: 60, tertiary: 50, unclassified: 50,
  residential: 50, living_street: 30, motorway_link: 60, trunk_link: 50,
  primary_link: 50, secondary_link: 50, tertiary_link: 50,
};
const ROAD_RANK = {
  motorway: 6, trunk: 5, primary: 4, secondary: 3, tertiary: 2, unclassified: 1, residential: 1,
  living_street: 0, motorway_link: 3, trunk_link: 3, primary_link: 2, secondary_link: 2, tertiary_link: 1,
};

const CELL = 40;

export class RoadGraph {
  constructor(data) {
    this.data = data;
    const usage = new Uint16Array(data.nodes.length);
    const isEnd = new Uint8Array(data.nodes.length);
    for (const r of data.roads) {
      for (const i of r.n) usage[i]++;
      isEnd[r.n[0]] = 1;
      isEnd[r.n[r.n.length - 1]] = 1;
    }
    // A road that loops back over the same node (e.g. a roundabout) uses it twice.
    this.nodes = [];
    this.edges = [];
    const gid = new Map();
    const graphNode = (di) => {
      let id = gid.get(di);
      if (id === undefined) {
        id = this.nodes.length;
        gid.set(di, id);
        const [x, z] = data.nodes[di];
        this.nodes.push({ id, di, x, z, edges: [], radius: 0, signal: null, rank: 0 });
      }
      return id;
    };

    for (const r of data.roads) {
      let start = 0;
      for (let k = 1; k < r.n.length; k++) {
        const di = r.n[k];
        if (k === r.n.length - 1 || usage[di] > 1 || isEnd[di]) {
          const ids = r.n.slice(start, k + 1);
          if (ids.length >= 2) this.addEdge(r, ids, graphNode);
          start = k;
        }
      }
    }

    for (const n of this.nodes) {
      let maxHalf = 0;
      let rank = 0;
      for (const eid of n.edges) {
        const e = this.edges[eid];
        maxHalf = Math.max(maxHalf, e.width / 2);
        rank = Math.max(rank, e.rank);
      }
      n.rank = rank;
      n.degree = n.edges.length;
      n.radius = n.degree >= 3 ? maxHalf * 1.15 + 1.5 : 0;
    }
    for (const e of this.edges) {
      e.trimA = Math.min(this.nodes[e.a].radius, e.len * 0.45);
      e.trimB = Math.min(this.nodes[e.b].radius, e.len * 0.45);
    }
    // where each map node sits inside the edges (for traffic lights, stop signs, ...)
    this.nodeUses = new Map();
    for (const e of this.edges) {
      e.ids.forEach((di, k) => {
        let list = this.nodeUses.get(di);
        if (!list) this.nodeUses.set(di, (list = []));
        list.push({ e, k });
      });
    }
    this.buildIndex();
  }

  addEdge(r, ids, graphNode) {
    const pts = ids.map((i) => this.data.nodes[i]);
    const cum = [0];
    for (let i = 1; i < pts.length; i++) {
      cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    }
    const len = cum[cum.length - 1];
    if (len < 0.5) return;
    const t = r.t;
    const oneway = !!r.o;
    let lanesF, lanesB;
    if (oneway) {
      lanesF = r.l > 0 ? Math.min(r.l, 6) : ONEWAY_LANES[t] || 1;
      lanesB = 0;
    } else if (r.l > 0) {
      lanesF = Math.max(1, Math.ceil(Math.min(r.l, 8) / 2));
      lanesB = Math.max(1, Math.floor(Math.min(r.l, 8) / 2));
    } else {
      lanesF = lanesB = TWOWAY_LANES[t] || 1;
    }
    const kmh = r.s > 0 ? r.s : SPEED_KMH[t] || 50;
    const a = graphNode(ids[0]);
    const b = graphNode(ids[ids.length - 1]);
    const e = {
      id: this.edges.length, a, b, ids, pts, cum, len, type: t, oneway, lanesF, lanesB,
      limit: kmh, speed: kmh / 3.6, name: r.nm || '', rank: ROAD_RANK[t] ?? 1,
      width: (lanesF + lanesB) * LANE_W + 0.6, trimA: 0, trimB: 0,
    };
    this.edges.push(e);
    this.nodes[a].edges.push(e.id);
    if (b !== a) this.nodes[b].edges.push(e.id);
  }

  lanesFor(e, dir) {
    return dir > 0 ? e.lanesF : e.lanesB;
  }

  // Left offset from the centre line for lane i (0 = leftmost, kerb side) going in dir.
  laneOffset(e, dir, lane) {
    const n = this.lanesFor(e, dir);
    const base = e.oneway ? -(n / 2) * LANE_W : 0;
    return base + (n - lane - 0.5) * LANE_W;
  }

  // Point on the edge at distance s measured in the travel direction.
  // Returns {x, z, hx, hz} where (hx, hz) is the unit heading of travel.
  pointAt(e, dir, s, leftOffset = 0, out = {}) {
    const sf = dir > 0 ? s : e.len - s;
    const { cum, pts } = e;
    let i = 1;
    if (sf <= 0) i = 1;
    else if (sf >= e.len) i = pts.length - 1;
    else {
      let lo = 1, hi = pts.length - 1;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (cum[mid] < sf) lo = mid + 1;
        else hi = mid;
      }
      i = lo;
    }
    const p0 = pts[i - 1], p1 = pts[i];
    const segLen = cum[i] - cum[i - 1] || 1;
    const t = Math.min(1, Math.max(0, (sf - cum[i - 1]) / segLen));
    let tx = (p1[0] - p0[0]) / segLen, tz = (p1[1] - p0[1]) / segLen;
    if (dir < 0) { tx = -tx; tz = -tz; }
    out.x = p0[0] + (p1[0] - p0[0]) * t + tz * leftOffset;
    out.z = p0[1] + (p1[1] - p0[1]) * t - tx * leftOffset;
    out.hx = tx;
    out.hz = tz;
    return out;
  }

  // Heading of travel at the very end of the edge (arriving at the far node).
  endHeading(e, dir) {
    const p = e.pts;
    let a, b;
    if (dir > 0) { a = p[p.length - 2]; b = p[p.length - 1]; } else { a = p[1]; b = p[0]; }
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
  }

  startHeading(e, dir) {
    const p = e.pts;
    let a, b;
    if (dir > 0) { a = p[0]; b = p[1]; } else { a = p[p.length - 1]; b = p[p.length - 2]; }
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
  }

  endNode(e, dir) { return dir > 0 ? e.b : e.a; }
  startNode(e, dir) { return dir > 0 ? e.a : e.b; }
  trimStart(e, dir) { return dir > 0 ? e.trimA : e.trimB; }
  trimEnd(e, dir) { return dir > 0 ? e.trimB : e.trimA; }

  // Ways out of a node, excluding the edge you came from.
  exits(nodeId, fromEdge) {
    const out = [];
    const n = this.nodes[nodeId];
    for (const eid of n.edges) {
      const e = this.edges[eid];
      const dirs = [];
      if (e.a === nodeId) dirs.push(1);
      if (e.b === nodeId && !e.oneway) dirs.push(-1);
      for (const dir of dirs) {
        if (e.id === fromEdge && e.a !== e.b) continue;
        out.push({ e, dir });
      }
    }
    return out;
  }

  buildIndex() {
    this.grid = new Map();
    this.nodeGrid = new Map();
    let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
    for (const e of this.edges) {
      for (let i = 1; i < e.pts.length; i++) {
        const [x0, z0] = e.pts[i - 1];
        const [x1, z1] = e.pts[i];
        minX = Math.min(minX, x0, x1); maxX = Math.max(maxX, x0, x1);
        minZ = Math.min(minZ, z0, z1); maxZ = Math.max(maxZ, z0, z1);
        const pad = e.width / 2 + 4;
        const cx0 = Math.floor((Math.min(x0, x1) - pad) / CELL), cx1 = Math.floor((Math.max(x0, x1) + pad) / CELL);
        const cz0 = Math.floor((Math.min(z0, z1) - pad) / CELL), cz1 = Math.floor((Math.max(z0, z1) + pad) / CELL);
        for (let cx = cx0; cx <= cx1; cx++) for (let cz = cz0; cz <= cz1; cz++) {
          const key = cx * 100003 + cz;
          let list = this.grid.get(key);
          if (!list) this.grid.set(key, (list = []));
          list.push(e.id, i);
        }
      }
    }
    for (const n of this.nodes) {
      const key = Math.floor(n.x / CELL) * 100003 + Math.floor(n.z / CELL);
      let list = this.nodeGrid.get(key);
      if (!list) this.nodeGrid.set(key, (list = []));
      list.push(n.id);
    }
    this.bounds = { minX, minZ, maxX, maxZ };
  }

  // Closest road to (x, z). Returns null when no road within maxDist of the edge of the road.
  nearest(x, z, maxDist = 30) {
    const list = this.grid.get(Math.floor(x / CELL) * 100003 + Math.floor(z / CELL));
    if (!list) return null;
    let best = null;
    let bestD = Infinity;
    for (let k = 0; k < list.length; k += 2) {
      const e = this.edges[list[k]];
      const i = list[k + 1];
      const [x0, z0] = e.pts[i - 1];
      const [x1, z1] = e.pts[i];
      const dx = x1 - x0, dz = z1 - z0;
      const L2 = dx * dx + dz * dz || 1;
      let t = ((x - x0) * dx + (z - z0) * dz) / L2;
      t = Math.max(0, Math.min(1, t));
      const px = x0 + dx * t, pz = z0 + dz * t;
      const d = Math.hypot(x - px, z - pz) - e.width / 2;
      if (d < bestD) {
        bestD = d;
        const L = Math.sqrt(L2);
        const tx = dx / L, tz = dz / L;
        best = {
          edge: e, seg: i, s: e.cum[i - 1] + t * L, tx, tz,
          lateral: (x - px) * tz + (z - pz) * -tx, // + = left of the forward (a→b) direction
          dist: Math.max(0, d), centreDist: Math.hypot(x - px, z - pz),
        };
      }
    }
    if (!best || bestD > maxDist) return null;
    return best;
  }

  nodesNear(x, z, radius) {
    const out = [];
    const c0 = Math.floor((x - radius) / CELL), c1 = Math.floor((x + radius) / CELL);
    const d0 = Math.floor((z - radius) / CELL), d1 = Math.floor((z + radius) / CELL);
    for (let cx = c0; cx <= c1; cx++) for (let cz = d0; cz <= d1; cz++) {
      const list = this.nodeGrid.get(cx * 100003 + cz);
      if (!list) continue;
      for (const id of list) {
        const n = this.nodes[id];
        if (Math.hypot(n.x - x, n.z - z) <= radius) out.push(n);
      }
    }
    return out;
  }

  edgesNear(x, z, radius) {
    const seen = new Set();
    const c0 = Math.floor((x - radius) / CELL), c1 = Math.floor((x + radius) / CELL);
    const d0 = Math.floor((z - radius) / CELL), d1 = Math.floor((z + radius) / CELL);
    for (let cx = c0; cx <= c1; cx++) for (let cz = d0; cz <= d1; cz++) {
      const list = this.grid.get(cx * 100003 + cz);
      if (!list) continue;
      for (let k = 0; k < list.length; k += 2) seen.add(list[k]);
    }
    return [...seen].map((id) => this.edges[id]);
  }
}
