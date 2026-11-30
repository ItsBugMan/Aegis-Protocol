import * as THREE from 'three';
import { clamp, canvasTex, mulberry32, worldRand } from '../core/utils.js';
import { TEX } from '../core/assets.js';
import { SECTORS, AU } from '../galaxy/galaxy.js';
import { buildPlanet } from './planets.js';
import { STATION_BUILDERS, buildJumpGate, updateGateShaders } from './structures.js';
import { CollisionWorld } from './collision.js';
import { Terrain, surfaceProfile, SURF } from './terrain.js';
import { Atmosphere, pickWeather, WEATHER, ATMO } from './atmosphere.js';
import { PlanetTerrain } from './planetTerrain.js';
import { buildColony } from './colony.js';
import { Q } from '../core/quality.js';
import { Lensflare, LensflareElement } from 'three/addons/objects/Lensflare.js';

/** Live sun direction for the current sector (shared by atmosphere shaders). */
export const SUN_DIR = new THREE.Vector3(0.55, 0.32, -0.77).normalize();
const _q = new THREE.Quaternion(), _v = new THREE.Vector3(), _v2 = new THREE.Vector3();
const hashName = (s) => { let h = 2166136261; for (const ch of s) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };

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
    // far pass: the star, the planets and the sky render first with their own depth range (see RenderPipeline)
    this.farScene = new THREE.Scene();
    this.farSun = new THREE.DirectionalLight(0xfff0d8, 3.3); this.farHemi = new THREE.HemisphereLight(0x405070, 0x101010, 0.35);
    this.farScene.add(this.farSun, this.farSun.target, this.farHemi, this.sunCore, this.sunHalo);
    this.farNear = 5; this.farFar = 4e7;
    this.O = new THREE.Vector3();            // system coordinates of the scene origin (floating origin)
    this.rockGeos = makeRockGeometries();
    this.buildStars(); this.buildDust();
    this.farScene.add(this.stars);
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
    if (Q.flare) {
      const flareTex = TEX.glow, ring = TEX.ring;
      this.flare = new Lensflare();
      this.flare.addElement(new LensflareElement(flareTex, 380, 0, new THREE.Color(1.2, 1.1, 1.0)));
      this.flare.addElement(new LensflareElement(ring, 120, 0.25, new THREE.Color(0.25, 0.35, 0.5)));
      this.flare.addElement(new LensflareElement(flareTex, 70, 0.5, new THREE.Color(0.3, 0.45, 0.35)));
      this.flare.addElement(new LensflareElement(ring, 220, 0.8, new THREE.Color(0.2, 0.25, 0.4)));
      this.flare.addElement(new LensflareElement(flareTex, 40, 1.0, new THREE.Color(0.5, 0.3, 0.2)));
      this.sunCore.add(this.flare);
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
      uniforms: { uPR: { value: this.renderer.getPixelRatio() }, uAlpha: { value: 1 }, uDip: { value: -2 } },
      vertexShader: `attribute vec3 aColor; attribute float aSize; uniform float uPR; varying vec3 vC; varying float vY;
        void main(){ vC=aColor; vY=normalize(position).y; vec4 mv=modelViewMatrix*vec4(position,1.0); gl_Position=projectionMatrix*mv; gl_PointSize=max(aSize*uPR,1.0); }`,
      fragmentShader: `uniform float uAlpha, uDip; varying vec3 vC; varying float vY; void main(){ vec2 c=gl_PointCoord-0.5; float a=1.0-smoothstep(0.15,0.5,length(c)); gl_FragColor=vec4(vC,a*uAlpha*smoothstep(uDip+0.01,uDip+0.05,vY)); }`,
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
    if (this.onBeforeLoad) this.onBeforeLoad(def);
    const R = mulberry32(def.seed);
    const content = new THREE.Group(); content.name = 'sector:' + id; this.content = content;
    const far = new THREE.Group(); far.name = 'far:' + id; this.farContent = far;
    this.farScene.add(this.stars); this.stars.visible = true; this.stars.scale.setScalar(1);
    this.hub = new THREE.Vector3().fromArray(def.hub || [0, 0, 0]);
    this.O.copy(this.hub);                                    // start the floating origin at the inhabited hub
    content.position.copy(this.O).negate();
    // sky + environment
    const sky = makeSkyTexture(def.sky, R); sky.mapping = THREE.EquirectangularReflectionMapping;
    this.farScene.background = sky; this.scene.background = null; this.skyTex = sky;
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.envRT = pmrem.fromEquirectangular(sky); this.scene.environment = this.envRT.texture; this.farScene.environment = this.envRT.texture; pmrem.dispose();
    // the star: a real body at the system origin, plus its glare sprites
    this.sun.color.setHex(def.sun.color); this.sun.intensity = def.sun.intensity; this.farSun.color.setHex(def.sun.color); this.farSun.intensity = def.sun.intensity * 1.1;
    this.hemi.color.setHex(0x7a90c8); this.hemi.groundColor.setHex(0x3c3028); this.hemi.intensity = 0.9; this.sunHalo.material.opacity = 0.5;
    this.sunCore.visible = this.sunHalo.visible = true;
    this.fill.color.setHex(def.sun.fill); this.fill.intensity = 0.9;
    this.sunCore.material.color.setHex(def.sun.glow).multiplyScalar(4); this.sunHalo.material.color.setHex(def.sun.halo).multiplyScalar(0.8);
    this.starR = def.starR || 8.7e7;
    this.starBody = new THREE.Mesh(new THREE.SphereGeometry(1, 64, 32), new THREE.MeshBasicMaterial({ color: new THREE.Color(def.sun.glow).multiplyScalar(6) }));
    far.add(this.starBody);
    this.pois = []; this.rocks = []; this.fields = []; this.updaters = []; this.farBodies = []; this.occludable = [];
    this.collision.clear();
    const poi = (o, sys) => { o.sys = sys.clone(); o.pos = sys.clone().sub(this.O); this.pois.push(o); return o; };
    // planets (far pass, true size, true orbital distance)
    for (const p of def.planets) {
      const { group, body } = buildPlanet(p, R, SUN_DIR);
      far.add(group);
      this.updaters.push((dt) => { body.rotation.y += dt * 0.004; });
      const sys = new THREE.Vector3().fromArray(p.pos);
      this.farBodies.push({ group, sys, radius: p.radius });
      poi({ id: 'planet:' + p.name, kind: 'planet', name: p.name.toUpperCase(), radius: p.radius, planet: p, landable: !!p.landable, colony: p.colony || null }, sys);
    }
    const planetBy = (name) => def.planets.find((q) => q.name === name);
    const hubPt = (arr) => new THREE.Vector3().fromArray(arr).add(this.hub);
    // asteroid fields: each its own group so instance matrices stay small numbers
    const rockCols = id === 'cinder' ? [0x4a3f38, 0x3a3330, 0x5a4636] : id === 'halcyon' ? [0x8a929a, 0x707880, 0x9aa4ae] : [0x6e655c, 0x5a5550, 0x7a6a58];
    for (const f of def.fields) {
      const center = hubPt(f.center), per = Math.ceil(f.count / 3);
      const fg = new THREE.Group(); fg.position.copy(center); content.add(fg); this.occludable.push({ obj: fg, r: f.radius });
      const data3 = [];
      this.rockGeos.forEach((geo, vi) => {
        const mat = new THREE.MeshStandardMaterial({ color: rockCols[vi], roughness: 0.95, metalness: 0.05, flatShading: true });
        const mesh = new THREE.InstancedMesh(geo, mat, per); mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        mesh.castShadow = mesh.receiveShadow = Q.shadows;
        const data = [];
        for (let i = 0; i < per; i++) {
          const a = R() * Math.PI * 2, r = Math.sqrt(R()) * f.radius, big = R() < 0.06, sc = big ? 60 + R() * 80 : 4 + R() * 30;
          const d = {
            pos: new THREE.Vector3(Math.cos(a) * r, (R() - 0.5) * (big ? f.flat * 0.4 : f.flat), Math.sin(a) * r * 0.8),
            scale: new THREE.Vector3(sc * (0.7 + R() * 0.6), sc * (0.6 + R() * 0.5), sc * (0.7 + R() * 0.7)),
            axis: new THREE.Vector3(R() - 0.5, R() - 0.5, R() - 0.5).normalize(),
            spin: (R() - 0.5) * 0.5 * (big ? 0.2 : 1), ang: R() * 6,
          };
          data.push(d);
          this.collision.addRock(d.pos.clone().add(center).sub(this.O), (d.scale.x + d.scale.y + d.scale.z) / 3 * 0.85);
        }
        fg.add(mesh); data3.push({ mesh, data });
      });
      this.fields.push(data3);
      poi({ id: 'field:' + f.name, kind: 'field', name: f.name.toUpperCase(), radius: f.radius }, center);
    }
    // stations: around the hub (cloud cities ride their gas giant)
    for (const st of def.stations) {
      const b = STATION_BUILDERS[st.kind](st.faction);
      let sys;
      if (st.kind === 'cloudCity') {
        const g = (st.near && planetBy(st.near)) || def.planets.find((q) => q.type === 'gas') || def.planets[0];
        const gp = new THREE.Vector3().fromArray(g.pos), out = gp.clone().negate().normalize().applyAxisAngle(new THREE.Vector3(0, 1, 0), 0.5 + (st.name.length % 5) * 0.2);
        sys = gp.addScaledVector(out, g.radius * 1.06).add(new THREE.Vector3().fromArray(st.pos).multiplyScalar(0.3));
      } else sys = hubPt(st.pos);
      b.group.position.copy(sys); content.add(b.group); this.occludable.push({ obj: b.group, r: b.radius });
      if (b.update) this.updaters.push(b.update);
      for (const c of b.colliders || []) this.collision.addBody(c.obj, c.spheres);
      poi({ id: 'station:' + st.name, kind: 'station', name: st.name.toUpperCase(), radius: b.radius, dockable: st.dockable, station: st, faction: st.faction }, sys);
    }
    // jump gates: out past the last planet, facing the star
    for (const gd of def.gates) {
      const dest = SECTORS[gd.to];
      const gate = buildJumpGate(dest.name);
      const sys = new THREE.Vector3().fromArray(gd.pos);
      gate.group.position.copy(sys);
      gate.group.rotation.set(0, Math.atan2(-sys.x, -sys.z), 0);
      content.add(gate.group); this.occludable.push({ obj: gate.group, r: gate.radius });
      for (const c of gate.colliders || []) this.collision.addBody(c.obj, c.spheres);
      const normal = new THREE.Vector3(0, 0, 1).applyQuaternion(gate.group.quaternion); // points toward the star
      poi({ id: 'gate:' + gd.to, kind: 'gate', name: `GATE → ${dest.name.toUpperCase()}`, radius: gate.radius, to: gd.to, normal }, sys);
    }
    this.scene.add(content); this.farScene.add(far);
    content.updateMatrixWorld(true);
    return def;
  }
  /**
   * Is the scene point `p` (with radius r) hidden behind a planet or the star, seen from `eye`? Planets and stars
   * render in their own pass, so anything in the main pass has to be culled against them explicitly.
   */
  occluded(eye, p, r = 0) {
    if (this.terrain || !this.def) return false;
    _oa.subVectors(p, eye); const L = _oa.length(); if (L < 1) return false; _oa.divideScalar(L);
    const test = (c, R) => {
      _ob.subVectors(c, eye); const t = _ob.dot(_oa); if (t <= 0 || t - R > L) return false;   // body behind the eye or past the target
      const d2 = _ob.lengthSq() - t * t; if (d2 > (R - r) * (R - r)) return false;             // ray misses (allow the object's own size at the limb)
      return t - Math.sqrt(Math.max(0, R * R - d2)) < L - r;                                    // body surface comes before the target
    };
    for (const q of this.pois) if (q.kind === 'planet' && test(q.pos, q.radius)) return true;
    return test(_oc.copy(this.O).negate(), this.starR);
  }
  /**
   * If a planet sits across the straight line from `from` to `to`, return a waypoint just over its limb
   * (on the side the line already passes) so the flight path clears it; else null. `skipId` ignores the
   * destination planet itself.
   */
  routeVia(from, to, skipId = null, out = new THREE.Vector3()) {
    if (this.terrain || !this.def) return null;
    let best = null, bestT = Infinity;
    _oa.subVectors(to, from); const L = _oa.length(); if (L < 1) return null; _oa.divideScalar(L);
    for (const q of this.pois) {
      if (q.kind !== 'planet' || q.id === skipId) continue;
      _ob.subVectors(q.pos, from); const t = _ob.dot(_oa);
      if (t <= 0 || t >= L) continue;
      const d2 = _ob.lengthSq() - t * t, clear = q.radius * 1.12;
      if (d2 < clear * clear && t < bestT) { bestT = t; best = q; }
    }
    if (!best) return null;
    // closest point of the line to the centre, pushed out past the limb
    _oc.copy(from).addScaledVector(_oa, bestT).sub(best.pos);
    if (_oc.lengthSq() < 1) _oc.set(-_oa.z, 0, _oa.x);                    // dead-centre: go round sideways
    return out.copy(best.pos).addScaledVector(_oc.normalize(), best.radius * 1.8);   // wide enough that cruise isn't throttled by the planet
  }
  /** Hide stations, gates and belts that are behind a planet. */
  cullOccluded(eye) {
    for (const o of this.occludable) { o.obj.getWorldPosition(_od); o.obj.visible = !this.occluded(eye, _od, o.r); }
  }
  /** Scene position of a point given in hub-local coordinates (the compact layout around the main world). */
  fromHub(arr, out = new THREE.Vector3()) { return out.fromArray(arr).add(this.hub).sub(this.O); }
  /**
   * Space floating origin: move the scene origin by `delta` (scene coords). Shifts everything this world owns;
   * the caller shifts ships, effects and its own positions by -delta.
   */
  shiftOrigin(delta) {
    this.O.add(delta);
    if (this.content) { this.content.position.copy(this.O).negate(); this.content.updateMatrixWorld(true); }
    for (const p of this.pois) p.pos.sub(delta);
    this.collision.transformRocks((v) => v.sub(delta));
  }
  /**
   * Supercruise speed limit at a scene position: proportional to the distance from the nearest star or
   * planet surface (and to the distance left to the destination), from 1.4 km/s up to ~600 c.
   */
  cruiseCap(pos, target = null) {
    if (this.terrain || !this.def) return 1400;
    let d = pos.distanceTo(_v.copy(this.O).negate()) - this.starR;
    for (const p of this.pois) {
      if (p.kind === 'planet') d = Math.min(d, pos.distanceTo(p.pos) - p.radius);
      else if (p.kind === 'station' || p.kind === 'gate') d = Math.min(d, Math.max(4000, pos.distanceTo(p.pos) - p.radius - 4000) * 3);
    }
    let cap = Math.min(2.2e10, Math.max(1400, d * 0.7));
    if (target) cap = Math.min(cap, pos.distanceTo(target) * 0.8 + 1400);
    return cap;
  }
  unload() {
    if (this.terrain) { this.terrain.dispose(); this.terrain = null; }
    if (this.atmo) { this.atmo.dispose(); this.atmo = null; }
    this.surface = null; this.planetRoot = null; this.scene.fog = null; this.stars.visible = true; this.collision.ground = null;
    if (this.farContent) {
      this.farScene.remove(this.farContent);
      this.farContent.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material && !o.material.userData.shared) { for (const k of ['map', 'emissiveMap', 'normalMap']) if (o.material[k]) o.material[k].dispose(); o.material.dispose(); } });
      this.farContent = null; this.farBodies = []; this.starBody = null;
    }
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
  /* ---------------- planet surfaces ---------------- */
  /**
   * Replace the sector with a planet's surface. The sector def stays current (system id, owner).
   * opts: { colony, outpost: { faction } } — outpost builds a small pirate den on an uncolonized world.
   * Returns { site, batterySpots[], entry { pos, yaw } }.
   */
  loadSurface(p, opts = {}) {
    this.unload();
    this.farNear = 5; this.farFar = 4e7;
    const def = this.def, seed = hashName(p.name), R = mulberry32(seed ^ 0xabc);
    const prof = surfaceProfile(p);
    const content = new THREE.Group(); content.name = 'surface:' + p.name; this.content = content;
    this.pois = []; this.rocks = []; this.fields = []; this.updaters = [];
    this.collision.clear();
    const settled = opts.colony || opts.outpost;
    const size = opts.colony ? opts.colony.size : 1;
    const site = { x: (R() - 0.5) * 5000, z: (R() - 0.5) * 5000 - 1500, r: settled ? 700 + size * 420 : 800 };
    const terrain = this.terrain = new PlanetTerrain(p, seed, settled ? site : null, this.renderer);
    if (!settled) site.h = terrain.heightAt(site.x, site.z);
    content.add(terrain.group);
    // everything fixed to the ground (cities, pads) hangs off planetRoot, which follows the floating origin
    const planetRoot = this.planetRoot = new THREE.Group(); planetRoot.matrixAutoUpdate = false; content.add(planetRoot);
    const heightAt = (x, z) => terrain.heightAt(x, z);
    this.collision.ground = heightAt;
    // sun, sky, haze, clouds and weather
    SUN_DIR.fromArray(def.sun.dir); SUN_DIR.y = Math.max(0.42, Math.abs(SUN_DIR.y)); SUN_DIR.normalize();
    this.sun.position.copy(SUN_DIR).multiplyScalar(1000);
    this.sun.intensity = prof.atmo ? def.sun.intensity * 1.05 : def.sun.intensity;
    this.hemi.color.set(prof.atmo ? prof.horizon : 0x40485a); this.hemi.groundColor.setHex(prof.hemiG); this.hemi.intensity = prof.atmo ? 1.0 : 0.5;
    this.fill.intensity = prof.atmo ? 0.4 : 0.25;
    for (const m of [this.sunCore.material, this.sunHalo.material]) m.fog = false;
    this.sunCore.visible = this.sunHalo.visible = !prof.atmo;     // the sky shader draws its own sun
    const weather = opts.weather || (prof.atmo ? pickWeather(prof.kind) : 'none');
    this.atmo = new Atmosphere(this.scene, prof.atmo ? prof.kind : 'airless', weather, { sun: this.sun, hemi: this.hemi, fill: this.fill }, SUN_DIR, seed);
    ATMO.curve.value = 1 / (2 * terrain.R);      // true horizon for sky, clouds and stars
    let sky;
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const envScene = this.atmo.envScene();
    this.scene.add(this.stars); this.stars.scale.setScalar(1); this.farScene.background = null;
    if (envScene) {
      this.scene.background = new THREE.Color(prof.haze); this.skyTex = null; this.stars.visible = false;
      this.envRT = pmrem.fromScene(envScene, 0.02, 0.1, 1000);
    } else {
      sky = makeSkyTexture(def.sky, mulberry32(def.seed)); sky.mapping = THREE.EquirectangularReflectionMapping;
      this.scene.background = sky; this.skyTex = sky;
      this.envRT = pmrem.fromEquirectangular(sky);
    }
    this.scene.environment = this.envRT.texture; pmrem.dispose();
    // settlement
    let spots = [];
    if (settled) {
      const colony = opts.colony || { faction: opts.outpost.faction, name: `${p.name.replace(/ \(uncharted\)/, '')} Outpost`, size: 1, pirate: true };
      const c = buildColony({ colony, prof, site, heightAt, collision: this.collision, seed });
      planetRoot.add(c.group); this.pois.push(...c.pois); spots = c.batterySpots; this.updaters.push(c.update);
    }
    this.scene.add(content);
    const center = new THREE.Vector3(site.x, site.h, site.z);
    this.surface = { planet: p, prof, site, center, spots, weather, weatherName: WEATHER[weather].name, radiusKm: terrain.R / 125 };
    // entry: come in low over the horizon, heading for the settlement
    const a = R() * Math.PI * 2, ex = site.x + Math.cos(a) * 4800, ez = site.z + Math.sin(a) * 4800;
    const entry = { pos: new THREE.Vector3(ex, heightAt(ex, ez) + 1400, ez), yaw: Math.atan2(-(site.x - ex), -(site.z - ez)) };
    return { site, center, batterySpots: spots, entry, prof, weather, weatherName: WEATHER[weather].name, radiusKm: terrain.R / 125 };
  }
  groundAt(x, z) { return this.terrain ? this.terrain.heightAt(x, z) : -Infinity; }
  /** Local-frame Y at altitude `alt` above the planet's mean radius (true curvature). */
  sphereY(x, z, alt) { return this.terrain ? this.terrain.sphereY(x, z, alt) : alt; }
  /**
   * Floating origin on a true-scale planet: when (x, z) is far from the frame origin, rotate the world about
   * the planet's centre so the origin sits under (x, z) again. Moves everything this world owns; returns a
   * transform { point(v), dir(v) } for the caller's objects, or null if nothing happened.
   */
  rebase(x, z, threshold = 6000) {
    if (!this.terrain || Math.hypot(x, z) < threshold) return null;
    const { q, C } = this.terrain.rebase(x, z);
    const T = { q, C, point: (v) => v.add(C).applyQuaternion(q).sub(C), dir: (v) => v.applyQuaternion(q) };
    const M = new THREE.Matrix4().makeTranslation(-C.x, -C.y, -C.z).multiply(new THREE.Matrix4().makeRotationFromQuaternion(q)).multiply(new THREE.Matrix4().makeTranslation(C.x, C.y, C.z));
    this.planetRoot.matrix.premultiply(M); this.planetRoot.matrixWorldNeedsUpdate = true;
    const seen = new Set();
    const pt = (v) => { if (v && !seen.has(v)) { seen.add(v); T.point(v); } };
    for (const poi of this.pois) pt(poi.pos);
    this.collision.transformRocks(pt);
    if (this.surface) { pt(this.surface.center); for (const v of this.surface.spots) pt(v); }
    return T;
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
      if (this.terrain && !s.bp.static && !s.inTransit) {
        for (const h of s.hitWorld) {
          const g = this.terrain.heightAt(h.c.x, h.c.z), pen = g - (h.c.y - h.r);
          if (pen <= 0) continue;
          s.pos.y += pen; for (const k of s.hitWorld) k.c.y += pen;
          this.terrain.normalAt(h.c.x, h.c.z, _v);
          const vn = s.vel.dot(_v);
          if (vn < 0) {
            s.vel.addScaledVector(_v, -vn * 1.25);
            if (s.cruise.engaged) s.cruise.drop('collision');
            if (-vn > 9) combat.applyHit(s, Math.min(900, -vn * 8), _v2.set(h.c.x, g, h.c.z), null, 'ram');
          }
        }
      }
      for (const p of this.pois) {
        if (p.kind !== 'planet') continue;
        const min = p.radius * 1.02 + sr; _v.subVectors(s.pos, p.pos); const d = _v.length();
        if (d < min) { _v.divideScalar(d); s.pos.addScaledVector(_v, min - d); const vn = s.vel.dot(_v); if (vn < 0) s.vel.addScaledVector(_v, -vn); if (s.cruise.engaged) s.cruise.drop('gravity well'); }
      }
    }
  }
  /** Star direction, lighting and far-pass placement for true-scale bodies. */
  updateFar(cam) {
    const LIM = 2e7;
    // star at the system origin
    _v.copy(this.O).negate();                                   // star in scene coordinates
    SUN_DIR.copy(_v).sub(cam.position).normalize();
    if (!Q.shadows) this.sun.position.copy(SUN_DIR).multiplyScalar(1000);
    this.fill.position.copy(SUN_DIR).multiplyScalar(-1000).setY(-300);
    this.farSun.position.copy(SUN_DIR).multiplyScalar(1000); this.farSun.target.position.set(0, 0, 0);
    let nearest = Infinity;
    const place = (obj, sys, r) => {
      _v2.copy(sys).sub(this.O).sub(cam.position);               // relative to the camera (double precision)
      const D = _v2.length(); nearest = Math.min(nearest, D - r);
      if (D > LIM) { const k = LIM / D; obj.position.copy(cam.position).addScaledVector(_v2, k); obj.scale.setScalar(k); }
      else { obj.position.copy(cam.position).add(_v2); obj.scale.setScalar(1); }
      return obj.scale.x;
    };
    _sys.set(0, 0, 0);
    const k = place(this.starBody, _sys, this.starR); this.starBody.scale.multiplyScalar(this.starR);
    this.sunCore.position.copy(this.starBody.position); this.sunHalo.position.copy(this.starBody.position);
    this.sunCore.scale.setScalar(this.starR * k * 5); this.sunHalo.scale.setScalar(this.starR * k * 22);
    for (const b of this.farBodies) place(b.group, b.sys, b.radius);
    // depth range of the far pass hugs whatever is nearest
    this.farNear = Math.min(1e6, Math.max(2, nearest * 0.5)); this.farFar = LIM * 1.5;
    this.stars.scale.setScalar((this.farFar * 0.9) / 60000);      // star field sits behind every planet and the sun
  }
  setPixelRatio(pr) { this.starMat.uniforms.uPR.value = pr; this.dustUniforms.uPR.value = pr; }
  update(dt, cam, shipVel, cruising = false) {
    this.t += dt;
    if (this.terrain) this.terrain.update(cam, this.t);
    if (this.atmo) this.atmo.update(dt, this.t, cam, this.terrain ? (x, z) => this.terrain.heightAt(x, z) : null);
    if (this.atmo && this.atmo.sky) {   // stars come out as you climb out of the atmosphere
      const k = Math.min(1, Math.max(0, (cam.position.y - 3000) / 8000));
      this.starMat.uniforms.uAlpha.value = k; this.stars.visible = k > 0.01;
      this.starMat.uniforms.uDip.value = -Math.sqrt(2 * Math.max(0, cam.position.y) / this.terrain.R);
    } else { this.starMat.uniforms.uAlpha.value = 1; this.starMat.uniforms.uDip.value = this.terrain ? -Math.sqrt(2 * Math.max(0, cam.position.y) / this.terrain.R) : -2; }
    this.stars.position.copy(cam.position);
    if (this.terrain) {
      this.sunCore.position.copy(cam.position).addScaledVector(SUN_DIR, 70000); this.sunHalo.position.copy(this.sunCore.position);
      this.sunCore.scale.setScalar(9000); this.sunHalo.scale.setScalar(42000);
    } else if (this.def) this.updateFar(cam);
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
    this.dustUniforms.uDot.value = cruising ? 0 : clamp(0.08 + sp / 300, 0.08, 0.45);   // faint at rest (reads as stars over planets otherwise), clearer as you move
  }
}
const _m = new THREE.Matrix4(), _sys = new THREE.Vector3(), _oa = new THREE.Vector3(), _ob = new THREE.Vector3(), _oc = new THREE.Vector3(), _od = new THREE.Vector3();
