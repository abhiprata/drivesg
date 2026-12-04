// Traffic light controllers. Junctions near OpenStreetMap "traffic_signals" nodes
// are grouped (a big junction of two dual carriageways is four graph nodes) and
// each group runs a two-phase cycle: one road axis gets green while the other is red.

const GREEN = 20, AMBER = 3, ALL_RED = 2;
export const CYCLE = 2 * (GREEN + AMBER + ALL_RED);

export class SignalSystem {
  constructor(graph) {
    this.graph = graph;
    this.clusters = [];
    this.approaches = new Map(); // `${edgeId}:${dir}` -> approach
    this.list = [];
    this.time = 0;
    this.build();
  }

  build() {
    const g = this.graph;
    const marked = new Set();
    for (const di of g.data.signals || []) {
      const [x, z] = g.data.nodes[di];
      let best = null, bestD = 45;
      for (const n of g.nodesNear(x, z, 45)) {
        if (n.degree < 3) continue;
        const d = Math.hypot(n.x - x, n.z - z);
        if (d < bestD) { bestD = d; best = n; }
      }
      if (best) marked.add(best.id);
    }

    const clusterOf = new Map();
    for (const start of marked) {
      if (clusterOf.has(start)) continue;
      const cluster = { id: this.clusters.length, nodes: [], offset: Math.random() * CYCLE, x: 0, z: 0 };
      const queue = [start];
      clusterOf.set(start, cluster);
      while (queue.length) {
        const id = queue.pop();
        cluster.nodes.push(id);
        for (const eid of g.nodes[id].edges) {
          const e = g.edges[eid];
          if (e.len > 38) continue;
          const other = e.a === id ? e.b : e.a;
          if (clusterOf.has(other) || g.nodes[other].degree < 3) continue;
          clusterOf.set(other, cluster);
          queue.push(other);
        }
        if (cluster.nodes.length > 12) break;
      }
      for (const id of cluster.nodes) { cluster.x += g.nodes[id].x; cluster.z += g.nodes[id].z; }
      cluster.x /= cluster.nodes.length;
      cluster.z /= cluster.nodes.length;
      this.clusters.push(cluster);
    }

    for (const cluster of this.clusters) {
      const inCluster = new Set(cluster.nodes);
      const approaches = [];
      for (const id of cluster.nodes) {
        g.nodes[id].signal = cluster;
        for (const eid of g.nodes[id].edges) {
          const e = g.edges[eid];
          if (inCluster.has(e.a) && inCluster.has(e.b)) continue;
          if (e.b === id) approaches.push({ e, dir: 1 });
          if (e.a === id && !e.oneway) approaches.push({ e, dir: -1 });
        }
      }
      if (!approaches.length) continue;
      const [ax, az] = g.endHeading(approaches[0].e, approaches[0].dir);
      const axis = Math.atan2(az, ax);
      for (const ap of approaches) {
        const [hx, hz] = g.endHeading(ap.e, ap.dir);
        let d = Math.abs(Math.atan2(hz, hx) - axis) % Math.PI;
        const phase = d < Math.PI / 4 || d > (3 * Math.PI) / 4 ? 0 : 1;
        const stopS = Math.max(ap.e.len * 0.3, ap.e.len - g.trimEnd(ap.e, ap.dir) - 1.5);
        const a = { id: this.list.length, edge: ap.e, dir: ap.dir, cluster, phase, stopS };
        this.approaches.set(`${ap.e.id}:${ap.dir}`, a);
        this.list.push(a);
      }
    }
  }

  update(dt) { this.time += dt; }

  // 'G' green, 'Y' amber, 'R' red
  state(approach) {
    const t = (this.time + approach.cluster.offset) % CYCLE;
    const half = GREEN + AMBER + ALL_RED;
    const local = approach.phase === 0 ? t : (t + half) % CYCLE;
    if (local < GREEN) return 'G';
    if (local < GREEN + AMBER) return 'Y';
    return 'R';
  }

  get(edge, dir) {
    return this.approaches.get(`${edge.id}:${dir}`);
  }
}
