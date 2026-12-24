// ?check=1. Draws the sea that is on the screen once more, the same triangles through the same vertex shader, but
// straight from above and with the height as its colour. Reads that back from the GPU and compares it with
// sim.waterHeight at the same places. With capture=1 this is done again for every frame and the worst is kept.
import * as THREE from 'three';

const N = 256;
// name, width of the square round the boat in m, and how far off it may be in mm
const AREAS = [['under the boat', 10, 10], ['within 60 m', 119, 20]];
const worst = AREAS.map(() => 0), px = new Float32Array(N * N * 4);
let set = null, frames = 0, tallest = 0, holes = 0, told = false;

function build(view) {
  const drawn = view.scene.children.find((o) => o.material?.uniforms === view.seaUniforms);
  const sea = new THREE.Mesh(drawn.geometry, new THREE.ShaderMaterial({
    uniforms: view.seaUniforms, vertexShader: drawn.material.vertexShader,
    fragmentShader: 'varying vec2 vQ; varying vec3 vWorld; void main() { gl_FragColor = vec4(vQ.x, vWorld.y, vQ.y, 1.0); }',
  }));
  sea.frustumCulled = false;
  const scene = new THREE.Scene();
  scene.add(sea);
  const target = new THREE.WebGLRenderTarget(N, N, { type: THREE.FloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
  return { scene, target };
}

export function run(view, sim, note) {
  set ??= build(view);
  const r = view.renderer, o = view.seaUniforms.uOrigin.value;
  AREAS.forEach(([, wide], a) => {
    const above = new THREE.OrthographicCamera(-wide / 2, wide / 2, wide / 2, -wide / 2, 1, 200);
    above.position.set(o.x, 100, o.y); above.up.set(0, 0, -1); above.lookAt(o.x, 0, o.y);
    px.fill(0);
    r.setRenderTarget(set.target); r.render(set.scene, above);
    r.readRenderTargetPixels(set.target, 0, 0, N, N, px);
    r.setRenderTarget(null);
    for (let i = 0; i < px.length; i += 4) {
      if (px[i + 3] !== 1) { holes++; continue; }
      const h = sim.waterHeight(o.x + px[i], o.y + px[i + 2]);
      worst[a] = Math.max(worst[a], Math.abs(h - px[i + 1]) * 1000); tallest = Math.max(tallest, Math.abs(h));
    }
  });
  frames++;
  window.seaCheck = { worst, tallest, holes, frames };
  note.textContent = 'drawn sea against the physics, ' + frames + ' frames: ' + AREAS.map(([name], a) => name + ' off by at most ' + worst[a].toFixed(2) + ' mm').join(', ')
    + '. Highest water ' + tallest.toFixed(2) + ' m';
  const bad = holes || !AREAS.every(([, , most], a) => worst[a] < most) || tallest < 0.2;
  if (bad && !told) console.error(note.textContent + ', ' + holes + ' places not drawn');
  told ||= bad;
}
