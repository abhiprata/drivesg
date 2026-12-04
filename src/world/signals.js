// Traffic lights, placed exactly where OpenStreetMap maps them.
//
// In Singapore's map data most lights are drawn on the road just before the junction
// (where the stop line is), sometimes with a direction. Each light becomes a stop line
// on that road. Lights near the same junction share one controller with two phases
// (one road axis green while the other is red). A light with no junction nearby is a
// signalised pedestrian crossing with its own simple cycle.

const GREEN = 20, AMBER = 3, ALL_RED = 2;
export const CYCLE = 2 * (GREEN + AMBER + ALL_RED);
const XING_CYCLE = 60, XING_GREEN = 42, XING_AMBER = 3;

export class SignalSystem {
  constructor(graph) {
    this.graph = graph;
    this.clusters = [];
    this.byEdge = new Map(); // `${edgeId}:${dir}` -> approaches sorted by stopS
    this.list = [];
    this.time = 0;
    this.build();
  }

  addApproach(e, dir, stopS, cluster) {
    const key = `${e.id}:${dir}`;
    let arr = this.byEdge.get(key);
    if (!arr) this.byEdge.set(key, (arr = []));
    if (arr.some((a) => Math.abs(a.stopS - stopS) < 6)) return; // same stop line mapped twice
    const [hx, hz] = headingAt(this.graph, e, dir, stopS);
    const a = { id: this.list.length, edge: e, dir, stopS, cluster, phase: 0, hx, hz };
    arr.push(a);
    arr.sort((p, q) => p.stopS - q.stopS);
    this.list.push(a);
    cluster.approaches.push(a);
  }

  clusterFor(x, z) {
    const g = this.graph;
    let best = null, bestD = 45;
    for (const n of g.nodesNear(x, z, 45)) {
      if (n.degree < 3) continue;
      const d = Math.hypot(n.x - x, n.z - z);
      if (d < bestD) { bestD = d; best = n; }
    }
    if (!best) {
      const c = { id: this.clusters.length, type: 'crossing', nodes: [], approaches: [], offset: Math.random() * XING_CYCLE, x, z };
      this.clusters.push(c);
      return c;
    }
    if (best.signal) return best.signal;
    // a big junction of two dual carriageways is several map nodes: group them
    const c = { id: this.clusters.length, type: 'junction', nodes: [], approaches: [], offset: Math.random() * CYCLE, x: 0, z: 0 };
    const queue = [best.id];
    best.signal = c;
    while (queue.length && c.nodes.length < 12) {
      const id = queue.pop();
      c.nodes.push(id);
      for (const eid of g.nodes[id].edges) {
        const e = g.edges[eid];
        if (e.len > 38) continue;
        const other = e.a === id ? e.b : e.a;
        const on = g.nodes[other];
        if (on.signal || on.degree < 3) continue;
        on.signal = c;
        queue.push(other);
      }
    }
    for (const id of c.nodes) { c.x += g.nodes[id].x; c.z += g.nodes[id].z; }
    c.x /= c.nodes.length; c.z /= c.nodes.length;
    this.clusters.push(c);
    return c;
  }

