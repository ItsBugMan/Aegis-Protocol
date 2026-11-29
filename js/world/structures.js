import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { boxProjectUVs } from '../core/utils.js';
import { factionMaterials } from '../core/assets.js';
import { ringSpheres, lineSpheres } from './collision.js';

const shadowAll = (g) => g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });

/* Procedural stations and jump gates. Each builder returns { group, spin?, radius, update?(dt,t) } */

function merged(parts, uvScale = 40) { const g = mergeGeometries(parts); boxProjectUVs(g, uvScale); return g; }
const cylZ = (r1, r2, h, s) => { const g = new THREE.CylinderGeometry(r1, r2, h, s); g.rotateX(Math.PI / 2); return g; };

export function buildShipyard(faction = 'aegis') {
  const mats = factionMaterials(faction);
  const parts = [], wins = [];
  parts.push(new THREE.TorusGeometry(380, 22, 10, 72));
  parts.push(cylZ(60, 60, 170, 20));
  for (let i = 0; i < 4; i++) { const s = new THREE.BoxGeometry(14, 330, 14); s.translate(0, 215, 0); s.rotateZ(i * Math.PI / 2 + Math.PI / 4); parts.push(s); }
  parts.push(cylZ(12, 12, 620, 10));
  for (const s of [-1, 1]) {
    const arm = new THREE.BoxGeometry(34, 34, 140); arm.translate(0, 0, s * 150); parts.push(arm);
    const dock = new THREE.BoxGeometry(160, 10, 60); dock.translate(0, 0, s * 210); parts.push(dock);
    const panel = new THREE.BoxGeometry(260, 2, 80); panel.translate(0, 0, s * 300); panel.rotateZ(0.6); parts.push(panel);
  }
  wins.push(new THREE.TorusGeometry(402.4, 1.3, 4, 120), new THREE.TorusGeometry(357.6, 1.3, 4, 120));
  const hubWin = new THREE.CylinderGeometry(60.4, 60.4, 3, 20, 1, true); hubWin.rotateX(Math.PI / 2); wins.push(hubWin);
  const group = new THREE.Group(), spin = new THREE.Group();
  spin.add(new THREE.Mesh(merged(parts), mats.hull), new THREE.Mesh(mergeGeometries(wins), mats.window));
  group.add(spin); group.rotation.set(0.25, 0.7, 0); shadowAll(group);
  const col = [...ringSpheres(380, 28, 40), ...lineSpheres([0, 0, -90], [0, 0, 90], 64, 50), ...lineSpheres([0, 0, -310], [0, 0, 310], 16, 30)];
  for (const sd of [-1, 1]) col.push(...lineSpheres([0, 0, sd * 80], [0, 0, sd * 220], 26, 40), ...lineSpheres([-80, 0, sd * 210], [80, 0, sd * 210], 32, 40));
  for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2 + Math.PI / 4; col.push(...lineSpheres([Math.cos(a) * 60, Math.sin(a) * 60, 0], [Math.cos(a) * 365, Math.sin(a) * 365, 0], 12, 28)); }
  return { group, radius: 420, colliders: [{ obj: spin, spheres: col }], update: (dt) => { spin.rotation.z += dt * 0.03; } };
}

