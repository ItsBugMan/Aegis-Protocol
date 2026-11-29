/**
 * Prices and outfitting rules for the drydock (Open World only; Wave Survival has every class free).
 * Purchases unlock permanently and are saved.
 */
export const HULL_PRICES = { dreadnought: 0, aegisDestroyer: 6000, artilleryCruiser: 9000, tacticalCruiser: 9000, aegisCorvette: 5000, aegisFrigate: 4500, heavyCruiser: 11000, battlecruiser: 16000, carrier: 15000 };

/** Primary weapons each hull can mount (first entry = factory default, free). */
export const PRIMARY_OPTIONS = {
  dreadnought: ['plasmaCannon', 'beamLaser', 'plasmaBlaster', 'pulseLaser', 'kineticRail'],
  aegisDestroyer: ['heavyAutocannon', 'pulseLaser', 'beamLaser', 'plasmaCannon', 'plasmaBlaster'],
  artilleryCruiser: ['kineticRail', 'plasmaBlaster', 'beamLaser', 'plasmaCannon'],
  tacticalCruiser: ['pulseLaser', 'beamLaser', 'heavyAutocannon', 'plasmaBlaster'],
  aegisCorvette: ['raiderPlasma', 'pulseLaser', 'beamLaser'],
  aegisFrigate: ['plasmaCannon', 'pulseLaser', 'heavyAutocannon', 'beamLaser'],
  heavyCruiser: ['plasmaCannon', 'plasmaBlaster', 'beamLaser', 'kineticRail'],
  battlecruiser: ['plasmaBlaster', 'plasmaCannon', 'kineticRail', 'beamLaser'],
  carrier: ['pulseLaser', 'heavyAutocannon', 'beamLaser'],
};
export const WEAPON_PRICES = { plasmaCannon: 2000, heavyAutocannon: 2000, pulseLaser: 2500, kineticRail: 4000, raiderPlasma: 2000, beamLaser: 4500, plasmaBlaster: 3500 };

/** Modules any hull can fit, plus each hull's specialist modules. */
export const UNIVERSAL_MODULES = ['emergencyRepair', 'afterburner', 'flakScreen', 'shieldRecharge', 'emergencyWarp', 'scanPulse'];
export const CLASS_MODULES = {
  dreadnought: ['shieldBulwark', 'broadsideOverdrive', 'torpedoRun'],
  aegisDestroyer: ['missileSwarm', 'sensorDisruption'],
  artilleryCruiser: ['siegeMode'],
  tacticalCruiser: ['repairBeam', 'shieldTether', 'sensorDisruption'],
  aegisCorvette: ['cloak', 'torpedoRun'],
  aegisFrigate: ['missileSwarm', 'cloak'],
  heavyCruiser: ['shieldBulwark', 'broadsideOverdrive', 'missileSwarm'],
  battlecruiser: ['torpedoRun', 'shieldBulwark', 'broadsideOverdrive'],
  carrier: ['launchFighters', 'repairBeam', 'sensorDisruption'],
};
export const MODULE_PRICES = {
  emergencyRepair: 1500, afterburner: 1200, flakScreen: 1500, shieldRecharge: 1800, emergencyWarp: 2000, scanPulse: 2000,
  shieldBulwark: 2500, broadsideOverdrive: 2500, torpedoRun: 3000, missileSwarm: 2500, sensorDisruption: 3000,
  siegeMode: 3000, repairBeam: 2500, shieldTether: 2500, cloak: 3500, launchFighters: 4000,
};

/** Wingmen for hire: blueprint id → price. Max two at a time. */
export const WINGMAN_PRICES = { aegisCorvette: 1200, aegisFrigate: 1600, aegisDestroyer: 2000, tacticalCruiser: 2500, artilleryCruiser: 2500, heavyCruiser: 3200, dreadnought: 4000, battlecruiser: 4500, carrier: 5000 };
export const MAX_WINGMEN = 2;

export const REPAIR_COST_PER_HP = 0.4;
