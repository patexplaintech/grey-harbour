// Maths that gives the same bits in every browser. Math.sin and friends may differ in the last digit
// between engines, and a capsize is sensitive enough to turn that into another result.
export const TAU = 6.283185307179586;

const P1 = 1.5707963267341256, P1T = 6.077100506506192e-11;  // pi/2 in two parts
const S1 = -1.66666666666666324348e-1, S2 = 8.33333333332248946124e-3, S3 = -1.98412698298579493134e-4,
  S4 = 2.75573137070700676789e-6, S5 = -2.50507602534068634195e-8, S6 = 1.58969099521155010221e-10;
const C1 = 4.16666666666666019037e-2, C2 = -1.38888888888741095749e-3, C3 = 2.48015872894767294178e-5,
  C4 = -2.75573143513906633035e-7, C5 = 2.08757232129817482790e-9, C6 = -1.13596475577881948265e-11;

function quarter(x, q) {
  const n = Math.round(x / 1.5707963267948966), r = x - n * P1 - n * P1T, z = r * r;
  const m = (((n + q) % 4) + 4) % 4;
  const v = m % 2 === 0
    ? r + r * z * (S1 + z * (S2 + z * (S3 + z * (S4 + z * (S5 + z * S6)))))
    : 1 - z / 2 + z * z * (C1 + z * (C2 + z * (C3 + z * (C4 + z * (C5 + z * C6)))));
  return m < 2 ? v : -v;
}
export const sin = (x) => quarter(x, 0);
export const cos = (x) => quarter(x, 1);

export const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
export const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
export const wrap = (a) => a - TAU * Math.round(a / TAU);

export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
