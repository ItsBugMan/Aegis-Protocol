import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { boxProjectUVs, worldRand as R, rr } from '../core/utils.js';
import { TEX } from '../core/assets.js';

/*
 * Procedural kitbash ship models. Forward is -Z, up is +Y.
 * Every builder returns:
 *   { root, primary[], broadside[], launchers[], engineSprites[], lights[], nozzleLocal[], prowLocal }
 */

const B = (w, h, d) => new THREE.BoxGeometry(w, h, d);
/** Square frustum along -Z: halfTop at the front, halfBot at the back. */
const frustum = (halfTop, halfBot, len, yScale) => {
  const c = new THREE.CylinderGeometry(halfTop * Math.SQRT2, halfBot * Math.SQRT2, len, 4, 1);
  c.rotateY(Math.PI / 4); c.rotateX(-Math.PI / 2); c.scale(1, yScale, 1); return c;
};
const rx = (a, b) => rr(a, b, R);

function kit() {
  const P = { hull: [], armor: [], accent: [], window: [], glow: [] };
  const put = (k, geo, x = 0, y = 0, z = 0, ax = 0, ay = 0, az = 0) => {
    if (ax) geo.rotateX(ax); if (ay) geo.rotateY(ay); if (az) geo.rotateZ(az);
    geo.translate(x, y, z); P[k].push(geo); return geo;
  };
  return { P, put };
}

function finalize(root, P, mats) {
  for (const k of Object.keys(P)) {
    if (!P[k].length) continue;
    const geo = mergeGeometries(P[k]);
    if (k === 'hull' || k === 'armor') boxProjectUVs(geo, 12);
    const mesh = new THREE.Mesh(geo, mats[k]); mesh.name = k; root.add(mesh);
  }
}

function addNozzles(put, nozzles, z) {
  for (const [x, y, r] of nozzles) {
    put('armor', new THREE.CylinderGeometry(r + 0.6, r + 1.2, 6, 14, 1, true), x, y, z, Math.PI / 2);
    put('glow', new THREE.CircleGeometry(r, 16), x, y, z + 1.5);
  }
}

function glowSprite(color, scale) {
  const s = new THREE.Sprite(new THREE.SpriteMaterial({
    map: TEX.glow, color, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true,
  }));
  s.scale.setScalar(scale); return s;
}

function addEngineSprites(root, nozzles, z) {
  return nozzles.map(([x, y, r]) => {
    const s = glowSprite(0xffffff, r * 4); s.position.set(x, y, z); s.userData.base = r * 4; root.add(s); return s;
  });
}

function addLights(root, list, colors) {
  return list.map(([x, y, z, size], i) => {
    const s = glowSprite(colors[i % colors.length], size); s.position.set(x, y, z); root.add(s); return s;
  });
}

export function makeTurret(mats, size, barrels, barrelLen) {
  const group = new THREE.Group();
  const base = new THREE.Mesh(new THREE.CylinderGeometry(size * 0.8, size * 0.95, size * 0.5, 12), mats.hull);
  base.position.y = size * 0.25; group.add(base);
  const yawNode = new THREE.Group(); yawNode.position.y = size * 0.5; group.add(yawNode);
  const houseGeo = new THREE.BoxGeometry(size * 1.35, size * 0.65, size * 1.7);
  houseGeo.translate(0, size * 0.32, size * 0.1);
  yawNode.add(new THREE.Mesh(houseGeo, mats.armor));
  const pitchNode = new THREE.Group(); pitchNode.position.set(0, size * 0.36, -size * 0.55); yawNode.add(pitchNode);
  const bGeos = []; const muzzles = [];
  for (let i = 0; i < barrels; i++) {
    const x = (i - (barrels - 1) / 2) * size * 0.42;
    const b = new THREE.CylinderGeometry(size * 0.1, size * 0.13, barrelLen, 8);
    b.rotateX(Math.PI / 2); b.translate(x, 0, -barrelLen / 2); bGeos.push(b);
    const m = new THREE.Object3D(); m.position.set(x, 0, -barrelLen); pitchNode.add(m); muzzles.push(m);
  }
  pitchNode.add(new THREE.Mesh(mergeGeometries(bGeos), mats.gun));
  return { group, yawNode, pitchNode, muzzles, yaw: 0, pitch: 0, pivotY: size * 0.86, barrel: 0, bearing: false, inArc: false };
}

