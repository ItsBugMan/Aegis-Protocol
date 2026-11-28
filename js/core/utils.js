import * as THREE from 'three';

export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const damp = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt));
export const approach = (v, t, step) => (v < t ? Math.min(v + step, t) : Math.max(v - step, t));
export const wrapAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a));

export function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
/** Seeded RNG for procedural world/ship generation (stable look between sessions). */
export const worldRand = mulberry32(1337);
/** Gameplay randomness. */
export const rand = Math.random;
export const rr = (a, b, r = Math.random) => a + (b - a) * r();

export const isTouch = ('ontouchstart' in window) || navigator.maxTouchPoints > 0;
export const AXIS_Y = new THREE.Vector3(0, 1, 0);
export const AXIS_Z = new THREE.Vector3(0, 0, 1);

export function canvasTex(w, h, draw, srgb = true) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Project UVs by face normal so panel texture density stays even across merged kitbash parts. */
export function boxProjectUVs(geo, scale) {
  const p = geo.attributes.position, n = geo.attributes.normal, uv = geo.attributes.uv;
  for (let i = 0; i < p.count; i++) {
    const nx = Math.abs(n.getX(i)), ny = Math.abs(n.getY(i)), nz = Math.abs(n.getZ(i));
    let u, v;
    if (nx >= ny && nx >= nz) { u = p.getZ(i); v = p.getY(i); }
    else if (ny >= nz) { u = p.getX(i); v = p.getZ(i); }
    else { u = p.getX(i); v = p.getY(i); }
    uv.setXY(i, u / scale, v / scale);
  }
  uv.needsUpdate = true;
}

/** Segment p0→p1 vs sphere (c, r). */
export function segSphere(p0, p1, c, r) {
  const dx = p1.x - p0.x, dy = p1.y - p0.y, dz = p1.z - p0.z;
  const fx = p0.x - c.x, fy = p0.y - c.y, fz = p0.z - c.z;
  const len2 = dx * dx + dy * dy + dz * dz || 1e-6;
  const t = clamp(-(fx * dx + fy * dy + fz * dz) / len2, 0, 1);
  const ex = fx + dx * t, ey = fy + dy * t, ez = fz + dz * t;
  return ex * ex + ey * ey + ez * ez <= r * r;
}
