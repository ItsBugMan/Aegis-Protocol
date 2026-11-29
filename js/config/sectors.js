/**
 * Hand-built campaign sectors, each pinned to a real star (`star` = id in config/galaxy/stars.js).
 * Their jump gates are generated from the real neighbouring stars (js/galaxy/galaxy.js); the `gates`
 * listed here are ignored. Every other star system is generated procedurally from the star catalogue.
 *
 * Star sectors of the open world. Positions are world units (1 u = 8 m).
 * Gates link sectors both ways: arriving from A puts you at the gate in B whose `to` is A.
 *
 * planets: type gas | ice | lava | rock, palette picks colours, rings optional
 * fields:  asteroid fields { center, radius, count, flat (y spread) }
 * stations: kind shipyard | outpost | cloudCity; dockable ones repair you and set your respawn point
 * encounters: max simultaneous, spawn interval range (s), weighted encounter types
 */
export const HANDCRAFTED = {
  kepler: {
    id: 'kepler', star: 'tau-ceti', name: "Kepler's Reach", danger: 1, seed: 1337,
    desc: 'Aegis frontier system: a banded gas giant, the Kepler Shipyards and a loose asteroid belt.',
    sky: { base: '#010209', cols: ['90,60,170', '40,90,180', '170,60,130', '40,150,160', '210,120,70'], bandTilt: 0.13 },
    sun: { dir: [0.55, 0.32, -0.77], color: 0xfff0d8, glow: 0xfff1d0, halo: 0xff9a50, intensity: 3.3, fill: 0x5a78c0 },
    planets: [
      { name: 'Kepler-IV', type: 'gas', palette: 'amber', radius: 9000, pos: [-26000, -5000, -42000], rings: true, atmo: [1, 0.72, 0.45] },
      { name: 'Vashti', type: 'rock', palette: 'grey', radius: 1500, pos: [9000, 3200, -24000], atmo: [0.6, 0.75, 0.95], settled: true },
    ],
    fields: [
      { name: 'Kepler Belt', center: [2600, -150, -4200], radius: 2200, count: 450, flat: 700 },
      { name: 'Outer Drift', center: [17000, 400, 9000], radius: 3200, count: 320, flat: 900 },
    ],
    stations: [{ kind: 'shipyard', name: 'Kepler Shipyards', pos: [-2600, 250, -3300], dockable: true, faction: 'aegis' }],
    gates: [
      { to: 'cinder', pos: [24000, 0, -16000] },
      { to: 'halcyon', pos: [-28000, 1200, 15000] },
    ],
    spawn: [0, 0, 0],
    encounters: { max: 2, interval: [35, 70], weights: { distress: 3, skirmish: 2, derelict: 2, bounty: 1 }, ambushChance: 0.05 },
  },
  cinder: {
    id: 'cinder', star: 'barnard-s-star', name: 'Cinder Belt', danger: 2, seed: 4242,
    desc: 'A red dwarf, a molten world and dense rock fields. Red Talon territory.',
    sky: { base: '#080102', cols: ['170,40,30', '120,30,60', '200,90,40', '90,20,20', '150,60,90'], bandTilt: 0.2 },
    sun: { dir: [-0.4, 0.25, -0.88], color: 0xffb090, glow: 0xffc0a0, halo: 0xff5030, intensity: 2.8, fill: 0x803040 },
    planets: [
      { name: 'Pyre', type: 'lava', palette: 'lava', radius: 5500, pos: [14000, -3000, -36000], atmo: [1, 0.35, 0.15] },
      { name: 'Ash', type: 'rock', palette: 'dark', radius: 1200, pos: [-12000, 2500, -20000] },
    ],
    fields: [
      { name: 'The Cinders', center: [-6000, 0, -8000], radius: 4000, count: 650, flat: 900 },
      { name: 'Slag Ring', center: [9000, -300, 6000], radius: 3000, count: 450, flat: 600 },
      { name: 'Black Shoal', center: [-15000, 600, 12000], radius: 2600, count: 300, flat: 700 },
    ],
    stations: [{ kind: 'outpost', name: 'Ashfall Outpost', pos: [3000, 400, 3500], dockable: true, faction: 'civil' }],
    gates: [
      { to: 'kepler', pos: [-22000, 0, 18000] },
      { to: 'tempest', pos: [26000, -800, -6000] },
    ],
    spawn: [0, 0, 0],
    encounters: { max: 3, interval: [30, 55], weights: { distress: 2, skirmish: 1, derelict: 2, bounty: 3 }, ambushChance: 0.1 },
  },
  halcyon: {
    id: 'halcyon', star: 'ran', name: 'Halcyon Yards', danger: 1, seed: 9001,
    desc: 'A blue-white star and a ringed ice world, ringed in turn by Aegis orbital shipyards.',
    sky: { base: '#010309', cols: ['40,90,180', '60,140,200', '30,60,140', '120,160,220', '80,70,170'], bandTilt: 0.08 },
    sun: { dir: [0.2, 0.5, -0.84], color: 0xe0ecff, glow: 0xe8f0ff, halo: 0x6aa0ff, intensity: 3.6, fill: 0x6080c0 },
    planets: [
      { name: 'Halcyon', type: 'ice', palette: 'ice', radius: 7000, pos: [-8000, -2000, -34000], rings: true, atmo: [0.55, 0.8, 1] },
      { name: 'Ward', type: 'rock', palette: 'grey', radius: 900, pos: [6000, 1500, -22000] },
    ],
    fields: [{ name: 'Rime Field', center: [12000, 0, 4000], radius: 2400, count: 300, flat: 500 }],
    stations: [
      { kind: 'shipyard', name: 'Halcyon Prime', pos: [-5000, 600, -16000], dockable: true, faction: 'aegis' },
      { kind: 'outpost', name: 'Yard 7', pos: [3500, -300, -14000], dockable: true, faction: 'aegis' },
      { kind: 'outpost', name: 'Yard 12', pos: [-12000, 900, -11000], dockable: false, faction: 'aegis' },
    ],
    gates: [
      { to: 'kepler', pos: [20000, 0, 16000] },
      { to: 'tempest', pos: [-24000, 1500, 4000] },
    ],
    spawn: [0, 0, 0],
    encounters: { max: 2, interval: [40, 80], weights: { distress: 3, skirmish: 3, derelict: 1, bounty: 1 }, ambushChance: 0.04 },
  },
  tempest: {
    id: 'tempest', star: 'gliese-876', name: 'Tempest Deep', danger: 3, seed: 777,
    desc: 'A colossal storm giant with floating cloud cities. Contested by everyone.',
    sky: { base: '#040108', cols: ['120,50,170', '200,80,140', '60,40,150', '220,140,90', '90,30,110'], bandTilt: 0.16 },
    sun: { dir: [0.7, 0.2, 0.68], color: 0xffe8c8, glow: 0xfff0d8, halo: 0xffa060, intensity: 3.0, fill: 0x7050a0 },
    planets: [
      { name: 'Tempest', type: 'gas', palette: 'storm', radius: 18000, pos: [0, -24000, -30000], rings: false, atmo: [0.9, 0.55, 1] },
      { name: 'Lull', type: 'ice', palette: 'pale', radius: 1600, pos: [-22000, 6000, -9000] },
    ],
    fields: [{ name: 'Storm Debris', center: [9000, 0, 12000], radius: 3000, count: 380, flat: 900 }],
    stations: [
      { kind: 'cloudCity', name: 'Aerie', pos: [-4000, -4500, -16000], dockable: true, faction: 'civil' },
      { kind: 'cloudCity', name: 'Gale Spire', pos: [9000, -5200, -18000], dockable: true, faction: 'civil' },
    ],
    gates: [
      { to: 'cinder', pos: [-24000, 0, 18000] },
      { to: 'halcyon', pos: [24000, 1000, 15000] },
    ],
    spawn: [0, 0, 0],
    encounters: { max: 3, interval: [25, 50], weights: { distress: 2, skirmish: 3, derelict: 1, bounty: 3 }, ambushChance: 0.12 },
  },
};
