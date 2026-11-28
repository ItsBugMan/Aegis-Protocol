import * as THREE from 'three';
import { clamp, canvasTex, mulberry32, worldRand } from '../core/utils.js';
import { TEX } from '../core/assets.js';
import { SECTORS } from '../config/sectors.js';
import { buildPlanet } from './planets.js';
import { STATION_BUILDERS, buildJumpGate, updateGateShaders } from './structures.js';
import { CollisionWorld } from './collision.js';
import { Q } from '../core/quality.js';

/** Live sun direction for the current sector (shared by atmosphere shaders). */
export const SUN_DIR = new THREE.Vector3(0.55, 0.32, -0.77).normalize();
const _q = new THREE.Quaternion(), _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _w = new THREE.Vector3();

function makeSkyTexture(sky, R) {
  return canvasTex(2048, 1024, (g, w, h) => {
    g.fillStyle = sky.base; g.fillRect(0, 0, w, h);
    g.globalCompositeOperation = 'lighter';
    const blob = (x, y, r, col, a) => {
      for (const ox of [-w, 0, w]) {
        const gr = g.createRadialGradient(x + ox, y, 0, x + ox, y, r);
        gr.addColorStop(0, `rgba(${col},${a})`); gr.addColorStop(1, `rgba(${col},0)`);
        g.fillStyle = gr; g.fillRect(x + ox - r, y - r, r * 2, r * 2);
      }
    };
    const ph = R() * 6;
    const band = (x, spread) => h * 0.5 + Math.sin(x / w * Math.PI * 2 + ph) * h * sky.bandTilt + (R() - 0.5) * h * spread;
    for (let i = 0; i < 220; i++) { const x = R() * w; blob(x, band(x, 0.2), 30 + R() * 200, sky.cols[R() * sky.cols.length | 0], 0.025 + R() * 0.06); }
    g.globalCompositeOperation = 'source-over';
    for (let i = 0; i < 70; i++) {
      const x = R() * w, y = band(x, 0.08), r = 20 + R() * 70;
      const gr = g.createRadialGradient(x, y, 0, x, y, r);
      gr.addColorStop(0, 'rgba(1,2,8,.45)'); gr.addColorStop(1, 'rgba(1,2,8,0)'); g.fillStyle = gr; g.fillRect(x - r, y - r, r * 2, r * 2);
    }
    for (let i = 0; i < 5000; i++) {
      const a = Math.pow(R(), 2.5);
      g.fillStyle = `rgba(${200 + R() * 55 | 0},${210 + R() * 45 | 0},255,${0.15 + a * 0.8})`;
      const s = R() < 0.97 ? 1 : 2; g.fillRect(R() * w, R() * h, s, s);
    }
  });
}

/** Shared asteroid geometry variants (built once, reused by every sector). */
function makeRockGeometries() {
  return [0, 1, 2].map((vi) => {
    const geo = new THREE.IcosahedronGeometry(1, 2);
    const p = geo.attributes.position; const s1 = vi * 1.7 + 0.3, s2 = vi * 2.3 + 1.1;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      const d = 1 + 0.28 * Math.sin(2.6 * x + s1) * Math.sin(2.2 * y + s2) * Math.sin(3.1 * z + s1) + 0.12 * Math.sin(7.3 * x + s2) * Math.sin(6.1 * z) + 0.06 * Math.sin(13 * y + s1);
      p.setXYZ(i, x * d, y * d * 0.85, z * d);
    }
    geo.computeVertexNormals();
    return geo;
  });
}

/**
 * The currently loaded star sector. Persistent: lights, stars, sun sprites, space dust.
 * Per-sector (rebuilt by load()): sky/env map, planets, asteroid fields, stations, jump gates, POIs.
 */