function mountTurret(root, list, t, x, y, z, heading, arc, inverted = false, side = 0) {
  t.group.position.set(x, y, z); t.group.rotation.y = heading;
  if (inverted) t.group.rotation.z = Math.PI;
  t.arc = arc; t.side = side; t.minPitch = -0.3; t.maxPitch = 0.75;
  root.add(t.group); list.push(t);
}

function launcher(root, x, y, z, pitchUp = 0.6) {
  const o = new THREE.Object3D(); o.position.set(x, y, z); o.rotation.x = pitchUp; root.add(o); return o;
}

/* ------------------------------------------------------------------ */
export function buildDreadnought(mats, faction) {
  const root = new THREE.Group(); root.name = 'Dreadnought';
  const { P, put } = kit();
  put('hull', B(26, 16, 110));
  put('hull', frustum(2.5, 13, 46, 0.6), 0, 0, -78);
  put('hull', B(16, 8, 98), 0, -12, 2);
  put('hull', frustum(2, 8, 30, 0.5), 0, -12, -66);
  put('armor', B(2.5, 16, 46), 0, -23, 18);
  put('hull', B(20, 6, 82), 0, 11, 4);
  put('hull', frustum(1.5, 10, 24, 0.3), 0, 11, -49);
  put('hull', B(8, 3, 8), 0, 15.5, -12);
  put('hull', B(14, 7, 44), 0, 17.5, 18);
  put('hull', B(9, 16, 11), 0, 29, 27);
  put('armor', B(20, 5, 9), 0, 39, 26);
  put('window', B(18.4, 1.1, 0.3), 0, 39.4, 21.4);
  put('hull', B(1.2, 16, 1.2), 0, 49, 28);
  put('hull', B(12, 0.8, 0.8), 0, 52, 28);
  put('hull', B(7, 0.8, 0.8), 0, 47, 28);
  put('hull', B(4, 4, 4), 4, 43.5, 30);
  for (const s of [-1, 1]) {
    put('hull', B(10, 9, 56), s * 17, 1, 6);
    put('hull', frustum(1.5, 5, 18, 0.9), s * 17, 1, -31);
    put('accent', B(10.3, 1.3, 56.3), s * 17, 4.2, 6);
    for (const z of [-42, -27, -12]) put('armor', B(1.6, 11, 13), s * 13.6, -1, z, 0, 0, s * 0.18);
    put('window', B(0.25, 0.7, 38), s * 7.05, 16.5, 18);
    put('window', B(0.25, 0.7, 38), s * 7.05, 19, 18);
    put('window', B(0.25, 0.6, 70), s * 13.05, 7, -10);
  }
  put('hull', B(32, 22, 18), 0, 0, 64);
  put('armor', B(34, 3, 20), 0, 11.5, 64);
  put('hull', B(2, 14, 22), 0, 19, 58);
  for (const s of [-1, 1]) {
    put('hull', new THREE.CylinderGeometry(6.5, 6.5, 34, 12), s * 21, -4, 56, Math.PI / 2);
    put('hull', B(6, 3, 14), s * 17, -4, 58);
    put('accent', new THREE.CylinderGeometry(6.6, 6.6, 3, 12), s * 21, -4, 44, Math.PI / 2);
  }
  const nozzles = [[-9, 5, 3.6], [0, 5, 3.6], [9, 5, 3.6], [-9, -5, 3.6], [0, -5, 3.6], [9, -5, 3.6], [-21, -4, 4.4], [21, -4, 4.4]];
  addNozzles(put, nozzles, 76);
  for (let i = 0; i < 110; i++) {
    const w = rx(1, 4), h = rx(0.6, 2.6), d = rx(1, 6), pick = R();
    if (pick < 0.35) put('hull', B(w, h, d), rx(-9, 9), 14 + h / 2, rx(-34, 44));
    else if (pick < 0.55) put('hull', B(w, h, d), rx(-6, 6), 21 + h / 2, rx(-3, 20));
    else if (pick < 0.8) { const s = R() < 0.5 ? -1 : 1; put('armor', B(h, w, d), s * (13 + h / 2), rx(-7, 6), rx(-54, -24)); }
    else put('hull', B(w, h, d), rx(-14, 14), 13 + h / 2, rx(56, 72));
  }
  finalize(root, P, mats);
  const primary = [], broadside = [];
  mountTurret(root, primary, makeTurret(mats, 4, 2, 14), 0, 14, -29, 0, 2.5);
  mountTurret(root, primary, makeTurret(mats, 4, 2, 14), 0, 17, -12, 0, 2.5);
  mountTurret(root, primary, makeTurret(mats, 4, 2, 14), 0, 21, 4, 0, 2.4);
  mountTurret(root, primary, makeTurret(mats, 4, 2, 14), 0, 13, 64, Math.PI, 2.3);
  mountTurret(root, primary, makeTurret(mats, 4, 2, 14), 0, -16, -30, 0, 2.4, true);
  for (const s of [-1, 1]) for (const z of [-13, 1, 15, 29]) {
    mountTurret(root, broadside, makeTurret(mats, 2.6, 2, 9), s * 17, 5.5, z, -s * Math.PI / 2, 1.35, false, s);
  }
  const launchers = [launcher(root, -6, 14.5, 36, 0.5), launcher(root, 6, 14.5, 36, 0.5)];
  return {
    root, primary, broadside, launchers,
    engineSprites: addEngineSprites(root, nozzles, 79),
    lights: addLights(root, [[-22.5, 6, -24, 7], [22.5, 6, -24, 7], [0, 57, 28, 7], [0, 13, 74, 7]], faction.lights),
    nozzleLocal: nozzles.map(([x, y]) => new THREE.Vector3(x, y, 80)),
    prowLocal: new THREE.Vector3(0, 0, -102),
  };
}

