import * as THREE from 'three';
import { clamp, damp } from './utils.js';
import { GAME } from '../config/game.js';

const _v1 = new THREE.Vector3();

/** Third-person orbital camera with follow damping, tactical zoom, shake and aim resolution. */
export class CameraRig {
  constructor(cam) {
    this.cam = cam; this.yaw = 0.42; this.pitch = 0.2;
    this.dist = GAME.camera.dist; this.distT = this.dist;
    this.zoom = false; this.fov = GAME.camera.fov; this.focus = new THREE.Vector3(); this.hasFocus = false; this.shake = 0;
    this.lookAt = new THREE.Vector3(); this.aimDir = new THREE.Vector3(0, 0, -1); this.aimPoint = new THREE.Vector3();
    this.ray = new THREE.Ray(); this.assisted = false; this.height = 38;
  }
  snapTo(pos) { this.focus.copy(pos); this.hasFocus = true; }
  update(dt, look, ship) {
    const c = GAME.camera; const zf = this.fov / c.fov;
    this.yaw -= look.dx * c.mouseSens * zf;
    this.pitch = clamp(this.pitch + look.dy * c.mouseSens * zf, c.pitchMin, c.pitchMax);
    this.distT = clamp(this.distT + look.zoom, c.minDist, c.maxDist);
    this.dist = damp(this.dist, this.distT, 6, dt);
    const fovT = (this.zoom ? c.zoomFov : c.fov) + (ship.burning ? 10 : 0);
    this.fov = damp(this.fov, fovT, 5, dt);
    if (Math.abs(this.cam.fov - this.fov) > 0.01) { this.cam.fov = this.fov; this.cam.updateProjectionMatrix(); }
    if (!this.hasFocus) this.snapTo(ship.pos);
    this.focus.x = damp(this.focus.x, ship.pos.x, c.follow, dt);
    this.focus.y = damp(this.focus.y, ship.pos.y, c.follow, dt);
    this.focus.z = damp(this.focus.z, ship.pos.z, c.follow, dt);
    const cp = Math.cos(this.pitch), sp = Math.sin(this.pitch);
    this.lookAt.copy(this.focus); this.lookAt.y += this.height;
    this.cam.position.set(
      this.lookAt.x + Math.sin(this.yaw) * cp * this.dist,
      this.lookAt.y + sp * this.dist,
      this.lookAt.z + Math.cos(this.yaw) * cp * this.dist);
    this.shake = Math.min(this.shake, 12) * Math.exp(-5 * dt);
    if (this.shake > 0.01) this.cam.position.add(_v1.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(this.shake));
    this.cam.lookAt(this.lookAt);
    this.cam.getWorldDirection(this.aimDir);
  }
  /**
   * Resolve the world aim point under the reticle.
   * Aim assist: if the reticle is over the locked target or its lead point, aim exactly at the lead.
   */
  computeAim(team, ships, lock, lead) {
    const origin = this.cam.position;
    this.ray.origin.copy(origin); this.ray.direction.copy(this.aimDir);
    this.assisted = false;
    if (lock && lock.alive && lead) {
      const toLead = _v1.subVectors(lead, origin); const d = toLead.length();
      const tol = Math.atan((lock.boundR * 0.7) / Math.max(d, 1)) + 0.025 * (this.fov / GAME.camera.fov);
      if (this.aimDir.angleTo(toLead) < tol || this.aimDir.angleTo(_v1.subVectors(lock.pos, origin)) < tol) {
        this.aimPoint.copy(lead); this.assisted = true; return;
      }
    }
    let best = 4000;
    for (const s of ships) {
      if (!s.alive || s.team === team) continue;
      for (const h of s.hitWorld) {
        if (this.ray.distanceSqToPoint(h.c) < h.r * h.r) {
          const along = _v1.subVectors(h.c, origin).dot(this.aimDir) - h.r;
          if (along > 0 && along < best) best = along;
        }
      }
    }
    this.aimPoint.copy(origin).addScaledVector(this.aimDir, best);
  }
}
