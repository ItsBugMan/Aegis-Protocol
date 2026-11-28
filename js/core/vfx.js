import * as THREE from 'three';
import { TEX } from './assets.js';
import { Q } from './quality.js';

const _v = new THREE.Vector3(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _m = new THREE.Matrix4(), _c = new THREE.Color();
const rnd = Math.random;
function randDir(out) {
  const u = rnd() * 2 - 1, th = rnd() * Math.PI * 2, s = Math.sqrt(1 - u * u);
  return out.set(Math.cos(th) * s, u, Math.sin(th) * s);
}

/** Soft smoke puffs (normal blending, so they can darken) with random rotation. */
class SmokePool {
  constructor(max) {
    this.max = max; this.n = 0;
    const f = (k) => new Float32Array(max * k);
    Object.assign(this, { pos: f(3), vel: f(3), col: f(3), size: f(1), alpha: f(1), rot: f(1), life: f(1), maxLife: f(1), s0: f(1), s1: f(1), a0: f(1) });
    const g = this.geo = new THREE.BufferGeometry();
    const at = (arr, k) => { const a = new THREE.BufferAttribute(arr, k); a.setUsage(THREE.DynamicDrawUsage); return a; };
    g.setAttribute('position', at(this.pos, 3)); g.setAttribute('aColor', at(this.col, 3)); g.setAttribute('aSize', at(this.size, 1));
    g.setAttribute('aAlpha', at(this.alpha, 1)); g.setAttribute('aRot', at(this.rot, 1));
    this.uniforms = { uScale: { value: 1 }, uMap: { value: TEX.smoke } };
    this.points = new THREE.Points(g, new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: `attribute vec3 aColor; attribute float aSize; attribute float aAlpha; attribute float aRot; uniform float uScale;
        varying vec3 vC; varying float vA; varying float vR;
        void main(){ vec4 mv=modelViewMatrix*vec4(position,1.0); gl_Position=projectionMatrix*mv;
          gl_PointSize=min(aSize*uScale/max(-mv.z,1.0),300.0); vC=aColor; vA=aAlpha; vR=aRot; }`,
      fragmentShader: `uniform sampler2D uMap; varying vec3 vC; varying float vA; varying float vR;
        void main(){ vec2 p=gl_PointCoord-0.5; float c=cos(vR), s=sin(vR); p=vec2(c*p.x-s*p.y, s*p.x+c*p.y)+0.5;
          float a=texture2D(uMap,p).a*vA; if(a<0.01) discard; gl_FragColor=vec4(vC,a); }`,
      transparent: true, depthWrite: false,
    }));
    this.points.frustumCulled = false; this.points.renderOrder = 2;
  }
  spawn(p, vx, vy, vz, life, s0, s1, shade, alpha) {
    if (this.n >= this.max) return; const i = this.n++, i3 = i * 3;
    this.pos[i3] = p.x; this.pos[i3 + 1] = p.y; this.pos[i3 + 2] = p.z;
    this.vel[i3] = vx; this.vel[i3 + 1] = vy; this.vel[i3 + 2] = vz;
    this.col[i3] = shade; this.col[i3 + 1] = shade * 0.97; this.col[i3 + 2] = shade * 0.94;
    this.life[i] = this.maxLife[i] = life; this.s0[i] = s0; this.s1[i] = s1; this.a0[i] = alpha; this.rot[i] = rnd() * 6.28;
  }
  update(dt) {
    let i = 0;
    while (i < this.n) {
      this.life[i] -= dt;
      if (this.life[i] <= 0) {
        const j = --this.n;
        if (i !== j) for (const [arr, k] of [[this.pos, 3], [this.vel, 3], [this.col, 3], [this.life, 1], [this.maxLife, 1], [this.s0, 1], [this.s1, 1], [this.a0, 1], [this.rot, 1]])
          for (let c = 0; c < k; c++) arr[i * k + c] = arr[j * k + c];
        continue;
      }
      const i3 = i * 3, damp = 1 - 0.8 * dt;
      this.vel[i3] *= damp; this.vel[i3 + 1] *= damp; this.vel[i3 + 2] *= damp;
      this.pos[i3] += this.vel[i3] * dt; this.pos[i3 + 1] += this.vel[i3 + 1] * dt; this.pos[i3 + 2] += this.vel[i3 + 2] * dt;
      const t = 1 - this.life[i] / this.maxLife[i];
      this.size[i] = this.s0[i] + (this.s1[i] - this.s0[i]) * Math.sqrt(t);
      this.alpha[i] = this.a0[i] * Math.min(1, t * 8) * (1 - t);
      this.rot[i] += dt * 0.3;
      i++;
    }
    const a = this.geo.attributes;
    a.position.needsUpdate = a.aColor.needsUpdate = a.aSize.needsUpdate = a.aAlpha.needsUpdate = a.aRot.needsUpdate = true;
    this.geo.setDrawRange(0, this.n);
  }
  clear() { this.n = 0; this.geo.setDrawRange(0, 0); }
}

