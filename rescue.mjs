// The run: three rafts out in the storm, people to take aboard, a harbour to bring them back to. Plain numbers, part of
// the physics step, so a recording brings the same run back.
import { BOXES, HARBOUR, ROCKS, WALL } from './world.mjs';
import { clamp, cos, mulberry32, sin, wrap, TAU } from './num.mjs';

// People come aboard only while the raft is within `range` metres of the boat's centre and the boat moves slower than
// `speed` m/s relative to the raft, both as seen from above. What has been done stays done if the boat has to back off.
export const PICKUP = { range: 10, speed: 2.5 };
// That alone can be cheated: a raft on the bow or on the line goes along with the boat at any speed. So the boat must also
// go slower than `way` m/s through the water, and its engine must not be held open: `pull` of full power, ahead or astern.
// Both are means over about `over` seconds, so that neither a wave nor a short burst to hold the boat there counts.
const SLOW = { way: 2.5, pull: 0.75, over: 1 };
export const BOARDING = 6;  // seconds for a whole raft
export const PEOPLE = 3;    // in each raft
export const RAFT_R = 1.8;

const RAFTS = 3, DT = 1 / 60;
const HULL = { half: 3, r: 1.6 };     // the boat as the raft feels it: a rounded bar, half its length without the ends
const FOLLOW = 2, WIND = 0.25, LINE = 0.04;  // how fast it takes on the speed of the water, 1/s; wind, m/s; its sea anchor, 1/s2
const OUT = 15;                       // how fast it comes out from under the boat, m/s. More than the boat ever does
const dist = (ax, az, bx, bz) => Math.sqrt((ax - bx) * (ax - bx) + (az - bz) * (az - bz));

// Where the rafts lie. Another place in every storm, but always about the same way to go: out of the mouth, past all three
// and home again. Clear of the rocks and of each other.
const MOUTH = { x: 3, z: WALL.z }, WAY = [490, 560], APART = 80, OFF_ROCK = 26;
export function placeRafts(seed) {
  const rnd = mulberry32((seed * 6151 + 977) >>> 0);
  for (;;) {
    const at = Array.from({ length: RAFTS }, () => ({ x: -95 + 195 * rnd(), z: -290 + 145 * rnd() }));
    if (at.some((a, i) => ROCKS.some((o) => dist(a.x, a.z, o.x, o.z) < o.r + OFF_ROCK) || at.some((b, j) => j > i && dist(a.x, a.z, b.x, b.z) < APART))) continue;
    // Round them from west to east, which is the short way or close to it.
    at.sort((a, b) => a.x - b.x);
    let way = 0, x = MOUTH.x, z = MOUTH.z;
    for (const p of [...at, MOUTH]) { way += dist(x, z, p.x, p.z); x = p.x; z = p.z; }
    if (way >= WAY[0] && way <= WAY[1]) return at;
  }
}

