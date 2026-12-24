// The picture. Puts the parts together: sky, water, spray and rain, lamps, stone and harbour, boat and raft.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { fillWaves } from './waves.mjs';
import { ROCKS } from './world.mjs';
import { DECK, RAFT, light, lightning } from './light.mjs';
import { cloudNoise, foamTexture, pass } from './noise.mjs';
import { createSky } from './sky.mjs';
import { CELL, createWater } from './water.mjs';
import { createSpray } from './spray.mjs';
import { createLamps, raftFlash } from './lamps.mjs';
import { createPost } from './post.mjs';
import { rockShape, shoreShapes } from './shapes.mjs';
import { meshOf, solid } from './solid.mjs';
import { createCrew } from './crew.mjs';
import { LENS } from './camera.mjs';
import { LEAST, createPacer } from './pace.mjs';

const HELM = 0.6;  // the rudder at full helm, radians
const LEAN = 0.32, DIP = 0.075, LAMP = new THREE.Vector3(0, 2.34, -0.5);  // the searchlight leans into a turn, looks a little down, and sits here on the boat
export const LAYERS = ['sky', 'water', 'foam and spray', 'rain, low cloud and lightning', 'lights', 'stone, harbour and raft'];

// The model from tools/boat.py: hull, searchlight, propeller and rudder, each with its origin where it turns.
export async function loadBoat(url = 'boat.glb') {
  const { scene: boat } = await new GLTFLoader().loadAsync(url), part = {};
  for (const name of ['hull', 'searchlight', 'propeller', 'rudder']) {
    if (!(part[name] = boat.getObjectByName(name))) throw new Error(url + ' has no ' + name);
  }
  return { boat, part };
}

// What the levels of graphics mean: how many pixels for each point of the page at most, samples at edges, shares of spume and rain.
export const LEVELS = {
  low: { pixels: 0.7, least: 0.5, samples: 0, spume: 0.35, rain: 0.45 },
  medium: { pixels: 1, least: LEAST, samples: 2, spume: 0.7, rain: 0.75 },
  high: { pixels: 1.5, least: LEAST, samples: 4, spume: 1, rain: 1 },
};

