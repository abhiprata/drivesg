// Tiny synthesised sounds (engine, indicator tick, horn, crash). No audio files needed.
export class Sound {
  constructor() {
    this.ctx = null;
    this.enabled = true;
  }

  unlock(enabled) {
    this.enabled = enabled;
    if (this.ctx || !enabled) return;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      const ctx = this.ctx;
      this.master = ctx.createGain();
      this.master.gain.value = 0.5;
      this.master.connect(ctx.destination);
      // engine: two detuned saw waves through a low-pass filter
      this.filter = ctx.createBiquadFilter();
      this.filter.type = 'lowpass';
      this.filter.frequency.value = 400;
      this.engineGain = ctx.createGain();
      this.engineGain.gain.value = 0.0;
      this.osc1 = ctx.createOscillator();
      this.osc2 = ctx.createOscillator();
      this.osc1.type = 'sawtooth';
      this.osc2.type = 'square';
      this.osc1.connect(this.filter);
      this.osc2.connect(this.filter);
      this.filter.connect(this.engineGain);
      this.engineGain.connect(this.master);
      this.osc1.start();
      this.osc2.start();
    } catch {
      this.ctx = null;
    }
  }

  setEnabled(on) {
    this.enabled = on;
    if (on && !this.ctx) this.unlock(true);
    if (this.master) this.master.gain.value = on ? 0.5 : 0;
  }

  engine(rpm, throttle) {
    if (!this.ctx || !this.enabled) return;
    const t = this.ctx.currentTime;
    const f = 18 + rpm / 60 * 1.5;
    this.osc1.frequency.setTargetAtTime(f, t, 0.05);
    this.osc2.frequency.setTargetAtTime(f * 0.5, t, 0.05);
    this.filter.frequency.setTargetAtTime(250 + throttle * 900 + rpm * 0.08, t, 0.08);
    this.engineGain.gain.setTargetAtTime(0.05 + throttle * 0.07, t, 0.1);
  }

  blip(freq, dur, type = 'square', vol = 0.15) {
    if (!this.ctx || !this.enabled) return;
    const t = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = type;
    o.frequency.value = freq;
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(this.master);
    o.start(t); o.stop(t + dur + 0.02);
  }

  tick() { this.blip(1800, 0.03, 'square', 0.06); }
  beep(f = 440, d = 0.2) { this.blip(f, d, 'triangle', 0.2); }
  horn() { this.blip(420, 0.45, 'sawtooth', 0.18); this.blip(520, 0.45, 'sawtooth', 0.14); }
  crash() { this.blip(90, 0.35, 'sawtooth', 0.3); this.blip(60, 0.5, 'square', 0.2); }
}
