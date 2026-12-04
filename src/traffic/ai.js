import { createCar, CAR_COLOURS } from '../car/model.js';

// Computer-driven traffic. Each car follows its lane on the left, chooses a way at
// every junction, keeps a safe gap with the Intelligent Driver Model (a standard
// traffic-science car-following model), slows for bends and stops at red lights.

const IDM = { aMax: 1.4, bComf: 2.2, s0: 2.5, T: 1.4 };
const CAR_LEN = 4.6;

function bezier(p0, p1, p2, p3, t, out) {
  const u = 1 - t;
  const a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, d = t * t * t;
  out.x = a * p0[0] + b * p1[0] + c * p2[0] + d * p3[0];
  out.z = a * p0[1] + b * p1[1] + c * p2[1] + d * p3[1];
  const da = -3 * u * u, db = 3 * u * u - 6 * u * t, dc = 6 * u * t - 3 * t * t, dd = 3 * t * t;
  let hx = da * p0[0] + db * p1[0] + dc * p2[0] + dd * p3[0];
  let hz = da * p0[1] + db * p1[1] + dc * p2[1] + dd * p3[1];
  const l = Math.hypot(hx, hz) || 1;
  out.hx = hx / l; out.hz = hz / l;
  return out;
}

export class Traffic {
  constructor(graph, signals, scene, count = 36) {
    this.graph = graph;
    this.signals = signals;
    this.scene = scene;
    this.target = count;
    this.cars = [];
    this.pool = [];
    this.tmp = {};
  }

  setDensity(count) { this.target = count; }

  makeCar() {
    const pooled = this.pool.pop();
    if (pooled) { this.scene.add(pooled.view.group); return pooled; }
    const r = Math.random();
    const kind = r < 0.14 ? 'taxi' : r < 0.24 ? 'van' : 'sedan';
    const color = kind === 'taxi' ? (Math.random() < 0.6 ? 0x1f6fd1 : 0xf2c200) : kind === 'van' ? 0xeeeeee : CAR_COLOURS[Math.floor(Math.random() * CAR_COLOURS.length)];
    const view = createCar({ color, kind });
    this.scene.add(view.group);
    return { view, x: 0, z: 0, hx: 0, hz: 1, v: 0, len: kind === 'van' ? 4.8 : CAR_LEN };
  }

  spawnNear(px, pz, minR, maxR, avoidAhead = null) {
    const g = this.graph;
    const edges = g.edgesNear(px, pz, maxR).filter((e) => e.len > 25 && e.rank >= 0);
    if (!edges.length) return false;
    for (let tries = 0; tries < 12; tries++) {
      const e = edges[Math.floor(Math.random() * edges.length)];
      const dir = e.oneway || Math.random() < 0.5 ? 1 : -1;
      const n = g.lanesFor(e, dir);
      const lane = Math.floor(Math.random() * n);
      const s0 = g.trimStart(e, dir), s1 = e.len - g.trimEnd(e, dir);
      if (s1 - s0 < 10) continue;
      const s = s0 + 4 + Math.random() * (s1 - s0 - 8);
      const p = g.pointAt(e, dir, s, g.laneOffset(e, dir, lane));
      const d = Math.hypot(p.x - px, p.z - pz);
      if (d < minR || d > maxR) continue;
      if (avoidAhead) {
        const ax = p.x - px, az = p.z - pz;
        if (d < 160 && (ax * avoidAhead.hx + az * avoidAhead.hz) / d > 0.6) continue; // don't pop in right in front of you
      }
      if (this.cars.some((c) => Math.hypot(c.x - p.x, c.z - p.z) < 14)) continue;
      const car = this.makeCar();
      Object.assign(car, {
        edge: e, dir, lane, s, mode: 'lane', turn: null, next: null,
        v: Math.min(e.speed, 10) * (0.6 + Math.random() * 0.3),
        aggression: 0.88 + Math.random() * 0.2, brake: false,
        x: p.x, z: p.z, hx: p.hx, hz: p.hz, stuck: 0,
      });
      this.chooseNext(car);
      this.cars.push(car);
      return true;
    }
    return false;
  }

  despawn(car) {
    this.scene.remove(car.view.group);
    this.pool.push(car);
  }

