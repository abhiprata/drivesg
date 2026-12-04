// Watches how you drive and flags the faults a Singapore driving tester would.
// Points loosely follow the idea of the test's fault marking: small faults cost a
// little, dangerous ones a lot.

export const FAULTS = {
  speeding: { pts: 10, text: 'Speeding' },
  redLight: { pts: 30, text: 'Ran a red light' },
  collision: { pts: 30, text: 'Collision' },
  wrongWay: { pts: 30, text: 'Driving against traffic on a one-way road' },
  keepLeft: { pts: 6, text: 'Keep left: you drifted onto the wrong side' },
  noSignal: { pts: 6, text: 'Turned without signalling' },
  wrongSignal: { pts: 6, text: 'Signalled the wrong way' },
  amber: { pts: 0, text: 'Amber means stop, unless it is unsafe to stop' },
};

export class RuleMonitor {
  constructor(graph, signals, onFault) {
    this.graph = graph;
    this.signals = signals;
    this.onFault = onFault;
    this.reset();
  }

  reset() {
    this.score = 100;
    this.faults = [];
    this.cool = {};
    this.speedTime = 0;
    this.wrongSideTime = 0;
    this.road = null;
    this.junction = null;
    this.lastIndicator = { dir: null, t: -99 };
    this.time = 0;
    this.prevApproach = null;
    this.distance = 0;
  }

  fault(kind, extra = '') {
    if ((this.cool[kind] || 0) > this.time) return;
    this.cool[kind] = this.time + (kind === 'collision' ? 3 : 8);
    const f = FAULTS[kind];
    this.score = Math.max(0, this.score - f.pts);
    const entry = { kind, text: f.text + (extra ? ` (${extra})` : ''), pts: f.pts, t: this.time };
    if (f.pts > 0) this.faults.push(entry);
    this.onFault(entry);
  }

  noteIndicator(dir) {
    if (dir) this.lastIndicator = { dir, t: this.time };
  }

  update(dt, car, indicator) {
    this.time += dt;
    const g = this.graph;
    const kmh = car.kmh;
    this.distance += Math.abs(car.vx) * dt;
    if (indicator) this.noteIndicator(indicator);

    const near = g.nearest(car.x, car.z, 6);
    this.road = near;
    const fx = Math.sin(car.h), fz = Math.cos(car.h);

    // --- speed ---
    if (near) {
      const limit = near.edge.limit;
      if (kmh > limit + 2) this.speedTime += dt; else this.speedTime = 0;
      if (this.speedTime > 1.5) this.fault('speeding', `${Math.round(kmh)} km/h in a ${limit} zone`);
    }

    // --- junction handling: detect turns and check the indicator was used ---
    const jNode = g.nodesNear(car.x, car.z, 30).find((n) => n.degree >= 3 && Math.hypot(n.x - car.x, n.z - car.z) < n.radius + 2);
    if (jNode && !this.junction) {
      this.junction = { node: jNode, h: car.h, signal: this.time - this.lastIndicator.t < 6 ? this.lastIndicator.dir : null, cluster: jNode.signal };
    } else if (this.junction) {
      const n = this.junction.node;
      const d = Math.hypot(n.x - car.x, n.z - car.z);
      const sameCluster = jNode && this.junction.cluster && jNode.signal === this.junction.cluster;
      if (jNode && jNode !== n && sameCluster) {
        // still crossing the same big junction: keep the original entry heading
        this.junction.node = jNode;
      } else if (!jNode && d > n.radius + 4) {
        let turn = car.h - this.junction.h;
        while (turn > Math.PI) turn -= Math.PI * 2;
        while (turn < -Math.PI) turn += Math.PI * 2;
        if (Math.abs(turn) > 0.6 && kmh > 1) {
          const needed = turn > 0 ? 'left' : 'right';
          const used = this.junction.signal || (this.time - this.lastIndicator.t < 6 ? this.lastIndicator.dir : null);
          if (!used) this.fault('noSignal', needed);
          else if (used !== needed) this.fault('wrongSignal', `turned ${needed}`);
          this.junction = null;
          this.turnedAt = this.time;
          return 'turned';
        }
        this.junction = null;
      }
    }

    if (near && !this.junction && kmh > 8) {
      const e = near.edge;
      const along = fx * near.tx + fz * near.tz;
      // --- one-way roads ---
      if (e.oneway && along < -0.5) this.fault('wrongWay');
      // --- keep left on two-way roads ---
      if (!e.oneway && Math.abs(along) > 0.7) {
        const leftOfCentre = near.lateral * Math.sign(along);
        if (leftOfCentre < -0.9) this.wrongSideTime += dt; else this.wrongSideTime = 0;
        if (this.wrongSideTime > 1.2) this.fault('keepLeft');
      } else this.wrongSideTime = 0;
    }

    // --- red lights: crossing a stop line while red ---
    if (near) {
      const e = near.edge;
      const along = fx * near.tx + fz * near.tz;
      const dir = along >= 0 ? 1 : -1;
      const s = dir > 0 ? near.s : e.len - near.s;
      const front = s + 2.2;
      const ap = this.signals.ahead(e, dir, front - 4);
      if (ap) {
        const prev = this.prevApproach;
        if (prev && prev.ap === ap && prev.front < ap.stopS && front >= ap.stopS) {
          const st = this.signals.state(ap);
          if (st === 'R') this.fault('redLight');
          else if (st === 'Y' && kmh > 15 && prev.stateAt === 'Y' && prev.yellowFrom > 1.5) this.fault('amber');
        }
        const st = this.signals.state(ap);
        const yellowFrom = st === 'Y' ? (prev && prev.ap === ap && prev.stateAt === 'Y' ? prev.yellowFrom + dt : 0) : 0;
        this.prevApproach = { ap, front, stateAt: st, yellowFrom };
      } else this.prevApproach = null;
    }
    return null;
  }
}
