// The sky: a heavy deck of cloud, torn open in one place low over the sea. It is drawn behind everything, and once more
// each frame into a small map that the water and the wet things reflect.
import * as THREE from 'three';
import { LIGHT_GLSL, light } from './light.mjs';
import { pass, passMaterial } from './noise.mjs';
import { WIND } from './waves.mjs';

const f = (v) => v.toFixed(6);
const SKY_GLSL = LIGHT_GLSL + /* glsl */`
uniform vec2 uBolt;
const vec2 BLOW = vec2(${f(Math.sin(WIND))}, ${f(Math.cos(WIND))});

vec3 sky(vec3 d) {
  float y = max(d.y, 0.0);
  vec2 h = flat2(d);
  float toward = dot(h, BREAK), near01 = 0.5 + 0.5 * toward;
  float turn = atan(h.y * BREAK.x - h.x * BREAK.y, toward);  // round from the break, + to starboard
  vec3 air = haze(vec3(h.x, y, h.y));
  if (uSky < 0.5) return air;

  // The deck of cloud, as a ceiling that runs away to the horizon.
  vec2 p = d.xz / (y + 0.085), blow = BLOW * uTime * 0.0035;
  vec4 broad = textureLod(uNoise, p * 0.035 - blow * 0.6, 0.0);
  vec2 warp = (broad.rg - 0.5) * 0.20;
  vec2 q = p * 0.070 + warp - blow, r = q * 3.3 + warp * 0.6 - blow;
  float body = texture(uNoise, q).b, bodyLit = texture(uNoise, q + BREAK * 0.035).b;
  float rag = texture(uNoise, r).a, ragLit = texture(uNoise, r + BREAK * 0.03).a;
  float cloud = 0.62 * body + 0.23 * rag + 0.35 * broad.r;
  float relief = (body - bodyLit) * 2.6 + (rag - ragLit) * 0.7;
  vec3 c = mix(vec3(0.010, 0.014, 0.019), vec3(0.050, 0.062, 0.073), smoothstep(0.34, 0.86, cloud));
  c *= 0.66 + 0.16 * near01;
  // Light from under the edge catches the bellies near the break.
  float reach = pow(near01, 7.0) * exp(-y * 5.0);
  c += COLD * reach * (0.010 + 0.34 * max(relief, 0.0) + 0.035 * smoothstep(0.55, 0.8, cloud));
  c *= 1.0 - 0.5 * clamp(-relief, 0.0, 1.0);

  // The break: a low torn slot. Its upper edge is cloud, and bars of cloud lie across it.
  float az = turn * 0.954930;  // whole turns of the noise on the way round, so there is no seam
  float edge = textureLod(uNoise, vec2(az * 0.5 + uTime * 0.0004, 0.31), 1.0).r - 0.5;
  float torn = textureLod(uNoise, vec2(az * 2.0, y * 3.0 + 0.2), 0.0).a - 0.5;
  float wide = 1.0 - smoothstep(0.08, 0.46, abs(turn + 0.05 + edge * 0.5));
  float top = 0.022 + 0.058 * wide * (0.75 + 1.3 * edge) + 0.030 * torn;
  float slot = wide * (1.0 - smoothstep(top - 0.022, top + 0.014, y));
  float bars = textureLod(uNoise, vec2(az, y * 9.0 + 0.6), 0.0).a;
  slot *= 1.0 - 0.80 * smoothstep(0.50, 0.66, bars) * smoothstep(0.012, 0.03, y);
  vec3 beyond = mix(vec3(1.0, 1.0, 0.94), COLD, smoothstep(0.0, 0.07, y)) * 0.92 * exp(-sq(turn / 0.34));
  c = mix(c, c + beyond, slot);
  c += COLD * 0.085 * exp(-sq(turn / 0.42)) * exp(-abs(y - 0.03) * 18.0);

  // Curtains of rain hang from the deck, leaning with the wind.
  float curtain = textureLod(uNoise, vec2(az + y * 0.55 - uTime * 0.0012, y * 0.22), 0.0).r;
  float shaft = textureLod(uNoise, vec2(az * 5.0 + y * 2.4 - uTime * 0.004, y * 0.35), 0.0).a;
  float rain = uWeather * smoothstep(0.34, 0.78, curtain * 0.75 + shaft * 0.3) * (1.0 - smoothstep(0.10, 0.42, y));
  c = mix(c, air * 0.86, rain * 0.72);

  // Low rags of cloud tearing along under the deck.
  vec2 s = d.xz / (y + 0.16);
  float scud = texture(uNoise, s * 0.17 + warp * 0.3 - BLOW * uTime * 0.016).a * 0.65 + texture(uNoise, s * 0.52 - BLOW * uTime * 0.024).a * 0.35;
  scud = uWeather * smoothstep(0.52, 0.72, scud) * smoothstep(0.02, 0.12, y) * (1.0 - smoothstep(0.35, 0.8, y));
  c = mix(c, vec3(0.019, 0.025, 0.031) + COLD * 0.03 * pow(near01, 9.0), scud * 0.72);

  // Lightning, inside the cloud and far away.
  if (uFlash.w > 0.001) {
    vec2 fh = flat2(uFlash.xyz);
    float a = atan(h.y * fh.x - h.x * fh.y, dot(h, fh));
    float glow = exp(-sq(a / 0.30) - sq((y - 0.13) / 0.12));
    c += vec3(0.66, 0.76, 1.0) * uFlash.w * glow * (0.10 + 1.25 * sq(cloud)) * (0.5 + 2.2 * max(relief, 0.0));
    if (uBolt.y > 0.001 && y < 0.24) {
      float k = uBolt.x * 37.0, path = 0.0, amp = 0.05, step2 = 0.9;
      for (int i = 0; i < 5; i++) {
        path += amp * (textureLod(uNoise, vec2(y * step2 + k, k * 0.7 + float(i) * 0.21), 0.0).a - 0.5) * 2.0;
        amp *= 0.55; step2 *= 2.0;
      }
      float off = abs(a - path), wander = 0.03 * (textureLod(uNoise, vec2(y * 4.0, k), 0.0).a - 0.5);
      float fork = abs(a - path - max(0.13 - y, 0.0) * 0.55 - wander);
      float line = exp(-off * 900.0) * 7.0 + exp(-off * 90.0) * 0.35 + step(0.045, y) * step(y, 0.13) * exp(-fork * 1300.0) * 2.4;
      c += vec3(0.80, 0.88, 1.0) * line * uBolt.y * (1.0 - smoothstep(0.16, 0.24, y));
    }
  }
  // Down at the horizon it is all air.
  return mix(c, air, exp(-y * mix(34.0, 60.0, wide)) * mix(0.95, 0.45, wide));
}
`;