/** Velocity-stretched spark streaks (additive HDR line segments). */
class SparkPool {
  constructor(max) {
    this.max = max; this.n = 0;
    this.p = new Float32Array(max * 3); this.v = new Float32Array(max * 3); this.c = new Float32Array(max * 3); this.life = new Float32Array(max); this.ml = new Float32Array(max);
    this.lp = new Float32Array(max * 6); this.lc = new Float32Array(max * 6);
    const g = this.geo = new THREE.BufferGeometry();
    const a1 = new THREE.BufferAttribute(this.lp, 3), a2 = new THREE.BufferAttribute(this.lc, 3);
    a1.setUsage(THREE.DynamicDrawUsage); a2.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', a1); g.setAttribute('color', a2);
    this.lines = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
    this.lines.frustumCulled = false;
  }
  spawn(p, vx, vy, vz, life, r, g, b) {
    if (this.n >= this.max) return; const i = this.n++, i3 = i * 3;
    this.p[i3] = p.x; this.p[i3 + 1] = p.y; this.p[i3 + 2] = p.z; this.v[i3] = vx; this.v[i3 + 1] = vy; this.v[i3 + 2] = vz;
    this.c[i3] = r; this.c[i3 + 1] = g; this.c[i3 + 2] = b; this.life[i] = this.ml[i] = life;
  }
  update(dt) {
    let i = 0;
    while (i < this.n) {
      this.life[i] -= dt;
      if (this.life[i] <= 0) {
        const j = --this.n;
        if (i !== j) { for (let c = 0; c < 3; c++) { this.p[i * 3 + c] = this.p[j * 3 + c]; this.v[i * 3 + c] = this.v[j * 3 + c]; this.c[i * 3 + c] = this.c[j * 3 + c]; } this.life[i] = this.life[j]; this.ml[i] = this.ml[j]; }
        continue;
      }
      const i3 = i * 3, i6 = i * 6, k = this.life[i] / this.ml[i];
      this.v[i3] *= 1 - 1.5 * dt; this.v[i3 + 1] *= 1 - 1.5 * dt; this.v[i3 + 2] *= 1 - 1.5 * dt;
      this.p[i3] += this.v[i3] * dt; this.p[i3 + 1] += this.v[i3 + 1] * dt; this.p[i3 + 2] += this.v[i3 + 2] * dt;
      const tail = 0.035;
      this.lp[i6] = this.p[i3]; this.lp[i6 + 1] = this.p[i3 + 1]; this.lp[i6 + 2] = this.p[i3 + 2];
      this.lp[i6 + 3] = this.p[i3] - this.v[i3] * tail; this.lp[i6 + 4] = this.p[i3 + 1] - this.v[i3 + 1] * tail; this.lp[i6 + 5] = this.p[i3 + 2] - this.v[i3 + 2] * tail;
      for (let c = 0; c < 3; c++) { this.lc[i6 + c] = this.c[i3 + c] * k; this.lc[i6 + 3 + c] = 0; }
      i++;
    }
    this.geo.attributes.position.needsUpdate = this.geo.attributes.color.needsUpdate = true;
    this.geo.setDrawRange(0, this.n * 2);
  }
  clear() { this.n = 0; this.geo.setDrawRange(0, 0); }
}

