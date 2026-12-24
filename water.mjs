// The sea as it is seen. The big shape is the height function of the physics and nothing else. On top of it, as shading:
// a tile of small wind waves, and a map of the foam that remembers where crests broke and where the boat went.
import * as THREE from 'three';
import { SEA_GLSL, WAVE_COUNT, WIND } from './waves.mjs';
import { BOXES, ROCKS } from './world.mjs';
import { LAMPS, LIGHT_GLSL, RAFT, RAFTS, light } from './light.mjs';
import { pass, passMaterial } from './noise.mjs';
import { TAU, mulberry32 } from './num.mjs';

export const CELL = 0.5, FINE = 60;
const f = (v) => v.toFixed(6);

// Half-metre squares out to 60 m, wider ones out to 330 m, but never too wide for the big swell, then on to the haze.
const WIDE = 3.4, SWELL = 330, wide = (x) => (x < FINE ? CELL : Math.min(CELL + 0.09 * (x - FINE), WIDE) + 0.10 * Math.max(0, x - SWELL));
function seaGrid() {
  const line = [];
  for (let x = 0; x < 1100; x += wide(x)) line.push(x);
  const axis = [...line.slice(1).reverse().map((x) => -x), ...line], n = axis.length;
  const pos = new Float32Array(n * n * 3), index = new Uint32Array((n - 1) * (n - 1) * 6);
  for (let j = 0, p = 0; j < n; j++) for (let i = 0; i < n; i++) { pos[p++] = axis[i]; pos[p++] = 0; pos[p++] = axis[j]; }
  for (let j = 0, p = 0; j < n - 1; j++) {
    for (let i = 0; i < n - 1; i++) {
      const a = j * n + i;
      index.set([a, a + n, a + 1, a + 1, a + n, a + n + 1], p); p += 6;
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setIndex(new THREE.BufferAttribute(index, 1));
  return g;
}

// Everything about the sea at a place, now or some seconds ago.
export const SEA_MORE_GLSL = SEA_GLSL + /* glsl */`
const vec2 BLOW = vec2(${f(Math.sin(WIND))}, ${f(Math.cos(WIND))}), ACROSS = vec2(${f(Math.cos(WIND))}, ${f(-Math.sin(WIND))});
// sway: how far the passing wave has carried the water there sideways. Foam and ripples ride on it.
struct Sea { float h, rise, open; vec2 slope, sway; };
Sea seaFull(vec2 q, float minLength, float ago) {
  Sea s = Sea(0.0, 0.0, 1.0, vec2(0.0), vec2(0.0));
  for (int i = 0; i < ${WAVE_COUNT}; i++) {
    vec4 m = uWave[i];
    float keep = minLength <= 0.0 ? 1.0 : ramp(minLength, 2.0 * minLength, ${f(TAU)} / m.z);
    float w = sqrt(9.81 * m.z), p = m.z * dot(uDir[i], q) + m.w + w * ago, c = cos(p), n = sin(p);
    float down = keep * m.x * (n + 4.0 * m.y * n * c);
    s.h += keep * m.x * (c + m.y * (2.0 * c * c - 1.0));
    s.slope -= down * m.z * uDir[i];
    s.rise += down * w;
    s.sway -= keep * m.x * n * uDir[i];
  }
  s.open = shelter(q + uOrigin);
  s.h *= s.open; s.rise *= s.open; s.slope *= s.open; s.sway *= s.open;
  return s;
}
`;

// The small waves: a tile of real ones, each running at its own speed.
const TILE = 24, SMALL = 44;
function createRipples(renderer) {
  const rnd = mulberry32(4242), waves = [];
  for (let i = 0; i < SMALL; i++) {
    const length = 4.4 * Math.pow(0.32 / 4.4, i / (SMALL - 1)), spread = 0.5 + 0.7 * i / SMALL;
    const a = WIND + spread * (rnd() + rnd() + rnd() - 1.5) * 1.5;
    const x = Math.round(TILE / length * Math.sin(a)), y = Math.round(TILE / length * Math.cos(a)), k = TAU * Math.hypot(x, y) / TILE;
    waves.push({ x, y, k, w: Math.sqrt(9.81 * k), phase: rnd() * TAU, steep: 0.047 * (0.7 + 0.6 * rnd()) });
  }
  const target = new THREE.WebGLRenderTarget(512, 512, {
    type: THREE.HalfFloatType, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, depthBuffer: false,
    generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, anisotropy: 8,
  });
  const uniforms = { uSmall: { value: waves.map((m) => new THREE.Vector4(m.x, m.y, m.steep, 0)) } };
  const material = passMaterial(uniforms, /* glsl */`
    uniform vec4 uSmall[${SMALL}];
    void main() {
      vec2 g = vec2(0.0); float h = 0.0;
      for (int i = 0; i < ${SMALL}; i++) {
        vec4 m = uSmall[i];
        float p = ${f(TAU)} * dot(m.xy, vUv) + m.w, c = cos(p), s = sin(p), n = inversesqrt(dot(m.xy, m.xy));
        g -= m.xy * n * m.z * s * (1.0 + 1.1 * c);
        h += m.z * n * (c + 0.27 * (2.0 * c * c - 1.0));
      }
      gl_FragColor = vec4(g, dot(g, g), h * ${f(TILE / TAU)});
    }`);
  return {
    texture: target.texture,
    draw(t) {
      waves.forEach((m, i) => { const p = m.phase - m.w * t; uniforms.uSmall.value[i].w = p - TAU * Math.floor(p / TAU); });
      pass(renderer, material, target);
    },
  };
}

const STONE_GLSL = /* glsl */`
float boxGap(vec2 p, vec2 c, vec2 h) { vec2 d = abs(p - c) - h; return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0); }
float stoneGap(vec2 p) {
  float d = 1e3;
  ${BOXES.map((o) => `d = min(d, boxGap(p, vec2(${f(o.x)}, ${f(o.z)}), vec2(${f(o.hx)}, ${f(o.hz)})));`).join('\n  ')}
  ${ROCKS.map((o) => `d = min(d, distance(p, vec2(${f(o.x)}, ${f(o.z)})) - ${f(o.r)});`).join('\n  ')}
  return d;
}`;

// The foam map. r white water, g the lace it leaves behind, b air under the surface, a stirred by the boat.
// It lies still on the water, not on the world: a texel is a piece of water that sways with the waves and drifts with the
// wind, so nothing is ever smeared by moving it. Two sizes: fine round the boat, coarse out to the haze.
const NEAR = { size: 144, n: 1024 }, FAR = { size: 1024, n: 512 }, DRIFT = 0.7;
function createFoam(renderer, sea, froth) {
  const target = (n) => new THREE.WebGLRenderTarget(n, n, {
    type: THREE.HalfFloatType, depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, anisotropy: 4,
  });
  const maps = [FAR, NEAR].map((m) => ({ ...m, now: target(m.n), last: target(m.n), at: new THREE.Vector2(), lastAt: new THREE.Vector2(), empty: true }));
  const uniforms = {
    uWave: sea.uWave, uDir: sea.uDir, uOrigin: sea.uOrigin, uTime: light.uTime, uDrift: sea.uDrift, uFroth: { value: froth }, uNoise: light.uNoise,
    uLast: { value: null }, uAt: { value: null }, uLastAt: { value: null }, uSize: { value: 0 }, uEmpty: { value: 1 }, uDt: { value: 0 },
    uCoarse: { value: null }, uCoarseAt: { value: maps[0].at }, uUseCoarse: { value: 0 },
    uBoat: { value: new THREE.Vector4() }, uChurn: { value: new THREE.Vector4() },
  };
  const material = passMaterial(uniforms, SEA_MORE_GLSL + STONE_GLSL + /* glsl */`
    uniform sampler2D uLast, uCoarse, uFroth, uNoise;
    uniform vec2 uAt, uLastAt, uCoarseAt, uDrift;
    uniform float uSize, uEmpty, uDt, uUseCoarse, uTime;
    uniform vec4 uBoat, uChurn;
    float bell(float x) { return exp(-x * x); }
    void main() {
      vec2 X = uAt + (vUv - 0.5) * uSize, x0 = X + uDrift, q = x0 - uOrigin;
      Sea s = seaFull(q, 0.0, 0.0);
      vec2 at = x0 + s.sway;
      vec4 t = texture2D(uFroth, X / 11.0), t2 = texture2D(uFroth, X / 3.1);

      vec2 was = (X - uLastAt) / uSize + 0.5;
      vec4 m;
      if (uEmpty > 0.5 || any(greaterThan(abs(was - 0.5), vec2(0.5)))) {
        // New on the map: look back at what the sea did here.
        m = vec4(0.0);
        for (int i = 1; i <= 9; i++) {
          float ago = float(i) * 0.8, b = breaking(seaFull(q, 0.0, ago).h);
          m = max(m, b * vec4(exp(-ago / 1.5), 0.85 * exp(-ago / 9.0), 0.8 * exp(-ago / 4.0), 0.0));
        }
        if (uUseCoarse > 0.5) m = max(m, texture2D(uCoarse, (X - uCoarseAt) / ${f(FAR.size)} + 0.5));
      } else {
        m = texture2D(uLast, was) * exp(-uDt / vec4(1.5, 9.0, 4.0, 13.0));
      }

      // The crest breaks where the physics says it does, and spills down its front in tongues.
      float spill = breaking(seaFull(q - BLOW * (0.6 + 3.4 * t.b), 0.0, 0.0).h);
      float white = max(breaking(s.h), spill * (0.55 + 0.6 * t2.r));
      // Smaller crests turn over here and there without weight.
      float patchy = ramp(0.52, 0.68, texture2D(uNoise, X / 70.0 + BLOW * uTime * 0.012).a);
      float small = ramp(0.45, 1.35, s.h) * patchy * ramp(0.35, 0.8, t.r) * ramp(-0.6, 0.6, s.rise + 0.5);
      m.r = max(m.r, max(white, 0.75 * small));
      m.g = max(m.g, max(0.9 * white, 0.5 * small));
      m.b = max(m.b, white);

      // Stone: the sea tears itself white on it.
      float gap = stoneGap(at);
      if (gap < 7.0) {
        float surge = ramp(0.1, 1.3, s.h + 0.3 * s.rise), wide = 0.7 + 4.2 * surge * (0.5 + 0.8 * t.b);
        float hit = (1.0 - ramp(0.25 * wide, wide, gap)) * (0.25 + 0.9 * surge) * ramp(0.2, 0.8, s.open);
        m.r = max(m.r, hit); m.g = max(m.g, hit); m.b = max(m.b, 0.9 * hit);
        m.g = max(m.g, 0.5 * (1.0 - ramp(0.1, 0.9, gap)));
      }

      // The boat: churned water astern, the bow wave falling outwards along both sides.
      vec2 d = at - uBoat.xy; float aft = -dot(d, uBoat.zw), side = abs(dot(d, vec2(-uBoat.w, uBoat.z)));
      if (abs(aft) < 14.0 && side < 9.0) {
        float back = aft + 3.6, arm = 1.15 + 0.33 * max(back, 0.0);
        float stern = bell(side / 0.95) * bell((aft - 5.0) / 1.1) * uChurn.y;
        float bow = bell((side - arm) / (0.30 + 0.05 * max(back, 0.0))) * ramp(-0.9, 0.5, back) * (1.0 - ramp(1.5, 8.5, back)) * uChurn.x;
        float wash = bell((side - 1.75) / 0.42) * (1.0 - ramp(4.2, 5.4, abs(aft))) * uChurn.z;
        // Water that comes in over the deck is white.
        float deck = (1.0 - ramp(1.35, 1.7, side)) * (1.0 - ramp(4.1, 4.7, abs(aft))) * uChurn.w;
        float all = max(stern, 0.85 * deck) * (0.55 + 0.75 * t2.r), thrown = max(bow, wash) * (0.25 + 1.0 * t.b * (0.5 + t2.r));
        // The bow wave sweeps over everything inside the V. It is white where it rolls and leaves little behind.
        m.r = max(m.r, max(all, thrown)); m.g = max(m.g, max(0.85 * all, 0.58 * thrown));
        m.b = max(m.b, max(stern, 0.7 * bow)); m.a = max(m.a, bell(side / 1.5) * bell((aft - 4.0) / 2.0) * uChurn.y);
      }
      gl_FragColor = clamp(m, 0.0, 1.0);
    }`);
  return {
    maps,
    clear() { maps.forEach((m) => { m.empty = true; }); },
    // centre: where the fine map is wanted, in the world. boat: x, z, and the way it points.
    draw(centre, dt, boat, churn) {
      uniforms.uDt.value = dt; uniforms.uBoat.value.copy(boat); uniforms.uChurn.value.copy(churn);
      for (const m of maps) {
        const cell = m.size / m.n;
        [m.now, m.last] = [m.last, m.now]; m.lastAt.copy(m.at);
        m.at.set(Math.round((centre.x - sea.uDrift.value.x) / cell) * cell, Math.round((centre.y - sea.uDrift.value.y) / cell) * cell);
        uniforms.uLast.value = m.last.texture; uniforms.uAt.value = m.at; uniforms.uLastAt.value = m.lastAt;
        uniforms.uSize.value = m.size; uniforms.uEmpty.value = m.empty ? 1 : 0; uniforms.uUseCoarse.value = m === maps[1] ? 1 : 0;
        uniforms.uCoarse.value = m === maps[1] ? maps[0].now.texture : froth;
        pass(renderer, material, m.now);
        m.empty = false;
      }
      sea.uFar.value = maps[0].now.texture; sea.uNear.value = maps[1].now.texture;
    },
  };
}

export function createWater(renderer, froth) {
  const u = {
    ...light,
    uWave: { value: new Float32Array(WAVE_COUNT * 4) }, uDir: { value: new Float32Array(WAVE_COUNT * 2) }, uOrigin: { value: new THREE.Vector2() },
    uDrift: { value: new THREE.Vector2() }, uFroth: { value: froth }, uRipple: { value: null },
    uNear: { value: null }, uFar: { value: null }, uNearAt: { value: null }, uFarAt: { value: null },
    uBoatInv: { value: new THREE.Matrix4() }, uWater: { value: 1 }, uFoam: { value: 1 }, uStone: { value: 1 },
  };
  const ripples = createRipples(renderer), foam = createFoam(renderer, u, froth);
  u.uRipple.value = ripples.texture; u.uFarAt.value = foam.maps[0].at; u.uNearAt.value = foam.maps[1].at;

  const material = new THREE.ShaderMaterial({
    uniforms: u,
    vertexShader: SEA_GLSL + /* glsl */`
      varying vec2 vQ; varying vec3 vWorld;
      void main() {
        vQ = position.xz;
        // Squares get wide far out, too wide for the short waves.
        float far = max(abs(vQ.x), abs(vQ.y));
        float cell = far < ${f(FINE)} ? 0.0 : min(${f(CELL)} + 0.09 * (far - ${f(FINE)}), ${f(WIDE)}) + 0.10 * max(0.0, far - ${f(SWELL)});
        float h = seaAt(vQ, cell * 3.2).y;
        vWorld = vec3(vQ.x + uOrigin.x, h, vQ.y + uOrigin.y);
        gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
      }`,
    fragmentShader: LIGHT_GLSL + SEA_MORE_GLSL + /* glsl */`
      uniform sampler2D uFroth, uRipple, uNear, uFar;
      uniform vec2 uDrift, uNearAt, uFarAt;
      uniform mat4 uBoatInv;
      uniform float uWater, uFoam, uStone;
      varying vec2 vQ; varying vec3 vWorld;

      // Does a ray from p meet a box? Used for what the water mirrors: hull, house, walls.
      float meets(vec3 p, vec3 d, vec3 c, vec3 h) {
        vec3 k = 1.0 / d, a = (c - h - p) * k, b = (c + h - p) * k, lo = min(a, b), hi = max(a, b);
        float near = max(max(lo.x, lo.y), lo.z), far = min(min(hi.x, hi.y), hi.z);
        return far > max(near, 0.0) ? 1.0 : 0.0;
      }
      // Does the light of a lamp reach p over the crests in between?
      float freeWay(vec3 p, vec3 lamp) {
        float free = 1.0;
        for (int i = 1; i <= 6; i++) {
          vec3 at = mix(p, lamp, float(i) / 7.0);
          free = min(free, ramp(-0.40, -0.02, at.y - seaAt(at.xz - uOrigin, 0.0).y));
        }
        return free;
      }
      vec2 rings(vec2 p) {
        vec2 g = vec2(0.0);
        for (int i = 0; i < 2; i++) {
          vec2 cell = floor(p), f = fract(p) - 0.5; float n = float(i) * 17.0;
          float seed = fract(sin(dot(cell + n, vec2(12.9898, 78.233))) * 43758.5453), beat = uTime * 1.7 + seed * 9.0;
          float turn = floor(beat), age = fract(beat);
          vec2 off = 0.44 * (fract(sin(vec2(dot(cell + turn, vec2(127.1, 311.7)), dot(cell - turn, vec2(269.5, 183.3)))) * 43758.5453) - 0.5);
          vec2 d = f - off; float r = length(d), ring = (r - age * 0.30) * 38.0;
          g += d / max(r, 0.01) * sin(ring) * exp(-ring * ring * 0.10) * (1.0 - age);
          p = p * 1.43 + 5.7;
        }
        return g;
      }

      void main() {
        vec3 toEye = cameraPosition - vWorld; float dist = length(toEye); vec3 V = toEye / dist;
        Sea s = seaFull(vQ, dist * 0.02, 0.0);
        vec2 X = vWorld.xz - s.sway - uDrift;

        // Small waves at two scales. What is too small to be seen from here becomes roughness.
        float gust = 0.55 + 0.95 * texture2D(uNoise, vWorld.xz / 170.0 - BLOW * uTime * 0.03).r;
        float strong = gust * mix(0.45, 1.0, s.open) * (0.88 + 0.16 * s.h);
        const mat2 TURN = mat2(0.82, 0.572, -0.572, 0.82);
        vec4 r1 = texture2D(uRipple, X / ${f(TILE)}), r2 = texture2D(uRipple, TURN * X / 5.3 + BLOW * uTime * 0.05);
        float a1 = 1.15 * strong, a2 = 0.95 * strong;
        vec2 g = s.slope + a1 * r1.xy + a2 * (r2.xy * TURN);
        float rough = 0.0010 + a1 * a1 * max(r1.z - dot(r1.xy, r1.xy), 0.0) + a2 * a2 * max(r2.z - dot(r2.xy, r2.xy), 0.0) + 0.012 * ramp(60.0, 400.0, dist);
        if (dist < 26.0 && uWeather > 0.5) g += 0.16 * rings(X * 2.6) * (1.0 - dist / 26.0);

        if (uBeam > 0.0 && dot(beamAt(vWorld), vec3(1.0)) > 0.02) beamFree = freeWay(vWorld, uBeamAt);
        for (int i = 0; i < ${RAFTS}; i++) if (uLamp[${RAFT} + i].r > 0.01 && distance(vWorld, uLampAt[${RAFT} + i]) < 90.0) raftFree[i] = freeWay(vWorld, uLampAt[${RAFT} + i]);

        // Foam.
        vec2 nu = (X - uNearAt) / ${f(NEAR.size)} + 0.5, fu = (X - uFarAt) / ${f(FAR.size)} + 0.5;
        float inside = 1.0 - ramp(0.44, 0.495, max(abs(nu.x - 0.5), abs(nu.y - 0.5)));
        vec4 m = mix(texture2D(uFar, fu), texture2D(uNear, nu), inside);
        vec4 t1 = texture2D(uFroth, X / 6.7), t2 = texture2D(uFroth, TURN * X / 1.9), t3 = texture2D(uFroth, X / 0.71);
        vec2 along = vec2(dot(X, ACROSS), dot(X, BLOW));
        float st1 = texture2D(uFroth, along / vec2(3.1, 62.0)).g, st2 = texture2D(uFroth, along / vec2(1.2, 21.0) + 0.37).g;
        float blur = ramp(30.0, 170.0, dist);
        float c1 = m.r * 1.22, p1 = 0.42 * t1.r + 0.31 * t2.r + 0.27 * t3.r;
        float dense = mix(smoothstep(1.0 - c1, 1.20 - c1, p1), m.r * m.r, blur);
        float c2 = m.g * 0.50, p2 = 0.46 * t1.g + 0.34 * t2.g + 0.20 * t3.g;
        float lace = mix(smoothstep(0.90 - c2, 1.04 - c2, p2), 0.40 * c2, blur) * (0.40 + 0.5 * m.g);
        // Long streaks, blown down the backs.
        float c3 = (0.22 + 0.34 * m.g) * gust * mix(0.25, 1.0, s.open), st3 = texture2D(uFroth, along / vec2(0.62, 10.0) + 0.71).g, p3 = 0.46 * st1 + 0.29 * st2 + 0.25 * mix(st3, 0.5, blur);
        float streak = mix(smoothstep(1.0 - c3, 1.30 - c3, p3), 0.30 * c3, blur) * (0.24 + 0.36 * m.g);
        // From close by they are rows of bubbles, not paint.
        streak *= mix(ramp(0.25, 0.85, 0.55 * t3.r + 0.45 * t2.r) * 1.25, 1.0, ramp(10.0, 42.0, dist));
        // A thin film of bubbles lies between the lumps.
        float film = clamp((0.34 * m.r + 0.10 * m.g) * (0.35 + 0.9 * t1.b), 0.0, 0.45);
        float cover = (1.0 - (1.0 - dense) * (1.0 - lace) * (1.0 - streak) * (1.0 - film)) * uFoam;
        float air = m.b * uFoam;

        vec3 N = normalize(vec3(-g.x, 1.0, -g.y));
        float NoV = dot(N, V);
        if (NoV < 0.04) { N = normalize(N + (0.04 - NoV) * V); NoV = 0.04; }
        float sig = sqrt(rough), away = pow(1.0 - NoV, 5.0 * exp(-2.69 * sig)) / (1.0 + 22.7 * pow(sig, 1.5)), F = 0.02 + 0.98 * away;

        // What it mirrors. A ray that leaves too low runs into the next wave and brings back dark water.
        vec3 R = reflect(-V, N);
        float open = ramp(-0.10, 0.24, R.y + 0.045 * s.h);
        vec3 up = normalize(vec3(R.x, abs(R.y) + 0.35 * sig, R.z));
        vec3 mirror = mix(0.30 * haze(R), skyMap(up, clamp(log2(1.0 + 150.0 * sig), 0.0, 5.0)), open);
        vec3 bp = (uBoatInv * vec4(vWorld, 1.0)).xyz;
        float nearHull = length(max(abs(bp.xz) - vec2(1.4, 4.2), 0.0));
        if (nearHull < 12.0) {
          vec3 bd = mat3(uBoatInv) * up;
          float hull = meets(bp, bd, vec3(0.0, 0.0, 0.0), vec3(1.55, 0.75, 4.4)), house = meets(bp, bd, vec3(0.0, 1.2, 0.7), vec3(1.05, 0.8, 1.5));
          mirror = mix(mirror, vec3(0.30, 0.060, 0.018) * (skyLight(vec3(up.x, 0.2, up.z)) * 1.2 + 0.02), 0.72 * max(hull, house));
        }
        if (uStone > 0.5) {
          float wall = 0.0;
          ${BOXES.map((o) => `wall = max(wall, meets(vWorld, up, vec3(${f(o.x)}, 0.0, ${f(o.z)}), vec3(${f(o.hx)}, ${f(o.top + 0.6)}, ${f(o.hz)})));`).join('\n          ')}
          mirror = mix(mirror, 0.16 * skyLight(vec3(up.x, 0.0, up.z)), 0.75 * wall);
        }

        // What comes up from inside: almost nothing, green where a crest is thin and the light is behind it.
        vec3 lit = skyLight(vec3(0.0, 1.0, 0.0));
        float deep = mix(0.40, 1.0, ramp(-1.9, 0.9, s.h));  // down in a trough there is less sky
        mirror *= deep;
        vec3 body = vec3(0.020, 0.046, 0.051) * lit * (0.7 + 0.16 * s.h);
        // The slopes that look at the break take its light, the others lose it.
        float form = dot(normalize(vec3(-s.slope.x, 1.0, -s.slope.y)), normalize(vec3(BREAK.x, 0.25, BREAK.y)));
        body += COLD * uSky * 0.030 * s.open * ramp(0.16, 0.60, form);
        float thin = ramp(0.1, 2.1, s.h + 0.5 * r1.w), against = pow(max(dot(-flat2(V), BREAK), 0.0), 2.5);
        float face = clamp(dot(-g, flat2(V)) * 1.6 + 0.25, 0.0, 1.0);
        body += vec3(0.012, 0.026, 0.0255) * uSky * thin * face * (0.05 + against);
        body = mix(body, vec3(0.12, 0.165, 0.17) * diffuseAt(vWorld, N), 0.65 * air);
        body += vec3(0.022, 0.050, 0.046) * beamAt(vWorld) * (0.4 + max(dot(N, normalize(uBeamAt - vWorld)), 0.0) * 2.0);
        vec3 water = mix(body, mirror, F);

        // Lamps and searchlight glitter on it.
        float wide = 2.0 * (rough + 0.004);
        for (int i = 0; i <= ${LAMPS}; i++) {
          vec3 L = (i < ${LAMPS} ? uLampAt[min(i, ${LAMPS - 1})] : uBeamAt) - vWorld; float r2 = dot(L, L);
          vec3 I = i < ${LAMPS} ? uLamp[min(i, ${LAMPS - 1})] * lampFree(min(i, ${LAMPS - 1})) / (1.0 + r2) : beamAt(vWorld);
          L *= inversesqrt(r2);
          vec3 H = normalize(L + V); float nh = max(dot(N, H), 0.01), nh2 = nh * nh;
          float D = exp(-(1.0 - nh2) / (nh2 * wide)) / (3.1416 * wide * nh2 * nh2), Fh = 0.02 + 0.98 * pow(1.0 - max(dot(H, V), 0.0), 5.0);
          water += I * min(D * Fh / (4.0 * max(NoV, 0.12)), 8.0) * step(0.0, dot(N, L));
        }
        // The hull shades the water it lies in.
        water *= 1.0 - 0.55 * exp(-nearHull * 1.3);

        // Foam is a rough white thing with some thickness.
        float bump = (texture2D(uFroth, X / 6.7 + BREAK * 0.02).r - t1.r) * 0.9 + (texture2D(uFroth, TURN * X / 1.9 + TURN * BREAK * 0.05).r - t2.r) * 0.6;
        vec3 Nf = normalize(vec3(-g.x * 0.8, 1.0, -g.y * 0.8) + vec3(-BREAK.x, 0.0, -BREAK.y) * bump * 1.5 * (1.0 - blur));
        vec3 froth = diffuseAt(vWorld, Nf) * (0.35 + 0.65 * deep) * mix(vec3(0.50, 0.60, 0.62), vec3(0.93, 0.95, 0.94), dense * (0.6 + 0.4 * t3.r)) * mix(1.0, 0.50 + 0.38 * t1.b + 0.36 * t2.r + 0.20 * t3.r, dense * (1.0 - 0.7 * blur)) * (1.0 - 0.35 * exp(-nearHull * 2.0));

        vec3 behind = haze(-V), col = mix(uWater > 0.5 ? water : 0.12 * behind, froth, cover);
        // Spume lies in the troughs. It parts each crest from the wave behind it, which is what shows how big they are.
        float lies = uFoam * uWater * s.open * ramp(16.0, 60.0, dist) * (1.0 - ramp(-1.9, 1.3, s.h)) * (0.30 + 0.9 * texture2D(uNoise, vWorld.xz / 85.0 - BLOW * uTime * 0.09).a);
        col = mix(col, behind * 1.25 + vec3(0.010, 0.013, 0.015), 0.62 * lies);
        gl_FragColor = vec4(mix(col, behind, thick(dist)), 1.0);
      }`,
  });
  const mesh = new THREE.Mesh(seaGrid(), material);
  mesh.frustumCulled = false; mesh.renderOrder = 2;
  return { mesh, uniforms: u, ripples, foam, DRIFT };
}