  chooseNext(car) {
    const g = this.graph;
    const node = g.endNode(car.edge, car.dir);
    let exits = g.exits(node, car.edge.id);
    const [ihx, ihz] = g.endHeading(car.edge, car.dir);
    if (!exits.length) {
      // dead end: turn around if the road allows it
      if (!car.edge.oneway) exits = [{ e: car.edge, dir: -car.dir }];
      else { car.next = null; return; }
    }
    let total = 0;
    const scored = exits.map((x) => {
      const [ohx, ohz] = g.startHeading(x.e, x.dir);
      const turn = Math.atan2(ihx * ohz - ihz * ohx, ihx * ohx + ihz * ohz); // + = right turn in this frame? see below
      const straight = Math.cos(turn);
      let w = 0.6 + Math.max(0, straight) * 1.6 + (x.e.rank + 1) * 0.35;
      if (x.e === car.edge) w = 0.05;
      if (straight < -0.7) w *= 0.1; // avoid U-turns
      total += w;
      return { ...x, w, turn };
    });
    let r = Math.random() * total;
    let pick = scored[0];
    for (const sc of scored) { r -= sc.w; if (r <= 0) { pick = sc; break; } }
    // cross product sign: in our frame left of heading (hx,hz) is (hz,-hx).
    // A turn to the left gives a negative cross value above.
    const left = pick.turn < -0.4, right = pick.turn > 0.4;
    const n = g.lanesFor(pick.e, pick.dir);
    let lane = Math.min(car.lane, n - 1);
    if (left) lane = 0;
    else if (right) lane = n - 1;
    else if (Math.random() < 0.3) lane = Math.floor(Math.random() * n);
    const turnSpeed = Math.abs(pick.turn) > 0.4 ? (Math.abs(pick.turn) > 2.2 ? 3.5 : 6.5) : 30;
    car.next = { e: pick.e, dir: pick.dir, lane, turnSpeed, left, right };
  }

  beginTurn(car) {
    const g = this.graph;
    const nx = car.next;
    if (!nx) return false;
    const p0 = g.pointAt(car.edge, car.dir, car.s, g.laneOffset(car.edge, car.dir, car.lane), {});
    const sStart = g.trimStart(nx.e, nx.dir);
    const p3 = g.pointAt(nx.e, nx.dir, sStart, g.laneOffset(nx.e, nx.dir, nx.lane), {});
    const dist = Math.hypot(p3.x - p0.x, p3.z - p0.z);
    const k = dist * 0.42;
    const pts = [[p0.x, p0.z], [p0.x + p0.hx * k, p0.z + p0.hz * k], [p3.x - p3.hx * k, p3.z - p3.hz * k], [p3.x, p3.z]];
    let len = 0, prev = pts[0];
    const o = {};
    for (let i = 1; i <= 8; i++) {
      bezier(...pts, i / 8, o);
      len += Math.hypot(o.x - prev[0], o.z - prev[1]);
      prev = [o.x, o.z];
    }
    car.mode = 'turn';
    car.turn = { pts, len: Math.max(len, 0.01), t: 0, d: 0, sStart };
    return true;
  }

  finishTurn(car) {
    const nx = car.next;
    car.edge = nx.e; car.dir = nx.dir; car.lane = nx.lane;
    car.s = car.turn.sStart;
    car.mode = 'lane';
    car.turn = null;
    this.chooseNext(car);
  }