  build() {
    const g = this.graph;
    for (const raw of g.data.signals || []) {
      const sig = typeof raw === 'number' ? { i: raw, d: '' } : raw;
      const uses = g.nodeUses.get(sig.i);
      if (!uses) continue;
      const [x, z] = g.data.nodes[sig.i];
      const cluster = this.clusterFor(x, z);
      const isJunction = isGraphJunction(g, sig.i);
      for (const { e, k } of uses) {
        const sForward = e.cum[k];
        const dirs = [];
        if (e.oneway) dirs.push(1);
        else if (sig.d === 'f') dirs.push(1);
        else if (sig.d === 'b') dirs.push(-1);
        else dirs.push(1, -1);
        for (const dir of dirs) {
          // travel distance to the light along this direction
          const s = dir > 0 ? sForward : e.len - sForward;
          if (s < 2) continue; // the light is behind you at the start of this piece of road
          const last = e.ids.length - 1;
          const inCluster = (gid) => g.nodes[gid].signal === cluster;
          // no stop lines in the middle of a big junction (the short links between its nodes)
          if (cluster.type === 'junction' && inCluster(e.a) && inCluster(e.b)) continue;
          if (isJunction && !((dir > 0 && k === last) || (dir < 0 && k === 0))) continue;
          // a light mapped on a two-way road just before a junction only faces traffic
          // heading INTO the junction, not traffic that has just left it
          if (!e.oneway && !sig.d && cluster.type === 'junction' && !isJunction) {
            const p0 = g.pointAt(e, dir, Math.max(0, s - 6), 0, {});
            const p1 = g.pointAt(e, dir, Math.min(e.len, s + 6), 0, {});
            if (Math.hypot(p1.x - cluster.x, p1.z - cluster.z) > Math.hypot(p0.x - cluster.x, p0.z - cluster.z)) continue;
          }
          const back = isJunction ? this.graph.trimEnd(e, dir) + 1.5 : 1.5;
          const stopS = Math.max(1, s - back);
          this.addApproach(e, dir, stopS, cluster);
        }
      }
    }
    // Map data often has lights on only some arms of a signalised junction.
    // Real junctions control every arm, so add a stop line on any arm that is missing one.
    for (const c of this.clusters) {
      if (c.type !== 'junction') continue;
      for (const id of c.nodes) {
        for (const eid of g.nodes[id].edges) {
          const e = g.edges[eid];
          if (g.nodes[e.a].signal === c && g.nodes[e.b].signal === c) continue;
          const dirs = [];
          if (e.b === id) dirs.push(1);
          if (e.a === id && !e.oneway) dirs.push(-1);
          for (const dir of dirs) {
            const has = this.all(e, dir).some((a) => a.stopS > e.len - g.trimEnd(e, dir) - 45);
            if (!has) this.addApproach(e, dir, Math.max(e.len * 0.3, e.len - g.trimEnd(e, dir) - 1.5), c);
          }
        }
      }
    }
    // two phases per junction, split by road direction
    for (const c of this.clusters) {
      if (c.type !== 'junction' || !c.approaches.length) continue;
      const a0 = c.approaches[0];
      const axis = Math.atan2(a0.hz, a0.hx);
      for (const a of c.approaches) {
        const d = Math.abs(Math.atan2(a.hz, a.hx) - axis) % Math.PI;
        a.phase = d < Math.PI / 4 || d > (3 * Math.PI) / 4 ? 0 : 1;
      }
    }
  }

  update(dt) { this.time += dt; }

  // 'G' green, 'Y' amber, 'R' red
  state(approach) {
    const c = approach.cluster;
    if (c.type === 'crossing') {
      const t = (this.time + c.offset) % XING_CYCLE;
      return t < XING_GREEN ? 'G' : t < XING_GREEN + XING_AMBER ? 'Y' : 'R';
    }
    const t = (this.time + c.offset) % CYCLE;
    const half = GREEN + AMBER + ALL_RED;
    const local = approach.phase === 0 ? t : (t + half) % CYCLE;
    if (local < GREEN) return 'G';
    if (local < GREEN + AMBER) return 'Y';
    return 'R';
  }

  // The next stop line at or ahead of travel distance s on this edge, if any.
  ahead(edge, dir, s) {
    const arr = this.byEdge.get(`${edge.id}:${dir}`);
    if (!arr) return null;
    for (const a of arr) if (a.stopS >= s - 0.5) return a;
    return null;
  }

  all(edge, dir) {
    return this.byEdge.get(`${edge.id}:${dir}`) || [];
  }
}

function isGraphJunction(g, di) {
  const uses = g.nodeUses.get(di);
  if (!uses) return false;
  // the node is an end of every edge that uses it and at least 3 roads meet there
  const ends = uses.filter(({ e, k }) => k === 0 || k === e.ids.length - 1);
  return ends.length >= 3;
}

function headingAt(g, e, dir, s) {
  const p = g.pointAt(e, dir, Math.max(0, s - 0.5), 0, {});
  return [p.hx, p.hz];
}
