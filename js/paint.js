// The little easel: palette from the view, simple brush, and reading the painting back as a grid.
import { rgbToHsl, colorDist, mulberry32 } from './util.js';

export const PAPER = [246, 239, 224];

function kmeans(px, k, iters = 9) {
  if (px.length <= k) return px.map((p) => ({ c: p.slice(), n: 1 }));
  const rnd = mulberry32(px.length * 31 + k);
  const cents = [px[Math.floor(rnd() * px.length)].slice()];
  while (cents.length < k) {
    // k-means++: favour pixels far from the colours we already have
    const d = px.map((p) => Math.min(...cents.map((c) => sq(p, c))));
    const sum = d.reduce((a, b) => a + b, 0);
    if (sum === 0) break;
    let t = rnd() * sum, i = 0;
    while ((t -= d[i]) > 0 && i < px.length - 1) i++;
    cents.push(px[i].slice());
  }
  let counts = [];
  for (let it = 0; it < iters; it++) {
    const acc = cents.map(() => [0, 0, 0, 0]);
    for (const p of px) {
      let bi = 0, bd = Infinity;
      for (let j = 0; j < cents.length; j++) { const d = sq(p, cents[j]); if (d < bd) { bd = d; bi = j; } }
      const a = acc[bi]; a[0] += p[0]; a[1] += p[1]; a[2] += p[2]; a[3]++;
    }
    counts = acc.map((a) => a[3]);
    acc.forEach((a, j) => { if (a[3]) cents[j] = [a[0] / a[3], a[1] / a[3], a[2] / a[3]]; });
  }
  return cents.map((c, j) => ({ c: c.map(Math.round), n: counts[j] || 0 }));
}
const sq = (a, b) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;

// Only the colours you can see: the main tones of the view plus any small bright accents (flowers!).
export function extractPalette(canvas) {
  const w = 72, h = Math.max(1, Math.round((72 * canvas.height) / canvas.width));
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(canvas, 0, 0, w, h);
  const d = ctx.getImageData(0, 0, w, h).data;
  const px = [];
  for (let i = 0; i < d.length; i += 4) px.push([d[i], d[i + 1], d[i + 2]]);
  const main = kmeans(px, 7).filter((m) => m.n > px.length * 0.012).sort((a, b) => b.n - a.n);
  // small bright things (flowers!) that the main tones would swallow
  const vivid = px.filter((p) => {
    const { s, l } = rgbToHsl(p);
    return s > 0.3 && l > 0.2 && l < 0.9 && main.every((m) => colorDist(m.c, p) > 70);
  });
  const accents = vivid.length >= 3 ? kmeans(vivid, Math.min(5, vivid.length)).filter((m) => m.n >= 2).sort((a, b) => b.n - a.n) : [];
  const out = [];
  for (const m of [...main, ...accents]) {
    if (out.length >= 12) break;
    if (out.every((o) => colorDist(o, m.c) > 45)) out.push(m.c);
  }
  // order like a paint box: by hue, then the quiet neutrals at the end
  const key = (rgb) => { const { h, s, l } = rgbToHsl(rgb); return s < 0.15 ? 1000 + (1 - l) : ((h + 330) % 360) + l * 0.1; };
  return out.sort((a, b) => key(a) - key(b));
}

