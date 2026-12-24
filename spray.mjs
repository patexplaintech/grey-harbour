// Everything that flies: spume torn off breaking crests, seas bursting on stone, spray from the bow, rain.
// Crests and stone need no memory: each drop works out from the clock when and where it was born, asks the sea what it was
// doing there and then, and flies from that. Only the boat's spray is thrown by the page, at the steps of the physics.
import * as THREE from 'three';
import { LIGHT_GLSL } from './light.mjs';
import { SEA_MORE_GLSL } from './water.mjs';
import { BOXES, ROCKS, WALL } from './world.mjs';
import { mulberry32, smooth } from './num.mjs';

const HEAD = LIGHT_GLSL + SEA_MORE_GLSL + /* glsl */`
  uniform vec3 uRight, uUp;
  uniform float uFoam;
  varying vec2 vAt; varying vec4 vLight; varying vec4 vKind;  // where on the puff; light and cover; two seeds, drops or mist, fog
  float rand(float n) { return fract(sin(n * 12.9898 + 4.1414) * 43758.5453); }
  vec3 fly(vec3 p, vec3 v, vec3 wind, float drag, float age) {
    vec3 end = wind - vec3(0.0, 9.81 / drag, 0.0);
    return p + end * age + (v - end) * (1.0 - exp(-drag * age)) / drag;
  }
  // A puff at c that faces the eye, drawn out along its way by how fast it goes.
  void puff(vec3 c, vec3 v, float size, float cover, vec2 seed, float drops) {
    vec3 toEye = cameraPosition - c; float dist = length(toEye);
    vec2 way = vec2(dot(v, uRight), dot(v, uUp)); float fast = length(way);
    way = fast > 0.01 ? way / fast : vec2(0.0, 1.0);
    vec2 q = position.xy; vAt = q;
    q = way * q.y * (1.0 + 0.05 * fast * (0.4 + drops)) + vec2(way.y, -way.x) * q.x;
    vec3 p = c + (uRight * q.x + uUp * q.y) * size;
    // It fades where it dips into the water and right in front of the eye.
    float over = c.y - seaAt(c.xz - uOrigin, 0.0).y;
    cover *= ramp(-0.35, 0.45, over + 0.2 * size) * ramp(1.2, 5.0, dist) * uFoam;
    vLight = vec4(mistAt(c, toEye / dist), cover); vKind = vec4(seed, drops, thick(dist));
    gl_Position = cover < 0.004 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * viewMatrix * vec4(p, 1.0);
  }
`;
const PUFF_FRAGMENT = LIGHT_GLSL + /* glsl */`
  uniform sampler2D uFroth;
  varying vec2 vAt; varying vec4 vLight; varying vec4 vKind;
  void main() {
    vec4 t = texture2D(uFroth, vAt * 0.19 + vKind.xy), t2 = texture2D(uFroth, vAt * mix(vec2(0.85), vec2(1.25, 0.34), vKind.z) + vKind.yx);
    float r = dot(vAt, vAt); if (r > 1.0) discard;
    // Torn at the rim, never a round ball.
    float fall = max(1.0 - r - 1.5 * r * (1.0 - t.b) , 0.0);
    float mist = fall * fall * (0.30 + 1.0 * t.b * t2.r), drops = fall * (1.15 * smoothstep(0.60, 1.05, 0.62 * t2.r + 0.20 * t.b + 0.26 * fall) + 0.20 * t.b);
    float a = clamp(vLight.a * mix(mist, drops, vKind.z), 0.0, 1.0);
    vec3 far = mix(vLight.rgb, vec3(0.06, 0.075, 0.085), vKind.w * 0.6);
    gl_FragColor = vec4(far * a, a);
  }`;

function puffs(count, uniforms, vertex, attributes = {}) {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
  g.setIndex([0, 1, 2, 0, 2, 3]); g.instanceCount = count;
  for (const [k, a] of Object.entries(attributes)) g.setAttribute(k, a);
  const m = new THREE.Mesh(g, new THREE.ShaderMaterial({
    uniforms, vertexShader: HEAD + vertex, fragmentShader: PUFF_FRAGMENT, transparent: true, depthWrite: false,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
  }));
  m.frustumCulled = false; m.renderOrder = 10;
  return m;
}

