// What stays on this computer: the settings and the best time in each storm. Whatever is found there is checked, and a
// browser that keeps nothing (private windows, storage switched off) only means that it is forgotten.
const KEY = 'grey-harbour';
export const GRAPHICS = ['low', 'medium', 'high'];

const share = (v, or) => (typeof v === 'number' && v >= 0 && v <= 1 ? v : or);
export function createStore(storage, calm = false) {
  let kept = {};
  try { kept = JSON.parse(storage.getItem(KEY)) || {}; } catch { /* nothing there, or nonsense */ }
  const s = kept.settings || {}, best = {};
  for (const [seed, time] of Object.entries(kept.best || {})) if (Number.isFinite(time) && time > 0) best[seed] = time;
  const settings = {
    graphics: GRAPHICS.includes(s.graphics) ? s.graphics : 'high',
    volume: share(s.volume, 0.7),
    shake: share(s.shake, calm ? 0 : 0.7),  // calm: the system asks for less motion
  };
  const save = () => { try { storage.setItem(KEY, JSON.stringify({ settings, best })); } catch { /* full, or not allowed */ } };
  return {
    settings,
    set(name, value) { settings[name] = value; save(); },
    best: (seed) => best[seed] ?? null,
    // A finished run. Says whether it is the best so far in that storm.
    finish(seed, time) {
      if (best[seed] <= time) return false;
      best[seed] = time; save();
      return true;
    },
  };
}

// 3:07.4, never rounded up.
export function clock(time) {
  const tenths = Math.floor(time * 10 + 1e-6), s = Math.floor(tenths / 10);
  return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0') + '.' + (tenths % 10);
}
