import * as THREE from 'three';

export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash2(ix, iz, seed) {
  let h = Math.imul(ix | 0, 374761393) ^ Math.imul(iz | 0, 668265263) ^ Math.imul(seed | 0, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

// Smooth value noise, 0..1
export function noise(x, z, seed = 0) {
  const ix = Math.floor(x), iz = Math.floor(z);
  const fx = x - ix, fz = z - iz;
  const u = fx * fx * (3 - 2 * fx), v = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz, seed), b = hash2(ix + 1, iz, seed);
  const c = hash2(ix, iz + 1, seed), d = hash2(ix + 1, iz + 1, seed);
  const top = a + (b - a) * u, bot = c + (d - c) * u;
  return top + (bot - top) * v;
}

export function fbm(x, z, seed = 0) {
  return (noise(x, z, seed) * 0.5 + noise(x * 2.03, z * 2.03, seed + 1) * 0.25 + noise(x * 4.1, z * 4.1, seed + 2) * 0.125) / 0.875;
}

export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export function smoothstep(a, b, x) {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
}

// rgb 0..255 -> {h: 0..360, s: 0..1, l: 0..1}
export function rgbToHsl([r, g, b]) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  const l = (max + min) / 2;
  let h = 0, s = 0;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60;
  }
  return { h, s, l };
}

// "Redmean" colour distance: cheap and close enough to how eyes see it. 0..~765
export function colorDist(a, b) {
  const rm = (a[0] + b[0]) / 2;
  const dr = a[0] - b[0], dg = a[1] - b[1], db = a[2] - b[2];
  return Math.sqrt((2 + rm / 256) * dr * dr + 4 * dg * dg + (2 + (255 - rm) / 256) * db * db);
}

// What a painted colour "means" in the garden.
export function classify(rgb) {
  const { h, s, l } = rgbToHsl(rgb);
  if (l < 0.13) return 'dark';
  if (s < 0.13 || (s < 0.2 && l > 0.75)) return l > 0.8 ? 'white' : 'grey';
  if (h >= 180 && h <= 255) return l > 0.6 ? 'sky' : 'blue';
  if (h >= 62 && h < 180) return 'green';
  if (h >= 14 && h < 55 && ((s < 0.55 && l < 0.8) || l < 0.4)) return 'brown';
  if (l > 0.86) return 'white';
  return 'bright';
}

// A colour seen on screen (sRGB 0..255) -> THREE.Color (linear) to use as a material colour.
export function seenToColor(rgb, boost = 1.0) {
  return new THREE.Color().setRGB(
    clamp(rgb[0] / 255 * boost, 0, 1),
    clamp(rgb[1] / 255 * boost, 0, 1),
    clamp(rgb[2] / 255 * boost, 0, 1),
    THREE.SRGBColorSpace,
  );
}

export const css = (rgb, a = 1) => `rgba(${rgb[0] | 0},${rgb[1] | 0},${rgb[2] | 0},${a})`;

export function jitterColor(c, rnd, amt = 0.06) {
  const hsl = {};
  c.getHSL(hsl);
  return new THREE.Color().setHSL(
    (hsl.h + (rnd() - 0.5) * amt * 0.4 + 1) % 1,
    clamp(hsl.s + (rnd() - 0.5) * amt, 0, 1),
    clamp(hsl.l + (rnd() - 0.5) * amt, 0, 1),
  );
}