export class SectorWorld {
  constructor(scene, renderer) {
    this.scene = scene; this.renderer = renderer; this.t = 0; this.def = null;
    this.sun = new THREE.DirectionalLight(0xfff0d8, 3.3); this.fill = new THREE.DirectionalLight(0x5a78c0, 0.55);
    this.hemi = new THREE.HemisphereLight(0x7a90c8, 0x3c3028, 0.9);
    scene.add(this.sun, this.fill, this.hemi);
    const sunMat = (opacity) => new THREE.SpriteMaterial({ map: TEX.glow, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity });
    this.sunCore = new THREE.Sprite(sunMat(1)); this.sunCore.scale.setScalar(9000);
    this.sunHalo = new THREE.Sprite(sunMat(0.35)); this.sunHalo.scale.setScalar(42000);
    scene.add(this.sunCore, this.sunHalo);
    this.rockGeos = makeRockGeometries();
    this.buildStars(); this.buildDust();
    this.content = null; this.pois = []; this.rocks = []; this.fields = []; this.updaters = [];
    this.collision = new CollisionWorld();
    // shadows follow the camera focus; the sun light's target moves with it
    if (Q.shadows) {
      const sh = this.sun.shadow; this.sun.castShadow = true;
      sh.mapSize.set(Q.shadowSize, Q.shadowSize);
      Object.assign(sh.camera, { left: -450, right: 450, top: 450, bottom: -450, near: 10, far: 6000 });
      sh.bias = -0.0004; sh.normalBias = 0.6;
      scene.add(this.sun.target);
    }
    // Lens flare: screen-space glow sprites along the sun → screen-centre axis.
    // (No pixel read-back, which breaks inside the HDR/MSAA post pipeline on some mobile GPUs.)
    this.flareEls = [];
    if (Q.flare) {
      const els = [[TEX.flare, 0.2, 0, [1.0, 0.95, 0.85]], [TEX.ring, 0.11, 0.25, [0.25, 0.35, 0.5]], [TEX.glow, 0.06, 0.5, [0.3, 0.45, 0.35]],
        [TEX.ring, 0.2, 0.8, [0.2, 0.25, 0.4]], [TEX.glow, 0.035, 1.0, [0.5, 0.3, 0.2]], [TEX.glow, 0.09, 1.25, [0.18, 0.22, 0.35]]];
      for (const [map, size, t, c] of els) {
        const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map, blending: THREE.AdditiveBlending, depthTest: false, depthWrite: false, transparent: true, toneMapped: false }));
        sp.userData = { size, t, c: new THREE.Color(c[0], c[1], c[2]) }; sp.renderOrder = 999; sp.frustumCulled = false; sp.visible = false;
        scene.add(sp); this.flareEls.push(sp);
      }
    }
  }
  updateFlare(cam) {
    if (!this.flareEls.length) return;
    const sunNdc = _v.copy(this.sunCore.position).project(cam);
    let k = sunNdc.z < 1 ? 1 - Math.max(0, Math.max(Math.abs(sunNdc.x), Math.abs(sunNdc.y)) - 0.85) / 0.35 : 0;
    if (k > 0) {   // hidden behind a planet?
      _v2.copy(SUN_DIR);
      for (const p of this.pois) {
        if (p.kind !== 'planet') continue;
        const toC = _w.subVectors(p.pos, cam.position), along = toC.dot(_v2);
        if (along > 0 && toC.lengthSq() - along * along < p.radius * p.radius) { k = 0; break; }
      }
    }
    k = Math.max(0, Math.min(1, k));
    const h = 2 * 10 * Math.tan(THREE.MathUtils.degToRad(cam.fov) / 2);
    for (const sp of this.flareEls) {
      sp.visible = k > 0.01; if (!sp.visible) continue;
      const u = sp.userData, f = 1 - 2 * u.t;
      _w.set(sunNdc.x * f, sunNdc.y * f, 0.5).unproject(cam).sub(cam.position).normalize();
      sp.position.copy(cam.position).addScaledVector(_w, 10);
      sp.scale.setScalar(u.size * h);
      sp.material.color.copy(u.c).multiplyScalar(k);
    }
  }
  /** Keep the shadow frustum centred on what the camera is looking at. */
  focusShadows(center, extent = 450) {
    if (!Q.shadows) return;
    const cam = this.sun.shadow.camera;
    if (cam.right !== extent) { cam.left = cam.bottom = -extent; cam.right = cam.top = extent; cam.updateProjectionMatrix(); }
    this.sun.target.position.copy(center);
    this.sun.position.copy(center).addScaledVector(SUN_DIR, 3000);
  }
  /* ---------------- persistent layers ---------------- */
  buildStars() {
    const R = worldRand;
    const N = 4500, pos = new Float32Array(N * 3), col = new Float32Array(N * 3), size = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      const u = R() * 2 - 1, th = R() * Math.PI * 2, s = Math.sqrt(1 - u * u);
      pos.set([Math.cos(th) * s * 60000, u * 60000, Math.sin(th) * s * 60000], i * 3);
      const tint = R(); col.set(tint < 0.2 ? [1, 0.85, 0.7] : tint < 0.45 ? [0.7, 0.82, 1] : [1, 1, 1], i * 3);
      size[i] = 0.6 + Math.pow(R(), 4) * 2.6;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aColor', new THREE.BufferAttribute(col, 3));
    geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
    this.starMat = new THREE.ShaderMaterial({
      uniforms: { uPR: { value: this.renderer.getPixelRatio() } },
      vertexShader: `attribute vec3 aColor; attribute float aSize; uniform float uPR; varying vec3 vC;
        void main(){ vC=aColor; vec4 mv=modelViewMatrix*vec4(position,1.0); gl_Position=projectionMatrix*mv; gl_PointSize=max(aSize*uPR,1.0); }`,
      fragmentShader: `varying vec3 vC; void main(){ vec2 c=gl_PointCoord-0.5; float a=1.0-smoothstep(0.15,0.5,length(c)); gl_FragColor=vec4(vC,a); }`,
      transparent: true, depthWrite: false,
    });
    this.stars = new THREE.Points(geo, this.starMat); this.stars.frustumCulled = false; this.stars.renderOrder = -1;
    this.scene.add(this.stars);
  }
  buildDust() {
    const N = 700, BOX = 1400, R = worldRand;
    const pos = new Float32Array(N * 3); for (let i = 0; i < N * 3; i++) pos[i] = R() * BOX;
    this.dustUniforms = {
      uCam: { value: new THREE.Vector3() }, uBox: { value: BOX }, uStreak: { value: new THREE.Vector3() },
      uPR: { value: this.renderer.getPixelRatio() }, uAlpha: { value: 0 }, uDot: { value: 0.55 },
    };
    const vs = `attribute float aEnd; uniform vec3 uCam; uniform float uBox; uniform vec3 uStreak; uniform float uPR; varying float vA;
      void main(){ vec3 p=mod(position-uCam+uBox*0.5,uBox)-uBox*0.5+uCam; p-=uStreak*aEnd;
        vec4 mv=modelViewMatrix*vec4(p,1.0); float d=length(mv.xyz); vA=smoothstep(uBox*0.5,uBox*0.12,d)*smoothstep(8.0,40.0,d);
        gl_Position=projectionMatrix*mv; gl_PointSize=1.6*uPR; }`;
    const pg = new THREE.BufferGeometry();
    pg.setAttribute('position', new THREE.BufferAttribute(pos, 3)); pg.setAttribute('aEnd', new THREE.BufferAttribute(new Float32Array(N), 1));
    const pts = new THREE.Points(pg, new THREE.ShaderMaterial({
      uniforms: this.dustUniforms, vertexShader: vs,
      fragmentShader: `varying float vA; uniform float uDot; void main(){ gl_FragColor=vec4(0.75,0.85,1.0,vA*uDot); }`, transparent: true, depthWrite: false,
    }));
    const lpos = new Float32Array(N * 6), lend = new Float32Array(N * 2);
    for (let i = 0; i < N; i++) { lpos.set(pos.subarray(i * 3, i * 3 + 3), i * 6); lpos.set(pos.subarray(i * 3, i * 3 + 3), i * 6 + 3); lend[i * 2 + 1] = 1; }
    const lg = new THREE.BufferGeometry();
    lg.setAttribute('position', new THREE.BufferAttribute(lpos, 3)); lg.setAttribute('aEnd', new THREE.BufferAttribute(lend, 1));
    const lines = new THREE.LineSegments(lg, new THREE.ShaderMaterial({
      uniforms: this.dustUniforms, vertexShader: vs,
      fragmentShader: `varying float vA; uniform float uAlpha; void main(){ gl_FragColor=vec4(0.7,0.85,1.0,vA*uAlpha); }`,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    }));
    pts.frustumCulled = lines.frustumCulled = false;
    this.scene.add(pts, lines);
  }

  /* ---------------- sector loading ---------------- */
  load(id) {
    this.unload();
    const def = SECTORS[id]; this.def = def;
    const R = mulberry32(def.seed);
    const content = new THREE.Group(); content.name = 'sector:' + id; this.content = content;
    // sky + environment
    const sky = makeSkyTexture(def.sky, R); sky.mapping = THREE.EquirectangularReflectionMapping;
    this.scene.background = sky; this.skyTex = sky;
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.envRT = pmrem.fromEquirectangular(sky); this.scene.environment = this.envRT.texture; pmrem.dispose();
    // sun & lights
    SUN_DIR.fromArray(def.sun.dir).normalize();
    this.sun.color.setHex(def.sun.color); this.sun.intensity = def.sun.intensity; this.sun.position.copy(SUN_DIR).multiplyScalar(1000);
    this.fill.color.setHex(def.sun.fill); this.fill.intensity = 0.9; this.fill.position.copy(SUN_DIR).multiplyScalar(-1000).setY(-300);
    this.sunCore.material.color.setHex(def.sun.glow).multiplyScalar(4); this.sunHalo.material.color.setHex(def.sun.halo).multiplyScalar(0.8);
    this.pois = []; this.rocks = []; this.fields = []; this.updaters = [];
    this.collision.clear();
    // planets
    for (const p of def.planets) {
      const { group, body } = buildPlanet(p, R, SUN_DIR);
      content.add(group);
      this.updaters.push((dt) => { body.rotation.y += dt * 0.004; });
      this.pois.push({ id: 'planet:' + p.name, kind: 'planet', name: p.name.toUpperCase(), pos: group.position, radius: p.radius });
    }
    // asteroid fields
    const rockCols = id === 'cinder' ? [0x4a3f38, 0x3a3330, 0x5a4636] : id === 'halcyon' ? [0x8a929a, 0x707880, 0x9aa4ae] : [0x6e655c, 0x5a5550, 0x7a6a58];
    for (const f of def.fields) {
      const center = new THREE.Vector3().fromArray(f.center), per = Math.ceil(f.count / 3);
      const data3 = [];
      this.rockGeos.forEach((geo, vi) => {
        const mat = new THREE.MeshStandardMaterial({ color: rockCols[vi], roughness: 0.95, metalness: 0.05, flatShading: true });
        const mesh = new THREE.InstancedMesh(geo, mat, per); mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        mesh.castShadow = mesh.receiveShadow = Q.shadows;
        const data = [];
        for (let i = 0; i < per; i++) {
          const a = R() * Math.PI * 2, r = Math.sqrt(R()) * f.radius, big = R() < 0.06, sc = big ? 60 + R() * 80 : 4 + R() * 30;
          const d = {
            pos: new THREE.Vector3(center.x + Math.cos(a) * r, center.y + (R() - 0.5) * (big ? f.flat * 0.4 : f.flat), center.z + Math.sin(a) * r * 0.8),
            scale: new THREE.Vector3(sc * (0.7 + R() * 0.6), sc * (0.6 + R() * 0.5), sc * (0.7 + R() * 0.7)),
            axis: new THREE.Vector3(R() - 0.5, R() - 0.5, R() - 0.5).normalize(),
            spin: (R() - 0.5) * 0.5 * (big ? 0.2 : 1), ang: R() * 6,
          };
          data.push(d);
          this.collision.addRock(d.pos, (d.scale.x + d.scale.y + d.scale.z) / 3 * 0.85);
        }
        content.add(mesh); data3.push({ mesh, data });
      });
      this.fields.push(data3);
      this.pois.push({ id: 'field:' + f.name, kind: 'field', name: f.name.toUpperCase(), pos: center, radius: f.radius });
    }
    // stations
    for (const st of def.stations) {
      const b = STATION_BUILDERS[st.kind]();
      b.group.position.fromArray(st.pos); content.add(b.group);
      if (b.update) this.updaters.push(b.update);
      for (const c of b.colliders || []) this.collision.addBody(c.obj, c.spheres);
      this.pois.push({ id: 'station:' + st.name, kind: 'station', name: st.name.toUpperCase(), pos: b.group.position, radius: b.radius, dockable: st.dockable, station: st });
    }
    // jump gates (facing the sector origin)
    for (const gd of def.gates) {
      const dest = SECTORS[gd.to];
      const gate = buildJumpGate(dest.name);
      gate.group.position.fromArray(gd.pos);
      gate.group.lookAt(0, gate.group.position.y, 0);
      content.add(gate.group);
      for (const c of gate.colliders || []) this.collision.addBody(c.obj, c.spheres);
      const normal = new THREE.Vector3(0, 0, 1).applyQuaternion(gate.group.quaternion); // points toward the sector interior
      this.pois.push({ id: 'gate:' + gd.to, kind: 'gate', name: `GATE → ${dest.name.toUpperCase()}`, pos: gate.group.position, radius: gate.radius, to: gd.to, normal });
    }
    this.scene.add(content);
    return def;
  }
  unload() {
    if (!this.content) return;
    this.scene.remove(this.content);
    const seen = new Set();
    this.content.traverse((o) => {
      if (o.geometry && !this.rockGeos.includes(o.geometry)) o.geometry.dispose();
      const m = o.material;
      if (m && !seen.has(m) && !m.userData.shared) {
        seen.add(m);
        for (const k of ['map', 'emissiveMap']) if (m[k] && m[k] !== TEX.hull) m[k].dispose();
        m.dispose();
      }
    });
    if (this.skyTex) this.skyTex.dispose();
    if (this.envRT) this.envRT.dispose();
    this.content = null;
  }
  gateTo(id) { return this.pois.find((p) => p.kind === 'gate' && p.to === id); }
  poi(id) { return this.pois.find((p) => p.id === id); }

  /** Push ships out of asteroids, structures and planets; impacts damage the ship. */
  collide(ships, combat, dt) {
    this.collision.update();
    for (const s of ships) {
      if (!s.alive) continue;
      const sr = s.boundR * 0.45;
      // hull spheres give a much tighter fit than one bounding sphere
      for (const h of s.hitWorld) {
        this.collision.each(h.c, h.r, (c) => {
          const min = c.r + h.r; _v.subVectors(h.c, c.c); const d2 = _v.lengthSq();
          if (d2 > min * min) return true;
          const d = Math.sqrt(d2) || 1; _v.divideScalar(d);
          const push = min - d;
          s.pos.addScaledVector(_v, push); h.c.addScaledVector(_v, push);
          const vn = s.vel.dot(_v);
          if (vn < 0) {
            s.vel.addScaledVector(_v, -vn * 1.35);
            if (s.cruise.engaged) s.cruise.drop('collision');
            if (-vn > 6) combat.applyHit(s, Math.min(900, -vn * 9), _v2.copy(c.c).addScaledVector(_v, c.r), null, 'ram');
          }
          return true;
        });
      }
      for (const p of this.pois) {
        if (p.kind !== 'planet') continue;
        const min = p.radius * 1.02 + sr; _v.subVectors(s.pos, p.pos); const d = _v.length();
        if (d < min) { _v.divideScalar(d); s.pos.addScaledVector(_v, min - d); const vn = s.vel.dot(_v); if (vn < 0) s.vel.addScaledVector(_v, -vn); if (s.cruise.engaged) s.cruise.drop('gravity well'); }
      }
    }
  }
  setPixelRatio(pr) { this.starMat.uniforms.uPR.value = pr; this.dustUniforms.uPR.value = pr; }
  update(dt, cam, shipVel, cruising = false) {
    this.t += dt;
    this.stars.position.copy(cam.position);
    this.sunCore.position.copy(cam.position).addScaledVector(SUN_DIR, 70000);
    this.sunHalo.position.copy(this.sunCore.position);
    this.updateFlare(cam);
    for (const u of this.updaters) u(dt, this.t);
    updateGateShaders(this.t);
    for (const field of this.fields) for (const { mesh, data } of field) {
      for (let i = 0; i < data.length; i++) {
        const a = data[i]; a.ang += a.spin * dt;
        _q.setFromAxisAngle(a.axis, a.ang); _m.compose(a.pos, _q, a.scale); mesh.setMatrixAt(i, _m);
      }
      mesh.instanceMatrix.needsUpdate = true;
    }
    this.dustUniforms.uCam.value.copy(cam.position);
    const sp = shipVel.length();
    this.dustUniforms.uStreak.value.copy(shipVel).multiplyScalar(cruising ? Math.min(0.45, 500 / Math.max(sp, 1)) : 0.45);
    this.dustUniforms.uAlpha.value = cruising ? 0.9 : clamp((sp - 8) / 60, 0, 0.6);
    this.dustUniforms.uDot.value = cruising ? 0 : 0.55;
  }
}
const _m = new THREE.Matrix4();
