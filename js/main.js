import * as THREE from 'three';
import { World, GARDEN_R, WATER } from './world.js';
import { Life } from './fx.js';
import { timeUniform } from './pools.js';
import { Easel, extractPalette, gridAverage } from './paint.js';
import { applyPainting } from './morph.js';
import { Sound } from './audio.js';
import { store } from './store.js';
import { clamp } from './util.js';

const $ = (id) => document.getElementById(id);
const body = document.body;
const isTouch = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
if (!isTouch) body.classList.add('no-touch');

// ---------- renderer ----------
const canvas = $('gl');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
const DPR = Math.min(window.devicePixelRatio || 1, isTouch ? 1.75 : 2);
renderer.setPixelRatio(DPR);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 900);
camera.rotation.order = 'YXZ';

const world = new World(scene);
world.generate();
const life = new Life(scene, world);
const sound = new Sound();
const sunOffset = world.sun.position.clone();

// ---------- player ----------
const player = { x: -11, z: 8.8, yaw: 0.5, pitch: -0.04, fov: 60, eye: 1.55, bob: 0, y: 0 };
try { Object.assign(player, JSON.parse(localStorage.getItem('plein-air-player') || '{}')); } catch { /* fresh */ }
player.y = Math.max(world.heightAt(player.x, player.z), WATER - 0.35);
const keys = new Set();
const joy = { id: null, ox: 0, oy: 0, x: 0, y: 0 };
const looks = new Map(); // pointerId -> {x, y}
let pinchDist = 0;

let mode = 'intro';
function setMode(m) {
  mode = m;
  body.className = body.className.replace(/\bmode-\S+/g, '').trim() + ' mode-' + m;
  if (m !== 'walk' && m !== 'frame') { joy.id = null; $('joy').classList.remove('on'); looks.clear(); }
}

// ---------- layout ----------
let rect = { x: 0, y: 0, w: 1, h: 1 };
function frameRect() {
  const W = innerWidth, H = innerHeight;
  const land = W > H * 1.15 && H < 640;
  body.classList.toggle('land', land);
  if (land) {
    const left = 140, right = 175, top = 64, bottom = 22;
    const aw = W - left - right, ah = H - top - bottom;
    let h = ah, w = h * (4 / 3);
    if (w > aw) { w = aw; h = w * 0.75; }
    return { x: Math.round(left + (aw - w) / 2), y: Math.round(top + (ah - h) / 2), w: Math.round(w), h: Math.round(h) };
  }
  const portrait = H >= W;
  const top = 74, bottom = portrait ? 200 : 150;
  const aspect = portrait ? 4 / 5 : 4 / 3;
  const ah = H - top - bottom;
  let w = Math.min(W * (portrait ? 0.86 : 0.7), 760), h = w / aspect;
  if (h > ah) { h = ah; w = h * aspect; }
  return { x: Math.round((W - w) / 2), y: Math.round(top + (ah - h) / 2), w: Math.round(w), h: Math.round(h) };
}

function layout() {
  const W = innerWidth, H = innerHeight;
  renderer.setSize(W, H, false);
  camera.aspect = W / H;
  camera.updateProjectionMatrix();
  rect = frameRect();
  const f = $('frame').style;
  f.left = rect.x + 'px'; f.top = rect.y + 'px'; f.width = rect.w + 'px'; f.height = rect.h + 'px';
  if (mode === 'paint') easel.resize(rect.w, rect.h);
}
addEventListener('resize', layout);

// ---------- input: walking & looking ----------
canvas.addEventListener('pointerdown', (e) => {
  if (mode !== 'walk' && mode !== 'frame') return;
  sound.start();
  canvas.setPointerCapture(e.pointerId);
  if (e.pointerType !== 'mouse' && joy.id === null && e.clientX < innerWidth * 0.42 && e.clientY > innerHeight * 0.3) {
    joy.id = e.pointerId; joy.ox = e.clientX; joy.oy = e.clientY; joy.x = joy.y = 0;
    const j = $('joy');
    j.style.left = e.clientX + 'px'; j.style.top = e.clientY + 'px';
    j.classList.add('on');
    $('knob').style.transform = '';
    body.classList.add('hinted');
    return;
  }
  looks.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (looks.size === 2) pinchDist = pinchSpan();
});

function pinchSpan() {
  const [a, b] = [...looks.values()];
  return Math.hypot(a.x - b.x, a.y - b.y);
}

