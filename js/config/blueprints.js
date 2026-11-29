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


  /* ---- Milestone 8 playable hulls ---- */
  aegisFrigate: {
    id: 'aegisFrigate', model: 'frigate', className: 'Frigate', short: 'FRIGATE', playable: true,
    role: 'Fast escort and picket',
    desc: 'Quicker than a destroyer and tougher than a corvette. Twin plasma turrets above and below, light missiles, good all-rounder.',
    card: { hull: 2, shields: 2, speed: 4, firepower: 3, range: 3 },
    massTons: 90000, length: 85, flight: { ...DESTROYER_FLIGHT, maxSpeed: 98, accel: 15, yawMax: 0.42, yawResponse: 1.3, throttleSpool: 1.0 }, camDist: 210, camHeight: 18, cruiseSpeed: 1650,
    hullHP: 1800, shields: { max: { fore: 750, stbd: 550, aft: 450, port: 550 }, regen: 40, delay: 3.5 },
    weapons: { primary: 'plasmaCannon', launcher: 'missileSalvo', pointDefense: 'pdBolt', railScale: 0.5 },
    modules: ['afterburner', 'flakScreen', 'scanPulse', 'emergencyRepair'],
    hitSpheres: [[-32, 0, 7], [-10, 1, 10], [14, 0, 13], [32, 0, 12]], bubble: { scale: [34, 20, 52], offset: [0, 2, -2] }, bounty: 0,
    ai: { style: 'skirmisher', engageRange: 2000, prefRange: 900, attackAngle: 0.45, inaccuracy: 0.014, ocChance: 0.12, retreatShield: 0.15, retreatTime: 5 },
  },
  heavyCruiser: {
    id: 'heavyCruiser', model: 'heavyCruiser', className: 'Heavy Cruiser', short: 'HVY CRUISER', playable: true,
    role: 'Line combatant',
    desc: 'Three heavy turrets plus small broadside batteries and missiles. A dreadnought in miniature: slower to kill than it looks.',
    card: { hull: 4, shields: 4, speed: 2, firepower: 4, range: 3 },
    massTons: 280000, length: 140, flight: { ...DREAD_FLIGHT, maxSpeed: 64, accel: 7.5, yawMax: 0.24, yawResponse: 0.75, throttleSpool: 0.6 }, camDist: 290, camHeight: 30, cruiseSpeed: 1300,
    hullHP: 3200, shields: { max: { fore: 1250, stbd: 950, aft: 750, port: 950 }, regen: 50, delay: 4 },
    weapons: { primary: 'plasmaCannon', broadside: 'broadsidePlasma', launcher: 'missileSalvo', pointDefense: 'pdBolt', railScale: 0.85 },
    modules: ['shieldBulwark', 'broadsideOverdrive', 'flakScreen', 'emergencyRepair'],
    hitSpheres: [[-62, 0, 10], [-32, 0, 15], [0, 3, 18], [32, 2, 18], [52, 0, 16]], bubble: { scale: [42, 34, 88], offset: [0, 6, -4] }, bounty: 0,
    ai: { style: 'brawler', engageRange: 2200, prefRange: 1000, attackAngle: 1.1, inaccuracy: 0.012, ocChance: 0.08, retreatShield: 0.1, retreatTime: 6 },
  },
  battlecruiser: {
    id: 'battlecruiser', model: 'battlecruiser', className: 'Battlecruiser', short: 'BATTLECRUISER', playable: true,
    role: 'Fast capital striker',
    desc: 'Dreadnought-class guns on a racing hull: five heavy plasma blaster turrets and heavy torpedoes, but thinner armour than a dreadnought.',
    card: { hull: 4, shields: 4, speed: 3, firepower: 5, range: 4 },
    massTons: 380000, length: 200, flight: { ...DREAD_FLIGHT, maxSpeed: 78, accel: 8, yawMax: 0.2, yawResponse: 0.6, throttleSpool: 0.55 }, camDist: 360, camHeight: 36, cruiseSpeed: 1450,
    hullHP: 3600, shields: { max: { fore: 1350, stbd: 1000, aft: 800, port: 1000 }, regen: 50, delay: 4 },
    weapons: { primary: 'plasmaBlaster', launcher: 'heavyTorpedo', pointDefense: 'pdBolt', railScale: 1 },
    modules: ['afterburner', 'torpedoRun', 'shieldBulwark', 'emergencyRepair'],
    hitSpheres: [[-95, 0, 10], [-60, 0, 15], [-20, 2, 18], [20, 3, 19], [55, 0, 20], [80, 0, 17]], bubble: { scale: [44, 36, 124], offset: [0, 6, -8] }, bounty: 0,
    ai: { style: 'brawler', engageRange: 2500, prefRange: 1300, attackAngle: 0.6, inaccuracy: 0.01, ocChance: 0.1, retreatShield: 0.1, retreatTime: 6 },
  },
  carrier: {
    id: 'carrier', model: 'carrier', className: 'Carrier', short: 'CARRIER', playable: true,
    role: 'Fighter carrier and fleet support',
    desc: 'Lightly gunned but launches fighter squadrons that hunt your targets. Keep your distance, keep the hangars cycling, repair your wing.',
    card: { hull: 4, shields: 4, speed: 1, firepower: 3, range: 4 },
    massTons: 420000, length: 190, flight: { ...DREAD_FLIGHT, maxSpeed: 52, accel: 5, yawMax: 0.16 }, camDist: 360, camHeight: 40, cruiseSpeed: 1150,
    hullHP: 3800, shields: { max: { fore: 1400, stbd: 1100, aft: 900, port: 1100 }, regen: 55, delay: 4 },
    weapons: { primary: 'pulseLaser', pointDefense: 'pdBolt', railScale: 0.6 },
    modules: ['launchFighters', 'repairBeam', 'flakScreen', 'shieldRecharge'],
    hitSpheres: [[-85, 0, 14], [-45, 0, 20], [0, 2, 22], [45, 2, 22], [78, 0, 18], [20, 22, 9]], bubble: { scale: [52, 34, 118], offset: [0, 4, -4] }, bounty: 0,
    ai: { style: 'brawler', engageRange: 2800, prefRange: 1800, attackAngle: 1.2, inaccuracy: 0.012, ocChance: 0.05, retreatShield: 0.2, retreatTime: 6, launches: true },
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


  hauler: {
    id: 'hauler', model: 'hauler', className: 'Hauler', short: 'HAULER',
    massTons: 160000, length: 100, flight: { ...DESTROYER_FLIGHT, maxSpeed: 48, accel: 5, yawMax: 0.18, yawResponse: 0.6, throttleSpool: 0.5 },
    hullHP: 900, shields: { max: { fore: 250, stbd: 250, aft: 250, port: 250 }, regen: 15, delay: 5 }, weapons: { railScale: 0 },
    hitSpheres: [[-40, 0, 9], [-12, 0, 10], [16, 0, 10], [42, 0, 10]], bubble: { scale: [22, 18, 60], offset: [0, 0, 0] }, bounty: 0,
    ai: { style: 'civilian', engageRange: 0, prefRange: 0, attackAngle: 0, inaccuracy: 0, ocChance: 0, retreatShield: 1, retreatTime: 999 },
  },
  miner: {
    id: 'miner', model: 'miner', className: 'Mining Barge', short: 'MINER',
    massTons: 120000, length: 80, flight: { ...DESTROYER_FLIGHT, maxSpeed: 40, accel: 4, yawMax: 0.2, yawResponse: 0.6, throttleSpool: 0.5 },
    hullHP: 1100, shields: { max: { fore: 300, stbd: 300, aft: 300, port: 300 }, regen: 15, delay: 5 }, weapons: { railScale: 0 },
    hitSpheres: [[-36, -2, 6], [-8, 0, 12], [16, 0, 14]], bubble: { scale: [30, 18, 50], offset: [0, 0, -6] }, bounty: 0,
    ai: { style: 'civilian', engageRange: 0, prefRange: 0, attackAngle: 0, inaccuracy: 0, ocChance: 0, retreatShield: 1, retreatTime: 999 },
  },

  /* ======================= NPC WARSHIPS (any faction) ======================= */

  frigate: {
    id: 'frigate', model: 'frigate', className: 'Frigate', short: 'FRIGATE',
    massTons: 90000, length: 85, flight: { ...DESTROYER_FLIGHT, maxSpeed: 95, accel: 14, yawMax: 0.4, yawResponse: 1.2 },
    hullHP: 850, shields: { max: { fore: 420, stbd: 300, aft: 240, port: 300 }, regen: 28, delay: 4 },
    weapons: { primary: 'plasmaCannon', launcher: 'missileSalvo', railScale: 0.3 },
    hitSpheres: [[-32, 0, 7], [-10, 1, 10], [14, 0, 13], [32, 0, 12]], bubble: { scale: [34, 20, 52], offset: [0, 2, -2] }, bounty: 450,
    ai: { style: 'skirmisher', engageRange: 1900, prefRange: 900, attackAngle: 0.45, inaccuracy: 0.016, ocChance: 0.12, retreatShield: 0.15, retreatTime: 5 },
  },
  npcHeavyCruiser: {
    id: 'npcHeavyCruiser', model: 'heavyCruiser', className: 'Heavy Cruiser', short: 'HVY CRUISER',
    massTons: 280000, length: 140, flight: { ...DREAD_FLIGHT, maxSpeed: 62, accel: 7, yawMax: 0.23, yawResponse: 0.7 },
    hullHP: 2200, shields: { max: { fore: 900, stbd: 650, aft: 500, port: 650 }, regen: 40, delay: 4 },
    weapons: { primary: 'plasmaCannon', broadside: 'broadsidePlasma', launcher: 'missileSalvo', railScale: 0.5 },
    hitSpheres: [[-62, 0, 10], [-32, 0, 15], [0, 3, 18], [32, 2, 18], [52, 0, 16]], bubble: { scale: [42, 34, 88], offset: [0, 6, -4] }, bounty: 1000,
    ai: { style: 'brawler', engageRange: 2200, prefRange: 1000, attackAngle: 1.1, inaccuracy: 0.013, ocChance: 0.08, retreatShield: 0.1, retreatTime: 6 },
  },
  npcBattlecruiser: {
    id: 'npcBattlecruiser', model: 'battlecruiser', className: 'Battlecruiser', short: 'BATTLECRUISER',
    massTons: 380000, length: 200, flight: { ...DREAD_FLIGHT, maxSpeed: 74, accel: 7.5, yawMax: 0.19, yawResponse: 0.55 },
    hullHP: 2700, shields: { max: { fore: 1000, stbd: 750, aft: 600, port: 750 }, regen: 40, delay: 4 },
    weapons: { primary: 'plasmaBlaster', launcher: 'heavyTorpedo', railScale: 0.6 },
    hitSpheres: [[-95, 0, 10], [-60, 0, 15], [-20, 2, 18], [20, 3, 19], [55, 0, 20], [80, 0, 17]], bubble: { scale: [44, 36, 124], offset: [0, 6, -8] }, bounty: 1600,
    ai: { style: 'brawler', engageRange: 2500, prefRange: 1300, attackAngle: 0.6, inaccuracy: 0.012, ocChance: 0.1, retreatShield: 0.1, retreatTime: 6 },
  },
  npcCarrier: {
    id: 'npcCarrier', model: 'carrier', className: 'Carrier', short: 'CARRIER',
    massTons: 420000, length: 190, flight: { ...DREAD_FLIGHT, maxSpeed: 50, accel: 5, yawMax: 0.15 },
    hullHP: 2800, shields: { max: { fore: 1000, stbd: 800, aft: 650, port: 800 }, regen: 40, delay: 4 },
    weapons: { primary: 'pulseLaser', railScale: 0.4 },
    modules: ['launchFighters'],
    hitSpheres: [[-85, 0, 14], [-45, 0, 20], [0, 2, 22], [45, 2, 22], [78, 0, 18], [20, 22, 9]], bubble: { scale: [52, 34, 118], offset: [0, 4, -4] }, bounty: 1800,
    ai: { style: 'brawler', engageRange: 2800, prefRange: 1900, attackAngle: 1.2, inaccuracy: 0.014, ocChance: 0.05, retreatShield: 0.2, retreatTime: 6, launches: true },
  },
  fighter: {
    id: 'fighter', model: 'fighter', className: 'Fighter', short: 'FIGHTER',
    massTons: 2000, length: 20, flight: { ...CORVETTE_FLIGHT, maxSpeed: 165, accel: 45, yawMax: 1.1, yawResponse: 3.2, throttleSpool: 3, lateralDrag: 0.9, liftMax: 60, liftAccel: 30 },
    hullHP: 110, shields: { max: { fore: 60, stbd: 40, aft: 30, port: 40 }, regen: 10, delay: 4 },
    weapons: { primary: 'burstPlasma', railScale: 0 },
    hitSpheres: [[-4, 0, 4], [5, 0, 5]], bubble: { scale: [9, 4, 12], offset: [0, 0, 0] }, bounty: 60,
    ai: { style: 'raider', engageRange: 2600, prefRange: 700, attackAngle: 0, inaccuracy: 0.02, ocChance: 0, retreatShield: 0, retreatTime: 3 },
  },
  raider: {
    id: 'raider', model: 'raider', className: 'Raider', short: 'RAIDER',
    massTons: 60000, length: 75, flight: { ...CORVETTE_FLIGHT, maxSpeed: 105, accel: 18, yawMax: 0.5 },
    hullHP: 650, shields: { max: { fore: 260, stbd: 200, aft: 160, port: 200 }, regen: 22, delay: 4 },
    weapons: { primary: 'autocannon', launcher: 'missileSalvo', railScale: 0.25 },
    hitSpheres: [[-26, 0, 6], [-4, 1, 9], [16, 0, 11]], bubble: { scale: [30, 16, 46], offset: [0, 1, -2] }, bounty: 350,
    ai: { style: 'raider', engageRange: 1900, prefRange: 950, attackAngle: 0, inaccuracy: 0.018, ocChance: 0.15, retreatShield: 0.1, retreatTime: 5 },
  },

  /* ---- Red Talon ---- */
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
  /* ======================= GROUND EMPLACEMENTS (static) ======================= */
  groundBattery: {
    id: 'groundBattery', model: 'battery', className: 'Defense Battery', short: 'BATTERY', static: true,
    massTons: 5e6, length: 48, flight: { ...CORVETTE_FLIGHT, maxSpeed: 1 },
    hullHP: 1500, shields: { max: { fore: 420, stbd: 420, aft: 420, port: 420 }, regen: 18, delay: 5 },
    weapons: { primary: 'plasmaCannon', pointDefense: 'pdBolt', railScale: 0 },
    hitSpheres: [[0, 10, 22], [0, 22, 10]], bubble: { scale: [56, 40, 56], offset: [0, 12, 0] }, bounty: 320,
    ai: { style: 'turret', engageRange: 3000, prefRange: 0, attackAngle: 0, inaccuracy: 0.016, ocChance: 0, retreatShield: 0, retreatTime: 1 },
  },
  missileBattery: {
    id: 'missileBattery', model: 'missileBattery', className: 'Missile Battery', short: 'SAM SITE', static: true,
    massTons: 5e6, length: 44, flight: { ...CORVETTE_FLIGHT, maxSpeed: 1 },
    hullHP: 1150, shields: { max: { fore: 340, stbd: 340, aft: 340, port: 340 }, regen: 16, delay: 5 },
    weapons: { primary: 'heavyAutocannon', launcher: 'missileSalvo', pointDefense: 'pdBolt', railScale: 0 },
    hitSpheres: [[0, 10, 20], [4, 22, 10]], bubble: { scale: [50, 40, 50], offset: [0, 12, 0] }, bounty: 280,
    ai: { style: 'turret', engageRange: 3000, prefRange: 0, attackAngle: 0, inaccuracy: 0.02, ocChance: 0, retreatShield: 0, retreatTime: 1 },
  },
};

export const PLAYABLE = Object.values(BLUEPRINTS).filter((b) => b.playable).map((b) => b.id);
