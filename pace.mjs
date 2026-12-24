// Fewer pixels when the machine cannot keep up, and all of them again when it can.
// Give it the time between two frames, in ms. It judges once every 60 frames and calls set(scale) for a change.
export const LEAST = 0.7;
export function createPacer(full, set, least = LEAST) {
  let scale = full, sum = 0, n = 0, calm = 0, wait = 6;
  return (ms) => {
    if (ms > 250) return;  // the page was hidden
    sum += ms;
    if (++n < 60) return;
    const mean = sum / n;
    sum = n = 0;
    if (mean > 19.5) {
      calm = 0;
      if (scale > least) { scale = Math.max(least, scale * 0.88); set(scale); }
    } else if (scale < full && ++calm >= wait) {
      // Try a step up. Each try waits longer than the last, so it does not swing to and fro.
      calm = 0; wait = Math.min(60, wait * 2);
      scale = Math.min(full, scale / 0.88); set(scale);
    }
  };
}
