// The chase camera, as plain numbers so that it can be tested without a browser.
// It runs once per physics step. `eye` is where it is, `look` is what it looks at.
import { BOXES, ROCKS } from './world.mjs';
import { smooth, wrap } from './num.mjs';

export const LENS = 50;  // the picture from bottom to top, degrees
export const CLEAR = 1.1;  // the eye is never closer than this to the water, m
// UP is low on purpose. In a trough the eye must be under the crests, or no wave ever stands over the horizon.
const BACK = 11, UP = 1.6, AHEAD = 7, WALL_GAP = 1.5, SIGHT = 0.4, EASE = 0.3, ROUND = 0.5;
const STERN = LENS / 2 * 0.92 * Math.PI / 180;

// Highest water within a metre and a half of a place, so a steep face beside the lens counts too.
export function waterNear(height, x, z) {
  let h = height(x, z);
  for (let i = 0; i < 8; i++) {
    const a = i * Math.PI / 4;
    h = Math.max(h, height(x + 1.5 * Math.cos(a), z + 1.5 * Math.sin(a)));
  }
  return h;
}

// How far along the line from (x, z) in direction (dx, dz) the first stone is, and how tall it is.
function stoneAlong(x, z, dx, dz, far) {
  let at = far, top = 0;
  for (const o of BOXES) {
    const c = Math.cos(o.heading), s = Math.sin(o.heading), px = x - o.x, pz = z - o.z;
    const p = [px * c + pz * s, pz * c - px * s], d = [dx * c + dz * s, dz * c - dx * s];
    const half = [o.hx + WALL_GAP, o.hz + WALL_GAP];
    let t0 = 0, t1 = far;
    for (let i = 0; i < 2; i++) {
      if (Math.abs(d[i]) < 1e-9) { if (Math.abs(p[i]) > half[i]) t1 = -1; continue; }
      const a = (-half[i] - p[i]) / d[i], b = (half[i] - p[i]) / d[i];
      t0 = Math.max(t0, Math.min(a, b)); t1 = Math.min(t1, Math.max(a, b));
    }
    if (t0 <= t1 && t0 < at) { at = t0; top = o.top; }
  }
  for (const o of ROCKS) {
    const px = x - o.x, pz = z - o.z, r = o.r + WALL_GAP, b = px * dx + pz * dz, c = px * px + pz * pz - r * r;
    const disc = b * b - c;
    if (disc < 0) continue;
    const t = Math.max(0, -b - Math.sqrt(disc));
    if (-b + Math.sqrt(disc) > 0 && t < at) { at = t; top = o.top; }
  }
  return { at, top };
}

export function createChase(sea) {
  const eye = { x: 0, y: 0, z: 0 }, look = { x: 0, y: 0, z: 0 };
  let yaw, level, back, climb, lastX, lastZ, side = 0, round = 0;

  // Straight to where it wants to be, at rest.
  function snap(b, t) {
    yaw = b.heading; level = b.y; round = 0;
    const stone = stoneAlong(b.x, b.z, -Math.sin(yaw), Math.cos(yaw), BACK);
    back = Math.max(3, stone.at); climb = 0;
    eye.x = b.x - Math.sin(yaw) * back; eye.z = b.z + Math.cos(yaw) * back;
    lastX = eye.x; lastZ = eye.z;
    eye.y = Math.max(level + UP, stone.top && stone.top + 3, waterNear((x, z) => sea.height(x, z, t), eye.x, eye.z) + CLEAR + EASE);
    update(b, t, 0);
  }

  // The wheelhouse hides what lies right ahead. Close to a raft the eye goes round to one side, so that both can be seen.
  function around(b, raft) {
    if (!raft) return 0;
    const dx = raft.x - b.x, dz = raft.z - b.z, off = wrap(Math.atan2(dx, -dz) - b.heading), near = smooth(48, 24, Math.sqrt(dx * dx + dz * dz));
    // To the side away from the raft, and it does not change its mind over a little.
    if (!side || Math.abs(off) > 0.15) side = off > 0 ? -1 : 1;
    return side * ROUND * near * (1 - smooth(0.35, 0.9, Math.abs(off)));
  }

  // raft: the nearest one with people in it, if there is one to come alongside.
  function update(b, t, dt, raft = null) {
    round += (around(b, raft) - round) * (1 - Math.exp(-1.6 * dt));
    const turn = b.heading + round - yaw;
    yaw += Math.atan2(Math.sin(turn), Math.cos(turn)) * (1 - Math.exp(-2.4 * dt));
    level += (b.y - level) * (1 - Math.exp(-3.5 * dt));

    // Stone behind the boat: come closer and go up, looking down over it.
    const dx = -Math.sin(yaw), dz = Math.cos(yaw), stone = stoneAlong(b.x, b.z, dx, dz, BACK);
    const room = Math.max(3, stone.at);
    back += (room - back) * (1 - Math.exp(-(room < back ? 9 : 1.5) * dt));
    eye.x = b.x + dx * back; eye.z = b.z + dz * back;
    if (dt > 0) {
      const goX = (eye.x - lastX) / dt, goZ = (eye.z - lastZ) / dt;
      // How fast to climb: towards the usual height, or faster if a wave on the way, or a crest between
      // the eye and the boat, asks for it. The wave is known ahead, so the eye is never caught by it.
      // Stone lifts the eye the more, the further it reaches into the space the eye wants.
      const lift = smooth(0, 4, BACK - stone.at) * Math.max(0, stone.top + 3 - b.y - UP);
      let want = Math.min(7, 3.5 * (b.y + UP + lift - eye.y));
      for (const soon of [0.2, 0.35, 0.5, 0.65, 0.8, 1]) {
        const high = waterNear((x, z) => sea.height(x, z, t + soon), eye.x + goX * soon, eye.z + goZ * soon);
        want = Math.max(want, (high + CLEAR + EASE - eye.y) / soon);
      }
      for (const f of [0.35, 0.5, 0.65, 0.8]) {
        const h = sea.height(b.x + dx * back * f, b.z + dz * back * f, t) + SIGHT, from = b.y + 1;
        want = Math.max(want, 3.5 * (from + (h - from) / f - eye.y));
      }
      climb += (want - climb) * (1 - Math.exp(-7 * dt));
      eye.y += climb * dt;
    }
    lastX = eye.x; lastZ = eye.z;
    keepDry(eye, t);

    // The higher the eye over the boat, the nearer it looks, or the boat slides out at the bottom.
    const ahead = AHEAD * Math.min(1, (back / BACK) * UP * 1.5 / Math.max(eye.y - level, UP));
    look.x = b.x - dx * ahead; look.z = b.z - dz * ahead; look.y = level + 1.2;
    // Never look so far over the boat that its stern leaves the picture.
    const reach = back + ahead, low = Math.atan2(b.y - 0.2 - eye.y, Math.max(back - 4.5, 2)) + STERN;
    look.y = Math.min(look.y, eye.y + reach * Math.tan(Math.max(low, -0.75)));
  }

  // The last word: whatever the smoothing did, the eye is above the water.
  function keepDry(e, t) {
    e.y = Math.max(e.y, waterNear((x, z) => sea.height(x, z, t), e.x, e.z) + CLEAR);
  }
  return { eye, look, snap, update, keepDry };
}