// Spume: born on the crest of the leading swell, wherever that crest is breaking, and blown ahead of it.
const SPUME = 15000, spume = /* glsl */`
  void main() {
    float id = float(gl_InstanceID), life = 0.9 + 1.0 * rand(id), beat = uTime / life + rand(id + 0.5), turn = floor(beat), age = fract(beat) * life;
    vec2 seed = vec2(rand(id * 1.7 + turn * 3.1), rand(id * 2.3 + turn * 1.9));
    float wide = rand(id + 7.0) < 0.55 ? 110.0 : 300.0;
    vec2 q = (fract(seed - uCentre / wide) - 0.5) * wide + uCentre - uOrigin;
    // Go along the wind to the nearest crest.
    float w = sqrt(9.81 * uWave[0].z), p = uWave[0].z * dot(uDir[0], q) + uWave[0].w + w * age;
    p = mod(p + 3.14159, 6.28318) - 3.14159;
    q -= uDir[0] * (p / uWave[0].z - 0.9 * rand(id + 3.0));
    Sea s = seaFull(q, 0.0, age);
    float much = ramp(1.15, 2.25, s.h);
    float r1 = rand(id * 3.3 + turn), r2 = rand(id * 5.7 + turn * 1.3), drops = step(0.62, rand(id + 11.0));
    vec3 v = vec3(BLOW.x, 0.0, BLOW.y) * (5.0 + 5.0 * r1) + vec3(ACROSS.x, 0.0, ACROSS.y) * 2.5 * (r2 - 0.5) + vec3(0.0, (0.6 + 3.2 * r2 * r2) * much, 0.0);
    float drag = mix(1.9, 0.9, drops);
    vec3 from = vec3(q.x + uOrigin.x, s.h + 0.02, q.y + uOrigin.y), wind = vec3(BLOW.x * 15.0, 9.81 / drag * 0.72 * (1.0 - drops), BLOW.y * 15.0);
    vec3 c = fly(from, v, wind, drag, age); float t = age / life;
    float grow = mix(0.32 + 0.35 * r1 + 1.5 * t, 0.30 + 0.5 * r1 + 0.7 * t, drops);
    puff(c, v + wind * t, grow, much * ramp(0.0, 0.10, t) * (1.0 - t) * mix(0.30, 0.65, drops) * (1.0 - 0.6 * ramp(60.0, 220.0, distance(c, cameraPosition))), seed, drops);
  }`;

// Seas on stone: where the water in front of a wall or a rock comes up fast, it goes on upwards.
const burst = /* glsl */`
  attribute vec4 aSpot; attribute vec2 aSeed;
  void main() {
    float id = float(gl_InstanceID), life = 1.5 + 1.3 * aSeed.y, beat = uTime / life + aSeed.x, turn = floor(beat), age = fract(beat) * life;
    float r1 = rand(id * 0.37 + turn), r2 = rand(id * 0.73 + turn * 1.7), r3 = rand(id * 1.31 + turn * 2.3), drops = step(0.52, rand(id + 5.0));
    Sea s = seaFull(aSpot.xy - uOrigin, 0.0, age);
    float hit = ramp(0.1, 1.7, s.h + 0.30 * s.rise) * ramp(-0.9, 0.7, s.rise);
    float high = hit * (3.0 + 17.0 * pow(r1, 1.8));
    vec3 v = vec3(aSpot.z * (0.4 + 2.6 * r2) * hit, high, aSpot.w * (0.4 + 2.6 * r2) * hit) + vec3(-aSpot.w, 0.0, aSpot.z) * (r3 - 0.5) * 5.0 * hit;
    float drag = mix(1.25, 0.55, drops);
    vec3 wind = vec3(BLOW.x, 0.0, BLOW.y) * 11.0 * ramp(0.0, 0.9, age) + vec3(0.0, 9.81 / drag * 0.45 * (1.0 - drops), 0.0);
    vec3 c = fly(vec3(aSpot.x, s.h - 0.1, aSpot.y), v, wind, drag, age); float t = age / life;
    float size = mix(0.7 + 1.0 * r2 + 2.8 * t, 0.45 + 0.6 * r2 + 0.9 * t, drops);
    puff(c, v * (1.0 - t) - vec3(0.0, 9.0 * t, 0.0), size, hit * ramp(0.0, 0.06, t) * (1.0 - t) * mix(0.66, 0.90 * (1.0 - 0.6 * t), drops), vec2(r1, r2), drops);
  }`;