/* ------------------------------------------------------------------ */
export function buildDestroyer(mats, faction) {
  const root = new THREE.Group(); root.name = 'Destroyer';
  const { P, put } = kit();
  put('hull', frustum(2, 11, 70, 0.55), 0, 0, -25);
  put('hull', B(22, 12, 40), 0, 0, 30);
  put('hull', B(10, 5, 62), 0, 7.5, 4);
  put('hull', frustum(1, 5, 16, 0.5), 0, 7.5, -35);
  put('hull', B(5, 2, 5), 0, 11, -4);
  put('armor', B(12, 7, 12), 0, 13.5, 24);
  put('armor', B(14, 3.5, 8), 0, 18.5, 23);
  put('window', B(12.6, 0.9, 0.3), 0, 18.8, 18.9);
  put('hull', B(1, 10, 1), 0, 25, 26);
  put('hull', B(6, 0.6, 0.6), 0, 28, 26);
  put('armor', B(2, 12, 30), 0, -12, 25);
  for (const s of [-1, 1]) {
    put('hull', new THREE.CylinderGeometry(4.5, 4.5, 42, 12), s * 15, -1, 30, Math.PI / 2);
    put('hull', B(6, 2.5, 14), s * 10, -1, 32);
    put('accent', new THREE.CylinderGeometry(4.6, 4.6, 2, 12), s * 15, -1, 12, Math.PI / 2);
    put('accent', B(0.3, 1.6, 38), s * 11.05, 3, 30);
    put('armor', B(1.4, 7, 16), s * 7.2, -0.5, -18, 0, 0, s * 0.2);
    put('window', B(0.25, 0.6, 22), s * 5.05, 8, 10);
  }
  const nozzles = [[-5, 1, 4], [5, 1, 4], [-15, -1, 3.4], [15, -1, 3.4]];
  addNozzles(put, nozzles, 52.5);
  for (let i = 0; i < 45; i++) {
    const w = rx(0.8, 3), h = rx(0.5, 2), d = rx(1, 5), pick = R();
    if (pick < 0.4) put('hull', B(w, h, d), rx(-4, 4), 10 + h / 2, rx(8, 34));
    else if (pick < 0.75) put('hull', B(w, h, d), rx(-10, 10), 6 + h / 2, rx(12, 48));
    else { const s = R() < 0.5 ? -1 : 1; put('armor', B(h, w, d), s * (11 + h / 2), rx(-4, 4), rx(14, 46)); }
  }
  finalize(root, P, mats);
  const primary = [];
  mountTurret(root, primary, makeTurret(mats, 2.6, 3, 8), 0, 10, -18, 0, 2.3);
  mountTurret(root, primary, makeTurret(mats, 2.6, 3, 8), 0, 12, -4, 0, 2.3);
  mountTurret(root, primary, makeTurret(mats, 2.6, 3, 8), 0, -4.8, -8, 0, 2.2, true);
  const launchers = [launcher(root, -6, 10.5, 10, 0.6), launcher(root, 6, 10.5, 10, 0.6)];
  return {
    root, primary, broadside: [], launchers,
    engineSprites: addEngineSprites(root, nozzles, 55),
    lights: addLights(root, [[-19.5, -1, 28, 5], [19.5, -1, 28, 5], [0, 30, 26, 5], [0, 6, 50, 5]], faction.lights),
    nozzleLocal: nozzles.map(([x, y]) => new THREE.Vector3(x, y, 56)),
    prowLocal: new THREE.Vector3(0, 0, -62),
  };
}

