/**
 * Weapon definitions. `style` picks the projectile pool: 'light' bolts or 'heavy' bolts,
 * tinted by the firing ship's team.
 */
export const WEAPONS = {
  // ---- primary turret weapons (fire from every turret that bears) ----
  plasmaCannon: {
    name: 'Plasma Cannon', style: 'light', interval: 0.32, burst: 1, burstGap: 0,
    heatPerVolley: 7, heatRecover: 12, overheatResume: 35,
    speed: 950, life: 3.2, damage: 11, spread: 0.0035, slew: 1.1,
  },
  autocannon: {
    name: 'Autocannon', style: 'tracer', interval: 0.24, burst: 2, burstGap: 0.07,
    heatPerVolley: 5, heatRecover: 12, overheatResume: 30,
    speed: 1050, life: 2.2, damage: 4, spread: 0.009, slew: 1.6,
  },
  burstPlasma: {
    name: 'Burst Plasma', style: 'pulse', interval: 1.1, burst: 3, burstGap: 0.1,
    heatPerVolley: 6, heatRecover: 12, overheatResume: 30,
    speed: 900, life: 2.2, damage: 11, spread: 0.006, slew: 2.2,
  },
  heavyAutocannon: {
    name: 'Heavy Autocannon', style: 'tracer', interval: 0.22, burst: 2, burstGap: 0.07,
    heatPerVolley: 5, heatRecover: 13, overheatResume: 30,
    speed: 1100, life: 2.2, damage: 7, spread: 0.007, slew: 1.8,
  },
  raiderPlasma: {
    name: 'Raider Plasma', style: 'light', interval: 0.9, burst: 3, burstGap: 0.09,
    heatPerVolley: 7, heatRecover: 14, overheatResume: 30,
    speed: 1000, life: 2.2, damage: 18, spread: 0.004, slew: 2.6,
  },
  kineticRail: {
    name: 'Kinetic Railgun', style: 'slug', interval: 1.5, burst: 1, burstGap: 0,
    heatPerVolley: 14, heatRecover: 10, overheatResume: 30,
    speed: 2400, life: 2.6, damage: 55, spread: 0.0006, slew: 1.1,
  },
  pulseLaser: {
    name: 'Pulse Laser', style: 'pulse', interval: 0.18, burst: 1, burstGap: 0,
    heatPerVolley: 5, heatRecover: 14, overheatResume: 30,
    speed: 1500, life: 1.5, damage: 5, spread: 0.002, slew: 2.0,
  },
  plasmaBlaster: {
    name: 'Plasma Blaster', style: 'plasma', interval: 0.75, burst: 1, burstGap: 0,
    heatPerVolley: 9, heatRecover: 12, overheatResume: 30,
    speed: 560, life: 3.4, damage: 30, splash: 70, spread: 0.004, slew: 1.0,
  },
  // ---- continuous beam (hitscan; damage and heat per second while held) ----
  beamLaser: {
    name: 'Beam Laser', kind: 'beam', range: 1900, dps: 34, heatPerSec: 20, heatRecover: 13, overheatResume: 30,
    width: 1.3, slew: 1.4, interval: 1, burst: 1, damage: 34, speed: 1e9, life: 0,
  },
  // ---- broadside batteries (side salvo) ----
  broadsidePlasma: {
    name: 'Broadside Plasma Battery', style: 'heavy', reload: 4.5,
    speed: 700, life: 4.2, damage: 24, spread: 0.01, stagger: 0.07, slew: 1.6,
  },
  // ---- guided launchers ----
  missileSalvo: {
    name: 'Missile Salvo', reload: 11, count: 4, gap: 0.2, speed: 240, turn: 1.4,
    damage: 40, life: 10, radius: 6, scale: 1, minRange: 250, maxRange: 2600,
  },
  heavyTorpedo: {
    name: 'Heavy Torpedo', reload: 12, count: 2, gap: 0.45, speed: 210, turn: 0.8,
    damage: 230, life: 14, radius: 10, scale: 2.2, minRange: 150, maxRange: 3200,
  },
  // ---- overcharge & defensive ----
  railgun: { name: 'Overcharge Railgun', interval: 0.8, range: 4500, damage: 240 },
  pdBolt: { name: 'Point Defense', style: 'tracer', interval: 0.2, range: 650, speed: 1150, life: 0.9, damage: 5, spread: 0.006 },
};
