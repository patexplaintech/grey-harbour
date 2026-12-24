// One material for every solid thing: boat, stone, houses, raft. Colours sit in the corners of the triangles.
// Everything out here is wet, so everything mirrors a little of the sky.
import * as THREE from 'three';
import { LAMPS, LIGHT_GLSL, RAFTS } from './light.mjs';
import { SEA_MORE_GLSL } from './water.mjs';

// A shape from shapes.mjs as something to draw.
export function meshOf(shape, material) {
  const g = new THREE.BufferGeometry();
  for (const [name, list] of [['position', shape.pos], ['normal', shape.nor], ['color', shape.col]]) g.setAttribute(name, new THREE.BufferAttribute(new Float32Array(list), 3));
  return new THREE.Mesh(g, material);
}

// sea: the uniforms of the water. stone: grain, weed and a wet edge from the sea that stands against it.
// near: things that may come between the eye and the boat dissolve when they are too close to the eye.
export function solid(sea, { rough = 0.6, glow = null, stone = false, near = false, wet = false, crew = false, boat = false, runs = 1, shine = 1 } = {}) {
  return new THREE.ShaderMaterial({
    uniforms: { ...sea, uRough: { value: rough }, uGlow: { value: glow || new THREE.Color(0, 0, 0) }, uShine: { value: shine }, uRuns: { value: runs } },
    defines: { ...(stone && { STONE: 1 }), ...(near && { NEAR: 1 }), ...(wet && { WET: 1 }), ...(crew && { CREW: 1 }), ...(boat && { BOAT: 1 }) },
    vertexColors: true, side: THREE.DoubleSide,
    vertexShader: /* glsl */`
      varying vec3 vP, vN, vC, vL, vM;
      void main() {
        vL = position; vM = normal;
        vec4 p = modelMatrix * vec4(position, 1.0);
        vP = p.xyz; vN = mat3(modelMatrix) * normal; vC = color.rgb;
        gl_Position = projectionMatrix * viewMatrix * p;
      }`,
    fragmentShader: LIGHT_GLSL + SEA_MORE_GLSL + /* glsl */`
      uniform float uRough, uShine, uRuns; uniform vec3 uGlow; uniform sampler2D uFroth; uniform float uFoam;
      varying vec3 vP, vN, vC, vL, vM;
      vec4 three(sampler2D map, vec3 p, vec3 w) { return texture2D(map, p.zy) * w.x + texture2D(map, p.xz) * w.y + texture2D(map, p.xy) * w.z; }
      // The relief of the stone, in metres. sharp: how big a pixel is there, as a power of two.
      float relief(vec2 p, float sharp) {
        return 0.055 * textureLod(uNoise, p * 0.31, max(sharp + 7.3, 0.0)).a + 0.030 * textureLod(uFroth, p * 0.55, max(sharp + 8.1, 0.0)).b + 0.007 * textureLod(uFroth, p * 1.9, max(sharp + 9.9, 0.0)).r;
      }
      void main() {
        vec3 toEye = cameraPosition - vP; float dist = length(toEye); vec3 V = toEye / dist, N = normalize(vN);
        #ifdef NEAR
          float hold = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
          if (length(toEye.xz) < 2.2 + 2.0 * hold) discard;
        #endif
        if (dot(N, V) < 0.0 && !gl_FrontFacing) N = -N;
        vec3 albedo = vC; float rough = uRough, shine = uShine, foam = 0.0;
        // Water runs down everything, and salt dries on it again.
        #ifdef WET
          float up = ramp(0.35, 0.75, abs(vM.y)), salt = texture2D(uNoise, vL.zy * 0.23 + vL.xx * 0.31).b;
          float runs = mix(texture2D(uNoise, vec2((vL.x + vL.z) * 0.85, vL.y * 0.10 - uTime * 0.012)).a, texture2D(uNoise, vL.xz * 0.21).a, up);
          albedo *= mix(1.0, 0.80 + 0.34 * ramp(0.30, 0.62, runs) * (0.7 + 0.5 * salt), uRuns);
          float film = uRuns * ramp(0.40, 0.62, runs);
          rough *= 1.0 - 0.55 * film; shine *= mix(1.0, 0.7, uRuns) + 0.9 * film;
        #endif
        #ifdef STONE
          vec3 w = pow(abs(N), vec3(4.0)); w /= w.x + w.y + w.z;
          vec4 a = three(uNoise, vP * 0.045, w), b = three(uNoise, vP * 0.31, w), c = three(uFroth, vP * 0.55, w);
          float grain = 0.55 * b.a + 0.25 * b.b + 0.28 * c.b, detail = 1.0 - ramp(25.0, 140.0, dist);
          vec3 far = abs(N); bool flatOn = far.y > max(far.x, far.z), sideOn = !flatOn && far.x > far.z;
          vec3 across = sideOn ? vec3(0.0, 0.0, 1.0) : vec3(1.0, 0.0, 0.0), along = flatOn ? vec3(0.0, 0.0, 1.0) : vec3(0.0, 1.0, 0.0);
          vec2 at = vec2(dot(vP, across), dot(vP, along)); float sharp = log2(max(length(dFdx(vP)), length(dFdy(vP))) + 1e-5), here = relief(at, sharp);
          float next = 0.05;
          vec2 lean = vec2(relief(at + vec2(next, 0.0), sharp), relief(at + vec2(0.0, next), sharp)) - here;
          N = normalize(N - detail * 1.5 / next * (across * lean.x + along * lean.y));
          albedo *= 0.45 + 0.85 * a.r + 0.7 * (grain - 0.5);
          // Rust and lime run down from the joints.
          float run = texture2D(uNoise, vec2((vP.x + vP.z) * 0.21, vP.y * 0.018)).a;
          albedo *= 0.72 + 0.5 * ramp(0.35, 0.65, run);
          // The sea that stands against it now, and how high it has been.
          float open = shelter(vP.xz), sea = seaAt(vP.xz - uOrigin, 0.0).y, over = vP.y - sea;
          float reach = mix(0.7, 3.3, ramp(0.3, 1.0, open)) + 1.3 * (a.a - 0.5) + 0.8 * (b.r - 0.5);
          float wet = 1.0 - ramp(reach - 0.35, reach + 0.25, vP.y);
          float weed = 1.0 - ramp(-0.2, 1.1 + 0.6 * (a.g - 0.5), vP.y + 0.8 * (b.b - 0.5));
          albedo = mix(albedo, albedo * vec3(0.20, 0.225, 0.225), wet * 0.9);
          albedo = mix(albedo, vec3(0.010, 0.016, 0.009) * (0.5 + grain), weed * 0.85);
          rough = mix(0.66, 0.36, wet); shine = mix(0.5, 1.5, wet) * (0.55 + 0.8 * grain);
          // White water hangs on it and runs off after a wave.
          float fall = max(seaFull(vP.xz - uOrigin, 0.0, 0.7).h, seaFull(vP.xz - uOrigin, 0.0, 1.4).h) + 0.4;
          float hang = max(0.95 - ramp(-0.1, 0.8, over), 0.42 * (1.0 - ramp(fall - 1.4, fall + 0.7, vP.y))) * ramp(0.25, 0.8, open);
          vec4 lace = texture2D(uFroth, vec2((vP.x + vP.z) * 0.24, vP.y * 0.055 + uTime * 0.05)), thread = texture2D(uFroth, vec2((vP.x + vP.z) * 0.9 + 0.3, vP.y * 0.16 + uTime * 0.12));
          foam = uFoam * max(smoothstep(1.0 - hang, 1.55 - hang, 0.45 * lace.b + 0.30 * thread.g + 0.25 * c.r), 0.35 * hang * lace.r);
        #endif
        float NoV = max(dot(N, V), 0.0), F = 0.04 + 0.96 * pow(1.0 - NoV, 5.0) * (1.0 - 0.75 * rough);
        #ifdef CREW
          for (int i = 0; i < ${RAFTS}; i++) raftFree[i] = 0.3;  // the lamp shines out over the raft, not down on it
        #endif
        vec3 light = diffuseAt(vP, N);
        #ifdef BOAT
          // In shadow the film would turn its orange to brick. This boat has to be found in any light.
          albedo.g += 0.10 * max(albedo.r - 2.5 * albedo.g, 0.0); light = light * 1.25 + 0.012;
        #endif
        vec3 R = reflect(-V, N), col = albedo * light;
        vec3 mirror = R.y > -0.02 ? skyMap(R, 1.0 + 4.5 * rough) : vec3(0.012, 0.020, 0.024);
        col += mirror * F * shine;
        #ifdef STONE
          float tight = 26.0;
        #else
          float tight = 2.0 / max(rough * rough * rough * rough, 0.0004);
        #endif
        for (int i = 0; i <= ${LAMPS}; i++) {
          vec3 L = (i < ${LAMPS} ? uLampAt[min(i, ${LAMPS - 1})] : uBeamAt) - vP; float r2 = dot(L, L);
          vec3 I = i < ${LAMPS} ? uLamp[min(i, ${LAMPS - 1})] * lampFree(min(i, ${LAMPS - 1})) / (1.0 + r2) : beamAt(vP);
          L *= inversesqrt(r2);
          col += I * shine * 0.04 * (tight + 2.0) * 0.12 * pow(max(dot(N, normalize(L + V)), 0.0), tight) * step(0.0, dot(N, L));
        }
        col = mix(col, diffuseAt(vP, N) * vec3(0.78, 0.84, 0.85), foam * 0.9);
        col += uGlow;
        gl_FragColor = vec4(mix(col, haze(-V), thick(dist) * (1.0 - 0.6 * step(0.001, dot(uGlow, uGlow)))), 1.0);
      }`,
  });
}