function spots() {
  const rnd = mulberry32(64), spot = [], seed = [];
  const add = (x, z, nx, nz) => { spot.push(x, z, nx, nz); seed.push(rnd(), rnd()); };
  for (const o of BOXES.slice(0, WALL.arms.length)) {
    for (let i = 0; i < 2 * o.hx * 34; i++) add(o.x + (2 * rnd() - 1) * o.hx, o.z - o.hz - 0.3 - 0.5 * rnd(), 0, -1);
    for (let i = 0; i < 90; i++) { const e = rnd() < 0.5 ? -1 : 1; add(o.x + e * (o.hx + 0.3), o.z - o.hz * rnd(), e, 0); }
  }
  for (const o of ROCKS) {
    for (let i = 0; i < o.r * 190; i++) {
      const a = -Math.PI / 2 + 0.2 + (rnd() + rnd() - 1) * 2.3;  // most of it on the side the sea comes from
      add(o.x + Math.cos(a) * (o.r + 0.3), o.z + Math.sin(a) * (o.r + 0.3), Math.cos(a), Math.sin(a));
    }
  }
  return { count: seed.length / 2, aSpot: new THREE.InstancedBufferAttribute(new Float32Array(spot), 4), aSeed: new THREE.InstancedBufferAttribute(new Float32Array(seed), 2) };
}

const THROWN = 4500, thrown = /* glsl */`
  attribute vec4 aFrom, aWay; attribute vec4 aSort;  // place and time; speed and size; seeds, drops, life
  uniform float uClock;
  void main() {
    float age = uClock - aFrom.w, t = age / aSort.w;
    if (t < 0.0 || t >= 1.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
    float drops = aSort.z, drag = mix(1.5, 0.65, drops);
    vec3 wind = vec3(BLOW.x, 0.0, BLOW.y) * 9.0 + vec3(0.0, 9.81 / drag * 0.5 * (1.0 - drops), 0.0);
    vec3 c = fly(aFrom.xyz, aWay.xyz, wind, drag, age);
    puff(c, aWay.xyz * (1.0 - t) - vec3(0.0, 7.0 * t, 0.0), aWay.w * (0.6 + mix(2.4, 1.3, drops) * t), ramp(0.0, 0.05, t) * (1.0 - t) * mix(0.36, 0.72, drops), aSort.xy, drops);
  }`;

// Rain. Drops near the eye, one by one, and further out curtains of it.
const RAIN = 9000, BOX = [40, 22, 40], FALL = [Math.sin(0.21) * 7.5, -11, Math.cos(0.21) * 7.5];
const rainVertex = LIGHT_GLSL + /* glsl */`
  uniform vec3 uFell; varying float vA; varying vec3 vL; varying vec2 vAt;
  float rand(float n) { return fract(sin(n * 12.9898 + 4.1414) * 43758.5453); }
  void main() {
    float id = float(gl_InstanceID); const vec3 box = vec3(${BOX.map((v) => v.toFixed(1)).join()}), way = vec3(${FALL.map((v) => v.toFixed(4)).join()});
    vec3 c = mod(vec3(rand(id), rand(id + 0.31), rand(id + 0.67)) * box + uFell - cameraPosition, box) - 0.5 * box + cameraPosition;
    vec3 toEye = cameraPosition - c; float dist = length(toEye), thin = 0.0026 + 0.0028 * rand(id + 0.9), wide = max(thin, dist * 0.00085);
    vec3 side = normalize(cross(way, toEye)); vAt = position.xy;
    vec3 p = c + way * 0.026 * position.y * (0.7 + 0.6 * rand(id + 0.2)) + side * wide * position.x;
    vA = 0.34 * thin / wide * smoothstep(1.5, 6.0, dist) * (1.0 - smoothstep(12.0, 19.0, dist)) * uWeather;
    vL = mistAt(c, toEye / dist) * 1.5 + beamAt(c) * 3.0;
    gl_Position = vA < 0.002 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * viewMatrix * vec4(p, 1.0);
  }`;
const rainFragment = 'varying float vA; varying vec3 vL; varying vec2 vAt; void main() { float a = vA * max(1.0 - vAt.x * vAt.x, 0.0) * max(1.0 - vAt.y * vAt.y, 0.0); gl_FragColor = vec4(vL * a, a * 0.5); }';