export function buildOutpost(faction = 'civil') {
  const mats = factionMaterials(faction);
  const parts = [], wins = [], accents = [];
  parts.push(new THREE.CylinderGeometry(45, 45, 220, 16));                   // core
  parts.push(new THREE.CylinderGeometry(20, 45, 60, 16).translate(0, -140, 0));
  parts.push(new THREE.CylinderGeometry(6, 6, 200, 8).translate(0, 200, 0));
  for (let i = 0; i < 3; i++) {                                               // habitat rings
    const t = new THREE.TorusGeometry(110 + i * 10, 14, 8, 40); t.rotateX(Math.PI / 2); t.translate(0, -60 + i * 70, 0); parts.push(t);
    const w = new THREE.TorusGeometry(110 + i * 10, 14.6, 3, 60); w.rotateX(Math.PI / 2); w.scale(1, 0.15, 1); w.translate(0, -60 + i * 70, 0); wins.push(w);
  }
  for (let i = 0; i < 4; i++) {                                               // docking arms
    const a = new THREE.BoxGeometry(160, 16, 16); a.translate(120, 40, 0); a.rotateY(i * Math.PI / 2); parts.push(a);
    const pad = new THREE.BoxGeometry(40, 6, 50); pad.translate(200, 40, 0); pad.rotateY(i * Math.PI / 2); accents.push(pad);
  }
  for (let i = 0; i < 2; i++) { const p = new THREE.BoxGeometry(220, 2, 60); p.translate(0, 120, 0); p.rotateY(i * Math.PI / 2 + 0.4); parts.push(p); }
  const group = new THREE.Group(), spin = new THREE.Group();
  spin.add(new THREE.Mesh(merged(parts), mats.hull), new THREE.Mesh(mergeGeometries(wins), mats.window), new THREE.Mesh(merged(accents), mats.accent));
  group.add(spin); group.rotation.set(0.15, 0, 0.1); shadowAll(group);
  const col = [...lineSpheres([0, -150, 0], [0, 110, 0], 48, 40), ...lineSpheres([0, 110, 0], [0, 300, 0], 8, 30)];
  for (let i = 0; i < 3; i++) for (const [x, , z, r] of ringSpheres(110 + i * 10, 18, 22, 'y')) col.push([x, -60 + i * 70, z, r]);
  for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2; col.push(...lineSpheres([Math.cos(a) * 50, 40, -Math.sin(a) * 50], [Math.cos(a) * 220, 40, -Math.sin(a) * 220], 16, 26)); }
  return { group, radius: 260, colliders: [{ obj: spin, spheres: col }], update: (dt) => { spin.rotation.y += dt * 0.05; } };
}

export function buildCloudCity(faction = 'civil') {
  const mats = factionMaterials(faction);
  const parts = [], wins = [], domes = [];
  parts.push(new THREE.CylinderGeometry(520, 480, 40, 48));                  // main platform
  parts.push(new THREE.CylinderGeometry(470, 60, 380, 48).translate(0, -210, 0)); // keel cone
  parts.push(new THREE.CylinderGeometry(30, 4, 300, 10).translate(0, -540, 0));
  const towers = [[0, 0, 60, 380], [180, 120, 40, 240], [-200, 80, 45, 280], [60, -230, 35, 200], [-120, -200, 30, 170], [280, -60, 28, 150]];
  for (const [x, z, r, h] of towers) {
    parts.push(new THREE.CylinderGeometry(r * 0.7, r, h, 12).translate(x, 20 + h / 2, z));
    wins.push(new THREE.CylinderGeometry(r * 0.72 + 0.6, r * 0.72 + 0.6, h * 0.6, 12, 6, true).translate(x, 20 + h * 0.55, z));
  }
  for (const [x, z, r] of [[260, 260, 90], [-300, -150, 110], [120, -380, 70]]) {
    const d = new THREE.SphereGeometry(r, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2); d.translate(x, 20, z); domes.push(d);
  }
  for (let i = 0; i < 6; i++) {                                               // landing arms
    const a = new THREE.BoxGeometry(220, 10, 30); a.translate(600, 0, 0); a.rotateY((i / 6) * Math.PI * 2); parts.push(a);
  }
  wins.push(new THREE.TorusGeometry(522, 3, 4, 96).rotateX(Math.PI / 2));
  const group = new THREE.Group();
  const domeMat = new THREE.MeshStandardMaterial({ color: 0xa8d8ff, metalness: 0.2, roughness: 0.1, transparent: true, opacity: 0.55, emissive: 0x204060 });
  group.add(new THREE.Mesh(merged(parts, 60), mats.hull), new THREE.Mesh(mergeGeometries(wins), mats.window), new THREE.Mesh(mergeGeometries(domes), domeMat));
  shadowAll(group);
  const col = [];
  for (let x = -480; x <= 480; x += 90) for (let z = -480; z <= 480; z += 90) if (Math.hypot(x, z) < 500) col.push([x, 0, z, 58]);
  for (let k = 0; k < 8; k++) {
    const y = -50 - k * 45, R = 430 * (1 - k / 8.5);
    for (const [x, , z] of ringSpheres(Math.max(20, R - 35), 0, Math.max(6, Math.round(R / 45)), 'y')) col.push([x, y, z, 52]);
  }
  col.push(...lineSpheres([0, -400, 0], [0, -680, 0], 28, 40));
  for (const [x, z, r, h] of towers) col.push(...lineSpheres([x, 20, z], [x, 20 + h, z], r * 0.95, r * 1.2));
  for (const [x, z, r] of [[260, 260, 90], [-300, -150, 110], [120, -380, 70]]) col.push([x, 20, z, r]);
  for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; col.push(...lineSpheres([Math.cos(a) * 500, 0, -Math.sin(a) * 500], [Math.cos(a) * 710, 0, -Math.sin(a) * 710], 18, 32)); }
  let t = Math.random() * 10;
  return { group, radius: 640, colliders: [{ obj: group, spheres: col }], update: (dt) => { t += dt; group.position.y += Math.sin(t * 0.3) * dt * 6; group.rotation.y += dt * 0.004; } };
}

