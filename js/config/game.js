/** Global tuning. Ship-specific numbers live in blueprints.js, weapon numbers in weapons.js. */
export const GAME = {
  metersPerUnit: 8, // 1 world unit = 8 m; the Dreadnought hull is ~1.4 km
  power: { base: 50, focusHigh: 75, focusLow: 37.5, ocHigh: 100, ocLow: 25, shiftRate: 55, ocDuration: 7, ocCooldown: 15 },
  camera: { dist: 330, minDist: 170, maxDist: 800, fov: 60, zoomFov: 20, pitchMin: -1.0, pitchMax: 1.15, mouseSens: 0.0032, touchSens: 0.0065, follow: 5 },
  combat: {
    firstWaveDelay: 6,
    intermission: 10,
    waveRepair: 0.3,      // fraction of max hull repaired after each cleared wave
    spawnDistance: 2500,
    lockCone: 0.21,       // radians around the reticle that grab target lock
    lockRange: 7000,
  },
  waves: [
    { name: 'Pirate Pickets', ships: [['corvette', 2]] },
    { name: 'Raiding Party', ships: [['corvette', 3]] },
    { name: 'Talon Strike Group', ships: [['destroyer', 1], ['corvette', 2]] },
    { name: 'Twin Blades', ships: [['destroyer', 2], ['corvette', 1]] },
    { name: 'The Iron Talon', ships: [['talonDreadnought', 1], ['corvette', 2]] },
  ],
};
