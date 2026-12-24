// What a person on the boat feels: how hard the hull hits the water, and how that shakes the picture. Also what the slaps
// are heard by. Works from the motion of the physics alone, so it is the same in every replay.
import { clamp } from './num.mjs';

const DT = 1 / 60, HARD = 1.9, FULL = 3.8;  // g: where a hit begins, and where it cannot get worse
export function createJolt() {
  let last = null, way = null, rest = 0, shake = 0, humming = 0;
  return {
    cut() { last = way = null; rest = shake = 0; },
    // One step has passed. Returns how hard the boat was hit in it, 0..1.
    step(sim) {
      const { p } = sim.pose(), now = last && [(p.x - last.x) / DT, (p.y - last.y) / DT, (p.z - last.z) / DT];
      let hit = 0;
      if (now && way) {
        const g = Math.hypot(now[0] - way[0], now[1] - way[1] + 9.81 * DT, now[2] - way[2]) / DT / 9.81;
        if (g > HARD && rest <= 0) { hit = clamp((g - HARD) / (FULL - HARD), 0.08, 1); rest = 0.22; }
      }
      last = { x: p.x, y: p.y, z: p.z }; way = now; rest -= DT;
      shake = Math.min(1, shake * Math.exp(-3.4 * DT) + 0.75 * hit);
      humming = Math.abs(sim.drive().engine);
      return hit;
    },
    // How far the picture is thrown, in radians. much: the setting, 0..1.
    at(t, much) {
      const a = much * (0.034 * shake * shake + 0.016 * shake + 0.0006 * humming);
      return {
        x: a * (0.6 * Math.sin(t * 47) + 0.4 * Math.sin(t * 71 + 1)), y: a * (0.6 * Math.sin(t * 53 + 2) + 0.4 * Math.sin(t * 83)),
        roll: a * 0.9 * (0.6 * Math.sin(t * 39 + 4) + 0.4 * Math.sin(t * 61 + 3)),
      };
    },
  };
}
