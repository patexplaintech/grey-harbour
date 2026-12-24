// The sea. One height function, used by the physics here and by the shader through SEA_GLSL.
// It is a true height field (no sideways displacement), so the height at a place needs no search. What is drawn is
// flat triangles between points on it: millimetres off near the boat, more in the coarse grid far out. See ?check=1.
import { sin, cos, mulberry32, smooth, TAU } from './num.mjs';
import { WALL } from './world.mjs';

export const GRAVITY = 9.81;
export const WIND = 12 * TAU / 360;  // the sea runs towards +z, turned this much towards +x
const LEAN = sin(WIND) / cos(WIND);

// wavelength m, amplitude m, angle off the wind in degrees, crest sharpness
const BANDS = [
  [38, 1.25, 0, 0.22], [46, 0.32, -16, 0.2], [32, 0.28, 19, 0.2], [58, 0.15, 8, 0.15], [24, 0.16, -26, 0.15],
  [18, 0.12, 30, 0.12], [12.5, 0.09, -38, 0.1], [9, 0.06, 12, 0.1], [6.5, 0.04, 45, 0.1],
];  // the first swell leads, so most waves are big ones and not only the rare meeting of several
export const WAVE_COUNT = BANDS.length;

// Water above BREAK_LO starts to break, above BREAK_HI it is white and runs with the wave.
export const BREAK_LO = 1.5, BREAK_HI = 2.2, BREAK_SPEED = 7;

// Lee of the breakwater: 1 in the open, down to about 0.3 close behind the wall.
export function shelter(x, z) {
  const d = z - WALL.z;
  if (d <= -WALL.hz) return 1;
  const along = x - d * LEAN, w = 4 + 0.22 * Math.max(d, 0), far = Math.max(d, 0) / 160;
  let cover = 0;
  for (const [x0, x1] of WALL.arms) cover += smooth(-w, w, along - x0) * smooth(-w, w, x1 - along);
  return 1 - 0.72 * cover * smooth(-WALL.hz, WALL.hz, d) / (1 + far * far);
}

export function createSea(seed) {
  const rnd = mulberry32(seed);
  const waves = BANDS.map(([length, a, deg, q]) => {
    const k = TAU / (length * (0.95 + 0.1 * rnd()));
    const dir = WIND + (deg + 8 * (rnd() - 0.5)) * TAU / 360;
    return { a, q, k, w: Math.sqrt(GRAVITY * k), dx: sin(dir), dz: cos(dir), phase: rnd() * TAU };
  });
  const bx = sin(WIND) * BREAK_SPEED, bz = cos(WIND) * BREAK_SPEED;

  function height(x, z, t) {
    let h = 0;
    for (const m of waves) {
      const c = cos(m.k * (m.dx * x + m.dz * z) - m.w * t + m.phase);
      h += m.a * (c + m.q * (2 * c * c - 1));
    }
    return h * shelter(x, z);
  }

  // height h, slope hx hz, water velocity vx vy vz at the surface, breaking b 0..1 with its extra speed bx bz
  function sample(x, z, t, out) {
    let h = 0, hx = 0, hz = 0, vx = 0, vy = 0, vz = 0;
    for (const m of waves) {
      const p = m.k * (m.dx * x + m.dz * z) - m.w * t + m.phase, c = cos(p), s = sin(p);
      h += m.a * (c + m.q * (2 * c * c - 1));
      const slope = -m.a * (s + 4 * m.q * s * c);
      hx += slope * m.k * m.dx; hz += slope * m.k * m.dz;
      vy -= slope * m.w;
      vx += m.a * m.w * c * m.dx; vz += m.a * m.w * c * m.dz;
    }
    const s = shelter(x, z), e = 0.05;
    out.hx = hx * s + h * (shelter(x + e, z) - s) / e;
    out.hz = hz * s + h * (shelter(x, z + e) - s) / e;
    out.h = h * s; out.vx = vx * s; out.vy = vy * s; out.vz = vz * s;
    out.b = smooth(BREAK_LO, BREAK_HI, out.h);
    out.bx = bx * out.b; out.bz = bz * out.b;
    return out;
  }
  return { waves, height, sample };
}

// Fills the shader's wave table. Phases are worked out here in double precision at the grid origin,
// so the shader only handles small numbers.
export function fillWaves(sea, ox, oz, t, wave, dir) {
  sea.waves.forEach((m, i) => {
    const p = m.k * (m.dx * ox + m.dz * oz) - m.w * t + m.phase;
    wave.set([m.a, m.q, m.k, p - TAU * Math.floor(p / TAU)], i * 4);
    dir.set([m.dx, m.dz], i * 2);
  });
}

const f = (v) => v.toFixed(8);
const cover = WALL.arms.map((a) => 'ramp(-w, w, along - ' + f(a[0]) + ') * ramp(-w, w, ' + f(a[1]) + ' - along)');
export const SEA_GLSL = /* glsl */`
uniform vec4 uWave[${WAVE_COUNT}];
uniform vec2 uDir[${WAVE_COUNT}];
uniform vec2 uOrigin;
float ramp(float a, float b, float x) { float t = clamp((x - a) / (b - a), 0.0, 1.0); return t * t * (3.0 - 2.0 * t); }
float shelter(vec2 p) {
  float d = p.y - ${f(WALL.z)};
  if (d <= ${f(-WALL.hz)}) return 1.0;
  float along = p.x - d * ${f(LEAN)}, w = 4.0 + 0.22 * max(d, 0.0), far = max(d, 0.0) / 160.0;
  float cover = ${cover.join(' + ')};
  return 1.0 - 0.72 * cover * ramp(${f(-WALL.hz)}, ${f(WALL.hz)}, d) / (1.0 + far * far);
}
// q is measured from uOrigin. Returns slope x, height, slope z. Waves shorter than minLength fade out.
vec3 seaAt(vec2 q, float minLength) {
  float h = 0.0; vec2 g = vec2(0.0);
  for (int i = 0; i < ${WAVE_COUNT}; i++) {
    vec4 m = uWave[i];
    float keep = minLength <= 0.0 ? 1.0 : ramp(minLength, 2.0 * minLength, ${f(TAU)} / m.z);
    float p = m.z * dot(uDir[i], q) + m.w, c = cos(p), s = sin(p);
    h += keep * m.x * (c + m.y * (2.0 * c * c - 1.0));
    g -= keep * m.x * (s + 4.0 * m.y * s * c) * m.z * uDir[i];
  }
  float k = shelter(q + uOrigin);
  return vec3(g.x * k, h * k, g.y * k);
}
float breaking(float h) { return ramp(${f(BREAK_LO)}, ${f(BREAK_HI)}, h); }
`;
