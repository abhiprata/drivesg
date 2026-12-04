// Automatic car physics: a "bicycle model" with tyre slip, an engine torque curve,
// a torque-converter automatic gearbox (with idle creep, like a real auto car),
// brakes, drag and rolling resistance. Units are metres, seconds, kilograms, newtons.
//
// Frame: forward = (sin h, cos h) on the ground (x, z). Positive steer and yaw turn LEFT.

const G = 9.81;

export const SPEC = {
  mass: 1300,
  inertia: 1950,
  cgToFront: 1.15,
  cgToRear: 1.45,
  wheelRadius: 0.31,
  cornerFront: 78000,
  cornerRear: 88000,
  grip: 1.0,
  maxSteer: 0.62, // about 35 degrees at the front wheels
  gears: [3.55, 2.06, 1.4, 1.0, 0.83, 0.69],
  reverse: 3.2,
  final: 4.06,
  efficiency: 0.9,
  idleRpm: 750,
  redline: 6400,
  dragCoef: 0.42, // 0.5 * rho * Cd * A
  rolling: 0.013,
  maxBrake: 11500,
  handbrake: 4200,
  length: 4.6,
  width: 1.78,
};

function torqueAt(rpm) {
  // a 1.6 to 1.8 litre petrol engine: ~170 Nm peak around 4,000 rpm
  const x = Math.min(Math.max(rpm, 800), 6800);
  const peak = 172;
  const t = peak * (1 - Math.pow((x - 4000) / 4200, 2) * 0.85);
  return Math.max(60, t);
}

export class CarPhysics {
  constructor(spec = SPEC) {
    this.spec = spec;
    this.reset(0, 0, 0);
  }

  reset(x, z, heading) {
    this.x = x; this.z = z; this.h = heading;
    this.vx = 0; // forward speed (m/s)
    this.vy = 0; // sideways speed, + = left
    this.r = 0;  // yaw rate, + = turning left
    this.steer = 0;
    this.gear = 'P';
    this.gearIndex = 0;
    this.shiftTimer = 0;
    this.rpm = SPEC.idleRpm;
    this.braking = false;
    this.wheelSpin = 0;
    this.accel = 0;
  }

  get speed() { return Math.hypot(this.vx, this.vy); }
  get kmh() { return Math.abs(this.vx) * 3.6; }

  // Real automatics only leave P (or change between R and D) with the brake pressed.
  shiftTo(target, brake) {
    if (target === this.gear) return { ok: true };
    const moving = Math.abs(this.vx) > 1.0;
    if ((target === 'P' || target === 'R') && moving) return { ok: false, why: 'Stop the car before selecting ' + target };
    if (this.gear === 'D' && target === 'R' && moving) return { ok: false, why: 'Stop the car before reversing' };
    if ((this.gear === 'P' || target === 'R') && brake < 0.2) return { ok: false, why: 'Hold the brake to change gear' };
    this.gear = target;
    this.gearIndex = 0;
    return { ok: true };
  }

