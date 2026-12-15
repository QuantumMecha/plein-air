// Instanced "pools": every flower, tuft, bush, tree blob and cloud lives in one of these.
// One pool = one draw call per part, so the garden stays smooth on a phone.
import * as THREE from 'three';

export const timeUniform = { value: 0 };

// Gentle wind: bend the top of each instance a little, more the higher up it is.
export function addSway(material, amount) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = timeUniform;
    shader.vertexShader = 'uniform float uTime;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
      #ifdef USE_INSTANCING
        vec3 ip = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
        float hh = max(position.y, 0.0);
        float w = sin(uTime * 1.3 + ip.x * 0.35 + ip.z * 0.27) + 0.45 * sin(uTime * 2.9 + ip.x * 1.1 - ip.z * 0.6);
        transformed.x += w * ${amount.toFixed(4)} * hh * hh;
        transformed.z += w * ${(amount * 0.5).toFixed(4)} * hh * hh;
      #endif`
    );
  };
  material.customProgramCacheKey = () => 'sway' + amount;
}

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);

const easeOutBack = (t) => { const c = 1.5; return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2); };
const easeInOut = (t) => t * t * (3 - 2 * t);

export class Pool {
  // parts: [{ geometry, material, fixed: bool, castShadow, receiveShadow }]
  // hit: { cy, r } in local units (sphere used for painting raycasts) or null
  constructor(name, parts, capacity, hit = null) {
    this.name = name;
    this.capacity = capacity;
    this.hit = hit;
    this.items = [];
    this.free = [];
    this.active = new Set();
    this.spawnOrder = [];
    this.dirty = false;
    this.meshes = parts.map((p) => {
      const m = new THREE.InstancedMesh(p.geometry, p.material, capacity);
      m.count = 0;
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.frustumCulled = false;
      m.castShadow = !!p.castShadow;
      m.receiveShadow = !!p.receiveShadow;
      if (!p.fixed) {
        m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
        m.instanceColor.setUsage(THREE.DynamicDrawUsage);
      }
      return m;
    });
  }

  addTo(scene) { this.meshes.forEach((m) => scene.add(m)); }

  // o: { x, y, z, ry, tx, sx, sy, sz, color (THREE.Color, linear), group, spawned }
  add(o, { grow = true, delay = 0, dur = 0.9 } = {}) {
    let i;
    if (this.free.length) i = this.free.pop();
    else if (this.items.length < this.capacity) i = this.items.length;
    else {
      // Full: quietly recycle the oldest thing the player grew.
      while (this.spawnOrder.length) {
        const j = this.spawnOrder.shift();
        if (this.items[j] && this.items[j].alive) { i = j; break; }
      }
      if (i === undefined) return -1;
      this.active.delete(i);
    }
    const it = {
      x: o.x, y: o.y, z: o.z, ry: o.ry || 0, tx: o.tx || 0,
      sx: o.sx ?? 1, sy: o.sy ?? o.sx ?? 1, sz: o.sz ?? o.sx ?? 1,
      color: o.color.clone(), from: null, to: null, ct: 0,
      g: grow ? 0 : 1, ga: grow ? { from: 0, to: 1, t: 0, dur } : null,
      delay: grow ? delay : 0,
      group: o.group ?? -1, alive: true, spawned: !!o.spawned,
    };
    this.items[i] = it;
    if (it.spawned) this.spawnOrder.push(i);
    this.write(i);
    if (grow) this.active.add(i);
    return i;
  }

  recolor(i, color, delay = 0) {
    const it = this.items[i];
    if (!it || !it.alive) return;
    it.from = it.color.clone();
    it.to = color.clone();
    it.ct = 0;
    it.delay = Math.max(it.delay, delay);
    this.active.add(i);
  }

  scaleTo(i, g, delay = 0, dur = 0.8) {
    const it = this.items[i];
    if (!it || !it.alive) return;
    it.ga = { from: it.g, to: g, t: 0, dur };
    it.delay = Math.max(it.delay, delay);
    this.active.add(i);
  }

  remove(i, delay = 0) {
    const it = this.items[i];
    if (!it || !it.alive || it.dying) return;
    it.dying = true;
    this.scaleTo(i, 0, delay, 0.9);
  }

