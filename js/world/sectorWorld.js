import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { clamp, lerp, canvasTex, boxProjectUVs, worldRand as R } from '../core/utils.js';
import { TEX, factionMaterials } from '../core/assets.js';

export const SUN_DIR = new THREE.Vector3(0.55, 0.32, -0.77).normalize();
const _q = new THREE.Quaternion();

function makeSkyTexture() {
  return canvasTex(2048, 1024, (g, w, h) => {
    g.fillStyle = '#010209'; g.fillRect(0, 0, w, h);
    g.globalCompositeOperation = 'lighter';
    const cols = ['90,60,170', '40,90,180', '170,60,130', '40,150,160', '210,120,70', '70,50,140'];
    const blob = (x, y, r, col, a) => {
      for (const ox of [-w, 0, w]) {
        const gr = g.createRadialGradient(x + ox, y, 0, x + ox, y, r);
        gr.addColorStop(0, `rgba(${col},${a})`); gr.addColorStop(1, `rgba(${col},0)`);
        g.fillStyle = gr; g.fillRect(x + ox - r, y - r, r * 2, r * 2);
      }
    };
    const band = (x, spread) => h * 0.5 + Math.sin(x / w * Math.PI * 2 + 0.8) * h * 0.13 + (R() - 0.5) * h * spread;
    for (let i = 0; i < 220; i++) { const x = R() * w; blob(x, band(x, 0.2), 30 + R() * 200, cols[R() * cols.length | 0], 0.025 + R() * 0.06); }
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

function makeGasGiantTexture() {
  return canvasTex(1024, 512, (g, w, h) => {
    const img = g.createImageData(w, h), d = img.data;
    const pal = [[0, [120, 85, 65]], [0.15, [205, 165, 120]], [0.3, [160, 100, 70]], [0.45, [232, 208, 168]], [0.55, [190, 140, 100]], [0.7, [150, 110, 90]], [0.85, [214, 172, 122]], [1, [110, 80, 64]]];
    const palAt = (t) => {
      t = clamp(t, 0, 1);
      for (let i = 1; i < pal.length; i++) if (t <= pal[i][0]) {
        const a = pal[i - 1], b = pal[i], k = (t - a[0]) / (b[0] - a[0]);
        return [lerp(a[1][0], b[1][0], k), lerp(a[1][1], b[1][1], k), lerp(a[1][2], b[1][2], k)];
      }
      return pal[pal.length - 1][1];
    };
    const TAU = Math.PI * 2;
    for (let y = 0; y < h; y++) {
      const lat = y / h;
      for (let x = 0; x < w; x++) {
        const u = x / w;
        const t = lat + Math.sin(u * TAU * 3 + lat * 22) * 0.012 + Math.sin(u * TAU * 7 + lat * 47) * 0.006 + Math.sin(u * TAU * 13 - lat * 90) * 0.003;
        const c = palAt(t), f = 0.86 + 0.14 * Math.sin(t * 140) * Math.sin(t * 37 + 1);
        const dx = (u - 0.3) * 2.2, dy = (lat - 0.63) * 6, sd = dx * dx + dy * dy, st = sd < 1 ? (1 - sd) * 0.6 : 0;
        const i = (y * w + x) * 4;
        d[i] = clamp(c[0] * f + st * 70, 0, 255); d[i + 1] = clamp(c[1] * f - st * 20, 0, 255); d[i + 2] = clamp(c[2] * f - st * 30, 0, 255); d[i + 3] = 255;
      }
    }
    g.putImageData(img, 0, 0);
  });
}

/** The starting sector: nebula sky, sun, ringed gas giant, moon, asteroid belt, shipyard, space dust. */
export class SectorWorld {
  constructor(scene, renderer) {
    this.scene = scene; this.renderer = renderer; this.t = 0;
    const sky = makeSkyTexture(); sky.mapping = THREE.EquirectangularReflectionMapping;
    scene.background = sky;
    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromEquirectangular(sky).texture; pmrem.dispose();
    const sun = new THREE.DirectionalLight(0xfff0d8, 3.3); sun.position.copy(SUN_DIR).multiplyScalar(1000); scene.add(sun);
    const fill = new THREE.DirectionalLight(0x5a78c0, 0.55); fill.position.set(-0.6, -0.3, 0.7).multiplyScalar(1000); scene.add(fill);
    scene.add(new THREE.HemisphereLight(0x6a80b8, 0x2c2018, 0.5));
    const sunMat = (color, opacity) => new THREE.SpriteMaterial({ map: TEX.glow, color, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity });
    this.sunCore = new THREE.Sprite(sunMat(0xfff1d0, 1)); this.sunCore.scale.setScalar(9000);
    this.sunHalo = new THREE.Sprite(sunMat(0xff9a50, 0.35)); this.sunHalo.scale.setScalar(42000);
    scene.add(this.sunCore, this.sunHalo);
    this.buildStars(); this.buildPlanet(); this.buildAsteroids(); this.buildStation(); this.buildDust();
  }
  buildStars() {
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
  buildPlanet() {
    const Rad = 9000;
    const g = new THREE.Group(); g.position.set(-26000, -5000, -42000); this.planet = g;
    const tex = makeGasGiantTexture(); tex.anisotropy = 4;
    const body = new THREE.Mesh(new THREE.SphereGeometry(Rad, 72, 48), new THREE.MeshStandardMaterial({ map: tex, roughness: 1, metalness: 0 }));
    body.rotation.z = 0.25; g.add(body); this.planetBody = body;
    g.add(new THREE.Mesh(new THREE.SphereGeometry(Rad * 1.04, 72, 48), new THREE.ShaderMaterial({
      uniforms: { uColor: { value: new THREE.Color(1.0, 0.72, 0.45) }, uSun: { value: SUN_DIR } },
      vertexShader: `varying vec3 vN; varying vec3 vW; void main(){ vN=normalize(mat3(modelMatrix)*normal); vec4 w=modelMatrix*vec4(position,1.0); vW=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }`,
      fragmentShader: `uniform vec3 uColor; uniform vec3 uSun; varying vec3 vN; varying vec3 vW;
        void main(){ vec3 v=normalize(cameraPosition-vW); float rim=1.0-max(dot(vN,v),0.0); float a=pow(rim,3.5)*1.5;
        float l=clamp(dot(vN,uSun)*0.9+0.3,0.0,1.0); gl_FragColor=vec4(uColor,a*l); }`,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    })));
    const inner = Rad * 1.4, outer = Rad * 2.35;
    const rg = new THREE.RingGeometry(inner, outer, 180, 1);
    const p = rg.attributes.position, uv = rg.attributes.uv;
    for (let i = 0; i < p.count; i++) uv.setXY(i, (Math.hypot(p.getX(i), p.getY(i)) - inner) / (outer - inner), 0.5);
    const ringTex = canvasTex(1024, 4, (gg, w, h) => {
      for (let x = 0; x < w; x++) {
        const t = x / w; let a = 0.35 + 0.35 * Math.sin(t * 60) * Math.sin(t * 13 + 1) + (R() - 0.5) * 0.35;
        if (t > 0.42 && t < 0.47) a *= 0.08; if (t < 0.04 || t > 0.97) a *= 0.3;
        const c = 180 + 50 * Math.sin(t * 9);
        gg.fillStyle = `rgba(${c | 0},${(c * 0.88) | 0},${(c * 0.74) | 0},${clamp(a, 0, 0.95)})`; gg.fillRect(x, 0, 1, h);
      }
    });
    const ring = new THREE.Mesh(rg, new THREE.MeshStandardMaterial({ map: ringTex, transparent: true, side: THREE.DoubleSide, depthWrite: false, roughness: 1, metalness: 0 }));
    ring.rotation.x = -Math.PI / 2 + 0.32; ring.rotation.y = 0.18; g.add(ring);
    this.scene.add(g);
    const moonTex = canvasTex(512, 256, (gg, w, h) => {
      gg.fillStyle = '#8a8580'; gg.fillRect(0, 0, w, h);
      for (let i = 0; i < 400; i++) {
        const r = Math.pow(R(), 3) * 26 + 1;
        gg.fillStyle = `rgba(${R() < 0.5 ? '40,38,36' : '200,195,190'},${0.08 + R() * 0.2})`;
        gg.beginPath(); gg.arc(R() * w, R() * h, r, 0, 7); gg.fill();
      }
    });
    const moon = new THREE.Mesh(new THREE.SphereGeometry(1500, 40, 28), new THREE.MeshStandardMaterial({ map: moonTex, roughness: 0.95 }));
    moon.position.set(9000, 3200, -24000); this.scene.add(moon);
  }
  buildAsteroids() {
    this.asteroids = [];
    const center = new THREE.Vector3(2600, -150, -4200);
    [180, 150, 120].forEach((count, vi) => {
      const geo = new THREE.IcosahedronGeometry(1, 2);
      const p = geo.attributes.position; const s1 = vi * 1.7 + 0.3, s2 = vi * 2.3 + 1.1;
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
        const d = 1 + 0.28 * Math.sin(2.6 * x + s1) * Math.sin(2.2 * y + s2) * Math.sin(3.1 * z + s1) + 0.12 * Math.sin(7.3 * x + s2) * Math.sin(6.1 * z) + 0.06 * Math.sin(13 * y + s1);
        p.setXYZ(i, x * d, y * d * 0.85, z * d);
      }
      geo.computeVertexNormals();
      const mat = new THREE.MeshStandardMaterial({ color: [0x6e655c, 0x5a5550, 0x7a6a58][vi], roughness: 0.95, metalness: 0.05, flatShading: true });
      const mesh = new THREE.InstancedMesh(geo, mat, count);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      const data = [];
      for (let i = 0; i < count; i++) {
        const a = R() * Math.PI * 2, r = Math.sqrt(R()) * 2200, big = R() < 0.06, sc = big ? 60 + R() * 80 : 4 + R() * 30;
        data.push({
          pos: new THREE.Vector3(center.x + Math.cos(a) * r, center.y + (R() - 0.5) * (big ? 300 : 700), center.z + Math.sin(a) * r * 0.8),
          scale: new THREE.Vector3(sc * (0.7 + R() * 0.6), sc * (0.6 + R() * 0.5), sc * (0.7 + R() * 0.7)),
          axis: new THREE.Vector3(R() - 0.5, R() - 0.5, R() - 0.5).normalize(),
          spin: (R() - 0.5) * 0.5 * (big ? 0.2 : 1), ang: R() * 6,
        });
      }
      this.asteroids.push({ mesh, data }); this.scene.add(mesh);
    });
    this.asteroidMatrix = new THREE.Matrix4();
  }
  buildStation() {
    const parts = [], wins = [];
    parts.push(new THREE.TorusGeometry(380, 22, 10, 72));
    const hub = new THREE.CylinderGeometry(60, 60, 170, 20); hub.rotateX(Math.PI / 2); parts.push(hub);
    for (let i = 0; i < 4; i++) { const s = new THREE.BoxGeometry(14, 330, 14); s.translate(0, 215, 0); s.rotateZ(i * Math.PI / 2 + Math.PI / 4); parts.push(s); }
    const spire = new THREE.CylinderGeometry(12, 12, 620, 10); spire.rotateX(Math.PI / 2); parts.push(spire);
    for (const s of [-1, 1]) {
      const arm = new THREE.BoxGeometry(34, 34, 140); arm.translate(0, 0, s * 150); parts.push(arm);
      const dock = new THREE.BoxGeometry(160, 10, 60); dock.translate(0, 0, s * 210); parts.push(dock);
      const panel = new THREE.BoxGeometry(260, 2, 80); panel.translate(0, 0, s * 300); panel.rotateZ(0.6); parts.push(panel);
    }
    wins.push(new THREE.TorusGeometry(402.4, 1.3, 4, 120), new THREE.TorusGeometry(357.6, 1.3, 4, 120));
    const hubWin = new THREE.CylinderGeometry(60.4, 60.4, 3, 20, 1, true); hubWin.rotateX(Math.PI / 2); wins.push(hubWin);
    const geo = mergeGeometries(parts); boxProjectUVs(geo, 40);
    const mats = factionMaterials('aegis');
    const g = new THREE.Group();
    this.stationSpin = new THREE.Group();
    this.stationSpin.add(new THREE.Mesh(geo, mats.hull), new THREE.Mesh(mergeGeometries(wins), mats.window));
    g.add(this.stationSpin);
    g.position.set(-2600, 250, -3300); g.rotation.set(0.25, 0.7, 0);
    this.station = g; this.scene.add(g);
  }
  buildDust() {
    const N = 700, BOX = 1400;
    const pos = new Float32Array(N * 3); for (let i = 0; i < N * 3; i++) pos[i] = R() * BOX;
    this.dustUniforms = {
      uCam: { value: new THREE.Vector3() }, uBox: { value: BOX }, uStreak: { value: new THREE.Vector3() },
      uPR: { value: this.renderer.getPixelRatio() }, uAlpha: { value: 0 },
    };
    const vs = `attribute float aEnd; uniform vec3 uCam; uniform float uBox; uniform vec3 uStreak; uniform float uPR; varying float vA;
      void main(){ vec3 p=mod(position-uCam+uBox*0.5,uBox)-uBox*0.5+uCam; p-=uStreak*aEnd;
        vec4 mv=modelViewMatrix*vec4(p,1.0); float d=length(mv.xyz); vA=smoothstep(uBox*0.5,uBox*0.12,d)*smoothstep(8.0,40.0,d);
        gl_Position=projectionMatrix*mv; gl_PointSize=1.6*uPR; }`;
    const pg = new THREE.BufferGeometry();
    pg.setAttribute('position', new THREE.BufferAttribute(pos, 3)); pg.setAttribute('aEnd', new THREE.BufferAttribute(new Float32Array(N), 1));
    const pts = new THREE.Points(pg, new THREE.ShaderMaterial({
      uniforms: this.dustUniforms, vertexShader: vs,
      fragmentShader: `varying float vA; void main(){ gl_FragColor=vec4(0.75,0.85,1.0,vA*0.55); }`, transparent: true, depthWrite: false,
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
  setPixelRatio(pr) { this.starMat.uniforms.uPR.value = pr; this.dustUniforms.uPR.value = pr; }
  update(dt, cam, shipVel) {
    this.t += dt;
    this.stars.position.copy(cam.position);
    this.sunCore.position.copy(cam.position).addScaledVector(SUN_DIR, 70000);
    this.sunHalo.position.copy(this.sunCore.position);
    this.planetBody.rotation.y += dt * 0.004;
    this.stationSpin.rotation.z += dt * 0.03;
    for (const { mesh, data } of this.asteroids) {
      for (let i = 0; i < data.length; i++) {
        const a = data[i]; a.ang += a.spin * dt;
        _q.setFromAxisAngle(a.axis, a.ang); this.asteroidMatrix.compose(a.pos, _q, a.scale); mesh.setMatrixAt(i, this.asteroidMatrix);
      }
      mesh.instanceMatrix.needsUpdate = true;
    }
    this.dustUniforms.uCam.value.copy(cam.position);
    this.dustUniforms.uStreak.value.copy(shipVel).multiplyScalar(0.45);
    this.dustUniforms.uAlpha.value = clamp((shipVel.length() - 8) / 60, 0, 0.6);
  }
}
