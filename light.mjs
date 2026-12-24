// The light that everything shares: the haze, the break of light on the horizon, the searchlight, the lamps and the
// lightning. Every shader includes LIGHT_GLSL and uses the same uniforms, so sea, stone, boat and rain always agree.
import * as THREE from 'three';
import { mulberry32 } from './num.mjs';

export const LAMPS = 10;  // tower, green end, red end, three on the quay, three rafts, the boat's own deck light
export const TOWER = 0, GREEN = 1, RED = 2, QUAY = 3, RAFT = 6, RAFTS = 3, DECK = 9;
export const BREAK = 0.24;  // where the cloud is torn open, as a heading: a little to starboard of the way out

export const light = {
  uTime: { value: 0 },
  uNoise: { value: null }, uSkyMap: { value: null },
  uFlash: { value: new THREE.Vector4(0, 0, -1, 0) },   // direction, strength
  uBolt: { value: new THREE.Vector2() },               // which bolt, strength
  uBeamAt: { value: new THREE.Vector3() }, uBeamDir: { value: new THREE.Vector3(0, 0, -1) }, uBeam: { value: 1 },
  uLampAt: { value: Array.from({ length: LAMPS }, () => new THREE.Vector3()) },
  uLamp: { value: Array.from({ length: LAMPS }, () => new THREE.Vector3()) },
  uSky: { value: 1 }, uWeather: { value: 1 },          // layers 1 and 4
};

const f = (v) => v.toFixed(6);
export const LIGHT_GLSL = /* glsl */`
uniform float uTime, uBeam, uSky, uWeather;
uniform sampler2D uNoise, uSkyMap;
uniform vec4 uFlash;
uniform vec3 uBeamAt, uBeamDir, uLampAt[${LAMPS}], uLamp[${LAMPS}];
const vec2 BREAK = vec2(${f(Math.sin(BREAK))}, ${f(-Math.cos(BREAK))});
const vec3 COLD = vec3(0.74, 0.92, 1.0), BOLT = vec3(0.62, 0.72, 0.95);

// How much of the searchlight and of the lamps of the rafts gets here past the waves. The water works it out, others see all.
float beamFree = 1.0, raftFree[${RAFTS}] = float[${RAFTS}](1.0, 1.0, 1.0);
float lampFree(int i) { return i >= ${RAFT} && i < ${RAFT + RAFTS} ? raftFree[i - ${RAFT}] : 1.0; }
float sq(float x) { return x * x; }
vec2 flat2(vec3 d) { return d.xz / max(length(d.xz), 1e-4); }

// The colour of thick air seen in a direction. Far things fade into this, and the sky meets the sea in it.
vec3 haze(vec3 d) {
  float toward = dot(flat2(d), BREAK), t = max(toward, 0.0);
  vec3 c = mix(vec3(0.017, 0.023, 0.029), vec3(0.043, 0.055, 0.064), 0.5 + 0.5 * toward);
  c += COLD * (0.034 * pow(t, 6.0) + 0.075 * pow(t, 44.0)) * exp(-max(d.y, 0.0) * 7.0);
  c = mix(vec3(0.052, 0.062, 0.068), c, uSky);
  return c + BOLT * uFlash.w * (0.012 + 0.060 * pow(max(dot(flat2(d), flat2(uFlash.xyz)), 0.0), 5.0));
}
// How much of a thing at this distance is lost in the air.
float thick(float dist) { return 1.0 - exp(-dist * (uWeather > 0.5 ? 0.0046 : 0.0022)); }

// Light from the whole sky on a surface that faces n.
vec3 skyLight(vec3 n) {
  vec3 c = mix(vec3(0.011, 0.015, 0.018), vec3(0.062, 0.077, 0.089), sq(0.5 + 0.5 * n.y));
  c += COLD * 0.17 * uSky * sq(0.5 + 0.5 * dot(n, normalize(vec3(BREAK.x, 0.10, BREAK.y))));
  return c + BOLT * uFlash.w * (0.05 + 0.20 * max(0.0, dot(n, normalize(uFlash.xyz + vec3(0.0, 0.7, 0.0)))));
}

// The searchlight at a place: a hot middle, a soft edge, weaker with distance.
vec3 beamAt(vec3 p) {
  vec3 d = p - uBeamAt; float r = length(d);
  float off = acos(clamp(dot(d / max(r, 0.01), uBeamDir), -1.0, 1.0));
  float spot = exp(-sq(off / 0.085)) + 0.22 * exp(-sq(off / 0.19));
  return vec3(1.0, 0.95, 0.84) * uBeam * beamFree * spot * 900.0 / (60.0 + r * r) * exp(-r * 0.008);
}

// Light that a rough surface sends back, all sources together.
vec3 diffuseAt(vec3 p, vec3 n) {
  vec3 c = skyLight(n) + beamAt(p) * max(dot(n, normalize(uBeamAt - p)), 0.0);
  for (int i = 0; i < ${LAMPS}; i++) {
    vec3 d = uLampAt[i] - p; float r2 = dot(d, d);
    c += uLamp[i] * lampFree(i) * max(0.15 + 0.85 * dot(n, d) * inversesqrt(r2 + 0.01), 0.0) / (1.0 + r2);
  }
  return c;
}
// Light that spray and rain catch: no surface, so it comes from anywhere. v points to the eye.
vec3 mistAt(vec3 p, vec3 v) {
  float toward = max(dot(-v, normalize(vec3(BREAK.x, 0.05, BREAK.y))), 0.0);
  vec3 c = vec3(0.046, 0.057, 0.066) + COLD * uSky * (0.025 + 0.24 * pow(toward, 6.0)) + BOLT * uFlash.w * 0.10;
  c += beamAt(p) * 0.8;
  for (int i = 0; i < ${LAMPS}; i++) { vec3 d = uLampAt[i] - p; c += uLamp[i] * 0.5 / (1.0 + dot(d, d)); }
  return c;
}
vec3 skyMap(vec3 d, float lod) {
  return textureLod(uSkyMap, vec2(atan(d.x, -d.z) / 6.2831853 + 0.5, sqrt(clamp(d.y, 0.0, 1.0))), lod).rgb;
}
`;

// Lightning comes from the clock of the sea, so a replay has the same strikes.
// Far off, one strike in a slot, three soft pulses, never faster than three a second.
const SLOT = 9;
export function lightning(seed, t) {
  const k = Math.floor(t / SLOT), rnd = mulberry32((seed * 7919 + k * 104729) >>> 0);
  rnd();
  const at = k * SLOT + 0.5 + rnd() * (SLOT - 3), side = rnd(), bolt = rnd(), power = 0.35 + 0.65 * rnd(), since = t - at;
  // Mostly over the open sea, now and then behind the town.
  const heading = side < 0.7 ? -1 + 2.4 * (side / 0.7) : 1.6 + 3 * (side - 0.7) / 0.3;
  let w = 0;
  for (const [after, much] of [[0, 1], [0.36, 0.55], [0.74, 0.8]]) if (since >= after) w += much * Math.exp((after - since) * 7.5);
  return { w: w * power, power, heading, bolt, at, shown: bolt > 0.35 && since >= 0 ? Math.exp(-since * 5) : 0 };
}
