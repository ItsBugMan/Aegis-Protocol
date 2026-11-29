import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { approach, AXIS_Z } from '../core/utils.js';

const _d = new THREE.Vector3(), _aim = new THREE.Vector3(), _prev = new THREE.Vector3(), _hit = new THREE.Vector3();

/** Guided missiles / torpedoes. Instanced bodies + particle trails. Shootable by hostile bolts. */
export class MissileSystem {
  constructor(scene, fx, vfx, max = 96) {
    this.fx = fx; this.vfx = vfx; this.items = []; this.max = max;
    const body = new THREE.CylinderGeometry(0.9, 0.9, 6, 8); body.rotateX(Math.PI / 2);
    const nose = new THREE.ConeGeometry(0.9, 2.5, 8); nose.rotateX(-Math.PI / 2); nose.translate(0, 0, -4.2);
    const fins = new THREE.BoxGeometry(3.6, 0.2, 1.4); fins.translate(0, 0, 2.6);
    const fins2 = new THREE.BoxGeometry(0.2, 3.6, 1.4); fins2.translate(0, 0, 2.6);
    const geo = mergeGeometries([body, nose, fins, fins2].map((g) => g.toNonIndexed()));
    this.mesh = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ color: 0xb8bcc2, metalness: 0.7, roughness: 0.35, emissive: 0x220800 }), max);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); this.mesh.frustumCulled = false; this.mesh.count = 0;
    scene.add(this.mesh);
    this.m = new THREE.Matrix4(); this.q = new THREE.Quaternion(); this.s = new THREE.Vector3();
  }
  launch(owner, pos, dir, def, target, dmgMul = 1) {
    let m = this.items.find((x) => !x.alive);
    if (!m) {
      if (this.items.length >= this.max) return;
      m = { pos: new THREE.Vector3(), vel: new THREE.Vector3(), dir: new THREE.Vector3() }; this.items.push(m);
    }
    m.alive = true; m.owner = owner; m.team = owner.team; m.def = def; m.target = target;
    m.pos.copy(pos); m.dir.copy(dir); m.vel.copy(dir).multiplyScalar(def.speed * 0.35).add(owner.vel);
    m.life = def.life; m.trail = 0; m.arm = 0.6; m.damage = def.damage * dmgMul;
    this.vfx.flash(pos, 5, 3.5, 2, 14 * def.scale, 0.12);
    this.vfx.smoke(pos, 4, 30, 16 * def.scale, 1.6, 0.35, 0.6, owner.vel);
  }
  kill(m, explode = true) {
    m.alive = false;
    if (explode) this.vfx.explosion(m.pos, 0.25 * m.def.scale + 0.15, null);
  }
  update(dt, combat) {
    let n = 0;
    for (const m of this.items) {
      if (!m.alive) continue;
      m.life -= dt; m.arm -= dt;
      if (m.life <= 0) { this.kill(m); continue; }
      if (m.target && (!m.target.alive || m.target.mods.cloaked)) m.target = null;
      const def = m.def, t = m.target;
      // steer toward a lead point once the launch boost is over
      const speed = m.vel.length() || 1;
      _d.copy(m.vel).divideScalar(speed);
      if (t && t.alive && m.arm < 0.3) {
        const tt = Math.min(m.pos.distanceTo(t.pos) / def.speed, 4);
        _aim.copy(t.vel).multiplyScalar(tt * 0.8).add(t.pos).sub(m.pos).normalize();
        const ang = _d.angleTo(_aim), maxT = def.turn * dt;
        if (ang > 1e-4) _d.lerp(_aim, Math.min(1, maxT / ang)).normalize();
      }
      const ns = approach(speed, def.speed, 180 * dt);
      m.vel.copy(_d).multiplyScalar(ns); m.dir.copy(_d);
      _prev.copy(m.pos); m.pos.addScaledVector(m.vel, dt);
      // impact
      const hit = combat.hitTestShips(m.owner, _prev, m.pos, def.radius * 0.5, _hit);
      if (hit) { combat.applyHit(hit, m.damage, _hit, m.owner, 'missile'); this.kill(m); continue; }
      if (combat.world && combat.world.collision.segment(_prev, m.pos, def.radius * 0.5)) { this.kill(m); continue; }
      // trail
      m.trail += dt * 40;
      while (m.trail >= 1) {
        m.trail -= 1;
        this.fx.spawn(m.pos, -m.vel.x * 0.15 + (Math.random() - 0.5) * 6, -m.vel.y * 0.15 + (Math.random() - 0.5) * 6, -m.vel.z * 0.15 + (Math.random() - 0.5) * 6,
          0.25, 6 * def.scale, 10 * def.scale, 1.4, 0.9, 0.5, 2);
        if (Math.random() < 0.5) this.vfx.smokePool.spawn(m.pos, (Math.random() - 0.5) * 8, (Math.random() - 0.5) * 8, (Math.random() - 0.5) * 8, 2.2, 6 * def.scale, 26 * def.scale, 0.55, 0.35);
      }
      this.q.setFromUnitVectors(AXIS_Z, _d.negate()); this.s.setScalar(def.scale);
      this.m.compose(m.pos, this.q, this.s); this.mesh.setMatrixAt(n++, this.m);
    }
    this.mesh.count = n; this.mesh.instanceMatrix.needsUpdate = true;
  }
  clear() { for (const m of this.items) m.alive = false; this.mesh.count = 0; }
}