export function createSky(renderer) {
  const map = new THREE.WebGLRenderTarget(512, 128, {
    type: THREE.HalfFloatType, depthBuffer: false, wrapS: THREE.RepeatWrapping, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter,
  });
  const uniforms = { ...light, uSkyMap: { value: null } };
  const bake = passMaterial(uniforms, SKY_GLSL + /* glsl */`
    void main() {
      float a = (vUv.x - 0.5) * 6.2831853, y = vUv.y * vUv.y, r = sqrt(max(1.0 - y * y, 0.0));
      gl_FragColor = vec4(min(sky(vec3(sin(a) * r, y, -cos(a) * r)), vec3(6.0)), 1.0);
    }`);
  const dome = new THREE.Mesh(new THREE.SphereGeometry(100, 24, 12), new THREE.ShaderMaterial({
    uniforms, side: THREE.BackSide, depthWrite: false,
    vertexShader: 'varying vec3 vDir; void main() { vDir = position; gl_Position = (projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0)).xyww; }',
    fragmentShader: SKY_GLSL + 'varying vec3 vDir; void main() { gl_FragColor = vec4(sky(normalize(vDir)), 1.0); }',
  }));
  dome.frustumCulled = false; dome.renderOrder = 5;  // after everything solid, so hidden sky costs nothing
  light.uSkyMap.value = map.texture;
  return { dome, bake: () => pass(renderer, bake, map) };
}