canvas.addEventListener('pointermove', (e) => {
  if (e.pointerId === joy.id) {
    let dx = e.clientX - joy.ox, dy = e.clientY - joy.oy;
    const d = Math.hypot(dx, dy), max = 50;
    if (d > max) { dx *= max / d; dy *= max / d; }
    joy.x = dx / max; joy.y = dy / max;
    $('knob').style.transform = `translate(${dx}px, ${dy}px)`;
    return;
  }
  const l = looks.get(e.pointerId);
  if (!l) return;
  if (looks.size >= 2) {
    l.x = e.clientX; l.y = e.clientY;
    const d = pinchSpan();
    if (pinchDist > 0) player.fov = clamp(player.fov * (pinchDist / d), 22, 72);
    pinchDist = d;
    return;
  }
  const k = 0.0042 * (player.fov / 60);
  player.yaw -= (e.clientX - l.x) * k;
  player.pitch = clamp(player.pitch - (e.clientY - l.y) * k, -1.25, 1.1);
  l.x = e.clientX; l.y = e.clientY;
  body.classList.add('hinted');
});

const endPointer = (e) => {
  if (e.pointerId === joy.id) { joy.id = null; joy.x = joy.y = 0; $('joy').classList.remove('on'); }
  looks.delete(e.pointerId);
  pinchDist = looks.size === 2 ? pinchSpan() : 0;
};
canvas.addEventListener('pointerup', endPointer);
canvas.addEventListener('pointercancel', endPointer);
canvas.addEventListener('wheel', (e) => {
  if (mode !== 'walk' && mode !== 'frame') return;
  player.fov = clamp(player.fov * (1 + Math.sign(e.deltaY) * 0.08), 22, 72);
}, { passive: true });
addEventListener('keydown', (e) => {
  keys.add(e.code);
  if (e.code === 'KeyF' && mode === 'walk') raiseFrame();
  else if (e.code === 'Escape' && mode === 'frame') setMode('walk');
});
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('blur', () => keys.clear());
document.addEventListener('gesturestart', (e) => e.preventDefault());

function updatePlayer(dt) {
  let mx = joy.x, my = joy.y;
  if (keys.has('KeyW') || keys.has('ArrowUp')) my -= 1;
  if (keys.has('KeyS') || keys.has('ArrowDown')) my += 1;
  if (keys.has('KeyA')) mx -= 1;
  if (keys.has('KeyD')) mx += 1;
  if (keys.has('ArrowLeft')) player.yaw += dt * 1.6;
  if (keys.has('ArrowRight')) player.yaw -= dt * 1.6;
  const len = Math.hypot(mx, my);
  if (len > 1) { mx /= len; my /= len; }
  const mag = Math.min(1, len);
  if (mag > 0.05) {
    const s = 2.7 * dt;
    const fx = -Math.sin(player.yaw), fz = -Math.cos(player.yaw);
    const rx = Math.cos(player.yaw), rz = -Math.sin(player.yaw);
    let nx = player.x + (fx * -my + rx * mx) * s;
    let nz = player.z + (fz * -my + rz * mx) * s;
    // keep inside the hedge
    const r = Math.hypot(nx, nz);
    if (r > GARDEN_R) { nx *= GARDEN_R / r; nz *= GARDEN_R / r; }
    // tree trunks are solid
    const trunks = world.pools.trunk.items;
    for (const t of trunks) {
      if (!t || !t.alive || t.g < 0.5) continue;
      const dx = nx - t.x, dz = nz - t.z, rr = t.sx * 1.1 + 0.3;
      if (Math.abs(dx) > rr || Math.abs(dz) > rr) continue;
      const d = Math.hypot(dx, dz);
      if (d < rr && d > 0.0001) { nx = t.x + (dx / d) * rr; nz = t.z + (dz / d) * rr; }
    }
    // don't wade into deep ponds (unless already in one)
    const inWater = world.heightAt(player.x, player.z) < WATER - 0.2;
    if (inWater || world.heightAt(nx, nz) > WATER - 0.2) { player.x = nx; player.z = nz; }
    player.bob += dt * 7 * mag;
  }
  const ground = Math.max(world.heightAt(player.x, player.z), WATER - 0.35);
  player.y += (ground - player.y) * (1 - Math.exp(-dt * 8));
  camera.position.set(player.x, player.y + player.eye + Math.sin(player.bob) * 0.025, player.z);
  camera.rotation.set(player.pitch, player.yaw, 0);
  if (Math.abs(camera.fov - player.fov) > 0.01) {
    camera.fov += (player.fov - camera.fov) * (1 - Math.exp(-dt * 12));
    camera.updateProjectionMatrix();
  }
}

