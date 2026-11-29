/**
 * Galactic powers (fictional factions placed on the real star map).
 *  capital   real star id from stars.js
 *  size      how many systems the power starts with
 *  ideo      [authority (-1 democratic … 1 autocratic), economy (-1 collective … 1 market), militarism 0…1, openness 0…1]
 *  aggression / trade drive the politics simulation
 *  pirate    raiders: at war with everyone, never negotiate, cannot be joined
 */
export const POWERS = {
  terran: {
    name: 'Terran Union', short: 'TERRAN', capital: 'sol', size: 30, color: '#4fa3ff',
    ideo: [-0.4, 0.3, 0.4, 0.7], aggression: 0.3, trade: 0.8,
    blurb: 'The old democratic core around Sol. Bureaucratic, wealthy and cautious.',
  },
  aegis: {
    name: 'Aegis Protectorate', short: 'AEGIS', capital: 'tau-ceti', size: 24, color: '#8fe9ff',
    ideo: [0.1, 0.1, 0.8, 0.5], aggression: 0.35, trade: 0.5,
    blurb: 'A military protectorate guarding the frontier from Tau Ceti. Your original commission.',
  },
  centauri: {
    name: 'Centauri Compact', short: 'CENTAURI', capital: 'rigil-kentaurus', size: 18, color: '#5dffa8',
    ideo: [-0.6, 0.9, 0.2, 0.8], aggression: 0.15, trade: 1.0,
    blurb: 'Merchant republics of Alpha Centauri. Rich, open and averse to war.',
  },
  sirius: {
    name: 'Sirius Hegemony', short: 'SIRIUS', capital: 'sirius', size: 28, color: '#c47bff',
    ideo: [0.9, 0.2, 0.9, 0.1], aggression: 0.85, trade: 0.3,
    blurb: 'An expansionist autocracy ruled from the blazing white star Sirius.',
  },
  procyon: {
    name: 'Procyon Syndicate', short: 'PROCYON', capital: 'procyon', size: 20, color: '#ffb347',
    ideo: [0.5, 1.0, 0.5, 0.4], aggression: 0.5, trade: 0.9,
    blurb: 'Corporate megastates. Everything is for sale, including loyalty.',
  },
  altair: {
    name: 'Altair Dominion', short: 'ALTAIR', capital: 'altair', size: 24, color: '#ff6a5a',
    ideo: [0.7, -0.2, 1.0, 0.2], aggression: 0.8, trade: 0.2,
    blurb: 'A martial dominion that measures worth in conquered systems.',
  },
  vega: {
    name: 'Vega Concord', short: 'VEGA', capital: 'vega', size: 22, color: '#ffe066',
    ideo: [-0.5, -0.4, 0.2, 0.9], aggression: 0.15, trade: 0.6,
    blurb: 'A scientific concord of research worlds. Peaceful, but well defended.',
  },
  cygni: {
    name: 'Cygnus Free Worlds', short: 'CYGNUS', capital: '61-cygni', size: 18, color: '#7fd1b9',
    ideo: [-0.9, 0.5, 0.4, 0.8], aggression: 0.35, trade: 0.7,
    blurb: 'Fiercely independent colonies around 61 Cygni.',
  },
  fomalhaut: {
    name: 'Fomalhaut Freeholds', short: 'FOMALHAUT', capital: 'fomalhaut', size: 16, color: '#ff8fc8',
    ideo: [0.2, -0.7, 0.6, 0.3], aggression: 0.55, trade: 0.4,
    blurb: 'Clan freeholds of the southern reach. Proud, prickly, honour-bound.',
  },
  talon: {
    name: 'Red Talon', short: 'TALON', capital: 'barnard-s-star', size: 8, color: '#ff3b3b', pirate: true,
    ideo: [0.6, 0.6, 1.0, 0.0], aggression: 1.0, trade: 0,
    blurb: 'Pirate clans raiding from Barnard\'s Star.',
  },
  wolf: {
    name: 'Wolf Raiders', short: 'WOLF', capital: 'wolf-359', size: 7, color: '#d9532f', pirate: true,
    ideo: [0.4, 0.4, 1.0, 0.0], aggression: 1.0, trade: 0,
    blurb: 'Raider bands based around Wolf 359.',
  },
};
export const POWER_IDS = Object.keys(POWERS);
export const isPirate = (id) => !!(POWERS[id] && POWERS[id].pirate);

/** Natural relation (-60 … +60) from ideological distance. */
export function affinity(a, b) {
  const A = POWERS[a].ideo, B = POWERS[b].ideo;
  let d = 0; for (let i = 0; i < 4; i++) d += (A[i] - B[i]) ** 2;
  return Math.round(60 - Math.sqrt(d) * 48);
}

export const RANKS = [
  ['Ensign', 0], ['Lieutenant', 120], ['Commander', 350], ['Captain', 800], ['Commodore', 1600], ['Admiral', 3200],
];
export function rankFor(merit) { let r = 0; for (let i = 0; i < RANKS.length; i++) if (merit >= RANKS[i][1]) r = i; return r; }