function curtains(uniforms) {
  const group = new THREE.Group();
  [[70, 36, 0.06]].forEach(([r, high, much], i) => {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, high * 2, 48, 1, true), new THREE.ShaderMaterial({
      uniforms: { ...uniforms, uHow: { value: new THREE.Vector4(r, high, much, i * 0.37) } }, side: THREE.BackSide, transparent: true, depthWrite: false,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      vertexShader: 'varying vec3 vP, vL; void main() { vL = position; vec4 p = modelMatrix * vec4(position, 1.0); vP = p.xyz; gl_Position = projectionMatrix * viewMatrix * p; }',
      fragmentShader: LIGHT_GLSL + /* glsl */`
        uniform sampler2D uFroth; uniform vec4 uHow; varying vec3 vP, vL;
        void main() {
          float a = atan(vL.x, -vL.z), round = floor(uHow.x * 6.2831853 / 2.2) / 6.2831853, lean = vL.y * 2.8 / uHow.x * sin(a - 1.6);
          float fast = 13.0 / 150.0 * uTime;
          vec2 s = vec2(a * round + lean, vL.y / 150.0 + fast + uHow.w);
          // The angle jumps behind the eye, so its change from pixel to pixel is worked out from the place.
          vec2 turn = vec2(-vL.z, vL.x) / dot(vL.xz, vL.xz) * round; vec2 gx = vec2(dot(turn, dFdx(vL.xz)), dFdx(vL.y) / 150.0), gy = vec2(dot(turn, dFdy(vL.xz)), dFdy(vL.y) / 150.0);
          float line = textureGrad(uFroth, s, gx, gy).r * textureGrad(uFroth, s * vec2(2.0, 1.3) + 0.4, gx * 2.0, gy * 1.3).r;
          float gust = texture2D(uNoise, vec2(a * 0.31831 * 2.0 + uTime * 0.02 + uHow.w, vL.y * 0.004 + uTime * 0.05)).r;
          float edge = 1.0 - smoothstep(0.55, 1.0, abs(vL.y) / uHow.y);
          float cover = uHow.z * uWeather * edge * smoothstep(0.12, 1.0, line) * smoothstep(0.30, 0.65, gust);
          vec3 c = mistAt(vP, normalize(cameraPosition - vP)) * 0.95;
          gl_FragColor = vec4(c * cover, cover * 0.75);
        }`,
    }));
    m.frustumCulled = false; m.renderOrder = 9 - i; group.add(m);
  });
  return group;
}

// Height of the after deck. Where the boat meets the water, to throw spray from: place, and the way out.
const DECK = 0.5, EDGE = [[0, 0.1, -4.5, 0], ...[[-4.1, 1.0], [-3.4, 1.15], [-2.6, 1.35], [-1.7, 1.55], [-0.4, 1.6], [1.5, 1.62], [3.6, 1.62]].flatMap(([z, x]) => [[x, 0, z, 1], [-x, 0, z, -1]])];

