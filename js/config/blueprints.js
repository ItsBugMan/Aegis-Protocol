/**
 * Ship Blueprint registry. `model` picks the procedural builder in shipFactory.js.
 * hitSpheres: [z, y, radius] in ship-local space (forward is -Z), used for projectile hits.
 * The remaining playable classes (Destroyer, Artillery/Tactical Cruiser, Corvette for the player)
 * plug in here in later milestones.
 */
const DREAD_FLIGHT = {
  maxSpeed: 55, accel: 5.5, reverseFactor: 0.45, throttleSpool: 0.45,
  lateralDrag: 0.18, liftMax: 20, liftAccel: 5, liftSpool: 1.1,
  yawMax: 0.17, yawResponse: 0.55, pitchMax: 0.45, pitchResponse: 0.6, bankFactor: 2.4, burnMul: 2.2,
};
const DREAD_HIT = [[-85, 0, 14], [-55, 0, 20], [-20, 4, 24], [15, 6, 26], [50, 2, 24]];
const DREAD_BUBBLE = { scale: [52, 40, 112], offset: [0, 8, -6] };

export const BLUEPRINTS = {
  dreadnought: {
    id: 'dreadnought', model: 'dreadnought', className: 'Dreadnought', short: 'DREADNOUGHT',
    massTons: 500000, length: 180, flight: DREAD_FLIGHT,
    hullHP: 4200,
    shields: { max: { fore: 1500, stbd: 1100, aft: 900, port: 1100 }, regen: 55, delay: 4 },
    weapons: { primary: 'plasmaCannon', broadside: 'broadsidePlasma', launcher: 'heavyTorpedo', pointDefense: 'pdBolt', railScale: 1 },
    hitSpheres: DREAD_HIT, bubble: DREAD_BUBBLE, bounty: 0,
  },
  talonDreadnought: {
    id: 'talonDreadnought', model: 'dreadnought', className: 'Talon Dreadnought', short: 'DREADNOUGHT',
    massTons: 480000, length: 180, flight: DREAD_FLIGHT,
    hullHP: 3000,
    shields: { max: { fore: 1100, stbd: 800, aft: 600, port: 800 }, regen: 45, delay: 4 },
    weapons: { primary: 'plasmaCannon', broadside: 'broadsidePlasma', launcher: 'missileSalvo', railScale: 0.6 },
    hitSpheres: DREAD_HIT, bubble: DREAD_BUBBLE, bounty: 1500,
    ai: { style: 'brawler', engageRange: 2300, prefRange: 1100, attackAngle: 1.25, inaccuracy: 0.012, ocChance: 0.08, retreatShield: 0.08, retreatTime: 6 },
  },
  destroyer: {
    id: 'destroyer', model: 'destroyer', className: 'Talon Destroyer', short: 'DESTROYER',
    massTons: 160000, length: 115,
    flight: {
      maxSpeed: 80, accel: 11, reverseFactor: 0.45, throttleSpool: 0.8,
      lateralDrag: 0.3, liftMax: 26, liftAccel: 8, liftSpool: 1.6,
      yawMax: 0.32, yawResponse: 1.0, pitchMax: 0.45, pitchResponse: 1.0, bankFactor: 1.8, burnMul: 2.0,
    },
    hullHP: 1300,
    shields: { max: { fore: 650, stbd: 450, aft: 350, port: 450 }, regen: 35, delay: 4 },
    weapons: { primary: 'autocannon', launcher: 'missileSalvo', railScale: 0.35 },
    hitSpheres: [[-45, 0, 9], [-20, 2, 13], [10, 3, 16], [35, 0, 18]],
    bubble: { scale: [32, 24, 68], offset: [0, 3, -5] }, bounty: 600,
    ai: { style: 'skirmisher', engageRange: 1900, prefRange: 850, attackAngle: 0.5, inaccuracy: 0.014, ocChance: 0.1, retreatShield: 0.15, retreatTime: 6 },
  },
  corvette: {
    id: 'corvette', model: 'corvette', className: 'Talon Corvette', short: 'CORVETTE',
    massTons: 40000, length: 60,
    flight: {
      maxSpeed: 115, accel: 22, reverseFactor: 0.5, throttleSpool: 1.4,
      lateralDrag: 0.5, liftMax: 35, liftAccel: 14, liftSpool: 2.5,
      yawMax: 0.6, yawResponse: 1.8, pitchMax: 0.5, pitchResponse: 1.5, bankFactor: 1.2, burnMul: 1.8,
    },
    hullHP: 420,
    shields: { max: { fore: 220, stbd: 150, aft: 110, port: 150 }, regen: 20, delay: 4 },
    weapons: { primary: 'burstPlasma', railScale: 0.25 },
    hitSpheres: [[-20, 0, 6], [0, 1, 9], [18, 0, 14]],
    bubble: { scale: [28, 13, 38], offset: [0, 1, -2] }, bounty: 250,
    ai: { style: 'raider', engageRange: 1800, prefRange: 1000, attackAngle: 0, inaccuracy: 0.018, ocChance: 0.15, retreatShield: 0.1, retreatTime: 5 },
  },
};
