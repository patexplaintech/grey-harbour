// Every lamp: where it is, how bright it is now, its glow in the wet air, and the shafts of the searchlight and the tower.
import * as THREE from 'three';
import { DECK, GREEN, LAMPS, LIGHT_GLSL, QUAY, RAFT, RAFTS, RED, TOWER, light } from './light.mjs';
import { LAMPS_AT } from './shapes.mjs';
import { passMaterial } from './noise.mjs';

const COLOUR = {
  [TOWER]: [30, 24, 15], [GREEN]: [0.10, 0.62, 0.33], [RED]: [1.5, 0.24, 0.16],
  [QUAY]: [15, 8.6, 3.6], [QUAY + 1]: [17, 9.6, 4.0], [QUAY + 2]: [13, 7.6, 3.2], [RAFT]: [34, 33, 30], [RAFT + 1]: [34, 33, 30], [RAFT + 2]: [34, 33, 30], [DECK]: [1.35, 1.16, 0.86],
};
const TURNS = 7;                       // seconds for one turn of the tower's light
const FLASH = [1.15, 1.45, 1.8], ON = 0.30;  // the rafts: seconds from flash to flash, each its own, and how long one lasts

// 0..1, quick up, slower down, as a lamp does.
export function raftFlash(t, i = 0) {
  const s = t - FLASH[i] * Math.floor(t / FLASH[i]);
  return s < 0.03 ? s / 0.03 : s < ON ? 1 : Math.exp(-(s - ON) * 22);
}
export const towerAngle = (t) => (t / TURNS) * 2 * Math.PI;