export function createSpray(water, froth) {
  const uniforms = {
    ...water.uniforms, uFroth: { value: froth }, uRight: { value: new THREE.Vector3() }, uUp: { value: new THREE.Vector3() },
    uCentre: { value: new THREE.Vector2() }, uClock: { value: 0 }, uFell: { value: new THREE.Vector3() },
  };
  const crests = puffs(SPUME, uniforms, 'uniform vec2 uCentre;' + spume), at = spots();
  const stone = puffs(at.count, uniforms, burst, { aSpot: at.aSpot, aSeed: at.aSeed });
  const [aFrom, aWay, aSort] = [4, 4, 4].map((n) => new THREE.InstancedBufferAttribute(new Float32Array(THROWN * n).fill(-1e6), n).setUsage(THREE.DynamicDrawUsage));
  const boat = puffs(THROWN, uniforms, thrown, { aFrom, aWay, aSort });

  const drop = new THREE.InstancedBufferGeometry();
  drop.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
  drop.setIndex([0, 1, 2, 0, 2, 3]); drop.instanceCount = RAIN;
  const rain = new THREE.Mesh(drop, new THREE.ShaderMaterial({
    uniforms, vertexShader: rainVertex, fragmentShader: rainFragment, transparent: true, depthWrite: false,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
  }));
  rain.frustumCulled = false; rain.renderOrder = 12;
  const veil = curtains(uniforms);

  let rnd = mulberry32(12), next = 0, was = null, slam = 0, awash = 0;
  const owed = new Float32Array(EDGE.length), w = {}, churn = new THREE.Vector4();

  // One step of the physics has passed: does the hull hit the water anywhere?
  function step(sim, dt) {
    const { p, q } = sim.pose(), t = sim.state().t, { engine } = sim.drive(), speed = sim.state().boat.speed;
    const turned = (x, y, z) => {
      const tx = 2 * (q.y * z - q.z * y), ty = 2 * (q.z * x - q.x * z), tz = 2 * (q.x * y - q.y * x);
      return [x + q.w * tx + q.y * tz - q.z * ty, y + q.w * ty + q.z * tx - q.x * tz, z + q.w * tz + q.x * ty - q.y * tx];
    };
    const now = EDGE.map(([x, y, z]) => turned(x, y, z).map((v, k) => v + [p.x, p.y, p.z][k]));
    if (was) {
      const ahead = turned(0, 0, -1), right = turned(1, 0, 0);
      EDGE.forEach(([, , z, side], i) => {
        const at = now[i], v = at.map((k, n) => (k - was[i][n]) / dt);
        sim.sea.sample(at[0], at[2], t, w);
        const deep = w.h - at[1];
        if (Math.abs(deep) > 0.6) { owed[i] = 0; return; }
        const down = w.vy - v[1], into = Math.max(0, (v[0] - w.vx) * ahead[0] + (v[2] - w.vz) * ahead[2]);
        const hit = Math.max(0, down) + (z < -1 ? 0.22 : 0.05) * into - 0.9;
        if (hit <= 0) return;
        slam = Math.max(slam, hit / 5);
        owed[i] += Math.min(hit, 7) * (z < -1 ? 60 : 14) * dt;
        for (; owed[i] >= 1; owed[i]--) {
          const out = side ? side * (0.5 + 0.9 * rnd()) : (rnd() - 0.5) * 1.8, up = 0.35 + 0.75 * rnd(), fast = 1.1 + 0.62 * hit * (0.5 + rnd());
          const k = next++ % THROWN, back = 0.35 * into * (0.4 + rnd());
          aFrom.array.set([at[0] + right[0] * out * 0.3, Math.max(at[1], w.h) + 0.05, at[2] + right[2] * out * 0.3, t], k * 4);
          aWay.array.set([v[0] + right[0] * out * fast - ahead[0] * back * 0.3, Math.max(0, w.vy) * 0.5 + up * fast, v[2] + right[2] * out * fast - ahead[2] * back * 0.3, 0.16 + 0.28 * rnd()], k * 4);
          aSort.array.set([rnd(), rnd(), rnd() < 0.6 ? 1 : 0, 0.7 + 0.9 * rnd()], k * 4);
        }
        aFrom.needsUpdate = aWay.needsUpdate = aSort.needsUpdate = true;
      });
    }
    was = now;
    // How far is the after deck under water?
    const deck = turned(0, DECK, 3);
    sim.sea.sample(p.x + deck[0], p.z + deck[2], t, w);
    awash = Math.max(awash * Math.exp(-dt * 3), smooth(-0.05, 0.3, w.h - p.y - deck[1]));
    slam *= Math.exp(-dt * 2.2);
    const wet = Math.min(1, sim.afloat() * 1.5), going = Math.min(1, Math.abs(speed) / 7);
    churn.set(wet * Math.min(1, 0.85 * going * going + slam), wet * Math.min(1, 0.75 * Math.abs(engine) + 0.35 * going), wet * Math.min(1, 0.22 + 0.4 * going + slam), awash);
  }
  return {
    parts: { crests, stone, boat, rain, veil }, churn, step,
    share(spray, drops) { crests.geometry.instanceCount = Math.round(SPUME * spray); drop.instanceCount = Math.round(RAIN * drops); },
    // The boat was put somewhere else.
    cut() { was = null; slam = awash = 0; owed.fill(0); aFrom.array.fill(-1e6); aFrom.needsUpdate = true; rnd = mulberry32(12); next = 0; },
    draw(camera, t, x, z) {
      uniforms.uRight.value.setFromMatrixColumn(camera.matrixWorld, 0); uniforms.uUp.value.setFromMatrixColumn(camera.matrixWorld, 1);
      uniforms.uCentre.value.set(x, z); uniforms.uClock.value = t;
      uniforms.uFell.value.set(...FALL.map((v, i) => (v * t) % BOX[i]));
      veil.position.copy(camera.position);
    },
  };
}
