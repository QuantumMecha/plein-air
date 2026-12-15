// Little bits of life: butterflies and floating pollen in the sunlight.
import * as THREE from 'three';

export class Life {
  constructor(scene, world) {
    this.world = world;
    this.butterflies = [];
    const wingGeo = new THREE.PlaneGeometry(0.16, 0.12);
    wingGeo.translate(0.08, 0, 0);
    wingGeo.rotateX(-Math.PI / 2);
    const cols = ['#f6d36b', '#ffffff', '#f2a2c0', '#9cc3f0', '#f39a4c'];
    for (let k = 0; k < 9; k++) {
      const mat = new THREE.MeshLambertMaterial({ color: cols[k % cols.length], side: THREE.DoubleSide });
      const g = new THREE.Group();
      const l = new THREE.Mesh(wingGeo, mat), r = new THREE.Mesh(wingGeo, mat);
      r.scale.x = -1;
      g.add(l, r);
      const a = Math.random() * 6.28, d = 6 + Math.random() * 25;
      g.position.set(Math.cos(a) * d, 1, Math.sin(a) * d);
      scene.add(g);
      this.butterflies.push({ g, l, r, target: new THREE.Vector3(), phase: Math.random() * 10, speed: 1 + Math.random() * 0.6, wait: 0 });
    }
    this.butterflies.forEach((b) => this.pickTarget(b));

    // pollen motes drifting around the player
    const N = 140;
    const pos = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) { pos[i * 3] = (Math.random() - 0.5) * 24; pos[i * 3 + 1] = Math.random() * 5; pos[i * 3 + 2] = (Math.random() - 0.5) * 24; }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const dot = document.createElement('canvas');
    dot.width = dot.height = 32;
    const c = dot.getContext('2d');
    const gr = c.createRadialGradient(16, 16, 0, 16, 16, 16);
    gr.addColorStop(0, 'rgba(255,250,225,1)'); gr.addColorStop(1, 'rgba(255,250,225,0)');
    c.fillStyle = gr; c.fillRect(0, 0, 32, 32);
    const tex = new THREE.CanvasTexture(dot);
    this.motes = new THREE.Points(geo, new THREE.PointsMaterial({
      size: 0.05, map: tex, transparent: true, opacity: 0.6, depthWrite: false, blending: THREE.AdditiveBlending,
    }));
    this.motes.frustumCulled = false;
    scene.add(this.motes);
  }

  pickTarget(b) {
    const a = Math.random() * 6.28, d = 4 + Math.random() * 30;
    const x = Math.cos(a) * d, z = Math.sin(a) * d;
    b.target.set(x, this.world.heightAt(x, z) + 0.5 + Math.random() * 1.8, z);
  }

  update(dt, time, camPos) {
    for (const b of this.butterflies) {
      const flap = Math.sin(time * 18 * b.speed + b.phase);
      b.l.rotation.z = flap * 0.9;
      b.r.rotation.z = -flap * 0.9;
      if (b.wait > 0) { b.wait -= dt; b.l.rotation.z *= 0.3; b.r.rotation.z *= 0.3; continue; }
      const to = b.target.clone().sub(b.g.position);
      const dist = to.length();
      if (dist < 0.3) { this.pickTarget(b); if (Math.random() < 0.4) b.wait = 1 + Math.random() * 3; continue; }
      to.normalize();
      to.x += Math.sin(time * 2.3 + b.phase) * 0.6;
      to.y += Math.sin(time * 3.1 + b.phase * 2) * 0.8;
      b.g.position.addScaledVector(to, dt * 1.1 * b.speed);
      b.g.rotation.y = Math.atan2(-to.z, to.x) + Math.PI / 2;
    }
    const p = this.motes.geometry.attributes.position;
    for (let i = 0; i < p.count; i++) {
      let x = p.array[i * 3], y = p.array[i * 3 + 1], z = p.array[i * 3 + 2];
      x += Math.sin(time * 0.3 + i) * dt * 0.15;
      y += Math.sin(time * 0.5 + i * 1.7) * dt * 0.08 + dt * 0.02;
      z += Math.cos(time * 0.27 + i * 0.6) * dt * 0.15;
      const dx = x - camPos.x, dz = z - camPos.z;
      if (dx > 12) x -= 24; else if (dx < -12) x += 24;
      if (dz > 12) z -= 24; else if (dz < -12) z += 24;
      if (y > camPos.y + 3.5) y = camPos.y - 1.5;
      p.array[i * 3] = x; p.array[i * 3 + 1] = y; p.array[i * 3 + 2] = z;
    }
    p.needsUpdate = true;
  }
}