const gateSwirl = { uTime: { value: 0 } };
export function updateGateShaders(t) { gateSwirl.uTime.value = t; }

/** Jump gate: segmented ring with pylons and a swirling event surface. The ring faces the sector origin. */
export function buildJumpGate(destName, color = [0.4, 0.8, 1]) {
  const mats = factionMaterials('aegis');
  const R = 320, parts = [], glow = [];
  for (let i = 0; i < 12; i++) {
    const seg = new THREE.TorusGeometry(R, 26, 8, 8, (Math.PI * 2) / 12 - 0.06); seg.rotateZ((i / 12) * Math.PI * 2); parts.push(seg);
    const b = new THREE.BoxGeometry(30, 70, 70); b.translate(R + 20, 0, 0); b.rotateZ((i / 12) * Math.PI * 2 + 0.26); parts.push(b);
    const l = new THREE.BoxGeometry(6, 40, 72); l.translate(R + 36, 0, 0); l.rotateZ((i / 12) * Math.PI * 2 + 0.26); glow.push(l);
  }
  for (const s of [-1, 1]) { const p = new THREE.BoxGeometry(60, 260, 60); p.translate(s * (R + 120), -60, 0); parts.push(p); }
  const surface = new THREE.Mesh(new THREE.CircleGeometry(R - 10, 64), new THREE.ShaderMaterial({
    uniforms: { uTime: gateSwirl.uTime, uColor: { value: new THREE.Color(color[0], color[1], color[2]) } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv=uv-0.5; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
    fragmentShader: `uniform float uTime; uniform vec3 uColor; varying vec2 vUv;
      void main(){ float r=length(vUv)*2.0; float a=atan(vUv.y,vUv.x);
        float s=0.5+0.5*sin(a*6.0+r*14.0-uTime*3.0); float s2=0.5+0.5*sin(a*3.0-r*9.0+uTime*2.0);
        float alpha=(0.15+0.45*s*s2)*smoothstep(1.0,0.6,r)+smoothstep(0.25,0.0,r)*0.6;
        gl_FragColor=vec4(uColor*(0.6+s),alpha*0.75); }`,
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
  }));
  const group = new THREE.Group();
  group.add(new THREE.Mesh(merged(parts), mats.armor), new THREE.Mesh(mergeGeometries(glow), mats.glow), surface);
  group.userData.dest = destName; shadowAll(group);
  const col = [...ringSpheres(R + 10, 40, 30)];
  for (const sd of [-1, 1]) col.push(...lineSpheres([sd * (R + 120), -190, 0], [sd * (R + 120), 70, 0], 40, 40));
  return { group, radius: R, colliders: [{ obj: group, spheres: col }] };
}

export const STATION_BUILDERS = { shipyard: buildShipyard, outpost: buildOutpost, cloudCity: buildCloudCity };
