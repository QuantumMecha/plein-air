// The garden: terrain, painted ground, sky, water, plants, props.
import * as THREE from 'three';
import { Pool, addSway } from './pools.js';
import { mulberry32, fbm, noise, clamp, smoothstep, jitterColor } from './util.js';

export const HALF = 100;
const SEG = 200;
const STEP = (HALF * 2) / SEG;
export const WATER = 0;
const TEX = 1024;
const PX = TEX / (HALF * 2); // canvas px per world unit
export const GARDEN_R = 43;
const POND = { x: -22, z: -11, r: 6 };
const SUN_DIR = new THREE.Vector3(-0.55, 0.62, 0.5).normalize();

const C = (hex) => new THREE.Color(hex);

// ---------- geometries ----------
function tuftGeometry() {
  const pos = [], nrm = [];
  const rnd = mulberry32(7);
  for (let b = 0; b < 6; b++) {
    const a = (b / 6) * Math.PI * 2 + rnd() * 0.6;
    const lean = 0.08 + rnd() * 0.14, h = 0.28 + rnd() * 0.24, w = 0.035;
    const ox = Math.cos(a) * 0.05, oz = Math.sin(a) * 0.05;
    const px = -Math.sin(a) * w, pz = Math.cos(a) * w;
    const tx = ox + Math.cos(a) * lean, tz = oz + Math.sin(a) * lean;
    pos.push(ox + px, 0, oz + pz, ox - px, 0, oz - pz, tx, h, tz);
    nrm.push(0, 1, 0, 0, 1, 0, 0, 1, 0);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  return g;
}

function flatFan(points, y, cy) {
  // points: [[x,z],...] around a centre; returns triangles fanned from centre, normals up
  const pos = [], nrm = [];
  for (let i = 0; i < points.length; i++) {
    const a = points[i], b = points[(i + 1) % points.length];
    pos.push(0, cy, 0, b[0], y, b[1], a[0], y, a[1]);
    nrm.push(0, 1, 0, 0, 1, 0, 0, 1, 0);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  return g;
}

function daisyGeometry() {
  const pts = [];
  const n = 9;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const b = a + Math.PI / n;
    pts.push([Math.cos(a) * 0.17, Math.sin(a) * 0.17]);
    pts.push([Math.cos(b) * 0.06, Math.sin(b) * 0.06]);
  }
  return flatFan(pts, 1.02, 0.99);
}

function centreGeometry() {
  const pts = [];
  for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; pts.push([Math.cos(a) * 0.05, Math.sin(a) * 0.05]); }
  return flatFan(pts, 1.01, 1.03);
}

function tulipGeometry() {
  const g = new THREE.LatheGeometry([
    new THREE.Vector2(0.0, 0.93), new THREE.Vector2(0.07, 0.95), new THREE.Vector2(0.105, 1.04),
    new THREE.Vector2(0.095, 1.15), new THREE.Vector2(0.065, 1.21),
  ], 6);
  return g.toNonIndexed();
}

function puffGeometry() {
  const g = new THREE.IcosahedronGeometry(0.13, 0);
  g.translate(0, 1.05, 0);
  return g;
}

function stemGeometry() {
  const g = new THREE.CylinderGeometry(0.016, 0.022, 1, 4, 1, true);
  g.translate(0, 0.5, 0);
  return g;
}

function lilyGeometry() {
  const g = new THREE.CircleGeometry(1, 12, 0.35, Math.PI * 2 - 0.7);
  g.rotateX(-Math.PI / 2);
  g.translate(0, 0.02, 0);
  return g;
}

// ---------- the world ----------
export class World {
  constructor(scene) {
    this.scene = scene;
    this.timeline = [];
    this.groundOps = [];
    this.settle = new Set();
    this.normalsTimer = 0;
    this.texTimer = 0;
    this.nextGroup = 1;
    this.props = [];
    this.propAnims = [];
    this.changed = false;

    this.buildSky();
    this.buildLights();
    this.buildTerrain();
    this.buildWater();
    this.buildPools();
  }

