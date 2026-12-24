// What is drawn of the stone against what the physics hits. node test/shore.mjs
import { createSim } from '../sim.mjs';
import { RAFT_LIGHT, TOWER_AT, raftShape, rockShape, shoreShapes } from '../shapes.mjs';
import { BOXES, QUAY, ROCKS, WALL } from '../world.mjs';

const RAFT = { x: -8, z: -206 };

let bad = 0;
const check = (ok, name, detail = '') => { if (!ok) bad++; console.log(ok ? 'ok  ' : 'FAIL', name, detail); };
const corners = (s) => { const out = []; for (let i = 0; i < s.pos.length; i += 3) out.push([s.pos[i], s.pos[i + 1], s.pos[i + 2]]); return out; };
const { stone, plain, glow } = shoreShapes(), rocks = ROCKS.map(rockShape);
const all = [stone, plain, glow, ...rocks, raftShape().body, raftShape().glow];

check(all.every((s) => s.pos.length === s.nor.length && s.pos.length === s.col.length && [...s.pos, ...s.nor, ...s.col].every(Number.isFinite)), 'every corner has a place, a normal and a colour',
  (all.reduce((n, s) => n + s.pos.length / 9, 0)).toFixed(0) + ' triangles');

// Nothing that a boat could reach stands out of the stone of the physics. Higher up nothing touches the hull.
const LOW = 6;  // the top of the mast of a boat on a 2 m crest is higher, but it is not part of the physics either
let out = 0, where = '';
for (const [x, y, z] of [...corners(stone), ...corners(plain), ...corners(glow)]) {
  if (y > LOW || y < -4) continue;
  const d = Math.min(...BOXES.map((o) => Math.hypot(Math.max(Math.abs(x - o.x) - o.hx, 0), Math.max(Math.abs(z - o.z) - o.hz, 0))));
  if (d > out) { out = d; where = [x, y, z].map((v) => v.toFixed(1)).join(); }
}
check(out < 0.12, 'walls, quay and land are not drawn outside the stone that is hit', `by ${out.toFixed(2)} m at most ${where}`);

// The faces of the walls: blocks close to the plane that is hit, at every place along them.
for (const o of BOXES.slice(0, 3)) {
  const near = new Map(), pts = corners(stone);
  for (const sign of o === QUAY ? [-1] : [-1, 1]) {
    for (const [x, y, z] of pts) {
      if (Math.abs(y) > 2 || Math.abs(x - o.x) > o.hx) continue;
      const gap = sign * (o.z + sign * o.hz - z), k = sign + ' ' + Math.floor((x - o.x + o.hx) / 5);
      if (gap > -0.2 && gap < 1.5) near.set(k, Math.min(near.get(k) ?? 9, gap));
    }
  }
  const gaps = [...near.values()], want = Math.ceil(2 * o.hx / 5) * (o === QUAY ? 1 : 2);
  check(gaps.length >= want - 2 && Math.max(...gaps) < 0.35, o === QUAY ? 'the quay is drawn where it is hit' : 'the wall is drawn where it is hit', `${gaps.length} of ${want} places, at most ${Math.max(...gaps).toFixed(2)} m behind`);
}

// The rocks, all round, between a trough and a crest: how far inside the circle that is hit is the stone that is seen?
ROCKS.forEach((o, i) => {
  const reach = new Float64Array(72), pts = corners(rocks[i]);
  let over = 0, top = -9;
  for (const [x, y, z] of pts) {
    const r = Math.hypot(x - o.x, z - o.z), a = Math.floor((Math.atan2(z - o.z, x - o.x) / (2 * Math.PI) + 1) * 72) % 72;
    over = Math.max(over, r - o.r); top = Math.max(top, y);
    if (y > -1.6 && y < 1) reach[a] = Math.max(reach[a], r);
  }
  const gaps = [...reach].map((r) => o.r - r).sort((a, b) => a - b), mean = gaps.reduce((a, b) => a + b) / 72;
  check(over < 0.01 && mean < 0.1 * o.r && gaps[71] < 0.2 * o.r && Math.abs(top - o.top) < 0.25 * o.top, `rock ${i + 1} fills its circle`,
    `seen ${mean.toFixed(2)} m inside on average, ${gaps[71].toFixed(2)} at most, radius ${o.r}, top ${top.toFixed(1)} of ${o.top}`);
});

{ // The raft and its lamp: how often can they be seen from a boat 60 m off, over the crests in between?
  let seen = 0, n = 0;
  for (let seed = 1; seed <= 6; seed++) {
    const sim = await createSim({ seed });
    for (let i = 0; i < 3600; i++) {
      sim.step({});
      if (i % 12) continue;
      const a = (i / 3600) * 2 * Math.PI, ex = RAFT.x + 60 * Math.cos(a), ez = RAFT.z + 60 * Math.sin(a), ey = sim.waterHeight(ex, ez) + 2.6, ly = sim.waterHeight(RAFT.x, RAFT.z) + RAFT_LIGHT;
      let free = true;
      for (let f = 0.03; f < 1; f += 0.03) if (sim.waterHeight(RAFT.x + (ex - RAFT.x) * f, RAFT.z + (ez - RAFT.z) * f) > ly + (ey - ly) * f) free = false;
      n++; if (free) seen++;
    }
  }
  check(seen / n > 0.3 && seen / n < 0.95, 'waves hide the raft and show it again', `lamp in sight ${(100 * seen / n).toFixed(0)}% of the time from 60 m`);
}
check(TOWER_AT.x + 2.5 < WALL.arms[0][1], 'the tower stands on the wall');
console.log(bad ? bad + ' FAILED' : 'all passed');
process.exit(bad ? 1 : 0);