/* ------------------------------------------------------------------ */
export function buildCorvette(mats, faction) {
  const root = new THREE.Group(); root.name = 'Corvette';
  const { P, put } = kit();
  put('hull', frustum(1.2, 7, 40, 0.5), 0, 0, -10);
  put('hull', B(14, 7, 18), 0, 0, 18);
  put('armor', B(6, 3, 10), 0, 4.5, 2);
  put('window', B(5.2, 0.7, 0.3), 0, 5.3, -3.1);
  put('armor', B(1, 7, 8), 0, 6.5, 22);
  for (const s of [-1, 1]) {
    put('hull', B(16, 1.2, 9), s * 13, -1, 18, 0, s * 0.35);
    put('accent', B(16.2, 1.3, 2), s * 13.6, -1, 15, 0, s * 0.35);
    put('hull', new THREE.CylinderGeometry(1.8, 1.8, 14, 8), s * 21, -1, 22, Math.PI / 2);
  }
  const nozzles = [[-4, 0, 3], [4, 0, 3]];
  addNozzles(put, nozzles, 28.5);
  for (let i = 0; i < 18; i++) {
    const w = rx(0.6, 2), h = rx(0.4, 1.4), d = rx(1, 3);
    put('hull', B(w, h, d), rx(-5, 5), 3.5 + h / 2, rx(10, 26));
  }
  finalize(root, P, mats);
  const primary = [];
  mountTurret(root, primary, makeTurret(mats, 2.2, 2, 6), 0, 1.8, -12, 0, 1.7);
  const launchers = [launcher(root, -12, 0, 12, 0.05), launcher(root, 12, 0, 12, 0.05)];
  return {
    root, primary, broadside: [], launchers,
    engineSprites: addEngineSprites(root, nozzles, 31),
    lights: addLights(root, [[-23, -1, 15, 4], [23, -1, 15, 4], [0, 10, 22, 4]], faction.lights),
    nozzleLocal: nozzles.map(([x, y]) => new THREE.Vector3(x, y, 32)),
    prowLocal: new THREE.Vector3(0, 0, -31),
  };
}