  update(dt, player, playerView) {
    const g = this.graph;
    // keep traffic around the player
    for (let i = this.cars.length - 1; i >= 0; i--) {
      const c = this.cars[i];
      if (Math.hypot(c.x - player.x, c.z - player.z) > 520 || (c.stuck > 40 && Math.hypot(c.x - player.x, c.z - player.z) > 90)) {
        this.despawn(c);
        this.cars.splice(i, 1);
      }
    }
    const heading = { hx: Math.sin(player.h), hz: Math.cos(player.h) };
    let spawnBudget = 3;
    while (this.cars.length < this.target && spawnBudget-- > 0) {
      const initial = this.cars.length < this.target * 0.5 && this.time === undefined;
      if (!this.spawnNear(player.x, player.z, initial ? 25 : 140, initial ? 420 : 440, initial ? null : heading)) break;
    }
    this.time = (this.time || 0) + dt;

    const obstacles = this.cars.map((c) => ({ x: c.x, z: c.z, hx: c.hx, hz: c.hz, v: c.v, len: c.len, self: c }));
    obstacles.push({ x: player.x, z: player.z, hx: Math.sin(player.h), hz: Math.cos(player.h), v: Math.abs(player.vx), len: 4.6, self: null });

    for (const c of this.cars) {
      // --- the gap to whatever is ahead ---
      let gap = 200, leadV = c.v;
      for (const o of obstacles) {
        if (o.self === c) continue;
        const dx = o.x - c.x, dz = o.z - c.z;
        const ahead = dx * c.hx + dz * c.hz;
        if (ahead <= 0 || ahead > 60) continue;
        const side = Math.abs(dx * c.hz - dz * c.hx);
        const allow = c.mode === 'turn' ? 2.4 : 1.7;
        if (side > allow) continue;
        // ignore oncoming cars in their own lane
        if (o.hx * c.hx + o.hz * c.hz < -0.5 && side > 1.0) continue;
        const gp = ahead - (c.len + o.len) / 2;
        if (gp < gap) { gap = gp; leadV = o.v * Math.max(0, o.hx * c.hx + o.hz * c.hz); }
      }

      let desired = c.edge.speed * c.aggression;
      let stopGap = Infinity;
      if (c.mode === 'lane') {
        const sEnd = c.edge.len - g.trimEnd(c.edge, c.dir);
        const toEnd = sEnd - c.s;
        // traffic lights
        const ap = this.signals.ahead(c.edge, c.dir, c.s + c.len / 2);
        if (ap) {
          const st = this.signals.state(ap);
          const toStop = ap.stopS - c.s - c.len / 2;
          if (toStop > -0.5) {
            const canStop = c.v * c.v / (2 * 3.5) < toStop + 1;
            if (st === 'R' || (st === 'Y' && canStop)) stopGap = Math.max(0, toStop);
          }
        }
        // slow for the coming turn
        if (c.next) {
          const vt = c.next.turnSpeed;
          const allowed = Math.sqrt(vt * vt + 2 * 1.8 * Math.max(0, toEnd));
          desired = Math.min(desired, allowed);
          // give way when joining a bigger road with no lights
          const node = g.nodes[g.endNode(c.edge, c.dir)];
          if (!node.signal && node.degree >= 3 && c.edge.rank < node.rank && toEnd < 25) {
            desired = Math.min(desired, Math.max(3, toEnd * 0.4));
          }
        } else {
          stopGap = Math.min(stopGap, Math.max(0, toEnd - 1));
        }
      } else {
        desired = Math.min(desired, c.next ? c.next.turnSpeed + 1.5 : 5);
      }

      if (stopGap < gap) { gap = stopGap; leadV = 0; }
      const v = c.v;
      const dv = v - leadV;
      const sStar = IDM.s0 + Math.max(0, v * IDM.T + (v * dv) / (2 * Math.sqrt(IDM.aMax * IDM.bComf)));
      let acc = IDM.aMax * (1 - Math.pow(v / Math.max(desired, 0.5), 4) - Math.pow(sStar / Math.max(gap, 0.1), 2));
      acc = Math.max(-7.5, Math.min(IDM.aMax, acc));
      c.v = Math.max(0, v + acc * dt);
      c.brake = acc < -0.8 || (c.v < 0.3 && gap < 10);
      c.stuck = c.v < 0.2 ? c.stuck + dt : 0;

      // --- move ---
      let move = c.v * dt;
      if (c.mode === 'lane') {
        c.s += move;
        const sEnd = c.edge.len - g.trimEnd(c.edge, c.dir);
        if (c.s >= sEnd) {
          if (!c.next) { c.s = sEnd; c.v = 0; }
          else {
            c.s = sEnd;
            this.beginTurn(c);
          }
        }
      }
      if (c.mode === 'turn') {
        c.turn.d += move;
        if (c.turn.d >= c.turn.len) {
          const extra = c.turn.d - c.turn.len;
          this.finishTurn(c);
          c.s += extra;
        }
      }

      // --- pose ---
      const o = this.tmp;
      if (c.mode === 'lane') {
        g.pointAt(c.edge, c.dir, c.s, g.laneOffset(c.edge, c.dir, c.lane), o);
      } else {
        bezier(...c.turn.pts, Math.min(1, c.turn.d / c.turn.len), o);
      }
      c.x = o.x; c.z = o.z;
      // smooth heading so lane snaps never look like a twitch
      const k = Math.min(1, dt * 10);
      c.hx += (o.hx - c.hx) * k; c.hz += (o.hz - c.hz) * k;
      const l = Math.hypot(c.hx, c.hz) || 1;
      c.hx /= l; c.hz /= l;

      const grp = c.view.group;
      grp.position.set(c.x, 0, c.z);
      grp.rotation.y = Math.atan2(c.hx, c.hz);
      c.view.setBrake(c.brake);
      const blink = (this.time % 0.8) < 0.4;
      const signalling = c.mode === 'turn' || (c.next && c.mode === 'lane' && (c.edge.len - g.trimEnd(c.edge, c.dir) - c.s) < 40);
      c.view.setIndicators(signalling && c.next?.left && blink, signalling && c.next?.right && blink);
    }
  }

  // Simple circle test against the player car. Returns {nx, nz, depth, car} or null.
  hitPlayer(px, pz, ph) {
    const fx = Math.sin(ph), fz = Math.cos(ph);
    const pc = [[px + fx * 1.2, pz + fz * 1.2], [px - fx * 1.2, pz - fz * 1.2]];
    for (const c of this.cars) {
      if (Math.abs(c.x - px) > 8 || Math.abs(c.z - pz) > 8) continue;
      const cc = [[c.x + c.hx * 1.2, c.z + c.hz * 1.2], [c.x - c.hx * 1.2, c.z - c.hz * 1.2]];
      for (const a of pc) for (const b of cc) {
        const dx = a[0] - b[0], dz = a[1] - b[1];
        const d = Math.hypot(dx, dz);
        if (d < 1.95) {
          c.v = Math.min(c.v, 1);
          return { nx: dx / (d || 1), nz: dz / (d || 1), depth: 1.95 - d, car: c };
        }
      }
    }
    return null;
  }
}
