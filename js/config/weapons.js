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
    name: 'Autocannon', style: 'light', interval: 0.24, burst: 2, burstGap: 0.07,
    heatPerVolley: 5, heatRecover: 12, overheatResume: 30,
    speed: 1050, life: 2.2, damage: 4, spread: 0.009, slew: 1.6,
  },
  burstPlasma: {
    name: 'Burst Plasma', style: 'light', interval: 1.1, burst: 3, burstGap: 0.1,
    heatPerVolley: 6, heatRecover: 12, overheatResume: 30,
    speed: 900, life: 2.2, damage: 11, spread: 0.006, slew: 2.2,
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
  pdBolt: { name: 'Point Defense', interval: 0.2, range: 650, speed: 1150, life: 0.9, damage: 5, spread: 0.006 },
};