/* ------------------------------------------------------------------ */
export function buildArtillery(mats, faction) {
  const root = new THREE.Group(); root.name = 'ArtilleryCruiser';
  const { P, put } = kit();
  put('hull', B(12, 10, 110), 0, 0, 5);                       // spine  z -50..60
  put('hull', frustum(3, 6, 20, 0.83), 0, 0, -60);             // spine nose -50..-70
  for (const s of [-1, 1]) {                                  // spinal rail accelerator
    put('armor', B(2.2, 3, 64), s * 3.2, 0, -100);
    put('accent', B(0.6, 0.6, 64), s * 3.2, 1.8, -100);
  }
  put('glow', B(1.2, 1.2, 62), 0, 0, -100);
  for (const z of [-124, -108, -92, -76]) put('armor', B(10, 6, 2.5), 0, 0, z);
  put('hull', B(10, 8, 34), 0, 9, 20);                        // superstructure z 3..37, top y 13
  put('armor', B(14, 4, 8), 0, 15, 30);
  put('window', B(12.4, 0.8, 0.3), 0, 15.6, 25.9);
  put('hull', B(1, 12, 1), 0, 22, 33);
  put('hull', B(24, 16, 24), 0, 0, 60);                       // engine block z 48..72
  put('armor', B(26, 2.5, 26), 0, 9, 60);
  put('armor', B(2, 14, 40), 0, -12, 30);                     // ventral keel
  for (const s of [-1, 1]) {
    put('hull', B(18, 0.8, 30), s * 15, -1, 10, 0, 0, s * -0.12);  // radiator fins
    put('accent', B(18.2, 0.9, 2), s * 15, -1, -4, 0, 0, s * -0.12);
    put('window', B(0.25, 0.6, 60), s * 6.05, 2, 0);
  }
  const nozzles = [[-6, 3, 3.5], [6, 3, 3.5], [-6, -4, 3.5], [6, -4, 3.5]];
  addNozzles(put, nozzles, 74.5);
  for (let i = 0; i < 50; i++) {
    const w = rx(0.8, 3), h = rx(0.5, 2), d = rx(1, 5), pick = R();
    if (pick < 0.5) put('hull', B(w, h, d), rx(-4, 4), 5 + h / 2, rx(-45, 2));
    else if (pick < 0.8) put('hull', B(w, h, d), rx(-10, 10), 8 + h / 2, rx(50, 70));
    else { const s = R() < 0.5 ? -1 : 1; put('armor', B(h, w, d), s * (6 + h / 2), rx(-4, 4), rx(-45, 45)); }
  }
  finalize(root, P, mats);
  const primary = [];
  mountTurret(root, primary, makeTurret(mats, 4.5, 1, 26), 0, 5, -30, 0, 2.2);
  mountTurret(root, primary, makeTurret(mats, 4.5, 1, 26), 0, 13, 12, 0, 2.4);
  mountTurret(root, primary, makeTurret(mats, 4.5, 1, 26), 0, -5, -12, 0, 2.2, true);
  return {
    root, primary, broadside: [], launchers: [],
    engineSprites: addEngineSprites(root, nozzles, 77),
    lights: addLights(root, [[-24, -2, 10, 5], [24, -2, 10, 5], [0, 28, 33, 5], [0, 0, -133, 5]], faction.lights),
    nozzleLocal: nozzles.map(([x, y]) => new THREE.Vector3(x, y, 78)),
    prowLocal: new THREE.Vector3(0, 0, -134),
  };
}

