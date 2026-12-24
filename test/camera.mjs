// The chase camera over many storms: dry, outside the stone, boat in sight, and low enough that waves
// stand over the horizon. node test/camera.mjs
import { createSim, DT } from '../sim.mjs';
import { LENS, createChase } from '../camera.mjs';
import { BOXES, ROCKS } from '../world.mjs';
import { WIND } from '../waves.mjs';
import { TOUR, pilot, rescuer, route } from './pilot.mjs';

// The highest water within a metre and a half, looked for more finely than the camera does. The camera never goes under
// its own idea of that height, so asking it again would prove nothing.
function waterRound(height, x, z) {
  let h = -Infinity;
  for (let i = -5; i <= 5; i++) for (let j = -5; j <= 5; j++) if (i * i + j * j <= 25) h = Math.max(h, height(x + 0.3 * i, z + 0.3 * j));
  return h;
}
const inStone = (x, y, z, room) => BOXES.some((o) => Math.abs(x - o.x) < o.hx + room && Math.abs(z - o.z) < o.hz + room && y < o.top + room)
  || ROCKS.some((o) => Math.hypot(x - o.x, z - o.z) < o.r + room && y < o.top + room);

const hold = (heading) => pilot(() => ({ heading, throttle: 1 }));
const RUNS = {
  'bow on': () => [{ x: 0, z: -1400, heading: -WIND }, hold(-WIND)],
  'beam on': () => [{ x: 0, z: -1400, heading: 1.57 - WIND }, hold(1.57 - WIND)],
  'stern on': () => [{ x: 0, z: -1400, heading: 3.14 - WIND }, hold(3.14 - WIND)],
  'spinning': () => [{ x: 0, z: -1400, heading: 0 }, () => ({ throttle: 1, steer: 1 })],
  'tour': () => [undefined, route(TOUR)],
  'whole run': () => [undefined, rescuer({ careful: true })],
  'wall ahead': () => [{ x: -60, z: -45, heading: 0 }, hold(0)],
  'wall behind': () => [{ x: -60, z: -62, heading: Math.PI }, () => ({ throttle: 0, steer: 0 })],
  'wall behind, sea side': () => [{ x: -60, z: -80, heading: 0 }, () => ({ throttle: 0.4, steer: 0 })],
  'round a rock': () => [{ x: 62, z: -120, heading: 0 }, () => ({ throttle: 0.6, steer: 0.3 })],
};
let bad = 0;
for (const [name, make] of Object.entries(RUNS)) {
  let dry = Infinity, inside = 0, hidden = 0, aside = 0, n = 0, upright = 0, near = 0, loom = 0, tall = -90, fast = 0, cut = 0, behind = 0, close = 0;
  const jolts = [];
  for (let seed = 1; seed <= 12; seed++) {
    const [boat, go] = make(), sim = await createSim({ seed, boat }), chase = createChase(sim.sea);
    chase.snap(sim.state().boat, sim.state().t);
    let last = null;
    for (let i = 0; i < 3600; i++) {
      sim.step(go(sim.state()));
      const s = sim.state(), b = s.boat;
      const raft = s.game.rafts.filter((r) => !r.rescued && Math.hypot(r.x - b.x, r.z - b.z) < 60).sort((p, q) => Math.hypot(p.x - b.x, p.z - b.z) - Math.hypot(q.x - b.x, q.z - b.z))[0];
      chase.update(b, s.t, DT, raft);
      const e = chase.eye;
      dry = Math.min(dry, e.y - waterRound(sim.waterHeight, e.x, e.z));
      if (inStone(e.x, e.y, e.z, 0.3)) inside++;
      // Is there any stone where the camera wants to be, or on the way there? If not, the run says nothing about stone.
      const k = 12.5 / Math.hypot(e.x - b.x, e.z - b.z);
      for (let f = 0.05; f <= 1; f += 0.05) if (inStone(b.x + (e.x - b.x) * k * f, 0, b.z + (e.z - b.z) * k * f, 0)) { near++; break; }
      // Can the eye see the cabin roof, over the water and past the stone?
      if (!s.capsized) {
        upright++;
        for (let f = 0.05; f < 0.98; f += 0.05) {
          const x = b.x + (e.x - b.x) * f, z = b.z + (e.z - b.z) * f, y = b.y + 1.6 + (e.y - b.y - 1.6) * f;
          if (sim.waterHeight(x, z) > y || inStone(x, y, z, 0)) { hidden++; break; }
        }
      }
      // A raft that lies ahead, 9 to 25 m off: does the wheelhouse hide it?
      if (raft && !s.capsized) {
        const X = raft.x - b.x, Z = raft.z - b.z, ahead = X * Math.sin(b.heading) - Z * Math.cos(b.heading), d = Math.hypot(X, Z);
        if (ahead > 0.8 * d && d > 9 && d < 25) {
          const to = (x, z) => Math.atan2(x - e.x, e.z - z), off = to(raft.x, raft.z) - to(b.x, b.z);
          close++; if (Math.abs(Math.atan2(Math.sin(off), Math.cos(off))) < 0.13) behind++;
        }
      }
      // How far the boat is from the middle of the picture.
      const l = chase.look, A = [l.x - e.x, l.y - e.y, l.z - e.z], B = [b.x - e.x, b.y - e.y, b.z - e.z];
      const dot = A[0] * B[0] + A[1] * B[1] + A[2] * B[2];
      aside = Math.max(aside, Math.acos(Math.min(1, dot / Math.hypot(...A) / Math.hypot(...B))) * 57.3);
      // Where is the edge of the stern in the picture? -1 is the bottom of it, 1 the top. With stone so close behind that the
      // eye has less than 8 m, nothing can keep all of the boat in the picture, so that does not count.
      const { q } = sim.pose(), f = A.map((v) => v / Math.hypot(...A)), rl = Math.hypot(f[0], f[2]), right = [-f[2] / rl, 0, f[0] / rl];
      const over = [right[1] * f[2] - right[2] * f[1], right[2] * f[0] - right[0] * f[2], right[0] * f[1] - right[1] * f[0]];
      const px = 0, py = 0.3, pz = 4.5, tx = 2 * (q.y * pz - q.z * py), ty = 2 * (q.z * px - q.x * pz), tz = 2 * (q.x * py - q.y * px);
      const S = [b.x + px + q.w * tx + q.y * tz - q.z * ty - e.x, b.y + py + q.w * ty + q.z * tx - q.x * tz - e.y, b.z + pz + q.w * tz + q.x * ty - q.y * tx - e.z];
      const at = (S[0] * over[0] + S[1] * over[1] + S[2] * over[2]) / (S[0] * f[0] + S[1] * f[1] + S[2] * f[2]) / Math.tan(LENS / 2 / 57.3);
      if (!s.capsized && at < -0.97 && Math.hypot(b.x - e.x, b.z - e.z) > 8) cut++;
      // How far over the horizon the tallest wave ahead stands, in degrees.
      const dx = b.x - e.x, dz = b.z - e.z, d = Math.hypot(dx, dz);
      let up = -90;
      for (let r = d + 8; r < d + 70; r += 4) up = Math.max(up, Math.atan2(sim.waterHeight(e.x + dx / d * r, e.z + dz / d * r) - e.y, r) * 57.3);
      if (up > 0) loom++;
      tall = Math.max(tall, up); n++;
      if (last) {
        const v = (e.y - last[0]) * 60;
        fast = Math.max(fast, Math.abs(v));
        if (last.length > 1) jolts.push(Math.abs(v - last[1]) * 60);
        last = [e.y, v];
      } else last = [e.y];
    }
  }
  jolts.sort((a, b) => a - b);
  const jolt = jolts[Math.floor(0.999 * jolts.length)];
  if (close) console.log(`     raft ahead, 9 to 25 m off: hidden behind the wheelhouse ${(100 * behind / close).toFixed(0)}% of ${(close / 60).toFixed(0)} s`);
  const ok = dry > 1 && inside === 0 && hidden / upright < 0.01 && (near > 0 || !/behind|rock/.test(name)) && jolt < 45 && cut / upright < 0.02 && (name !== 'whole run' || (close > 1000 && behind / close < 0.1));
  if (!ok) bad++;
  console.log(ok ? 'ok  ' : 'FAIL', name.padEnd(22), 'lowest over water', dry.toFixed(2), '| in stone', inside, '| stone behind', (100 * near / n).toFixed(0) + '%', '| boat hidden', (100 * hidden / upright).toFixed(1) + '%',
    '| boat off centre', aside.toFixed(0) + '°', '| stern cut off', (100 * cut / upright).toFixed(1) + '%', '| waves over horizon', (100 * loom / n).toFixed(0) + '% up to', tall.toFixed(1) + '°', '| eye climbs up to', fast.toFixed(1), 'm/s, jolt', jolt.toFixed(0), 'worst', jolts[jolts.length - 1].toFixed(0), 'm/s2');
}
process.exit(bad ? 1 : 0);
