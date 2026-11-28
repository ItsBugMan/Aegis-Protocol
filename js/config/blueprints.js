/**
 * Ship Blueprint registry.
 *  model       → procedural builder in shipFactory.js
 *  hitSpheres  → [z, y, radius] in ship-local space (forward is -Z), used for projectile hits
 *  modules     → 4 active module ids (config/modules.js), bound to Q/E/R/F
 *  card        → 1–5 ratings shown on the class picker
 *  playable    → listed on the class picker
 */
const DREAD_FLIGHT = {
  maxSpeed: 55, accel: 5.5, reverseFactor: 0.45, throttleSpool: 0.45,
  lateralDrag: 0.18, liftMax: 20, liftAccel: 5, liftSpool: 1.1,
  yawMax: 0.17, yawResponse: 0.55, pitchMax: 0.45, pitchResponse: 0.6, bankFactor: 2.4, burnMul: 2.2,
};
const DESTROYER_FLIGHT = {
  maxSpeed: 80, accel: 11, reverseFactor: 0.45, throttleSpool: 0.8,
  lateralDrag: 0.3, liftMax: 26, liftAccel: 8, liftSpool: 1.6,
  yawMax: 0.32, yawResponse: 1.0, pitchMax: 0.45, pitchResponse: 1.0, bankFactor: 1.8, burnMul: 2.0,
};
const CORVETTE_FLIGHT = {
  maxSpeed: 115, accel: 22, reverseFactor: 0.5, throttleSpool: 1.4,
  lateralDrag: 0.5, liftMax: 35, liftAccel: 14, liftSpool: 2.5,
  yawMax: 0.6, yawResponse: 1.8, pitchMax: 0.5, pitchResponse: 1.5, bankFactor: 1.2, burnMul: 1.8,
};
const DREAD_HIT = [[-85, 0, 14], [-55, 0, 20], [-20, 4, 24], [15, 6, 26], [50, 2, 24]];
const DREAD_BUBBLE = { scale: [52, 40, 112], offset: [0, 8, -6] };
const DESTROYER_HIT = [[-45, 0, 9], [-20, 2, 13], [10, 3, 16], [35, 0, 18]];
const DESTROYER_BUBBLE = { scale: [32, 24, 68], offset: [0, 3, -5] };
const CORVETTE_HIT = [[-20, 0, 6], [0, 1, 9], [18, 0, 14]];
const CORVETTE_BUBBLE = { scale: [28, 13, 38], offset: [0, 1, -2] };

