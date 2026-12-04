// Keyboard, touch and gamepad controls, merged into one set of values.
// steer: -1 (right) .. +1 (left); throttle and brake: 0 .. 1.

export class Input {
  constructor(root) {
    this.root = root;
    this.keys = new Set();
    this.steer = 0;
    this.throttle = 0;
    this.brake = 0;
    this.handbrake = false;
    this.touch = { steer: null, throttle: 0, brake: 0 };
    this.listeners = {};
    this.kbThrottle = 0;
    this.kbBrake = 0;
    this.kbSteer = 0;
    this.padActive = false;
    this.prevPad = [];

    window.addEventListener('keydown', (e) => {
      if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' '].includes(e.key)) e.preventDefault();
      if (e.repeat) return;
      this.keys.add(e.code);
      const map = {
        KeyQ: 'indicatorLeft', KeyE: 'indicatorRight', KeyC: 'camera', KeyH: 'horn',
        Escape: 'pause', KeyP: 'pause', Digit1: 'gearP', Digit2: 'gearR', Digit3: 'gearN', Digit4: 'gearD',
        PageUp: 'gearUp', PageDown: 'gearDown', KeyZ: 'gearUp', KeyX: 'gearDown', KeyF: 'hazard', KeyM: 'map',
      };
      if (map[e.code]) this.emit(map[e.code]);
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.keys.clear());
  }

  on(name, fn) { (this.listeners[name] ||= []).push(fn); }
  emit(name) { for (const fn of this.listeners[name] || []) fn(); }

  // Touch controls: a steering wheel on the left, pedals and gears on the right.
  bindTouch(el) {
    const wheel = el.querySelector('.wheel');
    const wheelImg = el.querySelector('.wheel-face');
    let wheelPointer = null, startAngle = 0, startSteer = 0;
    const angleOf = (e) => {
      const r = wheel.getBoundingClientRect();
      return Math.atan2(e.clientY - (r.top + r.height / 2), e.clientX - (r.left + r.width / 2));
    };
    wheel.addEventListener('pointerdown', (e) => {
      wheelPointer = e.pointerId;
      wheel.setPointerCapture(e.pointerId);
      startAngle = angleOf(e);
      startSteer = this.touch.steer ?? 0;
    });
    wheel.addEventListener('pointermove', (e) => {
      if (e.pointerId !== wheelPointer) return;
      let d = angleOf(e) - startAngle;
      while (d > Math.PI) d -= Math.PI * 2;
      while (d < -Math.PI) d += Math.PI * 2;
      // turning the wheel clockwise on screen steers right (negative)
      this.touch.steer = Math.max(-1, Math.min(1, startSteer - d / 2.2));
      startAngle = angleOf(e);
      startSteer = this.touch.steer;
    });
    const release = (e) => {
      if (e.pointerId !== wheelPointer) return;
      wheelPointer = null;
      this.touch.steer = null; // springs back to centre
    };
    wheel.addEventListener('pointerup', release);
    wheel.addEventListener('pointercancel', release);
    this.wheelImg = wheelImg;

    const pedal = (sel, key) => {
      const p = el.querySelector(sel);
      let id = null;
      const set = (e) => {
        const r = p.getBoundingClientRect();
        const y = 1 - (e.clientY - r.top) / r.height;
        this.touch[key] = Math.max(0.25, Math.min(1, 0.25 + y * 0.9));
        p.classList.add('down');
      };
      p.addEventListener('pointerdown', (e) => { id = e.pointerId; p.setPointerCapture(id); set(e); });
      p.addEventListener('pointermove', (e) => { if (e.pointerId === id) set(e); });
      const up = (e) => { if (e.pointerId !== id) return; id = null; this.touch[key] = 0; p.classList.remove('down'); };
      p.addEventListener('pointerup', up);
      p.addEventListener('pointercancel', up);
    };
    pedal('.pedal-gas', 'throttle');
    pedal('.pedal-brake', 'brake');

    el.querySelectorAll('[data-action]').forEach((b) => {
      b.addEventListener('pointerdown', (e) => { e.preventDefault(); this.emit(b.dataset.action); });
    });
    const hb = el.querySelector('[data-hold="handbrake"]');
    if (hb) {
      hb.addEventListener('pointerdown', () => { this.touchHandbrake = true; });
      hb.addEventListener('pointerup', () => { this.touchHandbrake = false; });
      hb.addEventListener('pointercancel', () => { this.touchHandbrake = false; });
    }
  }

  update(dt) {
    const k = this.keys;
    const up = k.has('ArrowUp') || k.has('KeyW');
    const down = k.has('ArrowDown') || k.has('KeyS');
    const left = k.has('ArrowLeft') || k.has('KeyA');
    const right = k.has('ArrowRight') || k.has('KeyD');
    const gentle = k.has('ShiftLeft') || k.has('ShiftRight');

    // keyboard pedals ease in, so a tap is a gentle press and holding goes deeper
    const pedalMax = gentle ? 0.4 : 1;
    this.kbThrottle = up ? Math.min(pedalMax, this.kbThrottle + dt * 1.6) : Math.max(0, this.kbThrottle - dt * 5);
    this.kbBrake = down ? Math.min(pedalMax, this.kbBrake + dt * 2.2) : Math.max(0, this.kbBrake - dt * 6);
    const st = (left ? 1 : 0) - (right ? 1 : 0);
    if (st !== 0) this.kbSteer += (st - this.kbSteer) * Math.min(1, dt * 3.2);
    else this.kbSteer += (0 - this.kbSteer) * Math.min(1, dt * 6);
    if (Math.abs(this.kbSteer) < 0.01) this.kbSteer = 0;

    // gamepad (standard mapping)
    let padT = 0, padB = 0, padS = 0, padHB = false;
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    const pad = pads && [...pads].find((p) => p && p.connected);
    if (pad) {
      const b = (i) => (pad.buttons[i] ? pad.buttons[i].value : 0);
      padT = b(7); padB = b(6);
      const ax = pad.axes[0] || 0;
      padS = Math.abs(ax) > 0.08 ? -ax : 0;
      padHB = b(1) > 0.5;
      const pressed = pad.buttons.map((x) => x.pressed);
      const edge = (i, name) => { if (pressed[i] && !this.prevPad[i]) this.emit(name); };
      edge(4, 'indicatorLeft'); edge(5, 'indicatorRight'); edge(3, 'camera');
      edge(12, 'gearUp'); edge(13, 'gearDown'); edge(9, 'pause'); edge(2, 'horn');
      this.prevPad = pressed;
      if (padT || padB || padS) this.padActive = true;
    }

    let touchSteer = this.touch.steer;
    if (touchSteer === null && this.touchSpring !== undefined) {
      this.touchSpring += (0 - this.touchSpring) * Math.min(1, dt * 7);
    } else this.touchSpring = touchSteer ?? 0;
    const tS = this.touchSpring || 0;

    this.throttle = Math.max(this.kbThrottle, this.touch.throttle, padT);
    this.brake = Math.max(this.kbBrake, this.touch.brake, padB);
    const steers = [this.kbSteer, tS, padS];
    this.steer = steers.reduce((a, s) => (Math.abs(s) > Math.abs(a) ? s : a), 0);
    this.handbrake = k.has('Space') || padHB || !!this.touchHandbrake;
    if (this.wheelImg) this.wheelImg.style.transform = `rotate(${-this.steer * 140}deg)`;
  }
}