export class Easel {
  constructor(canvas, onStroke) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { willReadFrequently: true });
    this.strokes = [];
    this.color = [0, 0, 0];
    this.size = 0.06;
    this.cur = null;
    this.onStroke = onStroke;
    canvas.addEventListener('pointerdown', (e) => this.down(e));
    canvas.addEventListener('pointermove', (e) => this.move(e));
    for (const t of ['pointerup', 'pointercancel', 'pointerleave']) canvas.addEventListener(t, (e) => this.up(e));
  }

  resize(cssW, cssH) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.round(cssW * dpr);
    this.canvas.height = Math.round(cssH * dpr);
    this.redraw();
  }

  clear() { this.strokes = []; this.redraw(); }
  undo() { this.strokes.pop(); this.redraw(); }

  uv(e) {
    const r = this.canvas.getBoundingClientRect();
    return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height];
  }

  down(e) {
    if (this.cur || !e.isPrimary) return;
    e.preventDefault();
    this.canvas.setPointerCapture(e.pointerId);
    this.cur = { id: e.pointerId, color: this.color.slice(), size: this.size, pts: [this.uv(e)] };
    this.strokes.push(this.cur);
    this.drawStroke(this.cur, 0);
    this.onStroke?.(0.4);
  }

  move(e) {
    if (!this.cur || e.pointerId !== this.cur.id) return;
    e.preventDefault();
    const evs = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
    const W = this.canvas.width;
    for (const ev of (evs.length ? evs : [e])) {
      const p = this.uv(ev);
      const last = this.cur.pts[this.cur.pts.length - 1];
      const dpx = Math.hypot((p[0] - last[0]) * W, (p[1] - last[1]) * this.canvas.height);
      if (dpx < 2) continue;
      this.cur.pts.push(p);
      this.drawStroke(this.cur, this.cur.pts.length - 2);
      this.onStroke?.(Math.min(1, dpx / 30));
    }
  }

  up(e) {
    if (!this.cur || e.pointerId !== this.cur.id) return;
    this.cur = null;
    this.onStroke?.(0);
  }

  drawStroke(s, from) {
    const ctx = this.ctx, W = this.canvas.width, H = this.canvas.height;
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = ctx.fillStyle = `rgb(${s.color[0]},${s.color[1]},${s.color[2]})`;
    ctx.globalAlpha = 0.9;
    const lw = s.size * W;
    ctx.lineWidth = lw;
    if (s.pts.length === 1) {
      ctx.beginPath(); ctx.arc(s.pts[0][0] * W, s.pts[0][1] * H, lw / 2, 0, Math.PI * 2); ctx.fill();
    } else {
      ctx.beginPath();
      const a = s.pts[Math.max(0, from)], b = s.pts[from + 1];
      ctx.moveTo(a[0] * W, a[1] * H);
      ctx.lineTo(b[0] * W, b[1] * H);
      ctx.stroke();
    }
    ctx.restore();
  }

  redraw() {
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    for (const s of this.strokes) {
      this.drawStroke(s, 0);
      for (let i = 1; i < s.pts.length - 1; i++) this.drawStroke(s, i);
    }
  }

  // Average painted colour + how much of each grid cell is covered.
  readCells(cols, rows) {
    const W = this.canvas.width, H = this.canvas.height;
    const d = this.ctx.getImageData(0, 0, W, H).data;
    return gridAverage(d, W, H, cols, rows, true);
  }

  composite(maxW = 640) {
    const s = Math.min(1, maxW / this.canvas.width);
    const c = document.createElement('canvas');
    c.width = Math.round(this.canvas.width * s);
    c.height = Math.round(this.canvas.height * s);
    const ctx = c.getContext('2d');
    ctx.fillStyle = `rgb(${PAPER.join(',')})`;
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(this.canvas, 0, 0, c.width, c.height);
    return c;
  }
}

// Shared by the painting and the snapshot of the real view.
export function gridAverage(d, W, H, cols, rows, alphaWeighted) {
  const acc = new Float64Array(cols * rows * 5);
  const step = Math.max(1, Math.floor(Math.min(W / cols, H / rows) / 12));
  for (let y = 0; y < H; y += step) {
    const r = Math.min(rows - 1, Math.floor((y / H) * rows));
    for (let x = 0; x < W; x += step) {
      const c = Math.min(cols - 1, Math.floor((x / W) * cols));
      const i = (y * W + x) * 4, k = (r * cols + c) * 5;
      const a = alphaWeighted ? d[i + 3] / 255 : 1;
      acc[k] += d[i] * a; acc[k + 1] += d[i + 1] * a; acc[k + 2] += d[i + 2] * a; acc[k + 3] += a; acc[k + 4] += 1;
    }
  }
  const out = [];
  for (let k = 0; k < cols * rows; k++) {
    const a = acc[k * 5 + 3], n = acc[k * 5 + 4] || 1;
    out.push({
      rgb: a > 0 ? [acc[k * 5] / a, acc[k * 5 + 1] / a, acc[k * 5 + 2] / a] : [0, 0, 0],
      cover: a / n,
    });
  }
  return out;
}
