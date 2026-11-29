import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { boxProjectUVs, worldRand as R, rr } from '../core/utils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { TEX } from '../core/assets.js';
import { Q } from '../core/quality.js';

/*
 * Procedural kitbash ship models. Forward is -Z, up is +Y.
 * Every builder returns:
 *   { root, primary[], broadside[], launchers[], engineSprites[], lights[], nozzleLocal[], prowLocal }
 */

/** Box with bevelled edges for anything big enough to catch a highlight; small greebles stay sharp boxes. */
const B = (w, h, d) => {
  const m = Math.min(w, h, d);
  return m >= 2.5 ? new RoundedBoxGeometry(w, h, d, 2, Math.min(1.4, m * 0.14)) : new THREE.BoxGeometry(w, h, d);
};
const SB = (w, h, d) => new THREE.BoxGeometry(w, h, d);
const CYL = (r1, r2, h, seg = 10) => new THREE.CylinderGeometry(r1, r2, h, seg);
/** Square frustum along -Z: halfTop at the front, halfBot at the back. */
const frustum = (halfTop, halfBot, len, yScale) => {
  const c = new THREE.CylinderGeometry(halfTop * Math.SQRT2, halfBot * Math.SQRT2, len, 4, 1);
  c.rotateY(Math.PI / 4); c.rotateX(-Math.PI / 2); c.scale(1, yScale, 1);
  const flat = c.toNonIndexed(); flat.computeVertexNormals(); c.dispose(); return flat;   // crisp faceted plates
};
const rx = (a, b) => rr(a, b, R);
/** Merge geometries that may mix indexed and non-indexed inputs (RoundedBoxGeometry is non-indexed). */
const mergeAny = (list) => {
  const anyNon = list.some((g) => !g.index);
  const out = mergeGeometries(anyNon ? list.map((g) => (g.index ? g.toNonIndexed() : g)) : list);
  for (const g of list) g.dispose();
  return out;
};

function kit() {
  const P = { hull: [], armor: [], accent: [], window: [], glow: [], dark: [], gun: [] };
  const put = (k, geo, x = 0, y = 0, z = 0, ax = 0, ay = 0, az = 0) => {
    if (ax) geo.rotateX(ax); if (ay) geo.rotateY(ay); if (az) geo.rotateZ(az);
    geo.translate(x, y, z); P[k].push(geo); return geo;
  };
  return { P, put };
}

function finalize(root, P, mats) {
  for (const k of Object.keys(P)) {
    if (!P[k].length) continue;
    const geo = mergeAny(P[k]);
    if (k === 'hull' || k === 'armor' || k === 'accent' || k === 'gun') boxProjectUVs(geo, 28);
    const mesh = new THREE.Mesh(geo, mats[k]); mesh.name = k; root.add(mesh);
    mesh.castShadow = mesh.receiveShadow = k !== 'glow' && k !== 'window';
  }
}

function addNozzles(put, nozzles, z) {
  for (const [x, y, r] of nozzles) {
    put('armor', new THREE.CylinderGeometry(r + 0.7, r + 1.4, 6, 18, 1, true), x, y, z, Math.PI / 2);   // bell
    put('gun', new THREE.TorusGeometry(r + 1.05, 0.35, 6, 18), x, y, z + 3);                               // lip
    put('dark', new THREE.CylinderGeometry(r, r * 0.8, 3, 18, 1, true), x, y, z - 1.5, Math.PI / 2);      // throat
    put('glow', new THREE.CylinderGeometry(r * 0.15, r * 0.95, 2.6, 18, 1, true), x, y, z - 0.2, -Math.PI / 2); // hot cone
    put('glow', new THREE.CircleGeometry(r * 0.95, 18), x, y, z - 1.4);
  }
}