/* ------------------------------------------------------------------ */
export function buildTactical(mats, faction) {
  const root = new THREE.Group(); root.name = 'TacticalCruiser';
  const { P, put } = kit();
  put('hull', frustum(3, 26, 64, 0.25), 0, 0, -22);           // wide arrowhead z -54..10
  put('hull', B(18, 12, 60), 0, 0, 22);                       // center hull -8..52
  put('armor', B(22, 3, 40), 0, 7.5, 24);
  put('hull', B(10, 6, 20), 0, 11.5, 18);                     // command deck
  put('window', B(10.4, 0.8, 0.3), 0, 12.4, 7.9);
  // sensor dish + mast
  put('hull', new THREE.CylinderGeometry(1, 1, 10, 8), 0, 19, 24);
  put('armor', new THREE.CylinderGeometry(9, 2, 2.5, 20), 0, 24, 24, 0.4);
  put('glow', new THREE.CylinderGeometry(1.6, 1.6, 3, 10), 0, 25.5, 23.4, 0.4);
  for (const s of [-1, 1]) {
    put('hull', new THREE.CylinderGeometry(5, 5, 40, 12), s * 20, -1, 30, Math.PI / 2);   // side pods
    put('accent', new THREE.CylinderGeometry(5.1, 5.1, 2.5, 12), s * 20, -1, 14, Math.PI / 2);
    put('glow', new THREE.CylinderGeometry(2, 3.2, 4, 10), s * 20, -1, 8.5, Math.PI / 2);    // EW emitters
    put('hull', B(6, 2, 16), s * 13, -1, 30);
    put('accent', B(0.4, 1, 30), s * 21.5, 1.6, -26, 0, s * -0.37);                          // wing stripes
    put('hull', B(1, 6, 1), s * 8, 18, 26);                                                   // antennae
  }
  const nozzles = [[-5, 0, 4], [5, 0, 4], [-20, -1, 3.6], [20, -1, 3.6]];
  addNozzles(put, nozzles, 54);
  for (let i = 0; i < 50; i++) {
    const w = rx(0.8, 3), h = rx(0.4, 1.6), d = rx(1, 4), pick = R();
    if (pick < 0.5) put('hull', B(w, h, d), rx(-8, 8), 9 + h / 2, rx(32, 48));
    else put('hull', B(w, h, d), rx(-12, 12), 1.5 + h / 2, rx(-35, -5));
  }
  finalize(root, P, mats);
  const primary = [];
  mountTurret(root, primary, makeTurret(mats, 2.4, 2, 7), 0, 3.5, -24, 0, 2.4);
  mountTurret(root, primary, makeTurret(mats, 2.4, 2, 7), -11, 4.9, -8, 0.4, 2.4);
  mountTurret(root, primary, makeTurret(mats, 2.4, 2, 7), 11, 4.9, -8, -0.4, 2.4);
  mountTurret(root, primary, makeTurret(mats, 2.4, 2, 7), 0, -6, 20, Math.PI, 2.4, true);
  return {
    root, primary, broadside: [], launchers: [],
    engineSprites: addEngineSprites(root, nozzles, 57),
    lights: addLights(root, [[-26, 0, -6, 5], [26, 0, -6, 5], [0, 27, 24, 6], [0, 6, 50, 5]], faction.lights),
    nozzleLocal: nozzles.map(([x, y]) => new THREE.Vector3(x, y, 58)),
    prowLocal: new THREE.Vector3(0, 0, -56),
  };
}

/* ------------------------------------------------------------------ */
export function buildFreighter(mats, faction) {
  const root = new THREE.Group(); root.name = 'Freighter';
  const { P, put } = kit();
  put('hull', B(6, 6, 120), 0, 0, 0);                         // spine
  put('hull', B(18, 14, 18), 0, 2, -66);                      // bow module
  put('armor', frustum(4, 9, 10, 0.78), 0, 2, -80);
  put('window', B(14.4, 1, 0.3), 0, 6, -75.2);
  put('hull', B(10, 6, 8), 0, 12, -64);
  const crateCols = ['accent', 'armor', 'hull'];
  for (let i = 0; i < 6; i++) {                               // cargo containers
    const z = -46 + i * 16;
    for (const [x, y] of [[-8, 5], [8, 5], [-8, -6], [8, -6]]) {
      if (R() < 0.15) continue;
      put(crateCols[(R() * 3) | 0], B(13, 9.5, 14), x, y, z);
    }
  }
  put('hull', B(24, 18, 20), 0, 0, 62);                       // engine block
  put('armor', B(26, 3, 22), 0, 10, 62);
  const nozzles = [[-7, 3, 4.5], [7, 3, 4.5], [-7, -5, 4.5], [7, -5, 4.5]];
  addNozzles(put, nozzles, 74.5);
  finalize(root, P, mats);
  return {
    root, primary: [], broadside: [], launchers: [],
    engineSprites: addEngineSprites(root, nozzles, 77),
    lights: addLights(root, [[-15, 5, -60, 5], [15, 5, -60, 5], [0, 16, -64, 5], [0, 10, 72, 5]], faction.lights),
    nozzleLocal: nozzles.map(([x, y]) => new THREE.Vector3(x, y, 78)),
    prowLocal: new THREE.Vector3(0, 0, -86),
  };
}

const BUILDERS = { freighter: buildFreighter, dreadnought: buildDreadnought, destroyer: buildDestroyer, corvette: buildCorvette, artillery: buildArtillery, tactical: buildTactical };
export function buildShipModel(modelId, mats, faction) { return BUILDERS[modelId](mats, faction); }
