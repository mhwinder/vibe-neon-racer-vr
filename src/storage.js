// localStorage wrapper. Everything lives in the headset browser, keyed by the
// site origin — clearing browser data wipes it.

const K = {
  calibration: 'nr.calibration',
  settings: 'nr.settings',
  island: (n) => (n === 0 ? 'nr.current' : `nr.island.${n}`), // island 0 keeps the pre-archipelago key
  slot: (n) => `nr.slot.${n}`,
  best: (h) => `nr.best.${h}`,
  ghost: (h) => `nr.ghost.${h}`,
};

function get(key) {
  try {
    const v = localStorage.getItem(key);
    return v == null ? null : JSON.parse(v);
  } catch (e) { return null; }
}
function set(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch (e) { return false; }
}
function getRaw(key) {
  try { return localStorage.getItem(key); } catch (e) { return null; }
}
function setRaw(key, str) {
  try { localStorage.setItem(key, str); return true; } catch (e) { return false; }
}
function del(key) {
  try { localStorage.removeItem(key); } catch (e) { /* ignore */ }
}

export const Store = {
  SLOTS: 6,
  getCalibration: () => get(K.calibration),
  setCalibration: (c) => set(K.calibration, { ...c, savedAt: Date.now() }),
  clearCalibration: () => del(K.calibration),

  getSettings: () => get(K.settings) || {},
  setSettings: (s) => set(K.settings, s),

  /** Which island of the archipelago is live. Each island keeps its own track. */
  island: 0,
  getCurrent: () => getRaw(K.island(Store.island)),
  setCurrent: (str) => setRaw(K.island(Store.island), str),
  getIsland: (n) => getRaw(K.island(n)),

  getSlot: (n) => getRaw(K.slot(n)),
  setSlot: (n, str) => setRaw(K.slot(n), str),

  getBest: (hash) => get(K.best(hash)) || {},
  setBest: (hash, b) => set(K.best(hash), b),

  getGhost: (hash) => get(K.ghost(hash)),
  setGhost: (hash, g) => set(K.ghost(hash), g),
};