  step(dt, input) {
    const s = this.spec;
    const L = s.cgToFront + s.cgToRear;
    const speed = Math.abs(this.vx);

    // --- steering: speed-sensitive lock and a steady rack speed ---
    const lock = s.maxSteer / (1 + speed / 11);
    const target = input.steer * lock;
    const rate = 2.2 * (input.steer === 0 ? 1.4 : 1);
    const d = target - this.steer;
    this.steer += Math.sign(d) * Math.min(Math.abs(d), rate * dt);

    // --- powertrain ---
    let drive = 0;
    const wheelRpm = (speed / s.wheelRadius) * 60 / (2 * Math.PI);
    const throttle = input.throttle;
    if (this.gear === 'D') {
      const g = s.gears[this.gearIndex] * s.final;
      const engineFromWheels = wheelRpm * g;
      // torque converter: engine can spin above the wheels at low speed
      const stall = s.idleRpm + throttle * 1700;
      this.rpm = Math.max(s.idleRpm, engineFromWheels + Math.max(0, stall - engineFromWheels) * 0.85);
      this.rpm = Math.min(this.rpm, s.redline);
      const multiply = 1 + Math.max(0, 1 - engineFromWheels / 2200) * 0.5;
      let torque = torqueAt(this.rpm) * throttle * multiply;
      if (this.shiftTimer > 0) torque *= 0.35;
      // spinning the engine and wheels up takes force too (much more in low gears)
      drive = (torque * g * s.efficiency) / s.wheelRadius / (1.04 + 0.0025 * g * g);
      drive = Math.min(drive, (s.grip * s.mass * G * s.cgToRear) / L * 0.95); // front tyres' traction limit
      // idle creep: about 6 km/h on a flat road with no pedals
      drive += 650 * Math.max(0, 1 - speed / 1.9) * (1 - throttle);
      if (engineFromWheels > s.redline) drive = Math.min(drive, 0);
      // shift schedule
      this.shiftTimer = Math.max(0, this.shiftTimer - dt);
      const up = 1800 + throttle * 3600;
      const down = 1100 + throttle * 1500;
      if (this.shiftTimer === 0) {
        if (engineFromWheels > up && this.gearIndex < s.gears.length - 1) { this.gearIndex++; this.shiftTimer = 0.35; }
        else if (this.gearIndex > 0 && engineFromWheels * (s.gears[this.gearIndex - 1] / s.gears[this.gearIndex]) < s.redline * 0.85 && engineFromWheels < down) { this.gearIndex--; this.shiftTimer = 0.3; }
      }
    } else if (this.gear === 'R') {
      const g = s.reverse * s.final;
      this.rpm = Math.max(s.idleRpm + throttle * 1800, wheelRpm * g);
      drive = -((torqueAt(this.rpm) * throttle * 1.6 * g * s.efficiency) / s.wheelRadius) * Math.max(0, 1 - speed / 5.5);
      drive -= 600 * Math.max(0, 1 - speed / 1.6) * (1 - throttle);
    } else {
      this.rpm += ((s.idleRpm + throttle * 4500) - this.rpm) * Math.min(1, dt * 4);
    }

    // --- resistive forces ---
    let brakeForce = input.brake * s.maxBrake;
    if (this.gear === 'P') brakeForce += 9000;
    if (input.handbrake) brakeForce += s.handbrake;
    this.braking = input.brake > 0.05;
    const drag = s.dragCoef * this.vx * Math.abs(this.vx);
    const roll = s.rolling * s.mass * G * Math.tanh(this.vx * 4);
    let fx = drive - drag - roll;
    // brakes oppose motion but never push the car backwards
    const brakeDv = (brakeForce / s.mass) * dt;
    const dynamic = speed > 3 ? 1 : speed / 3;

    // --- tyres (dynamic model, faded in above walking pace) ---
    const sub = 4;
    const h = dt / sub;
    for (let k = 0; k < sub; k++) {
      const vxAbs = Math.max(Math.abs(this.vx), 0.5);
      const loadF = (s.mass * G * s.cgToRear) / L - this.accel * s.mass * 0.55 / L * 0.5;
      const loadR = (s.mass * G * s.cgToFront) / L + this.accel * s.mass * 0.55 / L * 0.5;
      const dirSign = this.vx >= 0 ? 1 : -1;
      const af = Math.atan2(this.vy + s.cgToFront * this.r, vxAbs) - this.steer * dirSign;
      const ar = Math.atan2(this.vy - s.cgToRear * this.r, vxAbs);
      const maxF = s.grip * loadF;
      const rearGrip = input.handbrake ? 0.55 : 1;
      const longR = Math.min(Math.abs(fx) * 0.5, s.grip * loadR * 0.9);
      const maxR = Math.sqrt(Math.max(0, (s.grip * loadR * rearGrip) ** 2 - longR ** 2));
      const fyf = clampSoft(-s.cornerFront * af, maxF);
      const fyr = clampSoft(-s.cornerRear * ar, maxR);

      const ax = (fx - fyf * Math.sin(this.steer)) / s.mass + this.vy * this.r;
      const ay = (fyf * Math.cos(this.steer) + fyr) / s.mass - this.vx * this.r;
      const rd = (s.cgToFront * fyf * Math.cos(this.steer) - s.cgToRear * fyr) / s.inertia;

      this.accel = ax;
      this.vx += ax * h;
      this.vy += ay * h;
      this.r += rd * h;

      // kinematic model at very low speed, where the tyre equations get unstable
      const rKin = (this.vx * Math.tan(this.steer)) / L;
      this.r = this.r * dynamic + rKin * (1 - dynamic);
      this.vy *= dynamic;
    }

    // brakes and parking
    if (Math.abs(this.vx) <= brakeDv) this.vx = 0;
    else this.vx -= Math.sign(this.vx) * brakeDv;
    if (this.gear === 'P' && Math.abs(this.vx) < 0.3) this.vx = 0;
    if (this.vx === 0 && Math.abs(drive) < 1) { this.vy *= 0.5; this.r *= 0.5; }

    // --- integrate pose ---
    this.h += this.r * dt;
    const fxw = Math.sin(this.h), fzw = Math.cos(this.h);
    const lxw = Math.cos(this.h), lzw = -Math.sin(this.h);
    this.x += (fxw * this.vx + lxw * this.vy) * dt;
    this.z += (fzw * this.vx + lzw * this.vy) * dt;
    this.wheelSpin += (this.vx / s.wheelRadius) * dt;
  }

  // Bounce off something solid. (nx, nz) points away from the obstacle.
  collide(nx, nz, depth) {
    this.x += nx * depth;
    this.z += nz * depth;
    const fxw = Math.sin(this.h), fzw = Math.cos(this.h);
    const lxw = Math.cos(this.h), lzw = -Math.sin(this.h);
    let wx = fxw * this.vx + lxw * this.vy;
    let wz = fzw * this.vx + lzw * this.vy;
    const vn = wx * nx + wz * nz;
    let impact = 0;
    if (vn < 0) {
      impact = -vn;
      wx -= vn * nx * 1.3;
      wz -= vn * nz * 1.3;
      wx *= 0.6; wz *= 0.6;
      this.vx = wx * fxw + wz * fzw;
      this.vy = wx * lxw + wz * lzw;
      this.r *= 0.4;
    }
    return impact;
  }
}

function clampSoft(v, max) {
  if (max <= 0) return 0;
  return max * Math.tanh(v / max);
}
