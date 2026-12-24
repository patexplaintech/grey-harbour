// Textures, all worked out here. Seeded, so they are the same every time.
import * as THREE from 'three';
import { mulberry32 } from './num.mjs';

// A triangle over the whole target, for every pass that draws a picture and not the world.
const quad = new THREE.Mesh(new THREE.BufferGeometry()), flat = new THREE.Scene(), lens = new THREE.Camera();
quad.geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
quad.frustumCulled = false; flat.add(quad);
export function pass(renderer, material, target) {
  quad.material = material;
  renderer.setRenderTarget(target);
  renderer.render(flat, lens);
}
export const passMaterial = (uniforms, fragmentShader) => new THREE.ShaderMaterial({
  uniforms, fragmentShader: 'varying vec2 vUv;\n' + fragmentShader, depthTest: false, depthWrite: false,
  vertexShader: 'varying vec2 vUv; void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }',
});

// Cloud noise that repeats without a seam: two soft fields, a billowing one and a ragged one.
export function cloudNoise(renderer, size = 512) {
  const target = new THREE.WebGLRenderTarget(size, size, {
    type: THREE.HalfFloatType, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, depthBuffer: false,
    generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, anisotropy: 4,
  });
  const m = passMaterial({}, /* glsl */`
    float hash(ivec2 p, int k) {
      uint h = uint(p.x) * 374761393u + uint(p.y) * 668265263u + uint(k) * 2246822519u;
      h = (h ^ (h >> 13)) * 1274126177u; h ^= h >> 16;
      return float(h & 0xffffffu) / 16777215.0;
    }
    float value(vec2 p, int n, int k) {
      ivec2 i = ivec2(floor(p)); vec2 f = fract(p); f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
      ivec2 a = ((i % n) + n) % n, b = (a + 1) % n;
      return mix(mix(hash(a, k), hash(ivec2(b.x, a.y), k), f.x), mix(hash(ivec2(a.x, b.y), k), hash(b, k), f.x), f.y);
    }
    float fbm(vec2 uv, int n, int k, float fold) {
      float s = 0.0, a = 0.5, all = 0.0;
      for (int o = 0; o < 6; o++) {
        float v = value(uv * float(n), n, k + o);
        v = mix(v, abs(2.0 * v - 1.0), fold);
        s += a * v; all += a; a *= 0.52; n *= 2;
      }
      return s / all;
    }
    void main() {
      vec2 warp = vec2(fbm(vUv, 4, 50, 0.0), fbm(vUv, 4, 60, 0.0)) - 0.5;
      gl_FragColor = vec4(fbm(vUv, 4, 1, 0.0), fbm(vUv, 5, 11, 0.0), 1.0 - fbm(vUv + 0.25 * warp, 5, 21, 1.0), fbm(vUv + 0.5 * warp, 7, 31, 0.0));
    }`);
  pass(renderer, m, target);
  renderer.setRenderTarget(null); m.dispose();
  return target.texture;
}

// Foam: r is froth (bubbles close together), g is lace (threads round open holes), b is lumps. Each is spread evenly
// over 0..1, so "show what is over 1 - c" covers the share c of the water.
export function foamTexture(size = 512) {
  const rnd = mulberry32(77);
  // Distance to the nearest and second nearest of n x n scattered points, on a torus.
  function cells(n) {
    const pts = Array.from({ length: n * n }, () => [rnd(), rnd()]);
    return (u, v) => {
      const x = u * n, y = v * n, i = Math.floor(x), j = Math.floor(y);
      let a = 9, b = 9;
      for (let q = -1; q <= 1; q++) {
        for (let p = -1; p <= 1; p++) {
          const c = pts[((j + q + n) % n) * n + (i + p + n) % n], dx = i + p + c[0] - x, dy = j + q + c[1] - y;
          const d = Math.sqrt(dx * dx + dy * dy);
          if (d < a) { b = a; a = d; } else if (d < b) b = d;
        }
      }
      return [a, b];
    };
  }
  function soft(n) {
    const g = Float32Array.from({ length: n * n }, rnd), ease = (t) => t * t * (3 - 2 * t);
    const at = (p, q) => g[((q + n) % n) * n + (p + n) % n];
    return (u, v) => {
      const x = u * n, y = v * n, i = Math.floor(x), j = Math.floor(y), a = ease(x - i), b = ease(y - j);
      return (at(i, j) * (1 - a) + at(i + 1, j) * a) * (1 - b) + (at(i, j + 1) * (1 - a) + at(i + 1, j + 1) * a) * b;
    };
  }
  const wrap = (x) => x - Math.floor(x);
  const w1 = soft(6), w2 = soft(6), w3 = soft(17), w4 = soft(17), l1 = soft(5), l2 = soft(11), l3 = soft(23), l4 = soft(47);
  const c1 = cells(9), c2 = cells(21), c3 = cells(47), b1 = cells(30), b2 = cells(64);
  const n = size * size, out = [0, 1, 2].map(() => new Float32Array(n));
  for (let j = 0, k = 0; j < size; j++) {
    for (let i = 0; i < size; i++, k++) {
      const u = i / size, v = j / size;
      const x = wrap(u + 0.09 * (w1(u, v) - 0.5) + 0.03 * (w3(u, v) - 0.5)), y = wrap(v + 0.09 * (w2(u, v) - 0.5) + 0.03 * (w4(u, v) - 0.5));
      const lump = 0.4 * l1(u, v) + 0.3 * l2(u, v) + 0.2 * l3(u, v) + 0.1 * l4(u, v);
      const thread = (c, w) => { const [a, b] = c(x, y); return Math.max(0, 1 - (b - a) / w); };
      out[0][k] = 0.55 * (1 - b1(x, y)[0]) + 0.4 * (1 - b2(x, y)[0]) + 0.9 * lump;
      out[1][k] = thread(c1, 0.55) * 0.9 + thread(c2, 0.6) * 0.6 + thread(c3, 0.7) * 0.32 + 0.9 * lump;
      out[2][k] = lump;
    }
  }
  const px = new Uint8Array(n * 4);
  out.forEach((v, c) => {
    const sorted = Float32Array.from(v).sort(), marks = Array.from({ length: 257 }, (_, i) => sorted[Math.min(n - 1, i * n / 256)]);
    for (let i = 0; i < n; i++) {
      let lo = 0, hi = 256;
      while (hi - lo > 1) { const m = (lo + hi) >> 1; if (marks[m] <= v[i]) lo = m; else hi = m; }
      px[i * 4 + c] = lo;
    }
  });
  const t = new THREE.DataTexture(px, size, size);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true; t.anisotropy = 8; t.needsUpdate = true;
  return t;
}