// ---------- the frame + painting ----------
const easel = new Easel($('paint'), (amt) => sound.brush(amt));
let snap = null;

function raiseFrame() {
  sound.start();
  setMode('frame');
  layout();
}

function paintView() {
  layout();
  // freeze what's inside the frame
  const r = rect;
  renderer.render(scene, camera);
  const sw = Math.round(r.w * DPR), sh = Math.round(r.h * DPR);
  const ghost = $('ghost');
  ghost.width = sw; ghost.height = sh;
  const gctx = ghost.getContext('2d', { willReadFrequently: true });
  gctx.drawImage(renderer.domElement, r.x * DPR, r.y * DPR, r.w * DPR, r.h * DPR, 0, 0, sw, sh);
  sound.shutter();

  const cols = 20, rows = Math.max(8, Math.round((20 * r.h) / r.w));
  const seen = gridAverage(gctx.getImageData(0, 0, sw, sh).data, sw, sh, cols, rows, false).map((c) => c.rgb);
  snap = { camera: camera.clone(), rect: { ...r }, vw: innerWidth, vh: innerHeight, cols, rows, seen };

  // palette: only colours from this view
  const pal = extractPalette(ghost);
  const box = $('palette');
  box.innerHTML = '';
  pal.forEach((rgb, i) => {
    const b = document.createElement('button');
    b.style.background = `rgb(${rgb.join(',')})`;
    b.setAttribute('aria-label', 'Colour ' + (i + 1));
    b.addEventListener('click', () => {
      easel.color = rgb;
      box.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
    });
    if (i === 0) { b.classList.add('on'); easel.color = rgb; }
    box.appendChild(b);
  });

  $('paper').classList.remove('fade');
  setMode('paint');
  easel.resize(r.w, r.h);
  easel.clear();
}

function finishPainting() {
  const cells = easel.readCells(snap.cols, snap.rows);
  if (!cells.some((c) => c.cover > 0.28)) { toast('Paint a little something first — or put the frame away'); return; }
  const picture = easel.composite();
  setMode('morph');
  body.classList.remove('peek');
  const changes = applyPainting(world, { ...snap, paint: cells }, sound);
  $('paper').classList.add('fade');
  picture.toBlob((blob) => blob && addToGallery(blob), 'image/jpeg', 0.88);
  setTimeout(() => {
    setMode('frame');
    $('paper').classList.remove('fade');
    toast(changes ? 'Your painting is in the gallery' : 'You painted it just as it is — nothing needed to change');
  }, 4200);
}

$('btn-frame').addEventListener('click', raiseFrame);
$('btn-lower').addEventListener('click', () => setMode('walk'));
$('btn-paint').addEventListener('click', paintView);
$('btn-cancel').addEventListener('click', () => { setMode('frame'); body.classList.remove('peek'); });
$('btn-done').addEventListener('click', finishPainting);
$('btn-undo').addEventListener('click', () => easel.undo());
$('sizes').querySelectorAll('button').forEach((b) => b.addEventListener('click', () => {
  easel.size = parseFloat(b.dataset.size);
  $('sizes').querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
}));
const peek = $('btn-peek');
peek.addEventListener('pointerdown', (e) => { e.preventDefault(); body.classList.add('peek'); });
for (const t of ['pointerup', 'pointerleave', 'pointercancel']) peek.addEventListener(t, () => body.classList.remove('peek'));

// ---------- little UI bits ----------
let toastTimer = 0;
function toast(msg) {
  const t = $('toast');
  t.textContent = msg;
  t.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('on'), 3200);
}

const soundBtn = $('btn-sound');
soundBtn.classList.toggle('off', !sound.on);
soundBtn.addEventListener('click', () => { sound.start(); soundBtn.classList.toggle('off', !sound.toggle()); });

$('btn-help').addEventListener('click', () => { setMode('intro'); $('intro').classList.add('on'); $('btn-start').textContent = 'Back to the garden'; });
$('btn-start').addEventListener('click', () => {
  $('intro').classList.remove('on');
  setTimeout(() => body.classList.add('hinted'), 15000);
  sound.start();
  setMode('walk');
});
$('btn-reset').addEventListener('click', async () => {
  if (!confirm('Start a fresh garden? Your changes to the garden will be lost (your paintings stay).')) return;
  await store.del('world');
  await store.del('ground');
  localStorage.removeItem('plein-air-player');
  location.reload();
});