  kill(i) {
    const it = this.items[i];
    if (!it) return;
    it.alive = false;
    this.active.delete(i);
    this.free.push(i);
    this.write(i);
  }

  clear() {
    this.items = []; this.free = []; this.spawnOrder = []; this.active.clear();
    this.meshes.forEach((m) => { m.count = 0; });
  }

  write(i) {
    const it = this.items[i];
    if (!it.alive || it.g <= 0.0001) {
      for (const m of this.meshes) m.setMatrixAt(i, ZERO);
    } else {
      _p.set(it.x, it.y, it.z);
      _q.setFromEuler(_e.set(it.tx, it.ry, 0));
      _s.set(it.sx * it.g, it.sy * it.g, it.sz * it.g);
      _m.compose(_p, _q, _s);
      for (const m of this.meshes) {
        m.setMatrixAt(i, _m);
        if (m.instanceColor) m.setColorAt(i, it.color);
      }
    }
    const n = this.items.length;
    for (const m of this.meshes) if (m.count < n) m.count = n;
    this.dirty = true;
  }

  update(dt) {
    for (const i of this.active) {
      const it = this.items[i];
      if (it.delay > 0) { it.delay -= dt; continue; }
      let done = true;
      if (it.ga) {
        const a = it.ga;
        a.t = Math.min(1, a.t + dt / a.dur);
        const e = a.to > a.from ? easeOutBack(a.t) : easeInOut(a.t);
        it.g = a.from + (a.to - a.from) * e;
        if (a.t >= 1) { it.g = a.to; it.ga = null; } else done = false;
      }
      if (it.to) {
        it.ct = Math.min(1, it.ct + dt / 1.6);
        it.color.lerpColors(it.from, it.to, easeInOut(it.ct));
        if (it.ct >= 1) { it.color.copy(it.to); it.to = null; } else done = false;
      }
      this.write(i);
      if (done) {
        this.active.delete(i);
        if (it.dying) this.kill(i);
      }
    }
    if (this.dirty) {
      for (const m of this.meshes) {
        m.instanceMatrix.needsUpdate = true;
        if (m.instanceColor) m.instanceColor.needsUpdate = true;
      }
      this.dirty = false;
    }
  }

  // Nearest sphere hit along a ray. Returns { t, i } or null.
  raycast(o, d, maxT = 1e9) {
    if (!this.hit) return null;
    let best = null;
    const { cy, r: hr } = this.hit;
    for (let i = 0; i < this.items.length; i++) {
      const it = this.items[i];
      if (!it.alive || it.dying || it.g < 0.3) continue;
      const g = it.ga ? it.ga.to : it.g;
      const cx = it.x - o.x, cyy = it.y + cy * it.sy * g - o.y, cz = it.z - o.z;
      const r = hr * Math.max(it.sx, it.sz, it.sy * 0.8) * g;
      const tca = cx * d.x + cyy * d.y + cz * d.z;
      if (tca < -r) continue;
      const d2 = cx * cx + cyy * cyy + cz * cz - tca * tca;
      if (d2 > r * r) continue;
      let t = tca - Math.sqrt(r * r - d2);
      if (t < 0.05) t = 0.05;
      if (t < maxT && (!best || t < best.t)) best = { t, i };
    }
    return best;
  }

  serialize() {
    const out = [];
    for (const it of this.items) {
      if (!it || !it.alive || it.dying) continue;
      const g = it.ga ? it.ga.to : it.g;
      const c = it.to || it.color;
      out.push([
        +it.x.toFixed(2), +it.y.toFixed(2), +it.z.toFixed(2), +it.ry.toFixed(2), +it.tx.toFixed(2),
        +(it.sx * g).toFixed(3), +(it.sy * g).toFixed(3), +(it.sz * g).toFixed(3),
        c.getHex(), it.group, it.spawned ? 1 : 0,
      ]);
    }
    return out;
  }

  load(arr) {
    this.clear();
    const c = new THREE.Color();
    for (const a of arr) {
      this.add({
        x: a[0], y: a[1], z: a[2], ry: a[3], tx: a[4], sx: a[5], sy: a[6], sz: a[7],
        color: c.setHex(a[8]), group: a[9], spawned: !!a[10],
      }, { grow: false });
    }
  }
}
