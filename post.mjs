// From light to picture: the scene is drawn with real brightnesses, bright things bleed a little, then exposure and grade.
import * as THREE from 'three';
import { pass, passMaterial } from './noise.mjs';

const STEPS = 5;
export function createPost(renderer) {
  const options = { type: THREE.HalfFloatType, depthBuffer: false };
  const scene = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4, depthTexture: new THREE.DepthTexture(4, 4) });
  const down = Array.from({ length: STEPS }, () => new THREE.WebGLRenderTarget(4, 4, options)), up = down.map(() => new THREE.WebGLRenderTarget(4, 4, options));
  const u = { uMap: { value: null }, uWith: { value: null }, uPixel: { value: new THREE.Vector2() }, uFirst: { value: 0 } };
  const shrink = passMaterial(u, /* glsl */`
    uniform sampler2D uMap; uniform vec2 uPixel; uniform float uFirst;
    vec3 at(vec2 o) { vec3 c = texture2D(uMap, vUv + o * uPixel).rgb; if (uFirst > 0.5) { c = min(c, vec3(24.0)); float l = max(c.r, max(c.g, c.b)); c *= l * l / (l * l + 0.55); } return c; }
    void main() { gl_FragColor = vec4(0.5 * at(vec2(0.0)) + 0.125 * (at(vec2(1, 1)) + at(vec2(-1, 1)) + at(vec2(1, -1)) + at(vec2(-1, -1))), 1.0); }`);
  const grow = passMaterial(u, /* glsl */`
    uniform sampler2D uMap, uWith; uniform vec2 uPixel;
    vec3 at(float x, float y) { return texture2D(uMap, vUv + vec2(x, y) * uPixel).rgb; }
    void main() {
      vec3 c = (at(2., 0.) + at(-2., 0.) + at(0., 2.) + at(0., -2.) + 2.0 * (at(1., 1.) + at(-1., 1.) + at(1., -1.) + at(-1., -1.))) / 12.0;
      gl_FragColor = vec4(texture2D(uWith, vUv).rgb + c * 0.85, 1.0);
    }`);
  const last = { uMap: { value: null }, uGlow: { value: null }, uAir: { value: null }, uTime: { value: 0 }, uSize: { value: new THREE.Vector2() }, uExposure: { value: 2.5 } };
  const grade = passMaterial(last, /* glsl */`
    uniform sampler2D uMap, uGlow, uAir; uniform float uTime, uExposure; uniform vec2 uSize;
    void main() {
      vec3 c = texture2D(uMap, vUv).rgb + texture2D(uGlow, vUv).rgb * 0.075 + texture2D(uAir, vUv).rgb;
      vec2 p = (vUv - 0.5) * vec2(uSize.x / uSize.y, 1.0);
      c *= uExposure * (1.0 - 0.42 * smoothstep(0.25, 1.15, length(p)));
      // A film curve, on each colour, so strong orange stays orange and the darks keep their weight.
      c = clamp((c * (2.51 * c + 0.03)) / (c * (2.43 * c + 0.59) + 0.14), 0.0, 1.0);
      float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
      c = mix(c, c * vec3(0.93, 1.01, 1.06), (1.0 - l) * 0.5);
      c = mix(c * 12.92, 1.055 * pow(max(c, 0.0), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
      float grain = fract(52.9829189 * fract(dot(gl_FragCoord.xy + 5.588 * mod(floor(uTime * 24.0), 64.0), vec2(0.06711056, 0.00583715)))) - 0.5;
      gl_FragColor = vec4(c + grain * mix(0.022, 0.010, l), 1.0);
    }`);
  return {
    target: scene,
    samples(n) { if (scene.samples !== n) { scene.samples = n; scene.dispose(); } },
    size(w, h) {
      scene.setSize(w, h); last.uSize.value.set(w, h);
      for (let i = 0; i < STEPS; i++) { const k = 2 << i; for (const t of [down[i], up[i]]) t.setSize(Math.max(2, Math.round(w / k)), Math.max(2, Math.round(h / k))); }
    },
    draw(t, air) {
      let from = scene;
      down.forEach((to, i) => { u.uMap.value = from.texture; u.uPixel.value.set(1 / from.width, 1 / from.height); u.uFirst.value = i ? 0 : 1; pass(renderer, shrink, to); from = to; });
      for (let i = STEPS - 2; i >= 0; i--) { u.uMap.value = from.texture; u.uWith.value = down[i].texture; u.uPixel.value.set(1 / from.width, 1 / from.height); pass(renderer, grow, up[i]); from = up[i]; }
      last.uMap.value = scene.texture; last.uGlow.value = from.texture; last.uTime.value = t; last.uAir.value = air;
      pass(renderer, grade, null);
    },
  };
}
