// Drives the boat with the keys a player has: full, off or full the other way, a fifth of a second late.
import { wrap } from '../num.mjs';
import { WIND } from '../waves.mjs';
import { WALL } from '../world.mjs';

const DEG = Math.PI / 180;

// target(state) returns {heading, throttle}. The result is a function that gives the input for a step.
export function pilot(target, late = 12) {
  const line = [];
  let last = null, steer = 0;
  return (s) => {
    const { heading, throttle } = target(s);
    const turning = last === null ? 0 : wrap(s.boat.heading - last) * 60;
    last = s.boat.heading;
    const want = wrap(heading - s.boat.heading) - 0.5 * turning;
    steer = Math.abs(want) < (steer ? 3 : 7) * DEG ? 0 : Math.sign(want);
    line.push({ throttle, steer });
    return line.length > late ? line.shift() : { throttle: 0, steer: 0 };
  };
}

// Out of the harbour, up past the rocks, round and home.
export const TOUR = [[0, -62], [4, -110], [10, -175], [-20, -185], [-20, -130], [2, -95], [3, -55], [-30, -5]];

// Follows a list of [x, z] places. done() is true after the last one.
export function route(places, throttle = 1, late = 12, near = 12) {
  let i = 0;
  const go = pilot(({ boat: b }) => {
    while (i < places.length && Math.hypot(places[i][0] - b.x, places[i][1] - b.z) < near) i++;
    const p = places[Math.min(i, places.length - 1)];
    return { heading: Math.atan2(p[0] - b.x, b.z - p[1]), throttle: i < places.length ? throttle : 0 };
  }, late);
  return Object.assign(go, { done: () => i >= places.length });
}

// A whole run: out, to each raft in turn, slowly alongside, wait, and home. It knows where the rafts are, so it plays like
// somebody who sees every light. near: how far from the raft it wants to lie. careful: never runs faster than 6 m/s with
// the seas on the beam or behind, which is what turns the boat over.
// out: it begins at sea already.
// eyes: a function from seeker(), which tells what has been seen so far. Then it goes only to those, and looks round until then.
const SEARCH = [[0, -140], [-55, -200], [0, -250], [55, -200], [0, -150]];
const GATE = [[-10, -40], [2, -58], [4, -92]];
export function rescuer({ late = 12, near = 7, order = [0, 1, 2], careful = false, eyes = null, out: past = false } = {}) {
  let out = past ? GATE.length : 0, back = GATE.length - 1, gear = 0, leg = 0;
  const plan = ({ boat: b, game, obstacles }) => {
    const known = eyes?.();
    const far = ([x, z]) => Math.hypot(x - b.x, z - b.z);
    // The heading to a place, on the nearer side round any rock in the way.
    const to = ([x, z]) => {
      const d = far([x, z]), dx = (x - b.x) / d, dz = (z - b.z) / d;
      for (const o of obstacles) {
        const along = (o.x - b.x) * dx + (o.z - b.z) * dz, off = (o.x - b.x) * dz - (o.z - b.z) * dx, room = o.r + 9;
        if (!o.r || along < 0 || along > Math.min(d, 70) || Math.abs(off) > room) continue;
        const side = off < 0 ? -1 : 1, px = o.x - side * dz * room * 1.3, pz = o.z + side * dx * room * 1.3;
        return Math.atan2(px - b.x, b.z - pz);
      }
      return Math.atan2(dx, -dz);
    };
    if (out < GATE.length && far(GATE[out]) < 12) out++;
    if (out < GATE.length) return { heading: to(GATE[out]), throttle: 1 };
    const gap = (r) => Math.hypot(r.x - b.x, r.z - b.z), left = order.map((i) => game.rafts[i]).filter((r) => !r.rescued);
    // With eyes only: the nearest of those it has seen, where it saw them last.
    const raft = known ? left.map((r) => known[r.id]).filter(Boolean).sort((p, q) => gap(p) - gap(q))[0] : left[0];
    if (!raft && left.length && known) {
      if (far(SEARCH[leg % SEARCH.length]) < 18) leg++;
      return { heading: to(SEARCH[leg % SEARCH.length]), throttle: 1 };
    }
    if (!raft) {
      if (back >= 0 && far(GATE[back]) < 12) back--;
      return { heading: to(back >= 0 ? GATE[back] : [game.harbour.x, game.harbour.z]), throttle: 1 };
    }
    const d = far([raft.x, raft.z]), over = b.speed - Math.max(0, Math.min(8, (d - near) * 0.3));
    // Ahead or astern, and let go in between.
    gear = gear > 0 ? +(over < 0) : gear < 0 ? -(over > 0.3) : over < -1 ? 1 : over > 1.2 ? -1 : 0;
    return { heading: to([raft.x, raft.z]), throttle: d > 40 ? 1 : gear };
  };
  return pilot((s) => {
    const want = plan(s), into = Math.cos(s.boat.heading + WIND);  // 1 with the seas right ahead
    return careful && s.boat.z < WALL.z && into < 0.4 && s.boat.speed > 6 ? { ...want, throttle: Math.min(0, want.throttle) } : want;
  }, late);
}

// What a player can see: a light that is on, in the picture, less than `sight` metres off, with no wave or rock in between.
// It is remembered where it was, but no longer than 20 s once the place is close and nothing is there.
export function seeker(sim, sight = 180) {
  const seen = {}, stats = { first: null };
  let n = 0;
  return Object.assign(() => {
    if (n++ % 6) return seen;
    const { t, boat: b, game, obstacles } = sim.state(), ex = b.x - 11 * Math.sin(b.heading), ez = b.z + 11 * Math.cos(b.heading), ey = Math.max(b.y + 1.6, sim.waterHeight(ex, ez) + 1.4);
    for (const r of game.rafts) {
      const dx = r.x - ex, dz = r.z - ez, d = Math.hypot(dx, dz), ly = sim.waterHeight(r.x, r.z) + 1.67, off = Math.abs(wrap(Math.atan2(dx, -dz) - b.heading));
      if (seen[r.id] && Math.hypot(seen[r.id].x - b.x, seen[r.id].z - b.z) < 12 && t - seen[r.id].t > 20) delete seen[r.id];
      // Dead ahead and far, the boat itself is in the way.
      if (r.rescued || d > sight || off > 0.66 || (off < 0.1 && d > 48) || t % 1.45 > 0.3) continue;
      let free = true;
      for (let k = 1; k < 40 && free; k++) { const f = k / 40, x = ex + dx * f, z = ez + dz * f; free = sim.waterHeight(x, z) < ey + (ly - ey) * f && !obstacles.some((o) => o.r && Math.hypot(x - o.x, z - o.z) < o.r); }
      if (free) { seen[r.id] = { id: r.id, x: r.x, z: r.z, t }; stats.first ??= t; }
    }
    return seen;
  }, { stats });
}