export function createView(canvas, keep, { boat, part }, seed, level = 'high') {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, depth: false, preserveDrawingBuffer: keep, powerPreference: 'high-performance' });
  renderer.info.autoReset = false;
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(LENS, 1, 0.3, 1600);
  const froth = foamTexture();
  light.uNoise.value = cloudNoise(renderer);
  const sky = createSky(renderer), water = createWater(renderer, froth), u = water.uniforms, spray = createSpray(water, froth), lamps = createLamps(), post = createPost(renderer);
  scene.add(water.mesh, sky.dome, boat, lamps.halos, ...Object.values(spray.parts));

  // The boat keeps the colours and the shine of its model.
  const paints = new Map();
  boat.traverse((o) => {
    if (!o.isMesh) return;
    const m = o.material;
    if (!paints.has(m)) paints.set(m, solid(u, { boat: true, wet: true, rough: m.roughness, glow: m.emissive.clone().multiplyScalar(m.name === 'lamp_white' ? 0.9 : 0.7), shine: m.name === 'glass' ? 1.6 : 0.8 }));
    o.material = paints.get(m); o.frustumCulled = false;
  });

  const land = new THREE.Group(), glows = new THREE.Group(), crew = createCrew((o) => solid(u, o), glows);
  const stone = solid(u, { stone: true, near: true }), plain = solid(u, { rough: 0.6, near: true, wet: true, runs: 0.28 }), shapes = shoreShapes();
  land.add(meshOf(shapes.stone, stone), meshOf(shapes.plain, plain), ...ROCKS.map((o, i) => meshOf(rockShape(o, i), stone)));
  glows.add(meshOf(shapes.glow, new THREE.MeshBasicMaterial({ vertexColors: true })));
  land.add(crew.group); scene.add(land, glows);

  // Layers 1 to 6, all on.
  const on = LAYERS.map(() => true);
  function show(i, yes) {
    on[i] = yes;
    const [s, w, f, rain, lit, ashore] = on;
    light.uSky.value = +s; u.uWater.value = +w; u.uFoam.value = +f; light.uWeather.value = +rain; u.uStone.value = +ashore;
    water.mesh.visible = w || f;
    spray.parts.crests.visible = spray.parts.boat.visible = f; spray.parts.stone.visible = f && ashore;
    spray.parts.rain.visible = spray.parts.veil.visible = rain;
    lamps.halos.visible = glows.visible = lit; land.visible = ashore;
  }

  let scale, beams, pacer;
  function size() {
    renderer.setPixelRatio(scale); renderer.setSize(innerWidth, innerHeight, false);
    const w = canvas.width, h = canvas.height;
    post.size(w, h); beams?.dispose();
    beams = new THREE.WebGLRenderTarget(w >> 1, h >> 1, { type: THREE.HalfFloatType, depthBuffer: false });
    camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  }
  function setLevel(name) {
    const l = LEVELS[name] || LEVELS.high;
    scale = Math.min(devicePixelRatio, l.pixels);
    pacer = createPacer(scale, (to) => { scale = to; size(); }, l.least);
    post.samples(l.samples); spray.share(l.spume, l.rain);
    size();
  }
  setLevel(level);
  addEventListener('resize', size);

  const v = new THREE.Vector3(), aim = new THREE.Vector3(), back = new THREE.Quaternion(), ahead = new THREE.Vector3(0, 0, -1), way = new THREE.Vector4();
  let last = null; const lampOn = [0, 0, 0];

  // rafts: see crew.mjs. shake: how far the picture is thrown sideways, up and round, radians.
  function draw(sea, t, p, q, eye, look, helm, shaft, rafts, shake) {
    renderer.info.reset();
    boat.position.copy(p); boat.quaternion.copy(q);
    part.rudder.rotation.y = helm * HELM; part.propeller.rotation.z = -shaft;
    camera.position.copy(eye); camera.lookAt(look.x, look.y, look.z);
    if (shake) { camera.rotateY(shake.x); camera.rotateX(shake.y); camera.rotateZ(shake.roll); }
    camera.updateMatrixWorld();

    // The searchlight holds the horizon while the boat rolls, as far as its joint goes.
    v.set(0, 0, -1).applyQuaternion(q); const flat = Math.hypot(v.x, v.z) || 1;
    way.set(p.x, p.z, v.x / flat, v.z / flat);
    const to = Math.atan2(v.x, -v.z) + helm * LEAN;
    aim.set(Math.sin(to) * Math.cos(DIP), -Math.sin(DIP), -Math.cos(to) * Math.cos(DIP)).applyQuaternion(back.copy(q).invert());
    const rise = Math.max(-0.34, Math.min(0.69, Math.asin(Math.max(-1, Math.min(1, aim.y))))), turn = Math.atan2(aim.x, -aim.z);
    aim.set(Math.sin(turn) * Math.cos(rise), Math.sin(rise), -Math.cos(turn) * Math.cos(rise));
    part.searchlight.quaternion.setFromUnitVectors(ahead, aim);
    light.uBeamDir.value.copy(aim).applyQuaternion(q);
    light.uBeamAt.value.copy(LAMP).applyQuaternion(q).add(p).addScaledVector(light.uBeamDir.value, 0.3);
    light.uLampAt.value[DECK].set(0, 3.0, 3.3).applyQuaternion(q).add(p);

    // The rafts ride the sea where they lie. Their lights go out when nobody is left in them.
    rafts.forEach((r, i) => { lampOn[i] = on[4] && !r.rescued ? raftFlash(t, i) : 0; });
    crew.draw(sea, t, rafts, p, q, lampOn);
    crew.rafts.forEach((r, i) => light.uLampAt.value[RAFT + i].copy(r.lamp));
    lamps.set(t, on[4], rafts.map((r) => +!r.rescued));
    crew.flareAt(t, lamps.flare); if (!on[4]) lamps.flare.w = 0;

    const l = lightning(seed, t);
    light.uFlash.value.set(Math.sin(l.heading), 0.15, -Math.cos(l.heading), on[3] ? l.w : 0);
    light.uBolt.value.set(l.bolt, on[3] ? l.shown : 0);
    light.uTime.value = t;

    u.uOrigin.value.set(Math.round(p.x / CELL) * CELL, Math.round(p.z / CELL) * CELL);
    fillWaves(sea, u.uOrigin.value.x, u.uOrigin.value.y, t, u.uWave.value, u.uDir.value);
    u.uDrift.value.set(Math.sin(0.21), Math.cos(0.21)).multiplyScalar(water.DRIFT * t);
    u.uBoatInv.value.compose(boat.position, boat.quaternion, boat.scale).invert();
    camera.getWorldDirection(v);
    spray.draw(camera, t, p.x + v.x * 40, p.z + v.z * 40);

    if (last !== null && (t < last || t - last > 0.5)) water.foam.clear();
    water.foam.draw(new THREE.Vector2(p.x + v.x * 42, p.z + v.z * 42), last === null ? 0 : Math.max(0, t - last), way, spray.churn);
    last = t;
    sky.bake(); water.ripples.draw(t);

    renderer.setRenderTarget(post.target); renderer.render(scene, camera);
    lamps.aim(camera, post.target.depthTexture, t, on[4]);
    pass(renderer, lamps.shafts, beams);
    post.draw(t, beams.texture);
    renderer.setRenderTarget(null);
  }
  const stats = () => ({ calls: renderer.info.render.calls, triangles: renderer.info.render.triangles, scale });
  return { draw, renderer, scene, camera, seaUniforms: u, show, on, pace: (ms) => pacer(ms), stats, setLevel,
    step(sim, dt) { spray.step(sim, dt); crew.step(sim); },
    // Another run begins: the boat is somewhere else, and maybe the storm is another one.
    cut(storm = seed) { seed = storm; spray.cut(); crew.cut(); },
  };
}
