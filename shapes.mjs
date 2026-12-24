// Stone, harbour and raft as plain lists of triangles, so that a test can hold them against the physics without a browser.
import { BED, BOXES, LAND, QUAY, WALL } from './world.mjs';
import { mulberry32 } from './num.mjs';

const TURN = Math.PI * 2, sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => { const l = Math.hypot(...a) || 1; return a.map((v) => v / l); };

export class Shape {
  pos = []; nor = []; col = [];
  // Corners anticlockwise from outside. ns: one normal for each, or none for a flat face.
  tri(a, b, c, col, ns) {
    const n = ns || Array(3).fill(unit(cross(sub(b, a), sub(c, a))));
    this.pos.push(...a, ...b, ...c); this.nor.push(...n[0], ...n[1], ...n[2]); this.col.push(...col, ...col, ...col);
  }
  quad(a, b, c, d, col, ns) { this.tri(a, b, c, col, ns && [ns[0], ns[1], ns[2]]); this.tri(a, c, d, col, ns && [ns[0], ns[2], ns[3]]); }
  // A block with its edges knocked off by `cut`, turned about y.
  block(c, h, col, cut = 0, turn = 0) {
    const s = Math.sin(turn), k = Math.cos(turn), at = (x, y, z) => [c[0] + x * k - z * s, c[1] + y, c[2] + x * s + z * k];
    const p = (sx, sy, sz, ax) => at(sx * (h[0] - (ax === 0 ? 0 : cut)), sy * (h[1] - (ax === 1 ? 0 : cut)), sz * (h[2] - (ax === 2 ? 0 : cut)));
    const face = (list, out) => { const n = cross(sub(list[1], list[0]), sub(list[2], list[0])); if (n[0] * out[0] + n[1] * out[1] + n[2] * out[2] < 0) list.reverse(); if (list.length === 4) this.quad(...list, col); else this.tri(...list, col); };
    const spun = (x, y, z) => [x * k - z * s, y, x * s + z * k];
    for (const a of [-1, 1]) {
      face([p(a, -1, -1, 0), p(a, 1, -1, 0), p(a, 1, 1, 0), p(a, -1, 1, 0)], spun(a, 0, 0));
      face([p(-1, a, -1, 1), p(1, a, -1, 1), p(1, a, 1, 1), p(-1, a, 1, 1)], [0, a, 0]);
      face([p(-1, -1, a, 2), p(1, -1, a, 2), p(1, 1, a, 2), p(-1, 1, a, 2)], spun(0, 0, a));
      if (!cut) continue;
      for (const b of [-1, 1]) {
        face([p(a, b, -1, 0), p(a, b, 1, 0), p(a, b, 1, 1), p(a, b, -1, 1)], spun(a, b, 0));
        face([p(a, -1, b, 0), p(a, 1, b, 0), p(a, 1, b, 2), p(a, -1, b, 2)], spun(a, 0, b));
        face([p(-1, a, b, 1), p(1, a, b, 1), p(1, a, b, 2), p(-1, a, b, 2)], spun(0, a, b));
        for (const d of [-1, 1]) face([p(a, b, d, 0), p(a, b, d, 1), p(a, b, d, 2)], spun(a, b, d));
      }
    }
  }
  // Turned on a lathe about the upright through (x, z). profile: [radius, y], going up.
  lathe(x, z, profile, col, n = 24) {
    for (let j = 0; j + 1 < profile.length; j++) {
      const [r0, y0] = profile[j], [r1, y1] = profile[j + 1], l = Math.hypot(r1 - r0, y1 - y0) || 1, ny = (r0 - r1) / l, nr = (y1 - y0) / l;
      for (let i = 0; i < n; i++) {
        const a = i / n * TURN, b = (i + 1) / n * TURN, [ca, sa, cb, sb] = [Math.cos(a), Math.sin(a), Math.cos(b), Math.sin(b)];
        const na = [ca * nr, ny, sa * nr], nb = [cb * nr, ny, sb * nr];
        this.quad([x + r0 * ca, y0, z + r0 * sa], [x + r1 * ca, y1, z + r1 * sa], [x + r1 * cb, y1, z + r1 * sb], [x + r0 * cb, y0, z + r0 * sb], col, [na, na, nb, nb]);
      }
    }
  }
  // A round limb from a to b, thinner towards one end, with a blunt tip on it.
  limb(a, b, ra, rb, col, n = 8) {
    const d = unit(sub(b, a)), u = unit(cross(d, Math.abs(d[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0])), v = cross(d, u);
    const at = (p, r, i) => { const c = Math.cos(i / n * TURN), s = Math.sin(i / n * TURN); return p.map((q, k) => q + r * (u[k] * c + v[k] * s)); };
    const out = (i) => at([0, 0, 0], 1, i), tip = b.map((q, k) => q + d[k] * rb * 0.7);
    for (let i = 0; i < n; i++) {
      this.quad(at(a, ra, i), at(a, ra, i + 1), at(b, rb, i + 1), at(b, rb, i), col, [out(i), out(i + 1), out(i + 1), out(i)]);
      this.tri(at(b, rb, i), at(b, rb, i + 1), tip, col, [out(i), out(i + 1), d]);
    }
  }
}

const grey = (rnd, base, spread = 0.35) => { const v = base * (1 - spread / 2 + spread * rnd()), warm = 0.06 * (rnd() - 0.5); return [v * (1.03 + warm), v, v * (0.97 - warm)]; };

// Courses of great blocks up one face. The face runs from a to b, `out` is where it looks. No block passes the face.
function masonry(s, rnd, a, b, out, low, top, base) {
  const long = Math.hypot(b[0] - a[0], b[1] - a[1]), dx = (b[0] - a[0]) / long, dz = (b[1] - a[1]) / long, turn = Math.atan2(dz, dx);
  const rows = Math.round((top - low) / 1.35), high = (top - low) / rows;
  for (let j = 0; j < rows; j++) {
    for (let at = j % 2 ? -1.6 : 0; at < long;) {
      const wide = 2.6 + 1.6 * rnd(), x0 = Math.max(at, 0), x1 = Math.min(at + wide, long); at += wide;
      if (x1 - x0 < 0.3) continue;
      const back = 0.05 + 0.16 * rnd() * rnd() + (j === rows - 1 ? 0 : 0.10), deep = 0.55, mid = (x0 + x1) / 2;
      s.block([a[0] + dx * mid - out[0] * (back + deep), low + high * (j + 0.5), a[1] + dz * mid - out[1] * (back + deep)],
        [(x1 - x0) / 2 - 0.035, high / 2 - 0.03, deep], grey(rnd, base), 0.09, turn);
    }
  }
}

function breakwater(s) {
  const rnd = mulberry32(31);
  BOXES.slice(0, WALL.arms.length).forEach((o, arm) => {
    const x0 = o.x - o.hx, x1 = o.x + o.hx, z0 = o.z - o.hz, z1 = o.z + o.hz, low = -3.2, top = o.top;
    s.block([o.x, (BED + top) / 2 - 0.1, o.z], [o.hx - 0.45, (top - BED) / 2 - 0.15, o.hz - 0.45], [0.035, 0.036, 0.036]);
    masonry(s, rnd, [x0, z0], [x1, z0], [0, -1], low, top - 0.45, 0.19);
    masonry(s, rnd, [x1, z1], [x0, z1], [0, 1], low, top - 0.45, 0.19);
    masonry(s, rnd, [x1, z0], [x1, z1], [1, 0], low, top - 0.45, 0.19);
    masonry(s, rnd, [x0, z1], [x0, z0], [-1, 0], low, top - 0.45, 0.19);
    // Coping, the way along the top, and a low wall against the sea.
    for (let x = x0; x < x1 - 0.2;) {
      const wide = Math.min(3.2 + rnd(), x1 - x), mid = x + wide / 2; x += wide;
      for (const side of [-1, 1]) s.block([mid, top - 0.24, o.z + side * (o.hz - 0.95)], [wide / 2 - 0.03, 0.22, 0.93], grey(rnd, 0.23), 0.06);
      s.block([mid, top - 0.32, o.z], [wide / 2 - 0.02, 0.2, 1.6], grey(rnd, 0.15), 0.03);
      const inner = arm ? mid - x0 : x1 - mid;
      if (inner > 8.5) s.block([mid, top + 0.55, z0 + 0.95], [wide / 2 - 0.04, 0.62, 0.55], grey(rnd, 0.21), 0.10);
    }
  });
}

// A rock is what is left of a ball when random planes have cut it, with ledges and cracks. It fills its circle at the
// waterline and never passes it.
function boulder(s, rnd, x, z, r, top, limit, steep) {
  const planes = [], n = 7 + Math.floor(rnd() * 3), base = -2.5, up = top - base;
  for (let i = 0; i < n; i++) {
    const a = (i + 0.7 * (rnd() - 0.5)) / n * TURN, lean = 0.06 + 0.24 * rnd(), k = Math.cos(lean);
    planes.push([Math.cos(a) * k, Math.sin(lean), Math.sin(a) * k, r * (0.86 + 0.17 * rnd()) * k + 2.5 * Math.sin(lean)]);
  }
  // Cut towards an edge or a point a little off the middle, one side much steeper than the other.
  const tip = rnd() * TURN, tx = 0.25 * r * Math.cos(tip), tz = 0.25 * r * Math.sin(tip);
  for (let i = 0; i < 6; i++) {
    const a = tip + (i + 0.6 * rnd()) / 6 * TURN, lean = steep * (0.45 + 0.75 * rnd()) + (1 - steep) * 1.2, k = Math.cos(lean), d = [Math.cos(a) * k, Math.sin(lean), Math.sin(a) * k];
    planes.push([...d, d[0] * tx + d[2] * tz + d[1] * up * (0.98 + 0.12 * rnd())]);
  }
  const l = Math.hypot(0.5 * steep, 1), da = rnd() * TURN;
  planes.push([0.5 * steep * Math.cos(da) / l, 1 / l, 0.5 * steep * Math.sin(da) / l, up * 0.97 / l]);
  const NU = 88, NV = 56, grid = [], f1 = rnd() * 9, f2 = rnd() * 9, tilt = 0.25 * (rnd() - 0.5);
  const col = grey(rnd, 0.13, 0.2);
  for (let j = 0; j <= NV; j++) {
    const v = -0.55 + (Math.PI / 2 + 0.55) * j / NV;
    for (let i = 0; i <= NU; i++) {
      const a = (i % NU) / NU * TURN, d = [Math.cos(a) * Math.cos(v), Math.sin(v), Math.sin(a) * Math.cos(v)];
      let t = 1e9;
      for (const p of planes) { const k = p[0] * d[0] + p[1] * d[1] + p[2] * d[2]; if (k > 1e-3) t = Math.min(t, p[3] / k); }
      t = Math.min(t, r * 2.6);
      const y = t * d[1], ledge = (y + tilt * t * d[0]) * 0.95 + f1, step = ledge - Math.floor(ledge);
      const crack = Math.abs(Math.sin(a * 3 + f2 + 0.35 * y)) * Math.abs(Math.sin(a * 7.0 + f1 - 0.5 * y));
      t -= 0.050 * r * (step < 0.3 ? 1 - step / 0.3 : 0) + 0.060 * r * Math.pow(1 - Math.min(1, crack * 5), 2) + 0.02 * r * (0.5 + 0.5 * Math.sin(a * 13 + y * 2.3 + f2) * Math.sin(y * 3.1 + f1));
      let px = x + t * d[0], pz = z + t * d[2]; const out = Math.hypot(px - limit.x, pz - limit.z) / limit.r;
      if (out > 1) { px = limit.x + (px - limit.x) / out; pz = limit.z + (pz - limit.z) / out; }
      grid.push([px, base + t * d[1], pz]);
    }
  }
  const at = (i, j) => grid[j * (NU + 1) + i], normals = grid.map(() => [0, 0, 0]);
  const add = (i, j, n) => { const q = normals[j * (NU + 1) + (i % NU)]; q[0] += n[0]; q[1] += n[1]; q[2] += n[2]; };
  const faces = [];
  for (let j = 0; j < NV; j++) {
    for (let i = 0; i < NU; i++) {
      for (const t of [[[i, j], [i, j + 1], [i + 1, j + 1]], [[i, j], [i + 1, j + 1], [i + 1, j]]]) {
        const [a, b, c] = t.map(([p, q]) => at(p, q)), n = cross(sub(b, a), sub(c, a));
        t.forEach(([p, q]) => add(p, q, n)); faces.push([t, [a, b, c], unit(n)]);
      }
    }
  }
  for (const [t, abc, flat] of faces) {
    // Mostly the flat of the cut, a little rounded.
    s.tri(...abc, col, t.map(([p, q]) => { const n = unit(normals[q * (NU + 1) + (p % NU)]); return unit(n.map((v, k) => 0.55 * v + 0.45 * flat[k])); }));
  }
}

export function rockShape(o, i) {
  const s = new Shape(), rnd = mulberry32(500 + i * 17), a = rnd() * TURN;
  // A low shelf fills the circle, and crags stand on it.
  boulder(s, rnd, o.x, o.z, o.r * 0.99, o.top * 0.24, o, 0.12);
  const crag = (turn, off, r, high) => boulder(s, rnd, o.x + Math.cos(a + turn) * o.r * off, o.z + Math.sin(a + turn) * o.r * off, o.r * r, o.top * high, o, 0.9);
  crag(0, 0.22, 0.62, 1); crag(2.3, 0.42, 0.50, 0.60 + 0.16 * rnd()); crag(-2.0, 0.46, 0.46, 0.42 + 0.2 * rnd());
  crag(1.1, 0.60, 0.33, 0.34 + 0.12 * rnd()); crag(-0.9, 0.62, 0.32, 0.50 + 0.15 * rnd()); crag(3.4, 0.66, 0.28, 0.30);
  return s;
}

export const TOWER_AT = { x: WALL.arms[0][1] - 4.3, z: WALL.z, top: 13.75 };
export const LAMPS_AT = {
  tower: [TOWER_AT.x, TOWER_AT.top, TOWER_AT.z],
  green: [WALL.arms[0][1] - 1.1, WALL.top + 3.1, WALL.z], red: [WALL.arms[1][0] + 1.4, WALL.top + 3.6, WALL.z],
  quay: [[-66, QUAY.top + 5.2, 60.6], [-17, QUAY.top + 5.2, 60.6], [36, QUAY.top + 5.2, 60.6]],
};

function lamppost(s, [x, y, z], foot, col = [0.03, 0.032, 0.034]) {
  s.lathe(x, z, [[0.16, foot], [0.13, foot + 0.6], [0.07, foot + 0.8], [0.055, y - 0.35], [0.20, y - 0.30], [0.0, y - 0.28]], col, 8);
  s.lathe(x, z, [[0.24, y + 0.22], [0.05, y + 0.42], [0, y + 0.45]], col, 8);
}

// stone: gets grain, weed and a wet edge. plain: painted and built things. glow: lamp glass and lit windows.
export function shoreShapes() {
  const stone = new Shape(), plain = new Shape(), glow = new Shape(), rnd = mulberry32(90);
  breakwater(stone);

  // The light tower, whitewashed once.
  const { x, z } = TOWER_AT, y0 = WALL.top - 0.05, white = [0.27, 0.28, 0.275];
  stone.lathe(x, z, [[2.5, y0], [2.45, y0 + 0.7], [2.05, y0 + 0.85]], grey(rnd, 0.2), 8);
  plain.lathe(x, z, [[2.05, y0 + 0.85], [1.72, y0 + 1.4], [1.30, y0 + 6.6], [1.32, y0 + 6.8]], white, 28);
  stone.lathe(x, z, [[1.32, y0 + 6.8], [1.85, y0 + 7.05], [1.85, y0 + 7.22], [0, y0 + 7.22]], grey(rnd, 0.2), 28);
  plain.lathe(x, z, [[0.95, y0 + 7.2], [0.95, y0 + 7.6], [0.9, y0 + 7.6]], [0.05, 0.05, 0.052], 16);
  plain.lathe(x, z, [[1.18, y0 + 9.0], [1.10, y0 + 9.08], [0.55, y0 + 9.65], [0.12, y0 + 9.85], [0.05, y0 + 10.5], [0, y0 + 10.5]], [0.045, 0.047, 0.05], 16);
  for (let i = 0; i < 8; i++) {
    const a = i / 8 * TURN;
    plain.block([x + 0.93 * Math.cos(a), y0 + 8.3, z + 0.93 * Math.sin(a)], [0.035, 0.72, 0.035], [0.04, 0.04, 0.042]);
  }
  for (let i = 0; i < 14; i++) { const a = i / 14 * TURN; plain.block([x + 1.76 * Math.cos(a), y0 + 7.7, z + 1.76 * Math.sin(a)], [0.02, 0.5, 0.02], [0.05, 0.05, 0.05]); }
  for (const h of [7.75, 8.18]) plain.lathe(x, z, [[1.78, y0 + h], [1.78, y0 + h + 0.04], [1.74, y0 + h + 0.04], [1.74, y0 + h]], [0.05, 0.05, 0.05], 28);
  glow.lathe(x, z, [[0.0, y0 + 7.75], [0.34, y0 + 7.85], [0.44, y0 + 8.3], [0.34, y0 + 8.75], [0, y0 + 8.85]], [2.2, 1.75, 1.1], 14);
  for (const [h, a] of [[2.6, 1.2], [4.6, 1.9], [2.2, -1.6]]) {
    const r = 1.72 - 0.42 * (h - 1.4) / 5.2;
    plain.block([x + r * Math.cos(a), y0 + h, z + r * Math.sin(a)], [0.10, 0.36, 0.2], [0.012, 0.014, 0.016], 0, a);
  }

  for (const [at, c] of [[LAMPS_AT.green, [0.25, 1.7, 0.85]], [LAMPS_AT.red, [2.0, 0.22, 0.14]]]) {
    plain.lathe(at[0], at[2], [[0.55, WALL.top - 0.05], [0.5, WALL.top + 0.4], [0.16, WALL.top + 0.5], [0.12, at[1] - 0.3], [0.3, at[1] - 0.25], [0, at[1] - 0.22]], [0.10, 0.11, 0.11], 12);
    plain.lathe(at[0], at[2], [[0.28, at[1] + 0.26], [0, at[1] + 0.42]], [0.05, 0.05, 0.05], 12);
    glow.lathe(at[0], at[2], [[0.17, at[1] - 0.22], [0.2, at[1]], [0.17, at[1] + 0.26]], c, 12);
  }

  // The quay.
  const q = QUAY, x0 = q.x - q.hx, x1 = q.x + q.hx, z0 = q.z - q.hz, z1 = q.z + q.hz;
  stone.block([q.x, (BED + q.top) / 2 - 0.1, q.z], [q.hx - 0.4, (q.top - BED) / 2 - 0.1, q.hz - 0.4], [0.04, 0.04, 0.04]);
  masonry(stone, rnd, [x0, z0], [x1, z0], [0, -1], -2.6, q.top - 0.4, 0.17);
  masonry(stone, rnd, [x1, z0], [x1, z1], [1, 0], -2.6, q.top - 0.4, 0.17);
  masonry(stone, rnd, [x0, z1], [x0, z0], [-1, 0], -2.6, q.top - 0.4, 0.17);
  for (let at = x0; at < x1 - 0.2;) { const wide = Math.min(3 + rnd(), x1 - at); stone.block([at + wide / 2, q.top - 0.2, z0 + 0.75], [wide / 2 - 0.03, 0.2, 0.74], grey(rnd, 0.22), 0.06); at += wide; }
  stone.block([q.x, q.top - 0.3, q.z + 0.6], [q.hx - 0.1, 0.25, q.hz - 0.8], [0.085, 0.085, 0.085]);
  for (let bx = x0 + 8; bx < x1; bx += 13) plain.lathe(bx, z0 + 0.9, [[0.24, q.top], [0.2, q.top + 0.3], [0.32, q.top + 0.42], [0.3, q.top + 0.6], [0, q.top + 0.66]], [0.02, 0.021, 0.023], 10);
  for (const p of LAMPS_AT.quay) {
    lamppost(plain, p, q.top);
    glow.lathe(p[0], p[2], [[0.13, p[1] - 0.28], [0.21, p[1] + 0.2]], [2.2, 1.25, 0.5], 8);
  }
  for (const bx of [-92, -41, 9, 58]) {  // ladders and tyres against the stone
    for (const sx of [-0.2, 0.2]) plain.block([bx + sx, q.top - 1.9, z0 + 0.03], [0.025, 2.1, 0.025], [0.03, 0.03, 0.03]);
    for (let r = 0; r < 9; r++) plain.block([bx, q.top - 0.2 - r * 0.42, z0 + 0.03], [0.2, 0.02, 0.02], [0.03, 0.03, 0.03]);
  }
  // Pots and boxes on the quay.
  for (let i = 0; i < 26; i++) {
    const cx = -100 + 180 * rnd(), h = 0.3 + 0.25 * rnd();
    for (let k = 0; k <= rnd() * 2.6; k++) plain.block([cx + 0.2 * rnd(), q.top + h * (2 * k + 1), z0 + 5 + 2.4 * rnd()], [0.45 + 0.3 * rnd(), h, 0.45], grey(rnd, 0.05, 0.8), 0.03, 0.4 * (rnd() - 0.5));
  }
  houses(plain, glow, rnd, q);
  hills(stone);
  return { stone, plain, glow };
}

// Middle x, z, width, depth, height of the walls, height of the roof, turned, windows lit (floor, number).
const HOUSES = [
  [-104, 75, 13, 9, 4.2, 3.4, 0.05, []], [-83, 74, 8, 9, 6.0, 3.6, -0.04, [[1, 1]]], [-72.5, 75, 9, 10, 5.4, 3.8, 0.02, []],
  [-52, 73, 10, 8, 6.4, 3.4, 0, [[0, 0], [0, 1]]], [-39, 76, 9, 10, 5.2, 4.0, 0.08, []], [-3, 75, 16, 10, 4.6, 3.2, -0.02, []],
  [15, 74, 8, 9, 6.6, 3.7, 0.03, [[1, 2]]], [25, 76, 9, 9, 5.6, 3.5, -0.06, []], [49, 74, 10, 9, 5.8, 3.8, 0.05, [[0, 2]]],
  [66, 76, 9, 10, 5.0, 3.6, -0.03, []], [-60, 92, 10, 9, 7.6, 3.6, 0.1, [[1, 0]]], [-22, 93, 9, 9, 8.4, 3.8, -0.1, []], [8, 95, 11, 9, 8.0, 3.8, 0.06, []],
  [36, 93, 9, 9, 8.6, 3.6, -0.05, [[1, 1]]], [84, 90, 12, 9, 6.0, 3.6, 0.1, []],
];
function houses(s, glow, rnd, q) {
  for (const [hx, hz, wide, deep, high, roof, turn, lit] of HOUSES) {
    const k = Math.cos(turn), n = Math.sin(turn), y0 = q.top - 0.1, w = wide / 2, d = deep / 2, over = 0.35;
    const at = (x, y, z) => [hx + x * k - z * n, y0 + y, hz + x * n + z * k];
    const wall = grey(rnd, 0.028 + 0.034 * rnd(), 0.3), slate = grey(rnd, 0.018, 0.3), dark = [0.010, 0.012, 0.015];
    s.block([hx, y0 + high / 2, hz], [w, high / 2, d], wall, 0, turn);
    // Gable ends to the sides, roof falling to front and back.
    s.tri(at(-w, high, d), at(-w, high + roof, 0), at(-w, high, -d), wall); s.tri(at(w, high, -d), at(w, high + roof, 0), at(w, high, d), wall);
    const drop = roof / d * over;
    s.quad(at(-w - 0.2, high - drop, -d - over), at(-w - 0.2, high + roof + 0.12, 0), at(w + 0.2, high + roof + 0.12, 0), at(w + 0.2, high - drop, -d - over), slate);
    s.quad(at(w + 0.2, high - drop, d + over), at(w + 0.2, high + roof + 0.12, 0), at(-w - 0.2, high + roof + 0.12, 0), at(-w - 0.2, high - drop, d + over), slate);
    for (const e of [-1, 1]) s.block(at(e * (w - 0.6), high + roof + 0.2, 0), [0.45, 1.0, 0.4], grey(rnd, 0.09), 0.04, turn);
    const cols = Math.max(2, Math.round(wide / 3)), floors = high > 5 ? 2 : 1;
    for (let j = 0; j < floors; j++) {
      for (let i = 0; i < cols; i++) {
        const x = -w + wide * (i + 0.5) / cols, y = 1.65 + j * 2.75, door = j === 0 && i === (cols >> 1);
        if (y + 0.8 > high) continue;
        const on = lit.some(([a, b]) => a === j && b === i);
        s.block(at(x, door ? 1.05 : y, -d), [door ? 0.55 : 0.52, door ? 1.05 : 0.72, 0.06], grey(rnd, 0.07, 0.2), 0, turn);
        (on ? glow : s).block(at(x, door ? 1.0 : y, -d - 0.02), [door ? 0.42 : 0.40, door ? 0.95 : 0.60, 0.06], on ? [0.62, 0.33, 0.11] : dark, 0, turn);
        if (!door) { s.block(at(x, y, -d - 0.09), [0.025, 0.6, 0.02], grey(rnd, 0.14, 0.2), 0, turn); s.block(at(x, y + 0.05, -d - 0.09), [0.4, 0.025, 0.02], grey(rnd, 0.14, 0.2), 0, turn); }
      }
    }
  }
}

// The land behind: a rough shore and hills that lose their tops in the cloud.
function hills(s) {
  const o = LAND, NX = 150, NZ = 34, pts = [], x0 = o.x - o.hx, wide = 2 * o.hx, z0 = o.z - o.hz;
  const wave = (x, z) => 0.52 + 0.20 * Math.sin(x * 0.011 + 1.3) + 0.12 * Math.sin(x * 0.024 + z * 0.008) + 0.035 * Math.sin(x * 0.061 - z * 0.03 + 2) + 0.012 * Math.sin(x * 0.17 + z * 0.09);
  for (let j = 0; j <= NZ; j++) {
    for (let i = 0; i <= NX; i++) {
      const u = i / NX, v = j / NZ, x = x0 + wide * u, z = z0 + 0.3 + (2 * o.hz - 0.6) * v, rough = Math.sin(x * 0.9 + z) * Math.sin(x * 0.37 - z * 0.7);
      const ends = Math.min(1, 6 * Math.min(u, 1 - u) + 0.15);
      pts.push([x, j === 0 ? -4 : (3.2 + 1.2 * rough + 58 * Math.pow(v, 0.85) * wave(x, z)) * ends, z + (j === 1 ? 0.8 * rough + 0.9 : 0)]);
    }
  }
  const n = pts.map((_, k) => {
    const i = k % (NX + 1), at = (d) => pts[Math.max(0, Math.min(pts.length - 1, k + d))];
    return unit(cross(sub(at(NX + 1), at(-NX - 1)), sub(at(i < NX ? 1 : 0), at(i > 0 ? -1 : 0))));
  });
  for (let j = 0; j < NZ; j++) {
    for (let i = 0; i < NX; i++) {
      const a = j * (NX + 1) + i, b = a + 1, c = a + NX + 2, d = a + NX + 1, col = j < 2 ? [0.07, 0.07, 0.07] : [0.030, 0.034, 0.028];
      s.quad(pts[a], pts[d], pts[c], pts[b], col, [n[a], n[d], n[c], n[b]]);
    }
  }
}

// An eight-sided raft with a tent over it. Dull on purpose: only the rescue boat is orange. Its light sits on the top.
export const RAFT_LIGHT = 1.62;
export function raftShape() {
  const s = new Shape(), glow = new Shape(), R = 1.55, tube = 0.25, SIDES = 8, N = 48, M = 10;
  const ring = (a) => { const w = (a / TURN * SIDES) % 1 - 0.5, c = Math.cos(Math.PI / SIDES) / Math.cos(w * TURN / SIDES); return 0.6 + 0.4 * c; };
  for (const [y, col] of [[0.02, [0.055, 0.024, 0.020]], [0.42, [0.075, 0.030, 0.023]]]) {
    const at = (i, j) => { const a = i / N * TURN, b = j / M * TURN, r = R * ring(a) + tube * Math.cos(b); return [r * Math.cos(a), y + tube * Math.sin(b), r * Math.sin(a)]; };
    const nor = (i, j) => { const a = i / N * TURN, b = j / M * TURN; return [Math.cos(b) * Math.cos(a), Math.sin(b), Math.cos(b) * Math.sin(a)]; };
    for (let i = 0; i < N; i++) for (let j = 0; j < M; j++) s.quad(at(i, j), at(i, j + 1), at(i + 1, j + 1), at(i + 1, j), col, [nor(i, j), nor(i, j + 1), nor(i + 1, j + 1), nor(i + 1, j)]);
  }
  // The tent: a frame of arches with cloth sagging between them, open on one side.
  const tent = (a, v) => { const k = Math.cos(v * Math.PI / 2), sag = 1 - 0.07 * Math.abs(Math.sin(a * SIDES / 2)) * Math.sin(v * Math.PI); return [1.48 * ring(a) * Math.pow(k, 0.75) * sag * Math.cos(a), 0.55 + 1.0 * Math.pow(Math.sin(v * Math.PI / 2), 0.9) * sag, 1.48 * ring(a) * Math.pow(k, 0.75) * sag * Math.sin(a)]; };
  for (let i = 0; i < N; i++) {
    for (let j = 0; j < 8; j++) {
      const a = i / N * TURN, b = (i + 1) / N * TURN, u = j / 8, v = (j + 1) / 8, hole = Math.abs(a - Math.PI / 2) < 0.42 && j > 0 && j < 5;
      const col = hole ? [0.006, 0.006, 0.006] : (i % 12 < 1 ? [0.30, 0.30, 0.28] : [0.115, 0.082, 0.042]);
      s.quad(tent(a, u), tent(a, v), tent(b, v), tent(b, u), col);
    }
  }
  s.lathe(0, 0, [[0.07, 1.5], [0.05, RAFT_LIGHT - 0.06]], [0.03, 0.03, 0.03], 8);
  glow.lathe(0, 0, [[0.0, RAFT_LIGHT - 0.07], [0.07, RAFT_LIGHT - 0.03], [0.07, RAFT_LIGHT + 0.05], [0, RAFT_LIGHT + 0.09]], [1, 1, 1], 10);
  return { body: s, glow };
}

// Somebody who sits with their knees up, in dark wet clothes and a pale life jacket. Sits at y 0 and looks along +z.
export function personShape(n) {
  const s = new Shape(), rnd = mulberry32(700 + n), big = 0.94 + 0.12 * rnd(), p = (x, y, z) => [x * big, y * big, z * big];
  const cloth = [[0.020, 0.026, 0.038], [0.034, 0.030, 0.026], [0.018, 0.030, 0.028], [0.040, 0.040, 0.044]][n % 4], legs = grey(rnd, 0.022), vest = [0.24, 0.225, 0.085], tape = [0.5, 0.52, 0.5], skin = [0.17, 0.125, 0.10].map((c) => c * (0.5 + 0.8 * rnd()));
  const lean = 0.05 + 0.05 * rnd(), nod = 0.03 * (rnd() - 0.5);
  s.limb(p(0, 0.0, 0), p(0, 0.48, lean), 0.17 * big, 0.14 * big, cloth, 12);
  for (const e of [-1, 1]) {
    s.limb(p(e * 0.10, 0.08, 0.04), p(e * 0.13, 0.36, 0.36), 0.085 * big, 0.065 * big, legs);
    s.limb(p(e * 0.13, 0.36, 0.36), p(e * 0.13, 0.05, 0.50), 0.065 * big, 0.05 * big, legs);
    s.limb(p(e * 0.13, 0.03, 0.47), p(e * 0.13, 0.03, 0.62), 0.05 * big, 0.045 * big, [0.015, 0.015, 0.016]);
    s.limb(p(e * 0.19, 0.45, lean), p(e * 0.24, 0.27, 0.16), 0.062 * big, 0.052 * big, cloth);
    s.limb(p(e * 0.24, 0.27, 0.16), p(e * 0.07, 0.31, 0.36), 0.052 * big, 0.04 * big, cloth);
    s.block(p(e * 0.085, 0.31, lean + 0.115), [0.066, 0.15, 0.045], vest, 0.02);
    s.block(p(e * 0.085, 0.36, lean + 0.158), [0.05, 0.016, 0.006], tape);
  }
  s.block(p(0, 0.32, lean - 0.13), [0.15, 0.15, 0.035], vest, 0.02);
  s.block(p(0, 0.50, lean - 0.05), [0.13, 0.05, 0.05], vest, 0.02);
  // Hood and face.
  const hx = nod, hz = lean + 0.02, ball = (r, y0, k) => Array.from({ length: 9 }, (_, i) => { const a = -Math.PI / 2 + Math.PI * i / 8; return [Math.max(0, r * Math.cos(a)) * big, (y0 + r * k * Math.sin(a)) * big]; });
  s.lathe(hx, hz, ball(0.125, 0.665, 1.1), cloth, 12);
  s.lathe(hx, hz + 0.045, ball(0.093, 0.655, 1.15), skin, 12);
  return s;
}
