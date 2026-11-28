/** Tiny localStorage save. Every access is guarded: storage can be blocked or unavailable. */
const KEY = 'aegis-protocol.save.v1';

export function defaultSave() {
  return {
    credits: 0, sector: 'kepler', ship: 'dreadnought', dock: null, kills: 0, encounters: 0,
    owned: { hulls: ['dreadnought'], weapons: [], modules: [] },
    loadouts: {},            // hull id → { primary, modules[4] }
    wingmen: [],             // [{ bp, hull (0..1) }]
    campaign: { mission: 0, step: 0, progress: 0, done: false },
  };
}

export function loadSave() {
  const d = defaultSave();
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return d;
    const s = JSON.parse(raw);
    const out = { ...d, ...s, owned: { ...d.owned, ...(s.owned || {}) }, campaign: { ...d.campaign, ...(s.campaign || {}) } };
    out.loadouts = s.loadouts || {}; out.wingmen = Array.isArray(s.wingmen) ? s.wingmen : [];
    // migration from Milestone 4 saves: whatever ship you flew is yours
    if (s.ship && !out.owned.hulls.includes(s.ship)) out.owned.hulls.push(s.ship);
    return out;
  } catch (_) { return d; }
}
export function writeSave(data) {
  try { localStorage.setItem(KEY, JSON.stringify(data)); return true; } catch (_) { return false; }
}
export function clearSave() { try { localStorage.removeItem(KEY); } catch (_) { /* ignore */ } }