/* ---------- detail kit: pipes, radiators, domes, antenna arrays ---------- */
function pipes(put, x, y, z0, z1, r = 0.6, count = 2, spread = 1.6) {
  const len = Math.abs(z1 - z0), zc = (z0 + z1) / 2;
  for (let i = 0; i < count; i++) {
    put('gun', CYL(r, r, len, 8), x, y + i * spread, zc, Math.PI / 2);
    for (let z = Math.min(z0, z1) + 3; z < Math.max(z0, z1); z += 7) put('armor', SB(r * 3, r * 3, 0.8), x, y + i * spread, z);
  }
}
function radiators(put, x, y, z, count, side, h = 7, d = 9) {
  for (let i = 0; i < count; i++) put('armor', SB(0.35, h, d), x + side * i * 1.4, y, z);
  put('gun', SB(count * 1.4, 0.6, d + 0.6), x + side * (count - 1) * 0.7, y + h / 2, z);
}
function dome(put, x, y, z, r) {
  put('hull', new THREE.SphereGeometry(r, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), x, y, z);
  put('dark', SB(r * 0.5, r * 0.3, r * 0.5), x, y + r * 0.95, z);
}
function antennaArray(put, x, y, z, n = 4, h = 6) {
  for (let i = 0; i < n; i++) {
    put('gun', CYL(0.15, 0.25, h * (0.6 + (i % 2) * 0.4), 5), x + (i - (n - 1) / 2) * 1.2, y + h * 0.35, z);
  }
  put('armor', SB(n * 1.3, 0.6, 2), x, y, z);
}
function greebles(put, n, place) {
  const count = Math.round(n * Q.greeble);
  for (let i = 0; i < count; i++) {
    const w = rx(0.6, 3.5), h = rx(0.4, 2.2), d = rx(0.8, 5.5), pick = R();
    const kind = pick < 0.55 ? 'hull' : pick < 0.85 ? 'armor' : pick < 0.95 ? 'gun' : 'dark';
    const g = R() < 0.18 ? CYL(w * 0.4, w * 0.5, h, 8) : SB(w, h, d);
    place(put, kind, g, w, h, d);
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
  const baseGeo = mergeGeometries([
    new THREE.CylinderGeometry(size * 0.85, size * 1.0, size * 0.5, 20).translate(0, size * 0.25, 0),
    new THREE.TorusGeometry(size * 0.9, size * 0.06, 6, 24).rotateX(Math.PI / 2).translate(0, size * 0.48, 0),
  ]);
  const base = new THREE.Mesh(baseGeo, mats.armor); group.add(base);
  const yawNode = new THREE.Group(); yawNode.position.y = size * 0.5; group.add(yawNode);
  // sloped armoured gunhouse: rounded block + angled glacis + rear bustle + rangefinder
  const house = [
    new RoundedBoxGeometry(size * 1.4, size * 0.62, size * 1.5, 2, size * 0.08).translate(0, size * 0.31, size * 0.22),
    new THREE.CylinderGeometry(size * 0.5 * Math.SQRT2, size * 0.7 * Math.SQRT2, size * 0.55, 4, 1).rotateY(Math.PI / 4).rotateX(-Math.PI / 2).scale(1.0, 0.45, 1).translate(0, size * 0.33, -size * 0.75),
    new RoundedBoxGeometry(size * 1.1, size * 0.45, size * 0.5, 2, size * 0.06).translate(0, size * 0.36, size * 1.15),
    new THREE.BoxGeometry(size * 1.9, size * 0.14, size * 0.14).translate(0, size * 0.72, size * 0.3),
    new THREE.BoxGeometry(size * 0.2, size * 0.2, size * 0.25).translate(-size * 0.95, size * 0.72, size * 0.3),
    new THREE.BoxGeometry(size * 0.2, size * 0.2, size * 0.25).translate(size * 0.95, size * 0.72, size * 0.3),
  ];
  const houseMesh = new THREE.Mesh(mergeAny(house), mats.hull);
  boxProjectUVs(houseMesh.geometry, 12);
  yawNode.add(houseMesh);
  const pitchNode = new THREE.Group(); pitchNode.position.set(0, size * 0.36, -size * 0.55); yawNode.add(pitchNode);
  const bGeos = [], muzzles = [];
  pitchNode.add(new THREE.Mesh(new RoundedBoxGeometry(size * (0.5 + barrels * 0.38), size * 0.42, size * 0.4, 2, size * 0.05), mats.armor)); // mantlet
  for (let i = 0; i < barrels; i++) {
    const x = (i - (barrels - 1) / 2) * size * 0.42, r = size * 0.1;
    bGeos.push(new THREE.CylinderGeometry(r, r * 1.25, barrelLen, 12).rotateX(Math.PI / 2).translate(x, 0, -barrelLen / 2));
    bGeos.push(new THREE.CylinderGeometry(r * 1.7, r * 1.7, barrelLen * 0.3, 12).rotateX(Math.PI / 2).translate(x, 0, -barrelLen * 0.2));   // shroud
    bGeos.push(new THREE.CylinderGeometry(r * 1.5, r * 1.5, barrelLen * 0.08, 12).rotateX(Math.PI / 2).translate(x, 0, -barrelLen * 0.97)); // muzzle brake
    const m = new THREE.Object3D(); m.position.set(x, 0, -barrelLen); pitchNode.add(m); muzzles.push(m);
  }
  pitchNode.add(new THREE.Mesh(mergeGeometries(bGeos), mats.gun));
  group.traverse((o) => { if (o.isMesh) o.castShadow = o.receiveShadow = true; });
  return { group, yawNode, pitchNode, muzzles, yaw: 0, pitch: 0, pivotY: size * 0.86, barrel: 0, bearing: false, inArc: false };
}

function mountTurret(root, list, t, x, y, z, heading, arc, inverted = false, side = 0) {
  t.group.position.set(x, y, z); t.group.rotation.y = heading;
  if (inverted) t.group.rotation.z = Math.PI;
  t.arc = arc; t.side = side; t.minPitch = -0.55; t.maxPitch = 0.75;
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
  for (let i = 0; i < Math.round(110 * Q.greeble); i++) {
    const w = rx(1, 4), h = rx(0.6, 2.6), d = rx(1, 6), pick = R();
    if (pick < 0.35) put('hull', B(w, h, d), rx(-9, 9), 14 + h / 2, rx(-34, 44));
    else if (pick < 0.55) put('hull', B(w, h, d), rx(-6, 6), 21 + h / 2, rx(-3, 20));
    else if (pick < 0.8) { const s = R() < 0.5 ? -1 : 1; put('armor', B(h, w, d), s * (13 + h / 2), rx(-7, 6), rx(-54, -24)); }
    else put('hull', B(w, h, d), rx(-14, 14), 13 + h / 2, rx(56, 72));
  }
  // ---- milestone 6 detail pass
  for (const sd of [-1, 1]) {
    pipes(put, sd * 13.3, -6.5, -48, 40, 0.55, 2, 1.5);                  // conduits along the lower hull
    radiators(put, sd * 16.2, 4, 64, 5, sd, 8, 12);                       // engine-block heat radiators
    radiators(put, sd * 22.4, 0, 6, 3, sd, 5, 30);                        // sponson cooling fins
    dome(put, sd * 6, 41.5, 28, 1.6);                                     // bridge sensor domes
    put('dark', SB(0.3, 4, 18), sd * 8.05, -12, 10);                      // keel hangar slots
    put('window', SB(0.25, 0.6, 16), sd * 8.1, -10, 10);
    put('accent', SB(0.4, 2.2, 22), sd * 13.15, 2.5, -40);                // bow trim
    put('gun', SB(2.2, 2.2, 4), sd * 17, 6.6, -26);                       // sponson sensor blisters
  }
  antennaArray(put, 0, 54, 31, 5, 7);
  dome(put, 0, 21, 38, 2.4);
  put('dark', SB(10, 5, 0.4), 0, -12, -47.2);                             // bow torpedo doors
  put('window', SB(9, 0.5, 0.3), 0, -10, -47.3);
  greebles(put, 90, (pt, k, g, w, h, d) => {
    const z = rx(-36, 46), pick = R();
    if (pick < 0.5) pt(k, g, rx(-9, 9), 14 + h / 2, z);
    else if (pick < 0.75) pt(k, g, rx(-11, 11), -16 - h / 2, rx(-40, 45));
    else pt(k, g, rx(-14, 14), 13 + h / 2, rx(55, 72));
  });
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
  for (let i = 0; i < Math.round(45 * Q.greeble); i++) {
    const w = rx(0.8, 3), h = rx(0.5, 2), d = rx(1, 5), pick = R();
    if (pick < 0.4) put('hull', B(w, h, d), rx(-4, 4), 10 + h / 2, rx(8, 34));
    else if (pick < 0.75) put('hull', B(w, h, d), rx(-10, 10), 6 + h / 2, rx(12, 48));
    else { const s = R() < 0.5 ? -1 : 1; put('armor', B(h, w, d), s * (11 + h / 2), rx(-4, 4), rx(14, 46)); }
  }
  for (const sd of [-1, 1]) {
    pipes(put, sd * 11.2, -3.5, 14, 48, 0.45, 2, 1.2);
    radiators(put, sd * 19.6, -1, 36, 4, sd, 6, 10);
    put('accent', SB(0.3, 1.2, 30), sd * 7.6, 2.5, -20);
    put('gun', SB(1.6, 1.6, 3), sd * 8, 4.5, -8);
  }
  antennaArray(put, 0, 30, 26, 4, 5);
  dome(put, 0, 20.3, 26, 1.6);
  dome(put, 0, -6.5, 30, 2);
  greebles(put, 45, (pt, k, g, w, h, d) => pt(k, g, rx(-8, 8), 6 + h / 2, rx(14, 48)));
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
  for (let i = 0; i < Math.round(18 * Q.greeble); i++) {
    const w = rx(0.6, 2), h = rx(0.4, 1.4), d = rx(1, 3);
    put('hull', B(w, h, d), rx(-5, 5), 3.5 + h / 2, rx(10, 26));
  }
  for (const sd of [-1, 1]) {
    pipes(put, sd * 7.2, -2, 12, 26, 0.35, 1);
    put('accent', SB(0.25, 0.8, 20), sd * 4.3, 1, -14);
    put('gun', SB(1, 1, 6), sd * 21, 1, 14);
  }
  dome(put, 0, 3.6, 16, 1.2);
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
  for (let i = 0; i < Math.round(50 * Q.greeble); i++) {
    const w = rx(0.8, 3), h = rx(0.5, 2), d = rx(1, 5), pick = R();
    if (pick < 0.5) put('hull', B(w, h, d), rx(-4, 4), 5 + h / 2, rx(-45, 2));
    else if (pick < 0.8) put('hull', B(w, h, d), rx(-10, 10), 8 + h / 2, rx(50, 70));
    else { const s = R() < 0.5 ? -1 : 1; put('armor', B(h, w, d), s * (6 + h / 2), rx(-4, 4), rx(-45, 45)); }
  }
  for (const sd of [-1, 1]) {
    pipes(put, sd * 6.3, -3, -45, 45, 0.5, 2, 1.3);
    radiators(put, sd * 12.4, -1, 62, 4, sd, 9, 14);
    put('accent', SB(0.3, 1.2, 60), sd * 6.1, 4, -10);
    for (const z of [-118, -102, -86]) put('glow', SB(0.4, 2, 1.2), sd * 4.6, 0, z);   // rail coil emitters
  }
  antennaArray(put, 0, 27, 34, 3, 5);
  dome(put, 0, 17.2, 30, 1.8);
  greebles(put, 40, (pt, k, g, w, h, d) => pt(k, g, rx(-4, 4), 5 + h / 2, rx(-45, 2)));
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
  for (let i = 0; i < Math.round(50 * Q.greeble); i++) {
    const w = rx(0.8, 3), h = rx(0.4, 1.6), d = rx(1, 4), pick = R();
    if (pick < 0.5) put('hull', B(w, h, d), rx(-8, 8), 9 + h / 2, rx(32, 48));
    else put('hull', B(w, h, d), rx(-12, 12), 1.5 + h / 2, rx(-35, -5));
  }
  for (const sd of [-1, 1]) {
    pipes(put, sd * 9.2, -4, 0, 48, 0.45, 2, 1.2);
    radiators(put, sd * 25.4, -1, 32, 3, sd, 6, 12);
    for (let i = 0; i < 5; i++) put('glow', SB(0.5, 0.5, 1.5), sd * (6 + i * 3.6), 2.2, -18 - i * 6); // EW strip
  }
  dome(put, -5, 13, 26, 1.6); dome(put, 5, 13, 26, 1.6);
  antennaArray(put, 0, 15, 30, 5, 4);
  greebles(put, 40, (pt, k, g, w, h, d) => pt(k, g, rx(-14, 14), 1.8 + h / 2, rx(-35, -5)));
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
  for (const sd of [-1, 1]) {
    pipes(put, sd * 3.4, -3.6, -56, 54, 0.6, 1);
    radiators(put, sd * 12.4, 0, 62, 4, sd, 9, 14);
    put('gun', SB(1.6, 22, 1.6), sd * 15, 0, -56);
  }
  antennaArray(put, 0, 16, -64, 4, 6);
  finalize(root, P, mats);
  return {
    root, primary: [], broadside: [], launchers: [],
    engineSprites: addEngineSprites(root, nozzles, 77),
    lights: addLights(root, [[-15, 5, -60, 5], [15, 5, -60, 5], [0, 16, -64, 5], [0, 10, 72, 5]], faction.lights),
    nozzleLocal: nozzles.map(([x, y]) => new THREE.Vector3(x, y, 78)),
    prowLocal: new THREE.Vector3(0, 0, -86),
  };
}

/* ===================== Milestone 8: additional hulls ===================== */
const ret = (root, extra, nozzles, nz, lights, faction, prowZ) => ({
  root, primary: [], broadside: [], launchers: [], ...extra,
  engineSprites: addEngineSprites(root, nozzles, nz + 2.5),
  lights: addLights(root, lights, faction.lights),
  nozzleLocal: nozzles.map(([x, y]) => new THREE.Vector3(x, y, nz + 3.5)),
  prowLocal: new THREE.Vector3(0, 0, prowZ),
});

/** Frigate (~85): fast escort, twin turrets, swept wings. */
export function buildFrigate(mats, faction) {
  const root = new THREE.Group(); root.name = 'Frigate';
  const { P, put } = kit();
  put('hull', frustum(1.5, 9, 46, 0.55), 0, 0, -18);
  put('hull', B(18, 10, 34), 0, 0, 20);
  put('hull', B(8, 4, 40), 0, 7, 4);
  put('armor', B(10, 4, 8), 0, 11, 16); put('window', SB(8.4, 0.7, 0.3), 0, 11.6, 11.9);
  for (const sd of [-1, 1]) {
    put('hull', B(18, 1.4, 12), sd * 15, -1, 22, 0, sd * 0.45);
    put('accent', SB(18.2, 1.5, 2), sd * 15.6, -1, 17.5, 0, sd * 0.45);
    put('hull', CYL(2.6, 2.6, 20, 10), sd * 11, -1, 30, Math.PI / 2);
    pipes(put, sd * 9.1, -3, 6, 34, 0.4, 1);
    put('accent', SB(0.3, 1, 24), sd * 6.2, 1.5, -14);
  }
  antennaArray(put, 0, 13, 20, 3, 4);
  const nozzles = [[-5, 1, 3.4], [5, 1, 3.4], [-11, -1, 2.4], [11, -1, 2.4]];
  addNozzles(put, nozzles, 39.5);
  greebles(put, 30, (pt, k, g, w, h, d) => pt(k, g, rx(-3, 3), 9 + h / 2, rx(-14, 22)));
  finalize(root, P, mats);
  const primary = [];
  mountTurret(root, primary, makeTurret(mats, 2.8, 2, 9), 0, 9, -10, 0, 2.2);
  mountTurret(root, primary, makeTurret(mats, 2.8, 2, 9), 0, -4.5, 6, 0, 2.2, true);
  return ret(root, { primary, launchers: [launcher(root, -6, 5, 26, 0.5), launcher(root, 6, 5, 26, 0.5)] }, nozzles, 39.5,
    [[-23, -1, 24, 4], [23, -1, 24, 4], [0, 16, 20, 4]], faction, -42);
}

/** Heavy cruiser (~140): layered armour, three turrets, small broadside batteries. */
export function buildHeavyCruiser(mats, faction) {
  const root = new THREE.Group(); root.name = 'HeavyCruiser';
  const { P, put } = kit();
  put('hull', B(20, 13, 86), 0, 0, 2);
  put('hull', frustum(2.5, 10, 34, 0.65), 0, 0, -58);
  put('hull', B(14, 6, 64), 0, 9.5, 2);
  put('hull', B(10, 6, 26), 0, 15.5, 16);
  put('hull', B(7, 12, 9), 0, 24, 22); put('armor', B(15, 4, 8), 0, 31, 21); put('window', SB(13.4, 0.9, 0.3), 0, 31.4, 16.9);
  put('hull', B(12, 8, 70), 0, -10, 4);
  put('hull', B(26, 17, 14), 0, 0, 52);
  for (const sd of [-1, 1]) {
    put('hull', B(7, 7, 46), sd * 13.5, 0, 4);
    put('accent', SB(7.2, 1, 46.2), sd * 13.5, 3.2, 4);
    for (const z of [-30, -14, 2]) put('armor', SB(1.4, 9, 12), sd * 10.8, -1, z, 0, 0, sd * 0.15);
    radiators(put, sd * 13.6, 3, 52, 4, sd, 7, 10);
    pipes(put, sd * 10.2, -6, -36, 40, 0.5, 2, 1.3);
  }
  dome(put, 0, 33.2, 23, 1.6); antennaArray(put, 0, 34, 25, 4, 6);
  const nozzles = [[-7, 3, 3.2], [0, 3, 3.2], [7, 3, 3.2], [-7, -4, 3.2], [7, -4, 3.2]];
  addNozzles(put, nozzles, 61.5);
  greebles(put, 55, (pt, k, g, w, h, d) => pt(k, g, rx(-6, 6), 12.5 + h / 2, rx(-28, 32)));
  finalize(root, P, mats);
  const primary = [], broadside = [];
  mountTurret(root, primary, makeTurret(mats, 3.4, 2, 12), 0, 12.5, -24, 0, 2.4);
  mountTurret(root, primary, makeTurret(mats, 3.4, 2, 12), 0, 18.5, -6, 0, 2.4);
  mountTurret(root, primary, makeTurret(mats, 3.4, 2, 12), 0, -14, -20, 0, 2.3, true);
  for (const sd of [-1, 1]) for (const z of [-8, 12]) mountTurret(root, broadside, makeTurret(mats, 2.2, 2, 7), sd * 13.5, 3.5, z, -sd * Math.PI / 2, 1.35, false, sd);
  return ret(root, { primary, broadside, launchers: [launcher(root, -5, 12.5, 30, 0.5), launcher(root, 5, 12.5, 30, 0.5)] }, nozzles, 61.5,
    [[-17, 2, -20, 5], [17, 2, -20, 5], [0, 40, 25, 5], [0, 9, 58, 5]], faction, -76);
}

/** Battlecruiser (~200): long and fast, four big turrets in line, six engines. */
export function buildBattlecruiser(mats, faction) {
  const root = new THREE.Group(); root.name = 'Battlecruiser';
  const { P, put } = kit();
  put('hull', frustum(2, 12, 80, 0.55), 0, 0, -70);
  put('hull', B(24, 13, 90), 0, 0, 15);
  put('hull', B(14, 6, 120), 0, 9.5, -5);
  put('hull', B(9, 14, 12), 0, 22, 30); put('armor', B(18, 4.5, 9), 0, 30.5, 29); put('window', SB(16.4, 0.9, 0.3), 0, 31, 24.4);
  put('hull', B(30, 22, 30), 0, 0, 74);
  put('armor', B(3, 18, 50), 0, -15, 30); put('armor', B(3, 14, 30), 0, 22, 70);
  for (const sd of [-1, 1]) {
    put('hull', CYL(5, 5, 60, 12), sd * 18, -3, 50, Math.PI / 2);
    put('accent', CYL(5.1, 5.1, 3, 12), sd * 18, -3, 22, Math.PI / 2);
    put('accent', SB(0.4, 1.4, 70), sd * 12.1, 3, -10);
    pipes(put, sd * 12.2, -5, -40, 55, 0.55, 2, 1.5);
    radiators(put, sd * 15.6, 6, 74, 5, sd, 9, 14);
    put('hull', B(10, 1.4, 22), sd * 16, -1, -30, 0, sd * 0.25);
  }
  dome(put, 0, 33, 30, 2); antennaArray(put, 0, 34, 33, 5, 8);
  const nozzles = [[-8, 5, 4], [0, 5, 4], [8, 5, 4], [-8, -5, 4], [0, -5, 4], [8, -5, 4], [-18, -3, 4.2], [18, -3, 4.2]];
  addNozzles(put, nozzles, 92.5);
  greebles(put, 80, (pt, k, g, w, h, d) => pt(k, g, rx(-6, 6), 12.5 + h / 2, rx(-60, 55)));
  finalize(root, P, mats);
  const primary = [];
  for (const [z, y] of [[-52, 12.5], [-34, 15.5], [0, 12.5], [55, 11]]) mountTurret(root, primary, makeTurret(mats, 4.2, 3, 16), 0, y, z, z > 40 ? Math.PI : 0, 2.4);
  mountTurret(root, primary, makeTurret(mats, 3.6, 2, 12), 0, -19, -30, 0, 2.3, true);
  return ret(root, { primary, launchers: [launcher(root, -9, 6.5, 40, 0.3), launcher(root, 9, 6.5, 40, 0.3)] }, nozzles, 92.5,
    [[-21, 0, -30, 6], [21, 0, -30, 6], [0, 42, 33, 6], [0, 11, 88, 6]], faction, -112);
}

/** Carrier (~190): wide flight deck, offset island, lit hangar mouths, fighter bays. */
export function buildCarrier(mats, faction) {
  const root = new THREE.Group(); root.name = 'Carrier';
  const { P, put } = kit();
  put('hull', B(44, 6, 160), 0, 6, 0);                    // flight deck
  put('hull', frustum(4, 16, 40, 0.6), 0, -2, -96);
  put('hull', B(30, 16, 150), 0, -6, 6);                   // hangar hull
  put('accent', SB(1.2, 0.2, 150), -8, 9.1, 0); put('accent', SB(1.2, 0.2, 150), 8, 9.1, 0);
  for (let z = -70; z <= 70; z += 14) put('window', SB(0.8, 0.15, 3), 0, 9.1, z);   // runway lights
  put('hull', B(10, 22, 30), 19, 20, 20); put('armor', B(14, 5, 12), 19, 33, 18); put('window', SB(12.4, 0.9, 0.3), 19, 33.5, 11.9);
  antennaArray(put, 19, 36, 24, 4, 8); dome(put, 19, 31, 30, 2.2);
  put('dark', SB(34, 10, 1), 0, -4, -69.5); put('glow', SB(32, 1, 0.5), 0, -8.5, -69.8);   // bow hangar mouth
  for (const sd of [-1, 1]) {
    put('dark', SB(1, 8, 26), sd * 15.1, -5, -20); put('window', SB(1.1, 0.6, 24), sd * 15.2, -1, -20);
    pipes(put, sd * 15.2, -11, -60, 70, 0.6, 2, 1.6);
    put('hull', CYL(6, 6, 40, 12), sd * 20, -10, 62, Math.PI / 2);
    radiators(put, sd * 22.5, -4, 30, 4, sd, 8, 12);
  }
  put('hull', B(34, 20, 16), 0, -4, 80);
  const nozzles = [[-9, -1, 4], [0, -1, 4], [9, -1, 4], [-20, -10, 4.4], [20, -10, 4.4]];
  addNozzles(put, nozzles, 90.5);
  greebles(put, 50, (pt, k, g, w, h, d) => pt(k, g, rx(-20, 20), 9 + h / 2, rx(-75, 75)));
  finalize(root, P, mats);
  const primary = [];
  mountTurret(root, primary, makeTurret(mats, 2.6, 2, 8), 19, 35.5, 26, 0, 2.6);
  mountTurret(root, primary, makeTurret(mats, 2.6, 2, 8), -18, 9, 60, Math.PI, 2.4);
  mountTurret(root, primary, makeTurret(mats, 2.6, 2, 8), 0, -14, -40, 0, 2.4, true);
  const bays = [[-10, -4, -72], [10, -4, -72], [-16, -5, -20], [16, -5, -20]].map(([x, y, z]) => launcher(root, x, y, z, 0));
  return ret(root, { primary, launchers: bays, bays }, nozzles, 90.5,
    [[-23, 9, -70, 6], [23, 9, -70, 6], [19, 44, 24, 6], [0, 8, 86, 6]], faction, -118);
}

/** Fighter (~18): carrier-launched dart. */
export function buildFighter(mats, faction) {
  const root = new THREE.Group(); root.name = 'Fighter';
  const { P, put } = kit();
  put('hull', frustum(0.3, 2.2, 12, 0.6), 0, 0, -4);
  put('hull', B(4.4, 2.6, 7), 0, 0, 5);
  put('window', SB(1.6, 0.6, 2.6), 0, 1.5, -1.5);
  for (const sd of [-1, 1]) { put('hull', SB(6, 0.4, 4), sd * 4.5, -0.3, 5, 0, sd * 0.5); put('accent', SB(0.4, 2, 3), sd * 7, 0.6, 6.2); put('gun', CYL(0.25, 0.25, 4, 6), sd * 2.4, -0.4, -2, Math.PI / 2); }
  const nozzles = [[0, 0, 1.2]];
  addNozzles(put, nozzles, 8.6);
  finalize(root, P, mats);
  const primary = [];
  mountTurret(root, primary, makeTurret(mats, 0.9, 2, 3), 0, 1.3, -3, 0, 0.5);
  return ret(root, { primary }, nozzles, 8.6, [[-7, 0.5, 6, 1.6], [7, 0.5, 6, 1.6]], faction, -10);
}

/** Pirate raider (~75): asymmetric, spiked, bolted-together look. */
export function buildRaider(mats, faction) {
  const root = new THREE.Group(); root.name = 'Raider';
  const { P, put } = kit();
  put('hull', frustum(1, 7, 36, 0.55), 0, 0, -16);
  put('hull', B(13, 9, 26), 0, 0, 14);
  put('armor', B(7, 6, 16), 6, 6, 4, 0, 0, 0.2);                // lopsided armour lump
  put('hull', CYL(3.2, 3.2, 26, 8), -11, -2, 14, Math.PI / 2);   // single outrigger
  put('armor', SB(14, 0.8, 4), -5, -2, 10);
  put('window', SB(4.4, 0.6, 0.3), 2, 4.9, -3.8); put('armor', B(5, 3, 6), 2, 4.6, -1);
  for (const [x, y, z, rz] of [[6, 10, 6, -0.3], [9, 8, 12, -0.6], [-3, 7, 16, 0.3], [-12, 2, 2, 0.9], [4, -7, 8, 2.8]]) {
    put('accent', CYL(0.1, 0.9, 9, 5), x, y, z, 0, 0, rz);         // spikes
  }
  for (const z of [-22, -12, -2]) put('gun', SB(15, 0.5, 1), 0, -4.5, z);   // bolted bracing
  const nozzles = [[-3, 0, 3.4], [4, 1, 2.6], [-11, -2, 2.6]];
  addNozzles(put, nozzles, 27.5);
  greebles(put, 22, (pt, k, g, w, h, d) => pt(k, g, rx(-5, 5), 4.5 + h / 2, rx(4, 26)));
  finalize(root, P, mats);
  const primary = [];
  mountTurret(root, primary, makeTurret(mats, 2.4, 2, 7), 0, 3.4, -14, 0, 2.0);
  mountTurret(root, primary, makeTurret(mats, 2.2, 1, 9), -11, 1.2, 4, 0.3, 2.2);
  return ret(root, { primary, launchers: [launcher(root, 6, 3, 10, 0.4)] }, nozzles, 27.5, [[-14, -2, 2, 4], [9, 2, 4, 4], [0, 9, 14, 4]], faction, -34);
}

/** Hauler (~95): civilian container ship. */
export function buildHauler(mats, faction) {
  const root = new THREE.Group(); root.name = 'Hauler';
  const { P, put } = kit();
  put('hull', SB(4, 4, 76), 0, 0, 0);
  put('hull', B(14, 11, 14), 0, 1, -42); put('window', SB(11, 0.8, 0.3), 0, 4.5, -49.2);
  for (let i = 0; i < 5; i++) for (const [x, y] of [[-5, 4], [5, 4], [-5, -4], [5, -4]]) if (R() > 0.2) put(['accent', 'armor', 'hull'][(R() * 3) | 0], B(8.5, 6.5, 11), x, y, -27 + i * 12);
  put('hull', B(16, 12, 14), 0, 0, 44);
  const nozzles = [[-4, 2, 3], [4, 2, 3], [-4, -3, 3], [4, -3, 3]];
  addNozzles(put, nozzles, 53.5);
  finalize(root, P, mats);
  return ret(root, {}, nozzles, 53.5, [[-9, 4, -42, 4], [9, 4, -42, 4], [0, 8, 44, 4]], faction, -50);
}

/** Mining barge (~75): boxy hull, drill boom, ore hoppers. */
export function buildMiner(mats, faction) {
  const root = new THREE.Group(); root.name = 'Miner';
  const { P, put } = kit();
  put('hull', B(20, 12, 46), 0, 0, 6);
  put('armor', B(14, 6, 16), 0, 9, 18); put('window', SB(12, 0.8, 0.3), 0, 10, 9.9);
  put('gun', B(4, 4, 30), 0, -2, -30);                               // drill boom
  put('accent', CYL(0.3, 4, 8, 8), 0, -2, -48, -Math.PI / 2);         // drill head
  put('accent', SB(20.2, 1.4, 4), 0, 3, -14);
  for (const sd of [-1, 1]) { put('armor', B(8, 9, 20), sd * 14, -2, 10); put('dark', SB(6, 0.5, 18), sd * 14, 2.6, 10); radiators(put, sd * 10.2, 7, 28, 3, sd, 6, 8); }
  const nozzles = [[-5, 0, 3], [5, 0, 3]];
  addNozzles(put, nozzles, 31.5);
  greebles(put, 25, (pt, k, g, w, h, d) => pt(k, g, rx(-8, 8), 6 + h / 2, rx(-14, 26)));
  finalize(root, P, mats);
  return ret(root, {}, nozzles, 31.5, [[-18, 3, 10, 4], [18, 3, 10, 4], [0, 13, 18, 4]], faction, -52);
}

/* ===================== ground emplacements ===================== */
/** Defense battery (~40): armoured hex bunker with a heavy all-round, high-angle twin turret. */
export function buildBattery(mats, faction) {
  const root = new THREE.Group(); root.name = 'Battery';
  const { P, put } = kit();
  put('armor', CYL(22, 26, 10, 6), 0, 5, 0);
  put('hull', CYL(16, 21, 8, 6), 0, 14, 0);
  put('accent', CYL(16.4, 16.4, 1.2, 6), 0, 17.5, 0);
  for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3; put('armor', SB(6, 12, 3), Math.cos(a) * 22, 6, Math.sin(a) * 22, 0, -a); }
  put('window', SB(8, 0.8, 0.3), 0, 15, 19.2); put('dark', CYL(26.5, 26.5, 1, 6), 0, 0.5, 0);
  antennaArray(put, 12, 18, 8, 2, 5);
  finalize(root, P, mats);
  const primary = [];
  mountTurret(root, primary, makeTurret(mats, 5.5, 2, 18), 0, 18, 0, 0, Math.PI);
  primary[0].minPitch = -0.15; primary[0].maxPitch = 1.35;
  return ret(root, { primary }, [], 0, [[16, 18, 0, 3], [-16, 18, 0, 3], [0, 26, 10, 3]], faction, -20);
}
/** Missile battery (~36): launcher rack on a revolving base plus a flak autocannon. */
export function buildMissileBattery(mats, faction) {
  const root = new THREE.Group(); root.name = 'MissileBattery';
  const { P, put } = kit();
  put('armor', CYL(18, 22, 9, 8), 0, 4.5, 0);
  put('hull', B(22, 8, 18), 0, 13, 4);
  for (const sd of [-1, 1]) { put('hull', B(7, 12, 14), sd * 8, 21, 8, -0.6); for (let k = 0; k < 4; k++) put('dark', CYL(1.2, 1.2, 2, 8), sd * 8 + (k % 2 ? 1.8 : -1.8), 24 + (k > 1 ? 2.5 : -1), 2.5, -0.6 + Math.PI / 2); }
  put('accent', SB(22.2, 1.4, 1), 0, 16, -5.2); put('window', SB(6, 0.8, 0.3), 0, 14, -5.4);
  finalize(root, P, mats);
  const primary = [];
  mountTurret(root, primary, makeTurret(mats, 3, 2, 8), 0, 17, -9, 0, Math.PI);
  primary[0].minPitch = -0.15; primary[0].maxPitch = 1.4;
  const launchers = [launcher(root, -8, 25, 4, 1.0), launcher(root, 8, 25, 4, 1.0)];
  return ret(root, { primary, launchers }, [], 0, [[14, 14, 0, 3], [-14, 14, 0, 3], [0, 24, 10, 3]], faction, -20);
}

const BUILDERS = { battery: buildBattery, missileBattery: buildMissileBattery, freighter: buildFreighter, dreadnought: buildDreadnought, destroyer: buildDestroyer, corvette: buildCorvette, artillery: buildArtillery, tactical: buildTactical,
  frigate: buildFrigate, heavyCruiser: buildHeavyCruiser, battlecruiser: buildBattlecruiser, carrier: buildCarrier,
  fighter: buildFighter, raider: buildRaider, hauler: buildHauler, miner: buildMiner };
export function buildShipModel(modelId, mats, faction) { return BUILDERS[modelId](mats, faction); }
