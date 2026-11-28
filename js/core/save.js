/** Tiny localStorage save. Every access is guarded: storage can be blocked or unavailable. */
const KEY = 'aegis-protocol.save.v1';

export const DEFAULT_SAVE = { credits: 0, sector: 'kepler', ship: 'dreadnought', dock: null, kills: 0, encounters: 0 };

export function loadSave() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return { ...DEFAULT_SAVE };
    return { ...DEFAULT_SAVE, ...JSON.parse(raw) };
  } catch (_) { return { ...DEFAULT_SAVE }; }
}
export function writeSave(data) {
  try { localStorage.setItem(KEY, JSON.stringify(data)); return true; } catch (_) { return false; }
}
export function clearSave() { try { localStorage.removeItem(KEY); } catch (_) { /* ignore */ } }
