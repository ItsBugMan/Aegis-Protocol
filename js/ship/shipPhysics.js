import * as THREE from 'three';
import { clamp, damp, approach } from '../core/utils.js';

/**
 * Heavy naval spaceflight. Velocity is split into forward / lateral / vertical components
 * with separate drag, so big hulls drift after turns and build speed slowly.
 */
export class ShipController {
  constructor(flight, root) {
    this.bp = flight; this.obj = root;
    this.pos = root.position; this.vel = new THREE.Vector3();
    this.yaw = 0; this.pitch = 0; this.roll = 0; this.visPitch = 0; this.yawRate = 0; this.pitchRate = 0;
    this.throttle = 0; this.lift = 0; this.align = false; this.burning = false;
    this.fwd = new THREE.Vector3(0, 0, -1); this.right = new THREE.Vector3(1, 0, 0); this.up = new THREE.Vector3(0, 1, 0);
    this.euler = new THREE.Euler(0, 0, 0, 'YXZ');
    this.speed = 0; this.vf = 0;
  }
  reset(pos, yaw = 0, speedFrac = 0) {
    this.pos.copy(pos); this.yaw = yaw; this.pitch = this.roll = this.visPitch = this.yawRate = this.pitchRate = 0;
    this.throttle = speedFrac > 0 ? 1 : 0; this.lift = 0;
    this.fwd.set(-Math.sin(yaw), 0, -Math.cos(yaw));
    this.vel.copy(this.fwd).multiplyScalar(this.bp.maxSpeed * speedFrac);
    this.euler.set(0, yaw, 0); this.obj.quaternion.setFromEuler(this.euler); this.obj.updateMatrixWorld(true);
  }
  update(dt, cmd, power, mods, cruise = null) {
    const cruiseOn = cruise && cruise.state === 'on', spooling = cruise && cruise.state === 'spool';
    const bp = this.bp, burn = power.oc === 'eng' ? bp.burnMul : 1;
    const eng = power.m.eng * (mods ? mods.speed : 1), turn = mods ? mods.turn : 1, anchored = mods && mods.anchored;
    this.burning = burn > 1;
    const thrIn = anchored ? 0 : (this.burning || spooling || cruiseOn) ? Math.max(cmd.thrust, 1) : cmd.thrust;
    this.throttle = approach(this.throttle, thrIn, bp.throttleSpool * dt * (this.burning ? 3 : 1));
    this.lift = approach(this.lift, anchored ? 0 : cmd.lift, bp.liftSpool * dt);

    const yawTarget = -cmd.yaw * bp.yawMax * power.m.eng * turn * (this.burning ? 0.6 : 1) * (cruiseOn ? 1.4 : 1);
    this.yawRate = damp(this.yawRate, yawTarget, bp.yawResponse, dt);
    this.yaw += this.yawRate * dt;

    const aimPitch = cmd.aimDir ? Math.asin(clamp(cmd.aimDir.y, -1, 1)) : 0;
    const pitchTarget = this.align ? clamp(aimPitch, -bp.pitchMax, bp.pitchMax) : 0;
    const pitchRateTarget = clamp((pitchTarget - this.pitch) * 0.9, -0.12 * eng, 0.12 * eng);
    this.pitchRate = damp(this.pitchRate, pitchRateTarget, bp.pitchResponse, dt);
    this.pitch += this.pitchRate * dt;

    const cy = Math.cos(this.yaw), sy = Math.sin(this.yaw), cp = Math.cos(this.pitch), spi = Math.sin(this.pitch);
    this.fwd.set(-sy * cp, spi, -cy * cp);
    this.right.set(cy, 0, -sy);
    this.up.crossVectors(this.right, this.fwd);

    const maxSp = bp.maxSpeed * eng * burn;
    const acc = (this.throttle >= 0 ? bp.accel : bp.accel * bp.reverseFactor) * eng * burn;
    let vf = this.vel.dot(this.fwd), vr = this.vel.dot(this.right), vu = this.vel.dot(this.up);
    vf += this.throttle * acc * dt;
    vf -= vf * (bp.accel * eng * burn / maxSp) * dt;
    vr -= vr * bp.lateralDrag * dt;
    vu += this.lift * bp.liftAccel * eng * dt;
    vu -= vu * (bp.liftAccel / bp.liftMax) * dt;
    if (cruiseOn) {           // quantum cruise: locked to the nose, drift bled off, autopilot climb
      vf = cruise.speed; vr *= Math.max(0, 1 - 3 * dt);
      vu += (cruise.climb - vu) * Math.min(1, 2 * dt);
    }
    this.vel.copy(this.fwd).multiplyScalar(vf).addScaledVector(this.right, vr).addScaledVector(this.up, vu);
    if (anchored) this.vel.multiplyScalar(Math.max(0, 1 - 1.2 * dt)); // anchor thrusters hold position
    this.pos.addScaledVector(this.vel, dt);

    const spdFrac = clamp(Math.abs(vf) / bp.maxSpeed, 0, 1); this.cruising = cruiseOn;
    this.roll = damp(this.roll, this.yawRate * bp.bankFactor * (0.35 + 0.65 * spdFrac), 0.9, dt);
    this.visPitch = damp(this.visPitch, this.lift * 0.05 + (this.burning ? -0.02 : 0), 0.8, dt);
    this.euler.set(this.pitch + this.visPitch, this.yaw, this.roll);
    this.obj.quaternion.setFromEuler(this.euler);
    this.obj.updateMatrixWorld(true);
    this.speed = this.vel.length(); this.vf = vf;
  }
}
