import * as THREE from 'three';
import { segSphere } from '../core/utils.js';

const _v = new THREE.Vector3(), _w = new THREE.Vector3();
const CELL = 600;
const GROUND = { c: new THREE.Vector3(), r: 0, kind: 'ground' };
const key = (x, y, z) => (((x * 73856093) ^ (y * 19349663) ^ (z * 83492791)) | 0);

/**
 * Static + moving sphere colliders for the current sector.
 *  - rocks: every asteroid, bucketed in a spatial hash
 *  - bodies: structure collider sets attached to an Object3D (stations spin, cloud cities bob, derelicts drift),
 *            each with a bounding sphere for early-out
 * Used for ship collisions (push-out + impact damage) and to stop projectiles.
 */
export class CollisionWorld {
  constructor() { this.clear(); }
  clear() { this.grid = new Map(); this.rocks = []; this.bodies = []; this.ground = null; }

  addRock(pos, r, kind = 'rock') {
    const s = { c: pos, r, kind };
    this.rocks.push(s);
    const ix = Math.floor(pos.x / CELL), iy = Math.floor(pos.y / CELL), iz = Math.floor(pos.z / CELL);
    const k = key(ix, iy, iz); let b = this.grid.get(k); if (!b) this.grid.set(k, (b = [])); b.push(s);
  }
  /** spheres: [[x,y,z,r], ...] in obj-local space. */
  addBody(obj, spheres, kind = 'struct') {
    const body = { obj, kind, local: spheres.map(([x, y, z, r]) => ({ c: new THREE.Vector3(x, y, z), r })), world: spheres.map(([, , , r]) => ({ c: new THREE.Vector3(), r, kind })), center: new THREE.Vector3(), radius: 0 };
    let br = 0; for (const s of body.local) br = Math.max(br, s.c.length() + s.r);
    body.localRadius = br;
    this.bodies.push(body); this.refresh(body);
    return body;
  }
  /** Move every static rock (fn mutates the centre in place) and rebuild the spatial hash. */
  transformRocks(fn) {
    this.grid = new Map();
    for (const s of this.rocks) {
      fn(s.c);
      const ix = Math.floor(s.c.x / CELL), iy = Math.floor(s.c.y / CELL), iz = Math.floor(s.c.z / CELL);
      const k = key(ix, iy, iz); let b = this.grid.get(k); if (!b) this.grid.set(k, (b = [])); b.push(s);
    }
  }
  removeBody(body) { const i = this.bodies.indexOf(body); if (i >= 0) this.bodies.splice(i, 1); }
  refresh(b) {
    b.obj.updateMatrixWorld(true);
    const m = b.obj.matrixWorld, sc = b.obj.getWorldScale(_w).x;
    b.obj.getWorldPosition(b.center); b.radius = b.localRadius * sc;
    for (let i = 0; i < b.local.length; i++) { b.world[i].c.copy(b.local[i].c).applyMatrix4(m); b.world[i].r = b.local[i].r * sc; }
  }
  update() { for (const b of this.bodies) this.refresh(b); }

  /** Call fn(sphere) for every collider that may touch the sphere (pos, r). */
  each(pos, r, fn) {
    const span = Math.ceil((r + 150) / CELL);
    const cx = Math.floor(pos.x / CELL), cy = Math.floor(pos.y / CELL), cz = Math.floor(pos.z / CELL);
    for (let x = cx - span; x <= cx + span; x++) for (let y = cy - span; y <= cy + span; y++) for (let z = cz - span; z <= cz + span; z++) {
      const b = this.grid.get(key(x, y, z)); if (b) for (const s of b) if (fn(s) === false) return;
    }
    for (const b of this.bodies) {
      if (_v.subVectors(pos, b.center).lengthSq() > (b.radius + r) ** 2) continue;
      for (const s of b.world) if (fn(s) === false) return;
    }
  }
  /** First collider touched by the segment p0→p1 (short segments: projectiles per frame). */
  segment(p0, p1, pad = 0, out = null) {
    if (this.ground) {          // planet surface heightfield
      const g = this.ground(p1.x, p1.z);
      if (p1.y - pad < g) { if (out) out.set(p1.x, g, p1.z); GROUND.c.set(p1.x, g, p1.z); return GROUND; }
    }
    let hit = null;
    const len = p0.distanceTo(p1);
    _w.addVectors(p0, p1).multiplyScalar(0.5);
    this.each(_w, len / 2 + pad, (s) => {
      if (segSphere(p0, p1, s.c, s.r + pad)) { hit = s; return false; }
      return true;
    });
    if (hit && out) out.copy(p0).sub(hit.c).normalize().multiplyScalar(hit.r).add(hit.c);
    return hit;
  }
  /** Long ray (beams): march in cell-sized steps; returns distance to first hit or Infinity. */
  ray(origin, dir, maxDist) {
    let best = Infinity;
    if (this.ground) {
      for (let t = 60; t <= maxDist; t += 60) {
        const x = origin.x + dir.x * t, z = origin.z + dir.z * t;
        if (origin.y + dir.y * t < this.ground(x, z)) { best = t; maxDist = t; break; }
      }
    }
    const step = CELL * 0.8;
    const groundT = best; best = Infinity;
    for (let t = 0; t < maxDist + step && best === Infinity; t += step) {
      _w.copy(origin).addScaledVector(dir, Math.min(t, maxDist));
      this.each(_w, step, (s) => {
        _v.subVectors(s.c, origin); const along = _v.dot(dir);
        if (along < 0 || along > maxDist) return true;
        const d2 = _v.lengthSq() - along * along;
        if (d2 < s.r * s.r) { const hitT = along - Math.sqrt(s.r * s.r - d2); if (hitT < best) best = Math.max(0, hitT); }
        return true;
      });
    }
    return Math.min(best, groundT);
  }
}

/* ---------- collider layouts for structures (local space) ---------- */
export function ringSpheres(R, tube, n, axis = 'z') {
  const out = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2, c = Math.cos(a) * R, s = Math.sin(a) * R;
    out.push(axis === 'z' ? [c, s, 0, tube] : [c, 0, s, tube]);
  }
  return out;
}
export function lineSpheres(a, b, r, step) {
  const out = [], A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), n = Math.max(1, Math.ceil(A.distanceTo(B) / step));
  for (let i = 0; i <= n; i++) { const p = A.clone().lerp(B, i / n); out.push([p.x, p.y, p.z, r]); }
  return out;
}
