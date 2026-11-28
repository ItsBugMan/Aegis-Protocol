import * as THREE from 'three';
import { lerp, AXIS_Z } from './utils.js';

/** GPU particle pool: one draw call, swap-remove compaction, additive soft points. */
export class ParticlePool {
  constructor(max) {
    this.max = max; this.n = 0;
    this.pos = new Float32Array(max * 3); this.col = new Float32Array(max * 3);
    this.size = new Float32Array(max); this.alpha = new Float32Array(max);
    this.vel = new Float32Array(max * 3); this.life = new Float32Array(max); this.maxLife = new Float32Array(max);
    this.s0 = new Float32Array(max); this.s1 = new Float32Array(max); this.drag = new Float32Array(max);
    const g = new THREE.BufferGeometry();
    const mk = (arr, n) => { const a = new THREE.BufferAttribute(arr, n); a.setUsage(THREE.DynamicDrawUsage); return a; };
    g.setAttribute('position', mk(this.pos, 3)); g.setAttribute('aColor', mk(this.col, 3));
    g.setAttribute('aSize', mk(this.size, 1)); g.setAttribute('aAlpha', mk(this.alpha, 1));
    this.geo = g;
    this.uniforms = { uScale: { value: 1 } };
    this.points = new THREE.Points(g, new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: `attribute vec3 aColor; attribute float aSize; attribute float aAlpha; uniform float uScale; varying vec3 vC; varying float vA;
        void main(){ vec4 mv=modelViewMatrix*vec4(position,1.0); gl_Position=projectionMatrix*mv;
          gl_PointSize=min(aSize*uScale/max(-mv.z,1.0),220.0); vC=aColor; vA=aAlpha; }`,
      fragmentShader: `varying vec3 vC; varying float vA;
        void main(){ vec2 c=gl_PointCoord-0.5; float d=dot(c,c)*4.0; if(d>1.0) discard; float a=1.0-d; a*=a; gl_FragColor=vec4(vC*(1.0+a),a*vA); }`,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    }));
    this.points.frustumCulled = false;
  }
  spawn(p, vx, vy, vz, life, s0, s1, r, g, b, drag = 0) {
    if (this.n >= this.max) return;
    const i = this.n++;
    this.pos[i * 3] = p.x; this.pos[i * 3 + 1] = p.y; this.pos[i * 3 + 2] = p.z;
    this.vel[i * 3] = vx; this.vel[i * 3 + 1] = vy; this.vel[i * 3 + 2] = vz;
    this.col[i * 3] = r; this.col[i * 3 + 1] = g; this.col[i * 3 + 2] = b;
    this.life[i] = this.maxLife[i] = life; this.s0[i] = s0; this.s1[i] = s1; this.drag[i] = drag;
    this.size[i] = s0; this.alpha[i] = 1;
  }
  burst(p, count, speed, life, s0, s1, r, g, b, inherit = null, drag = 1.2) {
    for (let k = 0; k < count; k++) {
      const u = Math.random() * 2 - 1, th = Math.random() * Math.PI * 2, s = Math.sqrt(1 - u * u);
      const sp = speed * (0.3 + Math.random() * 0.7);
      this.spawn(p,
        Math.cos(th) * s * sp + (inherit ? inherit.x : 0), u * sp + (inherit ? inherit.y : 0), Math.sin(th) * s * sp + (inherit ? inherit.z : 0),
        life * (0.5 + Math.random() * 0.6), s0, s1, r, g, b, drag);
    }
  }
  /** Standard ship/drone explosion. scale ~1 for a corvette, ~3 for a dreadnought. */
  explosion(p, scale = 1, inherit = null) {
    const k = Math.min(scale, 3);
    this.burst(p, 50 * k, 120 * scale, 1.1, 18 * scale, 60 * scale, 1, 0.55, 0.2, inherit, 1.2);
    this.burst(p, 25 * k, 60 * scale, 1.6, 10 * scale, 32 * scale, 1, 0.9, 0.7, inherit, 0.6);
    this.burst(p, 20 * k, 220 * scale, 0.7, 6, 4, 1, 0.8, 0.4, inherit, 0.4);
  }
  clear() { this.n = 0; this.geo.setDrawRange(0, 0); }
  copy(from, to) {
    for (const arr of [this.pos, this.vel, this.col]) {
      arr[to * 3] = arr[from * 3]; arr[to * 3 + 1] = arr[from * 3 + 1]; arr[to * 3 + 2] = arr[from * 3 + 2];
    }
    for (const arr of [this.life, this.maxLife, this.s0, this.s1, this.drag, this.size, this.alpha]) arr[to] = arr[from];
  }
  update(dt) {
    let i = 0;
    while (i < this.n) {
      this.life[i] -= dt;
      if (this.life[i] <= 0) { this.n--; if (i !== this.n) this.copy(this.n, i); continue; }
      const k = Math.max(0, 1 - this.drag[i] * dt);
      const i3 = i * 3;
      this.vel[i3] *= k; this.vel[i3 + 1] *= k; this.vel[i3 + 2] *= k;
      this.pos[i3] += this.vel[i3] * dt; this.pos[i3 + 1] += this.vel[i3 + 1] * dt; this.pos[i3 + 2] += this.vel[i3 + 2] * dt;
      const t = 1 - this.life[i] / this.maxLife[i];
      this.size[i] = lerp(this.s0[i], this.s1[i], t); this.alpha[i] = Math.pow(1 - t, 1.4);
      i++;
    }
    const a = this.geo.attributes;
    a.position.needsUpdate = a.aColor.needsUpdate = a.aSize.needsUpdate = a.aAlpha.needsUpdate = true;
    this.geo.setDrawRange(0, this.n);
  }
}