// ---------- gallery ----------
let gallery = [];
const urls = new Map();
const urlFor = (item) => { if (!urls.has(item.id)) urls.set(item.id, URL.createObjectURL(item.blob)); return urls.get(item.id); };

async function addToGallery(blob) {
  gallery.unshift({ id: Date.now() + Math.random(), t: Date.now(), blob });
  if (gallery.length > 80) gallery.length = 80;
  await store.set('gallery', gallery);
}

function openGallery() {
  setMode('gallery');
  const grid = $('gallery-grid');
  grid.innerHTML = '';
  gallery.forEach((item) => {
    const b = document.createElement('button');
    const img = new Image();
    img.src = urlFor(item);
    img.alt = 'Painting from ' + new Date(item.t).toLocaleDateString();
    b.appendChild(img);
    b.addEventListener('click', () => openViewer(item));
    grid.appendChild(b);
  });
  $('gallery-empty').style.display = gallery.length ? 'none' : 'block';
  $('gallery').classList.add('on');
}
let viewing = null;
function openViewer(item) {
  viewing = item;
  $('viewer-img').src = urlFor(item);
  $('btn-viewer-save').href = urlFor(item);
  $('btn-viewer-save').download = `plein-air-${new Date(item.t).toISOString().slice(0, 10)}.jpg`;
  $('viewer').classList.add('on');
}
$('btn-gallery').addEventListener('click', openGallery);
$('btn-gallery-close').addEventListener('click', () => { $('gallery').classList.remove('on'); setMode('walk'); });
$('btn-viewer-close').addEventListener('click', () => $('viewer').classList.remove('on'));
$('btn-viewer-delete').addEventListener('click', async () => {
  if (!viewing || !confirm('Remove this painting?')) return;
  gallery = gallery.filter((g) => g !== viewing);
  await store.set('gallery', gallery);
  $('viewer').classList.remove('on');
  openGallery();
});

// ---------- saving ----------
let saveTimer = 2;
let saving = false;
async function saveWorld() {
  saving = true;
  world.changed = false;
  try {
    await store.set('world', world.serialize());
    const blob = await world.groundBlob();
    if (blob) await store.set('ground', blob);
  } finally { saving = false; }
}
function savePlayer() {
  localStorage.setItem('plein-air-player', JSON.stringify({ x: +player.x.toFixed(2), z: +player.z.toFixed(2), yaw: +player.yaw.toFixed(3), pitch: +player.pitch.toFixed(3) }));
}
addEventListener('pagehide', savePlayer);
document.addEventListener('visibilitychange', () => { if (document.hidden) savePlayer(); });

// ---------- loop ----------
let last = performance.now(), time = 0;
const shadowTarget = new THREE.Vector3();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  time += dt;
  timeUniform.value = time;
  if (mode === 'walk' || mode === 'frame') updatePlayer(dt);
  world.update(dt, time);
  life.update(dt, time, camera.position);
  world.sky.position.copy(camera.position);
  // the sun's shadow box follows you around (snapped to avoid shimmering)
  shadowTarget.set(Math.round(player.x / 4) * 4, 0, Math.round(player.z / 4) * 4);
  world.sun.target.position.copy(shadowTarget);
  world.sun.position.copy(shadowTarget).add(sunOffset);
  renderer.render(scene, camera);

  saveTimer -= dt;
  if (saveTimer <= 0) {
    saveTimer = 3;
    if (world.changed && !saving && !world.isBusy() && mode !== 'morph') saveWorld();
  }
  requestAnimationFrame(frame);
}

// ---------- start ----------
(async function start() {
  try {
    const [state, ground, gal] = await Promise.all([store.get('world'), store.get('ground'), store.get('gallery')]);
    gallery = Array.isArray(gal) ? gal : [];
    if (state && state.v === 1) {
      let img = null;
      if (ground) { try { img = await createImageBitmap(ground); } catch { img = null; } }
      world.load(state, img);
      world.changed = false;
    }
  } catch (e) { console.warn('could not load saved garden', e); }
  layout();
  updatePlayer(0);
  camera.fov = player.fov; camera.updateProjectionMatrix();
  $('intro').classList.add('on');
  requestAnimationFrame((t) => { last = t; frame(t); });
  setTimeout(() => $('loading').classList.add('gone'), 150);
})();

if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}

window.__plein = { world, camera, player, setMode, paintView, finishPainting, easel, get mode() { return mode; } };