export const BLUEPRINTS = {
  /* ======================= PLAYABLE (Aegis Fleet) ======================= */
  dreadnought: {
    id: 'dreadnought', model: 'dreadnought', className: 'Dreadnought', short: 'DREADNOUGHT', playable: true,
    role: 'Ultra-heavy frontline brawler',
    desc: 'Massive hull and shields, five plasma turrets, broadside batteries and heavy torpedoes. Slow to turn: point a fresh shield facing at the enemy.',
    card: { hull: 5, shields: 5, speed: 1, firepower: 5, range: 3 },
    massTons: 500000, length: 180, flight: DREAD_FLIGHT, camDist: 330, camHeight: 38, cruiseSpeed: 1150,
    hullHP: 4200,
    shields: { max: { fore: 1500, stbd: 1100, aft: 900, port: 1100 }, regen: 55, delay: 4 },
    weapons: { primary: 'plasmaCannon', broadside: 'broadsidePlasma', launcher: 'heavyTorpedo', pointDefense: 'pdBolt', railScale: 1 },
    modules: ['emergencyRepair', 'shieldBulwark', 'broadsideOverdrive', 'flakScreen'],
    ai: { style: 'brawler', engageRange: 2300, prefRange: 1100, attackAngle: 1.25, inaccuracy: 0.012, ocChance: 0.08, retreatShield: 0.08, retreatTime: 6 },
    hitSpheres: DREAD_HIT, bubble: DREAD_BUBBLE, bounty: 0,
  },
  aegisDestroyer: {
    id: 'aegisDestroyer', model: 'destroyer', className: 'Destroyer', short: 'DESTROYER', playable: true,
    role: 'Balanced medium-heavy aggressor',
    desc: 'Fast forward speed, rapid-fire heavy autocannons and close-range missile salvos. Afterburner in, swarm the target, flak screen out.',
    card: { hull: 3, shields: 3, speed: 4, firepower: 4, range: 2 },
    massTons: 160000, length: 115, flight: { ...DESTROYER_FLIGHT, maxSpeed: 85, accel: 12, yawMax: 0.34 }, camDist: 240, camHeight: 22, cruiseSpeed: 1500,
    hullHP: 2400,
    shields: { max: { fore: 950, stbd: 700, aft: 500, port: 700 }, regen: 45, delay: 4 },
    weapons: { primary: 'heavyAutocannon', launcher: 'missileSalvo', pointDefense: 'pdBolt', railScale: 0.6 },
    modules: ['afterburner', 'missileSwarm', 'flakScreen', 'emergencyRepair'],
    hitSpheres: DESTROYER_HIT, bubble: DESTROYER_BUBBLE, bounty: 0,
    ai: { style: 'skirmisher', engageRange: 2000, prefRange: 850, attackAngle: 0.5, inaccuracy: 0.014, ocChance: 0.1, retreatShield: 0.15, retreatTime: 6 },
  },
  artilleryCruiser: {
    id: 'artilleryCruiser', model: 'artillery', className: 'Artillery Cruiser', short: 'ARTILLERY', playable: true,
    role: 'Long-range glass cannon',
    desc: 'Three kinetic railgun turrets with extreme velocity and range. Siege Mode anchors the ship for +50% damage and range. Keep your distance.',
    card: { hull: 2, shields: 2, speed: 2, firepower: 4, range: 5 },
    massTons: 220000, length: 150,
    flight: { ...DESTROYER_FLIGHT, maxSpeed: 60, accel: 7, yawMax: 0.22, yawResponse: 0.7, throttleSpool: 0.6 }, camDist: 300, camHeight: 26, cruiseSpeed: 1300,
    hullHP: 2000,
    shields: { max: { fore: 750, stbd: 550, aft: 450, port: 550 }, regen: 40, delay: 4 },
    weapons: { primary: 'kineticRail', pointDefense: 'pdBolt', railScale: 0.9 },
    modules: ['siegeMode', 'scanPulse', 'emergencyWarp', 'emergencyRepair'],
    ai: { style: 'brawler', engageRange: 3000, prefRange: 1900, attackAngle: 0.9, inaccuracy: 0.008, ocChance: 0.08, retreatShield: 0.2, retreatTime: 6 },
    hitSpheres: [[-70, 0, 8], [-35, 0, 11], [0, 2, 13], [35, 2, 14], [60, 0, 16]],
    bubble: { scale: [30, 26, 100], offset: [0, 2, -10] }, bounty: 0,
  },
  tacticalCruiser: {
    id: 'tacticalCruiser', model: 'tactical', className: 'Tactical Cruiser', short: 'TACTICAL', playable: true,
    role: 'Support and electronic warfare',
    desc: 'Tough shields and four rapid pulse lasers. Drain enemy shields into your own, jam their sensors, and repair yourself or allies.',
    card: { hull: 3, shields: 4, speed: 3, firepower: 3, range: 2 },
    massTons: 200000, length: 120,
    flight: { ...DESTROYER_FLIGHT, maxSpeed: 70, accel: 9, yawMax: 0.28, yawResponse: 0.85 }, camDist: 270, camHeight: 24, cruiseSpeed: 1400,
    hullHP: 2600,
    shields: { max: { fore: 1000, stbd: 800, aft: 700, port: 800 }, regen: 70, delay: 3.5 },
    weapons: { primary: 'pulseLaser', pointDefense: 'pdBolt', railScale: 0.7 },
    modules: ['repairBeam', 'shieldTether', 'sensorDisruption', 'shieldRecharge'],
    ai: { style: 'skirmisher', engageRange: 1900, prefRange: 1100, attackAngle: 0.7, inaccuracy: 0.012, ocChance: 0.1, retreatShield: 0.15, retreatTime: 6 },
    hitSpheres: [[-40, 0, 12], [-10, 0, 18], [20, 0, 20], [45, 0, 16]],
    bubble: { scale: [44, 26, 82], offset: [0, 2, -2] }, bounty: 0,
  },
  aegisCorvette: {
    id: 'aegisCorvette', model: 'corvette', className: 'Corvette', short: 'CORVETTE', playable: true,
    role: 'Fast, agile recon and flanker',
    desc: 'Fragile but very fast. Cloak to slip behind targets, hit them with plasma bursts and torpedo runs, then warp out.',
    card: { hull: 1, shields: 1, speed: 5, firepower: 2, range: 2 },
    massTons: 40000, length: 60, flight: { ...CORVETTE_FLIGHT, maxSpeed: 120 }, camDist: 170, camHeight: 14, cruiseSpeed: 1800,
    hullHP: 1200,
    shields: { max: { fore: 500, stbd: 350, aft: 300, port: 350 }, regen: 35, delay: 3.5 },
    weapons: { primary: 'raiderPlasma', launcher: 'heavyTorpedo', pointDefense: 'pdBolt', railScale: 0.5 },
    modules: ['cloak', 'afterburner', 'torpedoRun', 'emergencyWarp'],
    hitSpheres: CORVETTE_HIT, bubble: CORVETTE_BUBBLE, bounty: 0,
    ai: { style: 'raider', engageRange: 1900, prefRange: 1000, attackAngle: 0, inaccuracy: 0.016, ocChance: 0.15, retreatShield: 0.1, retreatTime: 5 },
  },

  /* ======================= CIVILIAN ======================= */
  freighter: {
    id: 'freighter', model: 'freighter', className: 'Bulk Freighter', short: 'FREIGHTER',
    massTons: 300000, length: 150,
    flight: { ...DESTROYER_FLIGHT, maxSpeed: 40, accel: 4, yawMax: 0.14, yawResponse: 0.5, throttleSpool: 0.4 },
    hullHP: 1800,
    shields: { max: { fore: 400, stbd: 400, aft: 400, port: 400 }, regen: 20, delay: 5 },
    weapons: { railScale: 0 },
    hitSpheres: [[-55, 0, 14], [-20, 0, 18], [15, 0, 18], [50, 0, 16]],
    bubble: { scale: [34, 30, 86], offset: [0, 2, -2] }, bounty: 0,
    ai: { style: 'civilian', engageRange: 0, prefRange: 0, attackAngle: 0, inaccuracy: 0, ocChance: 0, retreatShield: 1, retreatTime: 999 },
  },

  /* ======================= HOSTILE (Red Talon) ======================= */
  talonDreadnought: {
    id: 'talonDreadnought', model: 'dreadnought', className: 'Talon Dreadnought', short: 'DREADNOUGHT',
    massTons: 480000, length: 180, flight: DREAD_FLIGHT,
    hullHP: 3000,
    shields: { max: { fore: 1100, stbd: 800, aft: 600, port: 800 }, regen: 45, delay: 4 },
    weapons: { primary: 'plasmaBlaster', broadside: 'broadsidePlasma', launcher: 'missileSalvo', railScale: 0.6 },
    hitSpheres: DREAD_HIT, bubble: DREAD_BUBBLE, bounty: 1500,
    ai: { style: 'brawler', engageRange: 2300, prefRange: 1100, attackAngle: 1.25, inaccuracy: 0.012, ocChance: 0.08, retreatShield: 0.08, retreatTime: 6 },
  },
  destroyer: {
    id: 'destroyer', model: 'destroyer', className: 'Talon Destroyer', short: 'DESTROYER',
    massTons: 160000, length: 115, flight: DESTROYER_FLIGHT,
    hullHP: 1300,
    shields: { max: { fore: 650, stbd: 450, aft: 350, port: 450 }, regen: 35, delay: 4 },
    weapons: { primary: 'autocannon', launcher: 'missileSalvo', railScale: 0.35 },
    hitSpheres: DESTROYER_HIT, bubble: DESTROYER_BUBBLE, bounty: 600,
    ai: { style: 'skirmisher', engageRange: 1900, prefRange: 850, attackAngle: 0.5, inaccuracy: 0.014, ocChance: 0.1, retreatShield: 0.15, retreatTime: 6 },
  },
  corvette: {
    id: 'corvette', model: 'corvette', className: 'Talon Corvette', short: 'CORVETTE',
    massTons: 40000, length: 60, flight: CORVETTE_FLIGHT,
    hullHP: 420,
    shields: { max: { fore: 220, stbd: 150, aft: 110, port: 150 }, regen: 20, delay: 4 },
    weapons: { primary: 'burstPlasma', railScale: 0.25 },
    hitSpheres: CORVETTE_HIT, bubble: CORVETTE_BUBBLE, bounty: 250,
    ai: { style: 'raider', engageRange: 1800, prefRange: 1000, attackAngle: 0, inaccuracy: 0.018, ocChance: 0.15, retreatShield: 0.1, retreatTime: 5 },
  },
};

export const PLAYABLE = Object.values(BLUEPRINTS).filter((b) => b.playable).map((b) => b.id);