export function createRescue(sea, seed) {
  const homes = placeRafts(seed), w = {}, rafts = homes.map((_, id) => ({ id }));
  let won, steps, rescued, lost, wayX, wayZ, pull;

  function reset() {
    won = lost = false; steps = rescued = wayX = wayZ = pull = 0;
    rafts.forEach((r, i) => Object.assign(r, { x: homes[i].x, z: homes[i].z, vx: 0, vz: 0, yaw: i * 2, rescued: false, boarding: 0, gap: null, held: false, pulled: false }));
  }

  // A raft goes with the water, its sea anchor keeps it from drifting far, and the boat shoves it aside.
  function move(r, home, boat, t) {
    sea.sample(r.x, r.z, t, w);
    r.vx += (FOLLOW * (w.vx + 0.3 * w.bx - r.vx) + LINE * (home.x - r.x)) * DT;
    r.vz += (FOLLOW * (w.vz + 0.3 * w.bz + WIND - r.vz) + LINE * (home.z - r.z)) * DT;
    // While people come over it lies on a line from the boat, which goes along with it and hauls it in.
    if (r.held) {
      const pull = 3 * DT, haul = r.gap.dist > HULL.r + RAFT_R + 0.4 ? 0.9 / r.gap.dist : 0;
      r.vx += (boat.vx + r.gap.x * haul - r.vx) * pull; r.vz += (boat.vz + r.gap.z * haul - r.vz) * pull;
    }
    r.x += r.vx * DT; r.z += r.vz * DT;

    // Its open side turns to the boat, for the picture.
    const dx = boat.x - r.x, dz = boat.z - r.z, near = dx * dx + dz * dz < 900;
    r.yaw = wrap(r.yaw + (near ? clamp(wrap(Math.atan2(dx, dz) - r.yaw), -0.6, 0.6) : 0.08) * DT);

    const along = clamp(-dx * boat.fx - dz * boat.fz, -HULL.half, HULL.half);
    let nx = r.x - boat.x - boat.fx * along, nz = r.z - boat.z - boat.fz * along;
    const d = Math.sqrt(nx * nx + nz * nz), room = HULL.r + RAFT_R;
    if (d < room && Math.abs(boat.y - w.h) < 2.5) {
      if (d > 1e-6) { nx /= d; nz /= d; } else { nx = -boat.fz; nz = boat.fx; }
      // A boat that comes down on it from a wave pushes it out quickly, but not all in one step.
      const out = Math.min(room - d, OUT * DT);
      r.x += nx * out; r.z += nz * out;
      const shove = (boat.vx - r.vx) * nx + (boat.vz - r.vz) * nz;
      if (shove > 0) { r.vx += shove * nx; r.vz += shove * nz; }
    }
    keepOff(r);
  }

  // boat: where it is and how it moves, fx fz the way it points, engine -1..1. over: upside down. capsized: for more than a second.
  function step(boat, t) {
    // Whoever was aboard is in the water after a capsize, even if the sea rolls the boat up again. Only a new run helps.
    if (boat.capsized) lost = true;
    sea.sample(boat.x, boat.z, t, w);
    const k = DT / SLOW.over;
    wayX += (boat.vx - w.vx - wayX) * k; wayZ += (boat.vz - w.vz - wayZ) * k; pull += (boat.engine - pull) * k;
    const idle = Math.abs(pull) < SLOW.pull, slow = Math.sqrt(wayX * wayX + wayZ * wayZ) < SLOW.way, up = !lost && !boat.over;
    rafts.forEach((r, i) => {
      move(r, homes[i], boat, t);
      // The speed that counts is the one anybody can measure: how the place of the boat, seen from the raft, has changed.
      const x = boat.x - r.x, z = boat.z - r.z, was = r.gap;
      r.gap = { x, z, dist: Math.sqrt(x * x + z * z), speed: was ? dist(x, z, was.x, was.z) / DT : Infinity };
      const ready = !won && !r.rescued && up && slow && r.gap.dist < PICKUP.range && r.gap.speed < PICKUP.speed;
      r.held = ready && idle; r.pulled = ready && !idle;
      if (!r.held) return;
      r.boarding = Math.min(1, r.boarding + DT / BOARDING);
      if (r.boarding > 1 - 1e-9) { r.boarding = 1; r.rescued = true; r.held = false; rescued++; }
    });
    if (won) return;
    steps++;
    won = up && rescued === RAFTS && dist(boat.x, boat.z, HARBOUR.x, HARBOUR.z) < HARBOUR.r;
  }

  reset();
  return {
    reset, step, rafts, lost: () => lost,
    state: () => ({
      phase: won ? 'won' : 'running', time: steps * DT, rescued, harbour: { ...HARBOUR },
      rafts: rafts.map(({ id, x, z, rescued: done, boarding }) => ({ id, x, z, rescued: done, boarding })),
    }),
  };
}

// Out of any stone it has been pushed into.
function keepOff(r) {
  for (const o of ROCKS) {
    const dx = r.x - o.x, dz = r.z - o.z, d = Math.sqrt(dx * dx + dz * dz), room = o.r + RAFT_R;
    if (d < room && d > 0) { r.x = o.x + dx / d * room; r.z = o.z + dz / d * room; }
  }
  for (const o of BOXES) {
    const c = cos(o.heading), s = sin(o.heading), dx = r.x - o.x, dz = r.z - o.z;
    const a = dx * c + dz * s, b = dz * c - dx * s, ax = o.hx + RAFT_R - Math.abs(a), az = o.hz + RAFT_R - Math.abs(b);
    if (ax <= 0 || az <= 0) continue;
    const da = ax < az ? (a < 0 ? -ax : ax) : 0, db = ax < az ? 0 : (b < 0 ? -az : az);
    r.x += da * c - db * s; r.z += da * s + db * c;
  }
}