  // ---------- sky + light ----------
  buildSky() {
    const geo = new THREE.SphereGeometry(400, 32, 16);
    const mat = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: {
        uTop: { value: C('#7eb0dc') }, uMid: { value: C('#b8d8ec') }, uHorizon: { value: C('#f6dfbd') },
        uSunDir: { value: SUN_DIR }, uSun: { value: C('#fff1cf') },
      },
      vertexShader: `varying vec3 vDir;
        void main(){ vDir = position; vec4 p = projectionMatrix * modelViewMatrix * vec4(position,1.0); gl_Position = p.xyww; }`,
      fragmentShader: `uniform vec3 uTop, uMid, uHorizon, uSunDir, uSun; varying vec3 vDir;
        void main(){
          vec3 d = normalize(vDir);
          vec3 col = mix(uHorizon, uMid, smoothstep(-0.03, 0.22, d.y));
          col = mix(col, uTop, smoothstep(0.22, 0.85, d.y));
          float s = max(dot(d, uSunDir), 0.0);
          col += uSun * (pow(s, 900.0) * 1.2 + pow(s, 14.0) * 0.22);
          gl_FragColor = vec4(col, 1.0);
          #include <colorspace_fragment>
        }`,
    });
    this.sky = new THREE.Mesh(geo, mat);
    this.sky.frustumCulled = false;
    this.sky.renderOrder = -1;
    this.scene.add(this.sky);
    this.scene.fog = new THREE.Fog(C('#e8dfc6'), 45, 175);
  }

  buildLights() {
    const hemi = new THREE.HemisphereLight(C('#e4efff'), C('#8a8f5a'), 1.25);
    this.scene.add(hemi);
    const sun = new THREE.DirectionalLight(C('#fff0d4'), 2.1);
    sun.position.copy(SUN_DIR).multiplyScalar(80);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    const s = sun.shadow.camera;
    s.left = -50; s.right = 50; s.top = 50; s.bottom = -50; s.near = 10; s.far = 200;
    sun.shadow.bias = -0.0008;
    sun.shadow.normalBias = 0.04;
    this.scene.add(sun);
    this.scene.add(sun.target);
    this.sun = sun;
  }

  // ---------- terrain ----------
  baseHeight(x, z) {
    const r = Math.hypot(x, z);
    let h = 0.3 + (fbm(x * 0.05, z * 0.05, 3) - 0.5) * 0.45;
    const hill = smoothstep(46, 100, r);
    if (hill > 0) h += hill * (3 + 26 * fbm(x * 0.018 + 7, z * 0.018 - 3, 9)) + hill * hill * 12;
    const pd = Math.hypot(x - POND.x, z - POND.z);
    const pr = POND.r + (noise(Math.atan2(z - POND.z, x - POND.x) * 1.5 + 3, 0.5, 4) - 0.5) * 2.2;
    if (pd < pr + 2) {
      const k = 1 - smoothstep(pr - 2.4, pr + 1.2, pd);
      h = h * (1 - k) - 0.75 * k;
    }
    return h;
  }

  buildTerrain() {
    const n = SEG + 1;
    this.heights = new Float32Array(n * n);
    const pos = new Float32Array(n * n * 3), uv = new Float32Array(n * n * 2);
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const k = j * n + i;
        const x = -HALF + i * STEP, z = -HALF + j * STEP;
        const h = this.baseHeight(x, z);
        this.heights[k] = h;
        pos[k * 3] = x; pos[k * 3 + 1] = h; pos[k * 3 + 2] = z;
        uv[k * 2] = i / SEG; uv[k * 2 + 1] = 1 - j / SEG;
      }
    }
    const idx = new Uint32Array(SEG * SEG * 6);
    let p = 0;
    for (let j = 0; j < SEG; j++) {
      for (let i = 0; i < SEG; i++) {
        const a = j * n + i, b = (j + 1) * n + i, c = a + 1, d = b + 1;
        idx[p++] = a; idx[p++] = b; idx[p++] = c;
        idx[p++] = b; idx[p++] = d; idx[p++] = c;
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    g.computeVertexNormals();
    this.terrainGeo = g;

    this.groundCanvas = document.createElement('canvas');
    this.groundCanvas.width = this.groundCanvas.height = TEX;
    this.gctx = this.groundCanvas.getContext('2d');
    this.groundTex = new THREE.CanvasTexture(this.groundCanvas);
    this.groundTex.colorSpace = THREE.SRGBColorSpace;
    this.groundTex.anisotropy = 4;
    this.ground = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ map: this.groundTex }));
    this.ground.receiveShadow = true;
    this.scene.add(this.ground);
  }

  heightAt(x, z) {
    const fx = clamp((x + HALF) / STEP, 0, SEG - 0.0001), fz = clamp((z + HALF) / STEP, 0, SEG - 0.0001);
    const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j;
    const n = SEG + 1, H = this.heights;
    const a = H[j * n + i], b = H[j * n + i + 1], c = H[(j + 1) * n + i], d = H[(j + 1) * n + i + 1];
    return (a + (b - a) * u) * (1 - v) + (c + (d - c) * u) * v;
  }

  // Bend the land: fn(oldHeight, weight 0..1, x, z) -> new height. Visual mesh eases over.
  shapeLand(x, z, radius, fn) {
    const n = SEG + 1;
    const i0 = Math.max(0, Math.floor((x - radius + HALF) / STEP)), i1 = Math.min(SEG, Math.ceil((x + radius + HALF) / STEP));
    const j0 = Math.max(0, Math.floor((z - radius + HALF) / STEP)), j1 = Math.min(SEG, Math.ceil((z + radius + HALF) / STEP));
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        const vx = -HALF + i * STEP, vz = -HALF + j * STEP;
        const d = Math.hypot(vx - x, vz - z);
        if (d > radius) continue;
        const w = 1 - smoothstep(radius * 0.35, radius, d);
        const k = j * n + i;
        this.heights[k] = fn(this.heights[k], w, vx, vz);
        this.settle.add(k);
      }
    }
    this.changed = true;
  }

  digPond(x, z, radius) {
    this.shapeLand(x, z, radius, (h, w) => Math.min(h, h + (-0.55 - h) * w));
  }

  fillLand(x, z, radius) {
    this.shapeLand(x, z, radius, (h, w, vx, vz) => {
      const target = Math.max(0.18, Math.min(this.baseHeight(vx, vz), 0.5));
      return h < target ? h + (target - h) * w : h;
    });
  }

  // ---------- painted ground ----------
  paintGround(x, z, radius, rgb, strength, delay = 0) {
    const rnd = Math.random;
    const blobs = [];
    const nb = radius > 1.5 ? 4 : 3;
    for (let b = 0; b < nb; b++) {
      blobs.push({ dx: (rnd() - 0.5) * radius * 0.8, dy: (rnd() - 0.5) * radius * 0.8, rr: radius * (0.6 + rnd() * 0.5) });
    }
    this.groundOps.push({ x, z, rgb, strength, blobs, t: 0, dur: 1.1, delay });
    this.changed = true;
  }

  drawBlob(x, z, r, rgb, a) {
    const ctx = this.gctx;
    const px = (x + HALF) * PX, py = (z + HALF) * PX, pr = Math.max(1.5, r * PX);
    const g = ctx.createRadialGradient(px, py, 0, px, py, pr);
    const c = `${rgb[0] | 0},${rgb[1] | 0},${rgb[2] | 0}`;
    g.addColorStop(0, `rgba(${c},${a})`);
    g.addColorStop(0.55, `rgba(${c},${a * 0.75})`);
    g.addColorStop(1, `rgba(${c},0)`);
    ctx.fillStyle = g;
    ctx.fillRect(px - pr, py - pr, pr * 2, pr * 2);
  }

  // ---------- water ----------
  buildWater() {
    const g = new THREE.PlaneGeometry(HALF * 2, HALF * 2, 1, 1);
    g.rotateX(-Math.PI / 2);
    const m = new THREE.MeshPhongMaterial({
      color: C('#7fb4cf'), specular: C('#fff6e0'), shininess: 120, transparent: true, opacity: 0.8, depthWrite: false,
    });
    this.water = new THREE.Mesh(g, m);
    this.water.position.y = WATER;
    this.water.renderOrder = 1;
    this.scene.add(this.water);
  }

  // ---------- plant pools ----------
  buildPools() {
    const lam = (opts = {}) => new THREE.MeshLambertMaterial(opts);
    const swayMat = (amt, opts) => { const m = lam(opts); addSway(m, amt); return m; };

    const stemMat = swayMat(0.09, { color: C('#5e8f3c') });
    const headMat = swayMat(0.09, { side: THREE.DoubleSide });
    const centreMat = swayMat(0.09, { color: C('#e0a03a'), side: THREE.DoubleSide });
    const tulipMat = swayMat(0.09, { side: THREE.DoubleSide, flatShading: true });
    const puffMat = swayMat(0.09, { flatShading: true });
    const stem = stemGeometry();
    const flowerHit = { cy: 1.0, r: 0.22 };

    this.pools = {
      daisy: new Pool('daisy', [
        { geometry: stem, material: stemMat, fixed: true },
        { geometry: daisyGeometry(), material: headMat },
        { geometry: centreGeometry(), material: centreMat, fixed: true },
      ], 3000, flowerHit),
      tulip: new Pool('tulip', [
        { geometry: stem, material: stemMat, fixed: true },
        { geometry: tulipGeometry(), material: tulipMat, castShadow: true },
      ], 2500, flowerHit),
      puff: new Pool('puff', [
        { geometry: stem, material: stemMat, fixed: true },
        { geometry: puffGeometry(), material: puffMat, castShadow: true },
      ], 2500, flowerHit),
      tuft: new Pool('tuft', [
        { geometry: tuftGeometry(), material: swayMat(0.25, { side: THREE.DoubleSide }) },
      ], 6000, null),
      bush: new Pool('bush', [
        { geometry: (() => { const g = new THREE.IcosahedronGeometry(1, 1); g.translate(0, 0.55, 0); return g; })(),
          material: swayMat(0.015, { flatShading: true }), castShadow: true, receiveShadow: true },
      ], 1500, { cy: 0.55, r: 1.0 }),
      rock: new Pool('rock', [
        { geometry: (() => { const g = new THREE.DodecahedronGeometry(1, 0); g.translate(0, 0.25, 0); return g; })(),
          material: lam({ flatShading: true }), castShadow: true, receiveShadow: true },
      ], 800, { cy: 0.25, r: 0.95 }),
      trunk: new Pool('trunk', [
        { geometry: (() => { const g = new THREE.CylinderGeometry(0.6, 1, 1, 6); g.translate(0, 0.5, 0); return g; })(),
          material: lam({ flatShading: true }), castShadow: true, receiveShadow: true },
      ], 800, { cy: 0.45, r: 0.35 }),
      canopy: new Pool('canopy', [
        { geometry: new THREE.IcosahedronGeometry(1, 1), material: swayMat(0.012, { flatShading: true }), castShadow: true, receiveShadow: true },
      ], 4000, { cy: 0, r: 0.95 }),
      lily: new Pool('lily', [
        { geometry: lilyGeometry(), material: lam({ side: THREE.DoubleSide }) },
      ], 600, null),
      cloud: new Pool('cloud', [
        { geometry: new THREE.IcosahedronGeometry(1, 2), material: lam({ fog: false, emissive: C('#8c8c94') }) },
      ], 2000, { cy: 0, r: 0.9 }),
    };
    for (const p of Object.values(this.pools)) p.addTo(this.scene);
  }

  // ---------- spawners ----------
  addFlower(type, x, z, color, s, opts = {}, y) {
    const pool = this.pools[type];
    return pool.add({
      x, y: y ?? this.heightAt(x, z) - 0.02, z, ry: Math.random() * 6.28, tx: (Math.random() - 0.5) * 0.25,
      sx: s, sy: s, sz: s, color, spawned: opts.spawned,
    }, opts);
  }

  addTuft(x, z, color, s, opts = {}, tall = 1) {
    return this.pools.tuft.add({
      x, y: this.heightAt(x, z) - 0.03, z, ry: Math.random() * 6.28,
      sx: s, sy: s * tall, sz: s, color, spawned: opts.spawned,
    }, opts);
  }

  addBush(x, z, color, r, opts = {}) {
    return this.pools.bush.add({
      x, y: this.heightAt(x, z) - 0.15 * r, z, ry: Math.random() * 6.28,
      sx: r, sy: r * (0.75 + Math.random() * 0.2), sz: r * (0.9 + Math.random() * 0.2), color, spawned: opts.spawned,
    }, opts);
  }

  addRock(x, z, color, r, opts = {}) {
    return this.pools.rock.add({
      x, y: this.heightAt(x, z) - 0.1 * r, z, ry: Math.random() * 6.28, tx: (Math.random() - 0.5) * 0.3,
      sx: r, sy: r * (0.5 + Math.random() * 0.35), sz: r * (0.8 + Math.random() * 0.3), color, spawned: opts.spawned,
    }, opts);
  }

  addLily(x, z, color, r, opts = {}) {
    return this.pools.lily.add({ x, y: WATER, z, ry: Math.random() * 6.28, sx: r, sy: 1, sz: r, color, spawned: opts.spawned }, opts);
  }

  addCloudBlob(x, y, z, r, color, opts = {}) {
    return this.pools.cloud.add({
      x, y, z, ry: Math.random() * 6.28, sx: r * (1 + Math.random() * 0.3), sy: r * (0.55 + Math.random() * 0.15), sz: r,
      color, spawned: opts.spawned,
    }, opts);
  }

  // A tree is a trunk + a handful of canopy blobs sharing a group id.
  // canopyColors: THREE.Colors from bottom to top of the canopy.
  addTree({ x, z, h, w, trunkColor, canopyColors, shape = 'round', delay = 0, grow = true, spawned = false }) {
    const id = this.nextGroup++;
    const y = this.heightAt(x, z) - 0.1;
    const rnd = Math.random;
    const pick = (f) => canopyColors[clamp(Math.floor(f * canopyColors.length), 0, canopyColors.length - 1)];
    const tw = clamp(h * 0.045, 0.1, 0.7);
    const growOpts = (d, dur) => ({ grow, delay: delay + d, dur });
    if (shape === 'tall') {
      this.pools.trunk.add({ x, y, z, ry: rnd() * 6, sx: tw, sy: h * 0.3, sz: tw, color: trunkColor, group: id, spawned }, growOpts(0, 1.2));
      const r = w * 0.5;
      const fr = [0.34, 0.58, 0.8];
      fr.forEach((f, k) => {
        this.pools.canopy.add({
          x: x + (rnd() - 0.5) * 0.1 * r, y: y + h * f, z: z + (rnd() - 0.5) * 0.1 * r, ry: rnd() * 6,
          sx: r * (1 - k * 0.22), sy: h * 0.22, sz: r * (1 - k * 0.22),
          color: jitterColor(pick(f), rnd, 0.04), group: id, spawned,
        }, growOpts(0.3 + k * 0.25, 1.3));
      });
    } else {
      const rr = Math.max(0.4, Math.min(w * 0.5, h * 0.4));
      const cy = Math.max(h - rr * 0.95, h * 0.45);
      this.pools.trunk.add({ x, y, z, ry: rnd() * 6, sx: tw, sy: cy, sz: tw, color: trunkColor, group: id, spawned }, growOpts(0, 1.2));
      this.pools.canopy.add({
        x, y: y + cy, z, ry: rnd() * 6, sx: rr, sy: rr * 0.92, sz: rr,
        color: jitterColor(pick(0.6), rnd, 0.04), group: id, spawned,
      }, growOpts(0.35, 1.3));
      const extra = 3 + Math.floor(rnd() * 3);
      for (let k = 0; k < extra; k++) {
        const a = (k / extra) * Math.PI * 2 + rnd();
        const oy = (rnd() - 0.55) * rr * 0.9;
        const f = clamp((cy + oy - (cy - rr)) / (rr * 2), 0, 0.999);
        this.pools.canopy.add({
          x: x + Math.cos(a) * rr * 0.6, y: y + cy + oy, z: z + Math.sin(a) * rr * 0.6, ry: rnd() * 6,
          sx: rr * (0.55 + rnd() * 0.15), sy: rr * (0.5 + rnd() * 0.15), sz: rr * (0.55 + rnd() * 0.15),
          color: jitterColor(pick(f), rnd, 0.05), group: id, spawned,
        }, growOpts(0.5 + k * 0.12, 1.1));
      }
    }
    return id;
  }

  removeGroup(group, delay = 0) {
    for (const name of ['trunk', 'canopy']) {
      const p = this.pools[name];
      p.items.forEach((it, i) => { if (it && it.alive && it.group === group) p.remove(i, delay + Math.random() * 0.3); });
    }
  }

  // ---------- props (bench, arch, birdbath) ----------
  addProp(group, paintMats, x, z, ry, hitR, hitY) {
    group.position.set(x, this.heightAt(x, z) - 0.02, z);
    group.rotation.y = ry;
    group.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    this.scene.add(group);
    this.props.push({
      group, mats: paintMats, color: paintMats[0].color.clone(),
      center: new THREE.Vector3(x, group.position.y + hitY, z), r: hitR,
    });
  }

  recolorProp(i, color, delay = 0) {
    const p = this.props[i];
    this.propAnims.push({ p, from: p.color.clone(), to: color.clone(), t: 0, delay });
    p.color.copy(color);
    this.changed = true;
  }

  buildProps() {
    const wood = new THREE.MeshLambertMaterial({ color: C('#a8743f'), flatShading: true });
    const box = (w, h, d, mat, x, y, z) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(x, y, z); return m; };
    const bench = (x, z, ry) => {
      const g = new THREE.Group();
      const mat = wood.clone();
      g.add(box(1.7, 0.07, 0.5, mat, 0, 0.46, 0));
      g.add(box(1.7, 0.36, 0.06, mat, 0, 0.78, -0.24));
      for (const sx of [-0.75, 0.75]) for (const sz of [-0.2, 0.2]) g.add(box(0.08, 0.46, 0.08, mat, sx, 0.23, sz));
      this.addProp(g, [mat], x, z, ry, 0.9, 0.5);
    };
    bench(3.4, 22, -Math.PI / 2);
    bench(-15.2, -7.5, Math.PI * 0.7);
    bench(-22, 3.4, Math.PI);

    // rose arch over the north path
    {
      const g = new THREE.Group();
      const mat = new THREE.MeshLambertMaterial({ color: C('#efe6d6'), flatShading: true });
      g.add(box(0.16, 2.3, 0.16, mat, -1.25, 1.15, 0));
      g.add(box(0.16, 2.3, 0.16, mat, 1.25, 1.15, 0));
      const arc = new THREE.Mesh(new THREE.TorusGeometry(1.25, 0.08, 5, 18, Math.PI), mat);
      arc.position.y = 2.3;
      g.add(arc);
      this.addProp(g, [mat], 0, -14, 0, 1.6, 1.8);
      const rnd = mulberry32(31);
      for (let k = 0; k < 22; k++) {
        const t = rnd();
        let px, py;
        if (t < 0.35) { px = -1.25; py = 0.4 + rnd() * 1.9; } else if (t < 0.7) { px = 1.25; py = 0.4 + rnd() * 1.9; } else {
          const a = rnd() * Math.PI; px = Math.cos(a) * 1.25; py = 2.3 + Math.sin(a) * 1.25;
        }
        const leafy = rnd() < 0.45;
        this.pools.canopy.add({
          x: px + (rnd() - 0.5) * 0.2, y: this.heightAt(0, -14) + py, z: -14 + (rnd() - 0.5) * 0.3, ry: rnd() * 6,
          sx: 0.22 + rnd() * 0.1, sy: 0.2, sz: 0.22, color: leafy ? C('#5e8f3c') : jitterColor(C('#e06a86'), rnd, 0.08),
        }, { grow: false });
      }
    }

    // birdbath in the middle
    {
      const g = new THREE.Group();
      const stone = new THREE.MeshLambertMaterial({ color: C('#d2c8b6'), flatShading: true });
      const ped = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.26, 0.85, 8), stone); ped.position.y = 0.42; g.add(ped);
      const base = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.45, 0.12, 8), stone); base.position.y = 0.06; g.add(base);
      const bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.3, 0.2, 12), stone); bowl.position.y = 0.92; g.add(bowl);
      const w = new THREE.Mesh(new THREE.CircleGeometry(0.52, 14), new THREE.MeshPhongMaterial({ color: C('#8cc0dc'), shininess: 100 }));
      w.rotation.x = -Math.PI / 2; w.position.y = 1.01; g.add(w);
      this.addProp(g, [stone], 0, 0, 0, 0.75, 0.7);
    }
  }

  // ---------- the starting garden ----------
  onPath(x, z) {
    const r = Math.hypot(x, z);
    if (r < 4.3) return true;
    if (Math.abs(r - 14) < 1.5) return true;
    if (r < 41 && (Math.abs(x) < 1.35 || Math.abs(z) < 1.35)) return true;
    return false;
  }

  inPond(x, z, pad = 0) { return Math.hypot(x - POND.x, z - POND.z) < POND.r + 1.2 + pad; }

  generate() {
    const rnd = mulberry32(20261215);
    const ctx = this.gctx;
    const P = (x) => (x + HALF) * PX;

    // --- ground painting ---
    ctx.fillStyle = '#8ab25b';
    ctx.fillRect(0, 0, TEX, TEX);
    const greens = [[150, 190, 96], [116, 160, 76], [168, 196, 106], [128, 172, 82], [104, 146, 70]];
    for (let k = 0; k < 1800; k++) {
      const x = (rnd() - 0.5) * 200, z = (rnd() - 0.5) * 200;
      this.drawBlob(x, z, 1 + rnd() * 6, greens[Math.floor(rnd() * greens.length)], 0.18 + rnd() * 0.2);
    }
    // patchwork fields on the far hills
    const fields = [[176, 190, 104], [204, 194, 122], [140, 176, 90], [186, 178, 106], [122, 160, 84], [214, 200, 140]];
    for (let k = 0; k < 160; k++) {
      const a = rnd() * Math.PI * 2, r = 58 + rnd() * 70;
      const x = Math.cos(a) * r, z = Math.sin(a) * r;
      ctx.save();
      ctx.translate(P(x), P(z));
      ctx.rotate(rnd() * Math.PI);
      const c = fields[Math.floor(rnd() * fields.length)];
      ctx.fillStyle = `rgba(${c[0]},${c[1]},${c[2]},0.55)`;
      const w = (8 + rnd() * 14) * PX, h = (6 + rnd() * 12) * PX;
      ctx.fillRect(-w / 2, -h / 2, w, h);
      ctx.restore();
    }
    // paths
    const pathCol = 'rgba(219,201,160,1)';
    ctx.lineCap = 'round';
    for (const [lw, col] of [[3.4, 'rgba(200,186,140,0.5)'], [2.5, pathCol]]) {
      ctx.strokeStyle = col;
      ctx.lineWidth = lw * PX;
      ctx.beginPath(); ctx.arc(P(0), P(0), 14 * PX, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(P(0), P(-40)); ctx.lineTo(P(0), P(40));
      ctx.moveTo(P(-40), P(0)); ctx.lineTo(P(40), P(0));
      ctx.stroke();
      ctx.fillStyle = col;
      ctx.beginPath(); ctx.arc(P(0), P(0), (lw === 2.5 ? 4.2 : 4.8) * PX, 0, Math.PI * 2); ctx.fill();
    }
    for (let k = 0; k < 2600; k++) {
      const x = (rnd() - 0.5) * 84, z = (rnd() - 0.5) * 84;
      if (!this.onPath(x, z)) continue;
      ctx.fillStyle = rnd() < 0.5 ? 'rgba(190,172,132,0.7)' : 'rgba(236,224,196,0.7)';
      ctx.fillRect(P(x), P(z), 1.3, 1.3);
    }
    // flower beds (soil)
    this.beds = [];
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) this.beds.push({ type: 'round', x: sx * 6.7, z: sz * 6.7, r: 2.6 });
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      for (const side of [-1, 1]) {
        const ox = dz !== 0 ? side * 2.6 : 0, oz = dx !== 0 ? side * 2.6 : 0;
        this.beds.push({ type: 'long', x0: dx * 17.5 + ox, z0: dz * 17.5 + oz, x1: dx * 33 + ox, z1: dz * 33 + oz, w: 1.0 });
      }
    }
    ctx.fillStyle = 'rgba(112,82,56,0.9)';
    ctx.strokeStyle = 'rgba(112,82,56,0.9)';
    for (const b of this.beds) {
      if (b.type === 'round') { ctx.beginPath(); ctx.arc(P(b.x), P(b.z), b.r * PX, 0, Math.PI * 2); ctx.fill(); } else {
        ctx.lineWidth = b.w * 2 * PX; ctx.beginPath(); ctx.moveTo(P(b.x0), P(b.z0)); ctx.lineTo(P(b.x1), P(b.z1)); ctx.stroke();
      }
    }
    // pond: sandy rim + murky bed
    this.drawBlob(POND.x, POND.z, POND.r + 3, [206, 190, 146], 0.9);
    this.drawBlob(POND.x, POND.z, POND.r + 0.5, [120, 140, 100], 0.9);
    this.drawBlob(POND.x, POND.z, POND.r - 1.5, [96, 122, 98], 0.9);

    // --- props ---
    this.buildProps();

    // --- hedge ring ---
    for (let a = 0; a < Math.PI * 2; a += 0.034) {
      const r = 46 + (rnd() - 0.5) * 0.8;
      this.addBush(Math.cos(a) * r, Math.sin(a) * r, jitterColor(C('#4c7a35'), rnd, 0.06), 1.25 + rnd() * 0.45, { grow: false });
    }

    // --- trees ---
    const treeSpots = [];
    const canPlace = (x, z, gap) => !this.onPath(x, z) && !this.inPond(x, z, 2) && treeSpots.every((t) => Math.hypot(t[0] - x, t[1] - z) > gap)
      && !this.beds.some((b) => b.type === 'long' && distToSeg(x, z, b) < 3.2);
    const kinds = [
      { w: 0.5, shape: 'round', cols: ['#5f8f3e', '#6e9d45', '#4f7d36', '#7aa64b'] },
      { w: 0.17, shape: 'round', cols: ['#f1b3c6', '#f6c9d6', '#e9a0b9'] },
      { w: 0.15, shape: 'round', cols: ['#e08a3a', '#dba33f', '#c96530'] },
      { w: 0.18, shape: 'tall', cols: ['#3f6a35', '#4a7a3a'] },
    ];
    const pickKind = () => { let t = rnd(); for (const k of kinds) { if ((t -= k.w) < 0) return k; } return kinds[0]; };
    let tries = 0;
    while (treeSpots.length < 26 && tries++ < 3000) {
      const a = rnd() * Math.PI * 2, r = 18 + rnd() * 24;
      const x = Math.cos(a) * r, z = Math.sin(a) * r;
      if (!canPlace(x, z, 6.5)) continue;
      treeSpots.push([x, z]);
      const k = pickKind();
      const h = k.shape === 'tall' ? 6 + rnd() * 3 : 4.5 + rnd() * 3.5;
      const w = k.shape === 'tall' ? 1.8 + rnd() * 0.6 : 3.6 + rnd() * 2.2;
      const cc = k.cols.map(C);
      this.addTree({ x, z, h, w, trunkColor: jitterColor(C('#7a5638'), rnd, 0.05), canopyColors: [cc[Math.floor(rnd() * cc.length)], cc[Math.floor(rnd() * cc.length)]], shape: k.shape, grow: false });
    }
    // a blossom tree leaning over the pond
    this.addTree({ x: POND.x + 6.5, z: POND.z - 4.5, h: 5.5, w: 5, trunkColor: C('#6e4d34'), canopyColors: [C('#f3bccc'), C('#eba3bb')], grow: false });
    // trees on the far hills
    for (let k = 0; k < 90; k++) {
      const a = rnd() * Math.PI * 2, r = 54 + rnd() * 40;
      const x = Math.cos(a) * r, z = Math.sin(a) * r;
      if (Math.abs(x) > 97 || Math.abs(z) > 97) continue;
      const kk = rnd() < 0.75 ? kinds[0] : kinds[rnd() < 0.5 ? 2 : 3];
      const cc = kk.cols.map(C);
      this.addTree({
        x, z, h: 5 + rnd() * 5, w: kk.shape === 'tall' ? 2.4 : 4 + rnd() * 3, trunkColor: C('#6e5038'),
        canopyColors: [cc[Math.floor(rnd() * cc.length)]], shape: kk.shape, grow: false,
      });
    }

    // --- bushes along paths ---
    for (let k = 0; k < 70; k++) {
      const a = rnd() * Math.PI * 2, r = rnd() < 0.5 ? 16.6 + rnd() * 0.6 : 11.4 - rnd() * 0.6;
      const x = Math.cos(a) * r, z = Math.sin(a) * r;
      if (this.onPath(x, z) || Math.abs(x) < 2.2 || Math.abs(z) < 2.2) continue;
      const flowering = rnd() < 0.25;
      this.addBush(x, z, flowering ? jitterColor(C(rnd() < 0.5 ? '#b993d6' : '#f0a6b8'), rnd, 0.08) : jitterColor(C('#5b8a3d'), rnd, 0.08), 0.55 + rnd() * 0.4, { grow: false });
    }

    // --- flower beds ---
    const bedThemes = [
      ['#d9433c', '#f2c641'], ['#8a5ac2', '#f6f2ea'], ['#ef8fb5', '#ee8a3a'], ['#5b86d6', '#f2c641'],
      ['#f07a6a', '#f6f2ea'], ['#b48fe0', '#ef8fb5'], ['#f2c641', '#ee8a3a'], ['#d9433c', '#f6f2ea'],
    ];
    const types = ['daisy', 'tulip', 'puff'];
    this.beds.forEach((b, bi) => {
      const theme = bedThemes[bi % bedThemes.length].map(C);
      const t0 = types[bi % 3], t1 = types[(bi + 1) % 3];
      const n = b.type === 'round' ? 55 : 60;
      for (let k = 0; k < n; k++) {
        let x, z;
        if (b.type === 'round') { const a = rnd() * 6.28, r = Math.sqrt(rnd()) * (b.r - 0.25); x = b.x + Math.cos(a) * r; z = b.z + Math.sin(a) * r; } else {
          const t = rnd(), o = (rnd() - 0.5) * b.w * 1.6;
          const dx = b.x1 - b.x0, dz = b.z1 - b.z0, L = Math.hypot(dx, dz);
          x = b.x0 + dx * t - (dz / L) * o; z = b.z0 + dz * t + (dx / L) * o;
        }
        const ci = rnd() < 0.6 ? 0 : 1;
        this.addFlower(ci ? t1 : t0, x, z, jitterColor(theme[ci], rnd, 0.06), 0.55 + rnd() * 0.35, { grow: false });
      }
    });

    // --- wildflowers + grass ---
    const wild = ['#f6f2ea', '#f2c641', '#b48fe0', '#ef8fb5', '#5b86d6', '#f6f2ea', '#ee8a3a'].map(C);
    for (let k = 0; k < 520; k++) {
      const a = rnd() * Math.PI * 2, r = 5 + Math.sqrt(rnd()) * 38;
      const x = Math.cos(a) * r, z = Math.sin(a) * r;
      if (this.onPath(x, z) || this.inPond(x, z)) continue;
      const patch = Math.floor(noise(x * 0.12, z * 0.12, 11) * wild.length * 1.4) % wild.length;
      this.addFlower(rnd() < 0.7 ? 'daisy' : 'puff', x, z, jitterColor(wild[patch], rnd, 0.06), 0.35 + rnd() * 0.25, { grow: false });
    }
    for (let k = 0; k < 2600; k++) {
      const x = (rnd() - 0.5) * 92, z = (rnd() - 0.5) * 92;
      if (Math.hypot(x, z) > 44.5 || this.onPath(x, z) || this.inPond(x, z, -1.5)) continue;
      this.addTuft(x, z, jitterColor(C(rnd() < 0.5 ? '#79a74c' : '#8fb85a'), rnd, 0.08), 0.8 + rnd() * 0.7, { grow: false });
    }

    // --- pond life ---
    for (let k = 0; k < 18; k++) {
      const a = (k / 18) * Math.PI * 2 + rnd() * 0.3, r = POND.r + 0.4 + rnd() * 0.9;
      this.addRock(POND.x + Math.cos(a) * r, POND.z + Math.sin(a) * r, jitterColor(C('#b9b2a5'), rnd, 0.08), 0.35 + rnd() * 0.4, { grow: false });
    }
    for (let k = 0; k < 26; k++) {
      const a = rnd() * Math.PI * 2, r = POND.r - 0.3 + rnd() * 0.8;
      this.addTuft(POND.x + Math.cos(a) * r, POND.z + Math.sin(a) * r, jitterColor(C('#5c8a3f'), rnd, 0.06), 1.2 + rnd() * 0.5, { grow: false }, 2.6);
    }
    for (let k = 0; k < 12; k++) {
      const a = rnd() * Math.PI * 2, r = Math.sqrt(rnd()) * (POND.r - 2);
      const x = POND.x + Math.cos(a) * r, z = POND.z + Math.sin(a) * r;
      this.addLily(x, z, jitterColor(C('#5f9a48'), rnd, 0.06), 0.35 + rnd() * 0.25, { grow: false });
      if (rnd() < 0.4) this.addFlower('tulip', x + 0.1, z, jitterColor(C('#f7c6d6'), rnd, 0.05), 0.35, { grow: false }, WATER - 0.3);
    }

    // --- a few clouds ---
    for (let k = 0; k < 9; k++) {
      const a = rnd() * Math.PI * 2, d = 120 + rnd() * 80, y = 38 + rnd() * 30;
      const cx = Math.cos(a) * d, cz = Math.sin(a) * d;
      const n = 4 + Math.floor(rnd() * 4);
      for (let b = 0; b < n; b++) {
        this.addCloudBlob(cx + (rnd() - 0.5) * 22, y + rnd() * 3, cz + (rnd() - 0.5) * 22, 5 + rnd() * 5, C('#fbf6ee'), { grow: false });
      }
    }

    this.syncTerrain(true);
    this.groundTex.needsUpdate = true;
  }

  // ---------- raycast for painting ----------
  raycastTerrain(o, d) {
    let t = 0.2, prevT = 0.0;
    while (t < 330) {
      const x = o.x + d.x * t, z = o.z + d.z * t, y = o.y + d.y * t;
      if (Math.abs(x) > HALF || Math.abs(z) > HALF) return null;
      if (d.y > 0 && y > 60) return null;
      if (y < Math.max(this.heightAt(x, z), WATER)) {
        let a = prevT, b = t;
        for (let k = 0; k < 10; k++) {
          const m = (a + b) / 2;
          const mx = o.x + d.x * m, mz = o.z + d.z * m;
          if (o.y + d.y * m < Math.max(this.heightAt(mx, mz), WATER)) b = m; else a = m;
        }
        const px = o.x + d.x * b, pz = o.z + d.z * b;
        const gh = this.heightAt(px, pz);
        return { t: b, kind: gh < WATER - 0.02 ? 'water' : 'ground', point: new THREE.Vector3(px, Math.max(gh, WATER), pz) };
      }
      prevT = t;
      t += 0.12 + t * 0.012;
    }
    return null;
  }

  raycast(o, d) {
    let best = this.raycastTerrain(o, d);
    let maxT = best ? best.t : 1e9;
    for (const pool of Object.values(this.pools)) {
      const h = pool.raycast(o, d, maxT);
      if (h) { maxT = h.t; best = { t: h.t, kind: 'pool', pool, i: h.i, point: o.clone().addScaledVector(d, h.t) }; }
    }
    this.props.forEach((p, i) => {
      const c = p.center.clone().sub(o);
      const tca = c.dot(d);
      const d2 = c.lengthSq() - tca * tca;
      if (tca > 0 && d2 < p.r * p.r) {
        const t = tca - Math.sqrt(p.r * p.r - d2);
        if (t < maxT) { maxT = t; best = { t, kind: 'prop', i, point: o.clone().addScaledVector(d, t) }; }
      }
    });
    return best;
  }

  // ---------- time ----------
  schedule(delay, fn) { this.timeline.push({ t: delay, fn }); }

  syncTerrain(force) {
    const pos = this.terrainGeo.attributes.position;
    const n = SEG + 1;
    if (force) {
      for (let k = 0; k < n * n; k++) pos.array[k * 3 + 1] = this.heights[k];
      this.settle.clear();
      pos.needsUpdate = true;
      this.terrainGeo.computeVertexNormals();
    }
  }

  update(dt, time) {
    for (let k = this.timeline.length - 1; k >= 0; k--) {
      const e = this.timeline[k];
      e.t -= dt;
      if (e.t <= 0) { this.timeline.splice(k, 1); e.fn(); }
    }
    for (const p of Object.values(this.pools)) p.update(dt);

    // painted ground
    if (this.groundOps.length) {
      for (let k = this.groundOps.length - 1; k >= 0; k--) {
        const op = this.groundOps[k];
        if (op.delay > 0) { op.delay -= dt; continue; }
        const step = Math.min(dt, op.dur - op.t);
        op.t += step;
        const a = 1 - Math.pow(1 - op.strength, step / op.dur);
        for (const b of op.blobs) this.drawBlob(op.x + b.dx, op.z + b.dy, b.rr, op.rgb, a);
        if (op.t >= op.dur - 1e-4) this.groundOps.splice(k, 1);
      }
      this.texTimer -= dt;
      if (this.texTimer <= 0 || !this.groundOps.length) { this.groundTex.needsUpdate = true; this.texTimer = 0.08; }
    }

    // land easing into new shapes
    if (this.settle.size) {
      const pos = this.terrainGeo.attributes.position;
      const k = 1 - Math.exp(-dt * 2.2);
      for (const i of this.settle) {
        const y = pos.array[i * 3 + 1], h = this.heights[i];
        const ny = y + (h - y) * k;
        if (Math.abs(h - ny) < 0.004) { pos.array[i * 3 + 1] = h; this.settle.delete(i); } else pos.array[i * 3 + 1] = ny;
      }
      pos.needsUpdate = true;
      this.normalsTimer -= dt;
      if (this.normalsTimer <= 0 || !this.settle.size) { this.terrainGeo.computeVertexNormals(); this.normalsTimer = 0.3; }
    }

    for (let k = this.propAnims.length - 1; k >= 0; k--) {
      const a = this.propAnims[k];
      if (a.delay > 0) { a.delay -= dt; continue; }
      a.t = Math.min(1, a.t + dt / 1.6);
      for (const m of a.p.mats) m.color.lerpColors(a.from, a.to, a.t * a.t * (3 - 2 * a.t));
      if (a.t >= 1) this.propAnims.splice(k, 1);
    }
  }

  isBusy() {
    return this.timeline.length > 0 || this.groundOps.length > 0 || this.settle.size > 0
      || Object.values(this.pools).some((p) => p.active.size > 0);
  }

  // ---------- save / load ----------
  serialize() {
    const pools = {};
    for (const [k, p] of Object.entries(this.pools)) pools[k] = p.serialize();
    const h = new Int16Array(this.heights.length);
    for (let i = 0; i < h.length; i++) h[i] = Math.round(this.heights[i] * 200);
    return {
      v: 1, nextGroup: this.nextGroup, pools,
      heights: bytesToB64(new Uint8Array(h.buffer)),
      props: this.props.map((p) => p.color.getHex()),
    };
  }

  load(state, groundImage) {
    for (const [k, arr] of Object.entries(state.pools)) if (this.pools[k]) this.pools[k].load(arr);
    const h = new Int16Array(b64ToBytes(state.heights).buffer);
    for (let i = 0; i < h.length && i < this.heights.length; i++) this.heights[i] = h[i] / 200;
    this.nextGroup = state.nextGroup || 1;
    (state.props || []).forEach((hex, i) => {
      const p = this.props[i];
      if (!p) return;
      p.color.setHex(hex);
      for (const m of p.mats) m.color.setHex(hex);
    });
    if (groundImage) { this.gctx.drawImage(groundImage, 0, 0, TEX, TEX); this.groundTex.needsUpdate = true; }
    this.syncTerrain(true);
  }

  groundBlob() {
    return new Promise((res) => this.groundCanvas.toBlob(res, 'image/jpeg', 0.9));
  }
}

function distToSeg(x, z, b) {
  const dx = b.x1 - b.x0, dz = b.z1 - b.z0;
  const t = clamp(((x - b.x0) * dx + (z - b.z0) * dz) / (dx * dx + dz * dz), 0, 1);
  return Math.hypot(x - (b.x0 + dx * t), z - (b.z0 + dz * t));
}

function bytesToB64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
function b64ToBytes(b64) {
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}
