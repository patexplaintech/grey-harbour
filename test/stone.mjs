// What really happened between the boat and the stone, for the tests.
import RAPIER from '../vendor/rapier/rapier.mjs';
import { CABIN, hullPoints } from '../boat.mjs';
import { BOXES, ROCKS } from '../world.mjs';

// The sim keeps its Rapier world to itself, so it is caught here as it takes a step. The game is not changed for this.
let world = null;
const step = RAPIER.World.prototype.step;
RAPIER.World.prototype.step = function (...args) { step.apply(this, args); world = this; };

// How many worlds have been given back so far. The memory of the process is no measure of that: it swings by 300 MB by itself.
let freed = 0;
const free = RAPIER.World.prototype.free;
RAPIER.World.prototype.free = function (...args) { freed++; free.apply(this, args); };
export const worldsFreed = () => freed;

// How hard boat and stone pushed on each other in the step just taken, N s. 0 is no touch. Not for use right after a reset.
export function impact() {
  let sum = 0;
  world.bodies.forEach((body) => {
    for (let i = 0; i < body.numColliders(); i++) {
      const part = body.collider(i);
      world.contactPairsWith(part, (stone) => world.contactPair(part, stone, (m) => {
        for (let k = 0; k < m.numContacts(); k++) sum += m.contactImpulse(k);
      }));
    }
  });
  return sum;
}

// The whole skin of the physics boat, hull and cabin, as points a tenth of a metre apart.
const SKIN = [];
function patch(a, b, c, d) {
  const mix = (u, v, t) => u.map((q, k) => q + (v[k] - q) * t);
  const cuts = (u, v) => Math.ceil(Math.hypot(...u.map((q, k) => q - v[k])) / 0.1);
  const n = Math.max(cuts(a, b), cuts(d, c)), m = Math.max(cuts(a, d), cuts(b, c));
  for (let i = 0; i <= n; i++) for (let j = 0; j <= m; j++) SKIN.push(mix(mix(a, b, i / n), mix(d, c, i / n), j / m));
}
{
  const P = hullPoints(), { x, y, z, hx, hy, hz } = CABIN, at = (a, b, c) => [x + a * hx, y + b * hy, z + c * hz];
  for (const s of [0, 5]) for (let i = 0; i < 5; i++) patch(P[s + i], P[s + (i + 1) % 5], P[s + 5 + (i + 1) % 5], P[s + 5 + i]);
  for (const s of [0, 10]) { patch(P[s + 1], P[s + 2], P[s + 3], P[s + 4]); patch(P[s], P[s + 1], P[s + 4], P[s]); }
  for (const e of [-1, 1]) {
    patch(at(e, -1, -1), at(e, 1, -1), at(e, 1, 1), at(e, -1, 1));
    patch(at(-1, e, -1), at(1, e, -1), at(1, e, 1), at(-1, e, 1));
    patch(at(-1, -1, e), at(1, -1, e), at(1, 1, e), at(-1, 1, e));
  }
}

// Metres from the boat to the nearest stone. Negative is how deep it is inside. Plain arithmetic on the pose and
// world.mjs, not what the solver believes. (Rapier's own contactShape will not do: against a round rock it was 0.5 m out.)
export function gap(sim) {
  const { p, q } = sim.pose();
  let least = Infinity;
  for (const o of [...BOXES, ...ROCKS]) {
    const c = Math.cos(o.heading || 0), s = Math.sin(o.heading || 0);
    const off = (X, Y, Z) => {
      const dx = X - o.x, dz = Z - o.z, up = Y - o.top;
      const a = Math.abs(dx * c + dz * s) - o.hx, b = Math.abs(dz * c - dx * s) - o.hz;
      const out = o.r ? Math.hypot(dx, dz) - o.r : a > 0 && b > 0 ? Math.hypot(a, b) : Math.max(a, b);
      return out > 0 && up > 0 ? Math.hypot(out, up) : Math.max(out, up);
    };
    const far = off(p.x, p.y, p.z) - 5;  // no part of the boat is further than 5 m from its middle
    if (far > 1) { least = Math.min(least, far); continue; }
    for (const [x, y, z] of SKIN) {
      const tx = 2 * (q.y * z - q.z * y), ty = 2 * (q.z * x - q.x * z), tz = 2 * (q.x * y - q.y * x);
      least = Math.min(least, off(p.x + x + q.w * tx + q.y * tz - q.z * ty,
        p.y + y + q.w * ty + q.z * tx - q.x * tz, p.z + z + q.w * tz + q.x * ty - q.y * tx));
    }
  }
  return least;
}