/**
 * High-quality combat effects: flashes, spark streaks, smoke, shockwaves, physical debris and
 * pooled dynamic point lights (count fixed by quality so shaders never recompile).
 */
export class VFX {
  constructor(scene, particles) {
    this.scene = scene; this.fx = particles;
    this.smokePool = new SmokePool(Math.round(900 * Math.max(0.5, Q.debris)));
    this.sparkPool = new SparkPool(Math.round(900 * Math.max(0.5, Q.debris)));
    scene.add(this.smokePool.points, this.sparkPool.lines);
    // flash & shockwave sprites
    this.flashes = []; this.rings = [];
    for (let i = 0; i < 32; i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: TEX.flare, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, toneMapped: false }));
      s.visible = false; s.userData = { t: 0, life: 1, s0: 1, s1: 1, c: new THREE.Color() }; scene.add(s); this.flashes.push(s);
    }
    for (let i = 0; i < 10; i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: TEX.ring, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, toneMapped: false }));
      s.visible = false; s.userData = { t: 0, life: 1, r: 1, c: new THREE.Color() }; scene.add(s); this.rings.push(s);
    }
    // debris chunks
    const N = this.debrisMax = Math.round(160 * Q.debris) || 40;
    const geo = new THREE.DodecahedronGeometry(1, 0); geo.scale(1.4, 0.5, 1);
    this.debrisMat = new THREE.MeshStandardMaterial({ color: 0x4a4e55, metalness: 0.8, roughness: 0.5, emissive: 0xff5a10, emissiveIntensity: 0.15, flatShading: true });
    this.debris = new THREE.InstancedMesh(geo, this.debrisMat, N);
    this.debris.instanceMatrix.setUsage(THREE.DynamicDrawUsage); this.debris.frustumCulled = false; this.debris.count = 0;
    this.debris.castShadow = Q.shadows;
    scene.add(this.debris);
    this.chunks = [];
    // dynamic lights
    this.lights = [];
    for (let i = 0; i < Q.lights; i++) {
      const l = new THREE.PointLight(0xffaa66, 0, 2000, 2); l.userData = { t: 0, life: 1, i0: 0 };
      scene.add(l); this.lights.push(l);
    }
  }
  /* ---------------- primitives ---------------- */
  flash(pos, r, g, b, size, life = 0.12, grow = 1.6) {
    let s = this.flashes.find((x) => !x.visible); if (!s) s = this.flashes[(rnd() * this.flashes.length) | 0];
    const u = s.userData; u.t = 0; u.life = life; u.s0 = size; u.s1 = size * grow; u.c.setRGB(r, g, b);
    s.position.copy(pos); s.material.rotation = rnd() * 6.28; s.visible = true; s.scale.setScalar(size); s.material.color.copy(u.c);
  }
  shockwave(pos, radius, r, g, b, life = 0.6) {
    let s = this.rings.find((x) => !x.visible); if (!s) s = this.rings[0];
    const u = s.userData; u.t = 0; u.life = life; u.r = radius; u.c.setRGB(r, g, b);
    s.position.copy(pos); s.visible = true; s.scale.setScalar(1);
  }
  sparks(pos, count, speed, r, g, b, inherit = null, dir = null, cone = 1) {
    count = Math.round(count * Math.max(0.5, Q.debris));
    for (let i = 0; i < count; i++) {
      randDir(_v); if (dir) _v.lerp(dir, 1 - cone).normalize();
      const sp = speed * (0.35 + rnd() * 0.65);
      this.sparkPool.spawn(pos, _v.x * sp + (inherit ? inherit.x : 0), _v.y * sp + (inherit ? inherit.y : 0), _v.z * sp + (inherit ? inherit.z : 0), 0.25 + rnd() * 0.45, r, g, b);
    }
  }
  smoke(pos, count, speed, size, life, shade = 0.18, alpha = 0.7, inherit = null) {
    count = Math.round(count * Math.max(0.5, Q.debris));
    for (let i = 0; i < count; i++) {
      randDir(_v); const sp = speed * rnd();
      this.smokePool.spawn(pos, _v.x * sp + (inherit ? inherit.x * 0.6 : 0), _v.y * sp + (inherit ? inherit.y * 0.6 : 0), _v.z * sp + (inherit ? inherit.z * 0.6 : 0),
        life * (0.6 + rnd() * 0.6), size * 0.4, size * (1 + rnd()), shade * (0.7 + rnd() * 0.6), alpha);
    }
  }
  light(pos, r, g, b, intensity, life, range = 1500) {
    if (!this.lights.length) return;
    let best = this.lights[0];
    for (const l of this.lights) if (l.userData.i0 * (1 - l.userData.t / l.userData.life) < best.userData.i0 * (1 - best.userData.t / best.userData.life)) best = l;
    best.position.copy(pos); best.color.setRGB(r, g, b); best.distance = range;
    best.userData.t = 0; best.userData.life = life; best.userData.i0 = intensity; best.intensity = intensity;
  }
  debrisBurst(pos, count, speed, size, inherit) {
    count = Math.round(count * Q.debris);
    for (let i = 0; i < count; i++) {
      let c = this.chunks.length < this.debrisMax ? { p: new THREE.Vector3(), v: new THREE.Vector3(), ax: new THREE.Vector3(), q: new THREE.Quaternion(), s: new THREE.Vector3() } : this.chunks.shift();
      randDir(c.v).multiplyScalar(speed * (0.3 + rnd() * 0.7)); if (inherit) c.v.add(inherit);
      c.p.copy(pos).addScaledVector(c.v, 0.02); randDir(c.ax); c.spin = (rnd() - 0.5) * 8; c.ang = rnd() * 6;
      const k = size * (0.3 + rnd() * rnd() * 1.4); c.s.set(k, k * (0.4 + rnd() * 0.6), k * (0.6 + rnd()));
      c.life = 4 + rnd() * 5; c.smokeT = rnd() < 0.35 ? 0 : -1;
      this.chunks.push(c);
    }
  }
  /* ---------------- composites ---------------- */
  muzzle(pos, dir, r, g, b, size) {
    this.flash(pos, r * 5, g * 5, b * 5, size, 0.07, 1.3);
    this.sparks(pos, 3, 60, r * 3, g * 3, b * 3, null, dir, 0.25);
  }
  /** kind: 'hull' | 'shield' | 'barrier' | 'rock' | 'struct' */
  impact(pos, kind, r, g, b, vel, scale = 1) {
    if (kind === 'shield' || kind === 'barrier') {
      this.flash(pos, r * 3, g * 3, b * 3, 14 * scale, 0.15);
      this.sparks(pos, 6 * scale, 90, r * 3, g * 3, b * 3, vel);
    } else {
      this.flash(pos, 6, 3.6, 1.6, 16 * scale, 0.12);
      this.sparks(pos, 14 * scale, 160, 5, 2.6, 0.8, vel);
      this.smoke(pos, kind === 'rock' ? 4 : 2, 20, 18 * scale, 1.6, kind === 'rock' ? 0.32 : 0.15, 0.5, vel);
      if (scale > 1.4) this.light(pos, 1, 0.6, 0.3, 60000 * scale, 0.25, 900);
    }
  }
  /** Layered ship / missile explosion. scale ≈ 1 corvette … 3+ dreadnought. */
  explosion(pos, scale, vel = null, color = [1, 0.55, 0.2]) {
    const s = scale;
    this.flash(pos, 14, 10, 7, 70 * s, 0.25, 2.2);
    this.flash(pos, color[0] * 6, color[1] * 6, color[2] * 6, 120 * s, 0.6, 1.8);
    this.shockwave(pos, 260 * s, color[0] * 3, color[1] * 3, color[2] * 3, 0.55 + 0.15 * s);
    this.fx.burst(pos, 40 * Math.min(s, 3), 110 * s, 1.0, 16 * s, 55 * s, 1, 0.55, 0.2, vel, 1.2);
    this.fx.burst(pos, 20 * Math.min(s, 3), 50 * s, 1.5, 10 * s, 30 * s, 1, 0.85, 0.6, vel, 0.6);
    this.sparks(pos, 40 * Math.min(s, 3), 320 * Math.sqrt(s), 6, 3, 1.2, vel);
    this.smoke(pos, 18 * Math.min(s, 3), 45 * s, 70 * s, 5 + s, 0.12, 0.75, vel);
    this.debrisBurst(pos, 10 * Math.min(s, 3), 120 * Math.sqrt(s), 3 * Math.sqrt(s), vel);
    this.light(pos, color[0], color[1] * 0.9, color[2], 6e5 * s * s, 0.7 + 0.25 * s, 1200 * Math.sqrt(s) + 600);
  }
  /* ---------------- per-frame ---------------- */
  update(dt, camera, renderer) {
    const scale = renderer.domElement.height / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2));
    this.smokePool.uniforms.uScale.value = scale;
    this.smokePool.update(dt); this.sparkPool.update(dt);
    for (const s of this.flashes) {
      if (!s.visible) continue; const u = s.userData; u.t += dt;
      if (u.t >= u.life) { s.visible = false; continue; }
      const k = u.t / u.life; s.scale.setScalar(u.s0 + (u.s1 - u.s0) * k);
      s.material.color.copy(u.c).multiplyScalar((1 - k) * (1 - k));
    }
    for (const s of this.rings) {
      if (!s.visible) continue; const u = s.userData; u.t += dt;
      if (u.t >= u.life) { s.visible = false; continue; }
      const k = u.t / u.life; s.scale.setScalar(u.r * (0.15 + 0.85 * Math.sqrt(k)) * 2);
      s.material.color.copy(u.c).multiplyScalar(1 - k);
    }
    for (const l of this.lights) {
      const u = l.userData; if (u.i0 <= 0) continue; u.t += dt;
      const k = Math.max(0, 1 - u.t / u.life); l.intensity = u.i0 * k * k * (0.85 + rnd() * 0.3);
      if (k <= 0) { u.i0 = 0; l.intensity = 0; }
    }
    let n = 0;
    for (let i = this.chunks.length - 1; i >= 0; i--) {
      const c = this.chunks[i]; c.life -= dt;
      if (c.life <= 0) { this.chunks.splice(i, 1); continue; }
      c.p.addScaledVector(c.v, dt); c.v.multiplyScalar(1 - 0.15 * dt); c.ang += c.spin * dt;
      if (c.smokeT >= 0) { c.smokeT -= dt; if (c.smokeT <= 0 && c.life > 1.5) { c.smokeT = 0.035; this.fx.spawn(c.p, 0, 0, 0, 0.35, 3, 6, 1, 0.5, 0.15, 1); if (rnd() < 0.5) this.smokePool.spawn(c.p, 0, 3, 0, 1.8, 5, 20, 0.14, 0.4); } }
    }
    for (const c of this.chunks) {
      const fade = Math.min(1, c.life / 1.2);
      _q.setFromAxisAngle(c.ax, c.ang); _s.copy(c.s).multiplyScalar(fade); _m.compose(c.p, _q, _s);
      this.debris.setMatrixAt(n++, _m);
    }
    this.debris.count = n; this.debris.instanceMatrix.needsUpdate = true;
    this.debrisMat.emissiveIntensity = 0.12 + 0.06 * Math.sin(performance.now() * 0.01);
  }
  clear() {
    this.smokePool.clear(); this.sparkPool.clear(); this.chunks.length = 0; this.debris.count = 0;
    for (const s of this.flashes) s.visible = false; for (const s of this.rings) s.visible = false;
    for (const l of this.lights) { l.userData.i0 = 0; l.intensity = 0; }
  }
}
