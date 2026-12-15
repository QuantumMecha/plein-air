// Soft procedural sound: a breeze, distant birds, a brush on paper, little plucks as things grow.
export class Sound {
  constructor() {
    this.ctx = null;
    this.on = localStorage.getItem('plein-air-sound') !== 'off';
  }

  start() {
    if (this.ctx) { this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = this.ctx = new AC();
    this.master = ctx.createGain();
    this.master.gain.value = this.on ? 0.9 : 0;
    this.master.connect(ctx.destination);

    const len = ctx.sampleRate * 3;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const ch = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) { last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02; ch[i] = last * 3.5; }
    this.noiseBuf = buf;

    // breeze
    const wind = ctx.createBufferSource();
    wind.buffer = buf; wind.loop = true;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 500;
    const wg = ctx.createGain(); wg.gain.value = 0.05;
    const lfo = ctx.createOscillator(); lfo.frequency.value = 0.07;
    const lfoG = ctx.createGain(); lfoG.gain.value = 0.035;
    lfo.connect(lfoG); lfoG.connect(wg.gain);
    wind.connect(lp); lp.connect(wg); wg.connect(this.master);
    wind.start(); lfo.start();

    // brush on paper
    const brush = ctx.createBufferSource();
    brush.buffer = buf; brush.loop = true;
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 2200; bp.Q.value = 0.6;
    this.brushGain = ctx.createGain(); this.brushGain.gain.value = 0;
    brush.connect(bp); bp.connect(this.brushGain); this.brushGain.connect(this.master);
    brush.start();

    this.birdLoop();
  }

  toggle() {
    this.on = !this.on;
    localStorage.setItem('plein-air-sound', this.on ? 'on' : 'off');
    if (this.master) this.master.gain.setTargetAtTime(this.on ? 0.9 : 0, this.ctx.currentTime, 0.2);
    return this.on;
  }

  birdLoop() {
    const wait = 2500 + Math.random() * 6000;
    setTimeout(() => { if (this.ctx && this.ctx.state === 'running') this.bird(); this.birdLoop(); }, wait);
  }

  bird() {
    const ctx = this.ctx;
    const pan = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
    if (pan) { pan.pan.value = Math.random() * 1.6 - 0.8; pan.connect(this.master); }
    const out = pan || this.master;
    const base = 2200 + Math.random() * 1600;
    const notes = 2 + Math.floor(Math.random() * 4);
    let t = ctx.currentTime + 0.05;
    for (let i = 0; i < notes; i++) {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = 'sine';
      const f = base * (0.9 + Math.random() * 0.3);
      o.frequency.setValueAtTime(f, t);
      o.frequency.exponentialRampToValueAtTime(f * (Math.random() < 0.5 ? 1.35 : 0.75), t + 0.09);
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(0.018, t + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0005, t + 0.12);
      o.connect(g); g.connect(out);
      o.start(t); o.stop(t + 0.14);
      t += 0.1 + Math.random() * 0.12;
    }
  }

  brush(amount) {
    if (!this.ctx) return;
    this.brushGain.gain.setTargetAtTime(amount * 0.06, this.ctx.currentTime, 0.05);
  }

  // gentle pentatonic plucks while the garden changes
  pluck(kind) {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const scale = { grow: [523, 587, 659, 784], bloom: [784, 880, 1047, 1175], water: [392, 440, 523], earth: [262, 294, 330], cloud: [659, 784, 988], tint: [587, 659, 784, 880] }[kind] || [523];
    const f = scale[Math.floor(Math.random() * scale.length)];
    const t = ctx.currentTime;
    const o = ctx.createOscillator(), o2 = ctx.createOscillator(), g = ctx.createGain();
    o.type = 'sine'; o2.type = 'triangle';
    o.frequency.value = f; o2.frequency.value = f * 2.005;
    const g2 = ctx.createGain(); g2.gain.value = 0.25;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.05, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0005, t + 1.6);
    o.connect(g); o2.connect(g2); g2.connect(g); g.connect(this.master);
    o.start(t); o2.start(t); o.stop(t + 1.7); o2.stop(t + 1.7);
  }

  shutter() {
    if (!this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const s = ctx.createBufferSource(); s.buffer = this.noiseBuf;
    const f = ctx.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 1500;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.12, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
    s.connect(f); f.connect(g); g.connect(this.master);
    s.start(t, Math.random()); s.stop(t + 0.15);
  }
}