/** Instanced energy bolts (core + halo = 2 draw calls per pool). */
export class BoltPool {
  constructor(max, coreColor, haloColor, len, thick = 1) {
    this.max = max; this.items = [];
    const core = new THREE.SphereGeometry(1, 8, 6); core.scale(0.9 * thick, 0.9 * thick, len);
    const halo = new THREE.SphereGeometry(1, 8, 6); halo.scale(2.6 * thick, 2.6 * thick, len * 1.25);
    const mk = (geo, color, op) => {
      const m = new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial({
        color, transparent: true, opacity: op, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
      }), max);
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); m.frustumCulled = false; m.count = 0; return m;
    };
    this.core = mk(core, coreColor, 1); this.halo = mk(halo, haloColor, 0.45);
    this.m = new THREE.Matrix4(); this.prev = new THREE.Vector3(); this.scl = new THREE.Vector3(1, 1, 1);
  }
  addTo(scene) { scene.add(this.halo, this.core); }
  fire(owner, pos, dir, speed, inheritVel, life, damage) {
    let b = null;
    for (const x of this.items) if (!x.active) { b = x; break; }
    if (!b) {
      if (this.items.length >= this.max) return;
      b = { pos: new THREE.Vector3(), vel: new THREE.Vector3(), dir: new THREE.Vector3(), q: new THREE.Quaternion() };
      this.items.push(b);
    }
    b.active = true; b.owner = owner; b.team = owner.team;
    b.pos.copy(pos); b.dir.copy(dir); b.vel.copy(dir).multiplyScalar(speed).add(inheritVel);
    b.q.setFromUnitVectors(AXIS_Z, dir); b.life = life; b.damage = damage; b.splash = 0; b.style = this.style;
    return b;
  }
  /** test(bolt, prevPos) returns true when the bolt was consumed by a hit. */
  update(dt, test) {
    let n = 0;
    for (const b of this.items) {
      if (!b.active) continue;
      this.prev.copy(b.pos); b.pos.addScaledVector(b.vel, dt); b.life -= dt;
      if (b.life <= 0 || test(b, this.prev)) { b.active = false; continue; }
      this.m.compose(b.pos, b.q, this.scl);
      this.core.setMatrixAt(n, this.m); this.halo.setMatrixAt(n, this.m); n++;
    }
    this.core.count = this.halo.count = n;
    this.core.instanceMatrix.needsUpdate = this.halo.instanceMatrix.needsUpdate = true;
  }
  clear() { for (const b of this.items) b.active = false; this.core.count = this.halo.count = 0; }
  get active() { return this.core.count; }
}