export function createLamps() {
  const at = light.uLampAt.value, colour = light.uLamp.value;
  at[TOWER].set(...LAMPS_AT.tower); at[GREEN].set(...LAMPS_AT.green); at[RED].set(...LAMPS_AT.red);
  LAMPS_AT.quay.forEach((p, i) => at[QUAY + i].set(...p));

  // lit: which rafts still show a light.
  function set(t, on, lit) {
    for (let i = 0; i < LAMPS; i++) {
      const raft = i - RAFT, much = raft >= 0 && raft < RAFTS ? lit[raft] * raftFlash(t, raft) : 1;
      colour[i].set(...COLOUR[i]).multiplyScalar(on ? much : 0);
    }
    light.uBeam.value = on ? 1 : 0;
  }

  // The glow round a lamp: rain and mist in front of it. The deck light has none, and its place is taken by the flare.
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
  g.setIndex([0, 1, 2, 0, 2, 3]); g.instanceCount = LAMPS;
  const halos = new THREE.Mesh(g, new THREE.ShaderMaterial({
    uniforms: { ...light, uSweep: { value: 0 }, uFlare: { value: new THREE.Vector4() } }, transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
    vertexShader: LIGHT_GLSL + /* glsl */`
      uniform float uSweep; uniform vec4 uFlare; varying vec2 vAt; varying vec3 vL;
      void main() {
        vec3 c = gl_InstanceID == ${DECK} ? uFlare.xyz : uLampAt[gl_InstanceID], toEye = cameraPosition - c; float dist = length(toEye);
        vec3 z = toEye / dist, x = normalize(vec3(z.z, 0.0, -z.x)), y = cross(z, x);
        vec3 lamp = gl_InstanceID == ${DECK} ? uFlare.w * vec3(46.0, 9.0, 6.0) : uLamp[gl_InstanceID];
        float size = 0.9 + 0.050 * dist;
        if (gl_InstanceID == ${TOWER}) {  // twice a turn it looks straight at you
          float face = abs(dot(vec2(cos(uSweep), sin(uSweep)), flat2(toEye)));
          float full = exp(-sq(acos(min(face, 1.0)) / 0.07)); lamp *= 0.7 + 3.2 * full; size *= 1.0 + 0.7 * full;
        }
        if (gl_InstanceID == ${GREEN} || gl_InstanceID == ${RED}) lamp *= 6.0;  // they light little, but are seen from afar
        if (gl_InstanceID >= ${RAFT} && gl_InstanceID < ${RAFT + RAFTS}) { lamp *= 1.0 + 0.014 * dist; size *= 1.15; }  // the light everybody is looking for
        vAt = position.xy; vL = lamp / 30.0 * exp(-dist * 0.0032);
        gl_Position = projectionMatrix * viewMatrix * vec4(c + z * min(0.8, dist * 0.2) + (x * position.x + y * position.y) * size, 1.0);
      }`,
    fragmentShader: /* glsl */`
      varying vec2 vAt; varying vec3 vL;
      void main() {
        float r = length(vAt), edge = max(1.0 - r, 0.0);
        gl_FragColor = vec4(vL * edge * edge * edge * (0.030 / (r * r + 0.010) + 5.0 * exp(-r * r * 420.0)) * 1.2, 0.0);
      }`,
  }));
  halos.frustumCulled = false; halos.renderOrder = 11;

  // The shafts, looked up along each line of sight as far as the first solid thing.
  const u = { ...light, uDepth: { value: null }, uBack: { value: new THREE.Matrix4() }, uEye: { value: new THREE.Vector3() }, uSweep: { value: 0 }, uTowerOn: { value: 1 } };
  const shafts = passMaterial(u, LIGHT_GLSL + /* glsl */`
    uniform sampler2D uDepth; uniform mat4 uBack; uniform vec3 uEye; uniform float uSweep, uTowerOn;
    void main() {
      vec4 e = uBack * vec4(vUv * 2.0 - 1.0, texture2D(uDepth, vUv).r * 2.0 - 1.0, 1.0);
      vec3 way = e.xyz / e.w - uEye; float far = min(length(way), 260.0); way = normalize(way);
      float shake = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
      vec3 sum = vec3(0.0);
      if (uBeam > 0.0) {
        // Where does this line of sight run inside the cone of the searchlight? All the samples go there.
        vec3 o = uEye - uBeamAt; float vd = dot(way, uBeamDir), od = dot(o, uBeamDir), c2 = ${(Math.cos(0.17) ** 2).toFixed(6)};
        float a = vd * vd - c2, b = vd * od - dot(o, way) * c2, c = od * od - dot(o, o) * c2, disc = b * b - a * c, from = 1.0, to = 0.0;
        if (disc > 0.0) {
          float r = sqrt(disc), t0 = (-b - r) / a, t1 = (-b + r) / a; if (t0 > t1) { float s = t0; t0 = t1; t1 = s; }
          if (a < 0.0) { from = t0; to = t1; if (od + vd * 0.5 * (t0 + t1) < 0.0) to = from - 1.0; }
          else if (vd > 0.0) { from = c > 0.0 && od > 0.0 ? 0.0 : t1; to = 1e4; }
          else if (od > 0.0) { from = 0.0; to = t0; }
        }
        from = max(from, 0.0); to = min(to, min(far, 110.0));
        if (to > from) {
          float dt = (to - from) / 14.0;
          for (int i = 0; i < 14; i++) {
            vec3 p = uEye + way * (from + (float(i) + shake) * dt), d = p - uBeamAt; float r = length(d);
            float off = acos(clamp(dot(d, uBeamDir) / max(r, 0.01), -1.0, 1.0)), wet = 0.45 + 1.1 * textureLod(uNoise, p.xz * 0.06 + vec2(p.y * 0.05, p.y * 0.09 + uTime * 0.25), 0.0).a;
            sum += vec3(1.0, 0.95, 0.84) * exp(-sq(off / 0.075)) * dt * wet * 20.0 / (24.0 + r * r * 0.5) * smoothstep(0.2, 1.5, r) * exp(-r * 0.018);
          }
          sum *= 0.10;
        }
      }
      vec3 lamp = uLampAt[${TOWER}];
      // The tower: two flat beams turning. Where does this line of sight cross the upright plane that holds them?
      if (uTowerOn > 0.0) {
        vec3 a = vec3(cos(uSweep), 0.0, sin(uSweep)), n = vec3(-a.z, 0.0, a.x); vec3 o = uEye - lamp;
        float s = dot(way, n), t = -dot(o, n) / (abs(s) < 1e-3 ? 1e-3 : s);
        if (t > 0.0 && t < far) {
          vec3 p = o + way * t; float r = abs(dot(p, a)), wide = 0.16 + 0.028 * r;
          float through = min(wide / max(abs(s), 0.05), 30.0);
          sum += vec3(1.0, 0.86, 0.62) * exp(-sq(p.y / wide)) * through / (wide * (3.0 + r)) * 0.050 * exp(-r * 0.012 - t * 0.0035);
        }
      }
      gl_FragColor = vec4(sum, 1.0);
    }`);
  return {
    halos, shafts, set, flare: halos.material.uniforms.uFlare.value,
    aim(camera, depth, t, tower) {
      u.uDepth.value = depth; u.uEye.value.copy(camera.position);
      u.uBack.value.multiplyMatrices(camera.matrixWorld, camera.projectionMatrixInverse);
      u.uSweep.value = halos.material.uniforms.uSweep.value = towerAngle(t); u.uTowerOn.value = tower ? 1 : 0;
    },
  };
}
