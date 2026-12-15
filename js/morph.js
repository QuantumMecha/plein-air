// Turning a painting into gentle changes in the garden — only inside the frame.
//
// The frame is cut into a grid of cells. For each cell we know what you saw and what you painted.
// If you painted something different, we look "through" that cell into the garden and change
// whatever is there to match:
//   on grass/earth: greens grow grass & shrubs, bright colours grow flowers, whites grow daisies,
//                   blues dig a pond, browns make bare earth, greys bring stones
//   on water:       greens float lily pads, bright colours float lilies, earthy colours fill it in
//   on a plant/rock/bench: it takes on your colour (and grows a little)
//   sky-blue over a thing: it fades away
//   in the sky:     paint rising up from the land grows a tree; floating paint becomes a cloud
import * as THREE from 'three';
import { classify, colorDist, seenToColor, jitterColor, clamp, rgbToHsl } from './util.js';
import { WATER } from './world.js';

const DIFF = 62; // how different a painted cell must be from what you saw before anything changes
const SOLID = new Set(['green', 'brown', 'dark', 'bright']);

export function applyPainting(world, snap, audio) {
  const { camera, rect, vw, vh, cols, rows, paint, seen } = snap;
  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  const fovRad = THREE.MathUtils.degToRad(camera.fov);
  const cellAng = ((rect.h / rows) / vh) * fovRad;
  const o = camera.position.clone();

  // 1. look through every cell
  const cells = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const k = r * cols + c;
      const sx = rect.x + ((c + 0.5) / cols) * rect.w, sy = rect.y + ((r + 0.5) / rows) * rect.h;
      ndc.set((sx / vw) * 2 - 1, -((sy / vh) * 2 - 1));
      raycaster.setFromCamera(ndc, camera);
      const d = raycaster.ray.direction.clone();
      const hit = world.raycast(o, d);
      const p = paint[k];
      const painted = p.cover > 0.28;
      const changed = painted && colorDist(p.rgb, seen[k]) > DIFF;
      cells.push({ r, c, d, hit, p, painted, changed, cat: painted ? classify(p.rgb) : null, used: false });
    }
  }
  const at = (r, c) => cells[r * cols + c];

  let changes = 0;
  const notes = [];
  const delayFor = (r) => 0.15 + ((rows - 1 - r) / rows) * 1.4 + Math.random() * 0.35;
  const note = (delay, kind) => notes.push({ delay, kind });

  // 2. upright blobs become trees: a patch of solid paint that reaches up to (or past) the
  //    horizon grows into a tree standing on the land at its foot, as big as you painted it.
  //    A patch painted mostly over an existing plant just recolours that plant instead.
  const isCloud = (h) => h && h.kind === 'pool' && h.pool.name === 'cloud';
  const isThing = (h) => h && ((h.kind === 'pool' && !isCloud(h)) || h.kind === 'prop');
  const solid = (cl) => cl.painted && SOLID.has(cl.cat);
  const seenBlob = new Set();
  for (const start of cells) {
    if (!solid(start) || seenBlob.has(start)) continue;
    const blob = [];
    const stack = [start];
    seenBlob.add(start);
    while (stack.length) {
      const cl = stack.pop();
      blob.push(cl);
      for (const [dr, dc] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const r2 = cl.r + dr, c2 = cl.c + dc;
        if (r2 < 0 || r2 >= rows || c2 < 0 || c2 >= cols) continue;
        const nb = at(r2, c2);
        if (solid(nb) && !seenBlob.has(nb)) { seenBlob.add(nb); stack.push(nb); }
      }
    }
    const top = Math.min(...blob.map((cl) => cl.r)), foot = Math.max(...blob.map((cl) => cl.r));
    const left = Math.min(...blob.map((cl) => cl.c)), right = Math.max(...blob.map((cl) => cl.c));
    const hRows = foot - top + 1, wCols = right - left + 1;
    const topCells = blob.filter((cl) => cl.r === top);
    const upright = hRows >= 3 && topCells.some((cl) => !cl.hit || isCloud(cl.hit) || cl.d.y > -0.02);
    const onThings = blob.filter((cl) => isThing(cl.hit)).length / blob.length;
    const newness = blob.filter((cl) => cl.changed).length / blob.length;
    if (!upright || newness < 0.35 || onThings > 0.6 || wCols > hRows * 3.5) continue;

    // where does it stand? the land under the bottom of the patch (or just below it)
    let feet = blob.filter((cl) => cl.r === foot && cl.hit && !isCloud(cl.hit));
    if (!feet.length && foot + 1 < rows) {
      feet = blob.filter((cl) => cl.r === foot).map((cl) => at(foot + 1, cl.c)).filter((cl) => cl.hit && !isCloud(cl.hit));
    }
    if (!feet.length) continue;
    const anchorDist = feet.reduce((a, cl) => a + Math.hypot(cl.hit.point.x - o.x, cl.hit.point.z - o.z), 0) / feet.length;
    if (anchorDist < 1.5) continue;
    blob.forEach((cl) => { cl.used = true; });

    // colours from bottom to top
    const rowCols = [];
    for (let r = foot; r >= top; r--) {
      const here = blob.filter((cl) => cl.r === r);
      if (here.length) rowCols.push([0, 1, 2].map((i) => here.reduce((a, cl) => a + cl.p.rgb[i], 0) / here.length));
    }
    // a ray through the frame at (column, row) meets the anchor's distance here:
    const pointAt = (c, r) => {
      const sx = rect.x + ((c + 0.5) / cols) * rect.w, sy = rect.y + ((r + 0.5) / rows) * rect.h;
      ndc.set((sx / vw) * 2 - 1, -((sy / vh) * 2 - 1));
      raycaster.setFromCamera(ndc, camera);
      const d = raycaster.ray.direction;
      const t = anchorDist / Math.max(Math.hypot(d.x, d.z), 0.01);
      return o.clone().addScaledVector(d, t);
    };
    const footMid = pointAt((left + right) / 2, foot);
    const baseY = world.heightAt(footMid.x, footMid.z);
    const topY = pointAt((left + right) / 2, top - 0.5).y;
    const H = clamp(topY - baseY, 0.6, 26);
    const widthW = pointAt(left - 0.5, foot).distanceTo(pointAt(right + 0.5, foot));
    const n = clamp(Math.round(widthW / Math.max(H * 0.85, 1.2)), 1, 5);
    const delay0 = 0.9 + Math.random() * 0.4;
    const trunkRgb = rowCols.slice(0, Math.ceil(rowCols.length * 0.4)).find((rgb) => ['brown', 'dark'].includes(classify(rgb)));
    const canopyRgb = rowCols.slice(Math.floor(rowCols.length * 0.35));
    const canopy = (canopyRgb.length ? canopyRgb : rowCols).map((rgb) => seenToColor(rgb, 1.18));
    for (let k = 0; k < n; k++) {
      const ck = left - 0.5 + ((k + 0.5) / n) * wCols;
      const base = pointAt(ck, foot);
      const w = widthW / n;
      if (H < 1.3) {
        world.addBush(base.x, base.z, jitterColor(canopy[0], Math.random, 0.05), clamp(Math.max(w, H) * 0.5, 0.3, 2), { delay: delay0 + k * 0.2, spawned: true });
      } else {
        world.addTree({
          x: base.x, z: base.z, h: H * (0.94 + Math.random() * 0.08), w: Math.max(w, H * 0.22),
          trunkColor: trunkRgb ? seenToColor(trunkRgb, 1.1) : new THREE.Color('#7a5638'),
          canopyColors: canopy, shape: w / H < 0.4 ? 'tall' : 'round', delay: delay0 + k * 0.25, spawned: true,
        });
      }
      changes++;
      note(delay0 + k * 0.25, 'grow');
    }
  }

  // 3. every other changed cell
  for (const cell of cells) {
    if (!cell.changed || cell.used) continue;
    const { hit, cat, p } = cell;
    const rgb = p.rgb;
    const color = seenToColor(rgb, 1.04);
    const delay = delayFor(cell.r);

    if (!hit) {
      // painting in open sky: a puff of cloud in that direction
      if (cat === 'sky' && rgbToHsl(rgb).s > 0.25) continue; // painting sky as sky
      const D = clamp((16 - o.y) / Math.max(cell.d.y, 0.001), 90, 320) * (1 + Math.random() * 0.1);
      const pos = o.clone().addScaledVector(cell.d, D);
      const size = D * cellAng * (0.8 + Math.random() * 0.4);
      world.schedule(delay + 0.8, () => world.addCloudBlob(pos.x, pos.y, pos.z, size, color, { spawned: true, dur: 1.6 }));
      changes++;
      note(delay + 0.8, 'cloud');
      continue;
    }

    const dist = hit.t;
    const radW = dist * cellAng * 0.6;
    const radD = radW / Math.max(Math.abs(cell.d.y), 0.2);
    const rad = clamp(Math.sqrt(radW * Math.min(radD, radW * 4)), 0.35, 7);

    if (hit.kind === 'pool' || hit.kind === 'prop') {
      changes++;
      note(delay, 'tint');
      if (hit.kind === 'prop') { world.recolorProp(hit.i, color, delay); continue; }
      const pool = hit.pool, it = pool.items[hit.i];
      if (cat === 'sky') {
        // sky colour over something: it gently fades away
        if (it.group > 0 && (pool.name === 'trunk' || pool.name === 'canopy')) world.removeGroup(it.group, delay);
        else pool.remove(hit.i, delay);
        continue;
      }
      pool.recolor(hit.i, color, delay);
      if (pool.name !== 'cloud') {
        const g = it.ga ? it.ga.to : it.g;
        if (g < 1.4) pool.scaleTo(hit.i, g * 1.06, delay + 0.2, 0.9);
      }
      continue;
    }

    const { x, z } = hit.point;
    changes++;
    if (hit.kind === 'water') {
      if (cat === 'green') {
        const n = clamp(Math.round(rad * rad * 0.8), 1, 3);
        for (let k = 0; k < n; k++) {
          const [px, pz] = scatter(x, z, rad);
          if (world.heightAt(px, pz) < WATER - 0.05) world.addLily(px, pz, jitterColor(color, Math.random, 0.05), 0.3 + Math.random() * 0.3, { delay: delay + k * 0.1, spawned: true });
        }
        note(delay, 'grow');
      } else if (cat === 'bright' || cat === 'white') {
        const [px, pz] = scatter(x, z, rad * 0.5);
        world.addLily(px, pz, new THREE.Color('#5f9a48'), 0.4, { delay, spawned: true });
        world.addFlower('tulip', px + 0.08, pz, color, 0.36, { delay: delay + 0.4, spawned: true }, WATER - 0.3);
        note(delay, 'grow');
      } else if (cat === 'brown' || cat === 'grey' || cat === 'dark') {
        world.schedule(delay, () => world.fillLand(x, z, Math.max(rad * 1.3, 1.2)));
        world.paintGround(x, z, rad * 1.4, rgb, 0.85, delay);
        note(delay, 'earth');
      } else changes--;
      continue;
    }

    // ground
    switch (cat) {
      case 'green': {
        world.paintGround(x, z, rad * 1.3, rgb, 0.75, delay);
        const l = rgbToHsl(rgb).l;
        const n = clamp(Math.round(rad * rad * 2.5), 1, 5);
        for (let k = 0; k < n; k++) {
          const [px, pz] = scatter(x, z, rad);
          world.addTuft(px, pz, jitterColor(color, Math.random, 0.06), 0.9 + Math.random() * 0.8, { delay: delay + 0.2 + k * 0.08, spawned: true }, l < 0.3 ? 1.8 : 1);
        }
        if (l < 0.34 && Math.random() < 0.5) {
          const [px, pz] = scatter(x, z, rad * 0.5);
          world.addBush(px, pz, jitterColor(color, Math.random, 0.05), clamp(rad * 0.7, 0.35, 2.2), { delay: delay + 0.3, spawned: true });
        }
        note(delay, 'grow');
        break;
      }
      case 'bright':
      case 'white': {
        world.paintGround(x, z, rad * 1.2, rgb, cat === 'white' ? 0.25 : 0.18, delay);
        const n = clamp(Math.round(rad * rad * 4), 1, 6);
        const type = cat === 'white' ? 'daisy' : ['daisy', 'tulip', 'puff'][Math.floor(Math.random() * 3)];
        for (let k = 0; k < n; k++) {
          const [px, pz] = scatter(x, z, rad);
          if (world.heightAt(px, pz) < WATER) continue;
          world.addFlower(type, px, pz, jitterColor(color, Math.random, 0.05), 0.4 + Math.random() * 0.3 + Math.min(rad * 0.08, 0.15), { delay: delay + 0.2 + k * 0.1, spawned: true });
        }
        note(delay + 0.2, 'bloom');
        break;
      }
      case 'blue':
      case 'sky': {
        const pr = Math.max(rad * 1.2, 1.0);
        clearAround(world, x, z, pr, delay);
        world.schedule(delay, () => world.digPond(x, z, pr));
        world.paintGround(x, z, pr * 1.2, mix(rgb, [120, 128, 100], 0.6), 0.7, delay);
        note(delay, 'water');
        break;
      }
      case 'brown':
        clearAround(world, x, z, rad, delay);
        world.paintGround(x, z, rad * 1.3, rgb, 0.85, delay);
        note(delay, 'earth');
        break;
      case 'grey': {
        world.paintGround(x, z, rad * 1.2, rgb, 0.6, delay);
        if (Math.random() < 0.55) {
          const [px, pz] = scatter(x, z, rad * 0.6);
          world.addRock(px, pz, jitterColor(color, Math.random, 0.05), clamp(rad * 0.45, 0.2, 2), { delay: delay + 0.2, spawned: true });
        }
        note(delay, 'earth');
        break;
      }
      default: // dark
        world.paintGround(x, z, rad * 1.3, rgb, 0.65, delay);
        note(delay, 'earth');
    }
  }

  // soft sounds as things happen (thinned out so it stays calm)
  if (audio) {
    notes.sort((a, b) => a.delay - b.delay);
    let lastT = -1;
    for (const n of notes) {
      if (n.delay - lastT < 0.22) continue;
      lastT = n.delay;
      world.schedule(n.delay + 0.3, () => audio.pluck(n.kind));
    }
  }
  world.changed = world.changed || changes > 0;
  return changes;
}

function scatter(x, z, r) {
  const a = Math.random() * Math.PI * 2, d = Math.sqrt(Math.random()) * r;
  return [x + Math.cos(a) * d, z + Math.sin(a) * d];
}

function mix(a, b, t) { return a.map((v, i) => v + (b[i] - v) * t); }

// Grass & flowers step aside for paths and ponds.
function clearAround(world, x, z, r, delay) {
  for (const name of ['tuft', 'daisy', 'tulip', 'puff']) {
    const pool = world.pools[name];
    pool.items.forEach((it, i) => {
      if (it && it.alive && !it.dying && Math.hypot(it.x - x, it.z - z) < r * 0.9) pool.remove(i, delay + Math.random() * 0.3);
    });
  }
}
