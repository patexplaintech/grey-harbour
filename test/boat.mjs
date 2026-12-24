// The boat model against what was asked for and against the shape that the physics uses. node test/boat.mjs
import { readFileSync } from 'node:fs';
import RAPIER from '../vendor/rapier/rapier.mjs';
import { CABIN, LENGTH, PROP, hullPoints } from '../boat.mjs';
import { createSim } from '../sim.mjs';

let bad = 0;
function check(name, ok, ...more) { if (!ok) bad++; console.log(ok ? 'ok  ' : 'FAIL', name, ...more); }

// Just enough of a reader for the file that tools/boat.py writes.
const file = readFileSync(new URL('../boat.glb', import.meta.url)), jsonLength = file.readUInt32LE(12);
const gltf = JSON.parse(file.subarray(20, 20 + jsonLength)), bin = file.subarray(28 + jsonLength);
const SIZE = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };
const TYPE = { 5121: [1, 'readUInt8'], 5123: [2, 'readUInt16LE'], 5125: [4, 'readUInt32LE'], 5126: [4, 'readFloatLE'] };
function read(i) {
  const a = gltf.accessors[i], v = gltf.bufferViews[a.bufferView], at = (v.byteOffset || 0) + (a.byteOffset || 0);
  const size = SIZE[a.type], [bytes, get] = TYPE[a.componentType], step = v.byteStride || size * bytes;
  return Array.from({ length: a.count }, (_, n) => Array.from({ length: size }, (_, k) => bin[get](at + n * step + k * bytes)));
}
function faceNormal([a, b, c]) {
  const u = b.map((q, k) => q - a[k]), w = c.map((q, k) => q - a[k]);
  return [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
}
// The closed pieces a part is made of: corners in the same place belong together.
function pieces(tris) {
  const id = new Map(), up = [], found = new Map();
  const root = (i) => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; };
  const spot = (v) => { const k = v.map((q) => Math.round(q * 1e4)).join(); if (!id.has(k)) { id.set(k, up.length); up.push(up.length); } return id.get(k); };
  const corners = tris.map((t) => t.map(spot));
  for (const [a, b, c] of corners) { up[root(b)] = root(a); up[root(c)] = root(a); }
  tris.forEach((t, i) => {
    const r = root(corners[i][0]);
    if (!found.has(r)) found.set(r, { volume: 0, verts: [], open: new Map() });
    const p = found.get(r), f = faceNormal(t);
    p.volume += (t[0][0] * f[0] + t[0][1] * f[1] + t[0][2] * f[2]) / 6;
    p.verts.push(...t);
    // Every edge must be walked as often one way as the other.
    corners[i].forEach((a, k) => {
      const b = corners[i][(k + 1) % 3], e = a < b ? a + ' ' + b : b + ' ' + a;
      p.open.set(e, (p.open.get(e) || 0) + (a < b ? 1 : -1));
    });
  });
  return [...found.values()].map(({ volume, verts, open }) => ({ volume, verts, closed: [...open.values()].every((v) => v === 0) }));
}
const part = {};
for (const node of gltf.nodes) {
  const tris = [], verts = [];
  const wrong = [];
  for (const p of gltf.meshes[node.mesh].primitives) {
    const pos = read(p.attributes.POSITION), nor = read(p.attributes.NORMAL), index = read(p.indices).flat();
    for (const v of pos) verts.push(v);
    for (let i = 0; i < index.length; i += 3) {
      const t = [0, 1, 2].map((k) => pos[index[i + k]]), f = faceNormal(t);
      if ([0, 1, 2].some((k) => { const n = nor[index[i + k]]; return f[0] * n[0] + f[1] * n[1] + f[2] * n[2] < 0; })) wrong.push(t);
      tris.push(t);
    }
  }
  part[node.name] = { at: node.translation || [0, 0, 0], turned: node.rotation || node.scale, verts, tris, wrong, pieces: pieces(tris) };
}
const { hull, searchlight, propeller, rudder } = part, parts = Object.values(part);
const span = (verts, k) => verts.reduce(([a, b], v) => [Math.min(a, v[k]), Math.max(b, v[k])], [Infinity, -Infinity]);
const near = (a, b, e) => Math.abs(a - b) < e, show = (list) => list.map((v) => v.toFixed(2)).join();

check('four objects', Object.keys(part).sort().join() === 'hull,propeller,rudder,searchlight', Object.keys(part).join());
const count = parts.reduce((n, p) => n + p.tris.length, 0);
check('at most 60000 triangles', count <= 60000, count);
check('no pictures inside', !gltf.images && !gltf.textures);
check('normals point the way the faces do', parts.every((p) => !p.wrong.length),
  parts.flatMap((p) => p.wrong).slice(0, 4).map((t) => t.map(show).join(' ')).join(' | '));
// Normals and faces come from the same script, so they could agree and both point inwards.
const solids = parts.flatMap((p) => p.pieces);
check('every piece is closed and its faces look outwards', solids.every((p) => p.closed && p.volume > 0), solids.length, 'pieces');
check('every object stands straight', parts.every((p) => !p.turned));

// Pivots.
check('hull turns about the centre of gravity', hull.at.every((v) => v === 0));
const px = span(propeller.verts, 0), py = span(propeller.verts, 1);
check('propeller is centred on its shaft', near(px[0], -px[1], 0.005) && near(py[0], -py[1], 0.005), show([...px, ...py]));
const stock = rudder.verts.filter((v) => v[1] > 0), sx = span(stock, 0), sz = span(stock, 2);
check('rudder turns about its stock', near(sx[0], -sx[1], 1e-3) && near(sz[0], -sz[1], 1e-3), 'blade from', show(span(rudder.verts, 2)));
const ball = searchlight.verts.filter((v) => v[1] < -0.1 && v[2] > 0.02);
check('searchlight turns about its ball', ball.length > 20 && ball.every((v) => near(Math.hypot(...v), 0.16, 0.002)), 'light at z', show([span(searchlight.verts, 2)[0]]));

// Turned the way the game turns it, the faces that meet the water must push it aft.
let push = 0;
for (const t of propeller.tris) {
  const n = faceNormal(t), x = (t[0][0] + t[1][0] + t[2][0]) / 3, y = (t[0][1] + t[1][1] + t[2][1]) / 3;
  const met = n[0] * y - n[1] * x;  // the speed of a point is (y, -x) when rotation.z goes down
  if (met > 0) push += met * n[2];
}
check('propeller drives ahead when rotation.z goes down', push > 0);
check('propeller is near the place of the thrust', Math.hypot(propeller.at[1] - PROP.y, propeller.at[2] - PROP.z) < 0.7,
  show(propeller.at), 'physics', PROP.y, PROP.z);

// The physics shape.
await RAPIER.init();
const world = new RAPIER.World({ x: 0, y: 0, z: 0 });
const solid = world.createCollider(RAPIER.ColliderDesc.convexHull(new Float32Array(hullPoints().flat())));
world.step();
const all = parts.flatMap((p) => p.verts.map((v) => v.map((q, k) => q + p.at[k])));
function furthest(shape, verts) {
  let far = 0, where = [0, 0, 0];
  for (const [x, y, z] of verts) {
    const p = shape.projectPoint({ x, y, z }, true);
    const d = p.isInside ? 0 : Math.hypot(p.point.x - x, p.point.y - y, p.point.z - z);
    if (d > far) { far = d; where = [x, y, z]; }
  }
  return [far, where];
}
// Lower down only the keel and the propeller stand out, and all stone is upright from the sea bed.
const [out, where] = furthest(solid, all.filter((v) => v[1] > -0.6 && v[1] < 0.45));
check('from the chine to the deck nothing stands out of the physics hull', out < 0.05, out.toFixed(3), 'm at', show(where));
// The wheelhouse is its walls and its roof, whole, found by their size: the only big pieces that reach over 1.5 m.
const house = hull.pieces.filter((p) => p.volume > 0.5 && span(p.verts, 1)[1] > 1.5), corners = house.flatMap((p) => p.verts);
const [hx, hy, hz] = [0, 1, 2].map((k) => span(corners, k));
// How far each side of it stands out of the physics cabin. Less than 0 is inside.
const stands = { port: CABIN.x - CABIN.hx - hx[0], starboard: hx[1] - CABIN.x - CABIN.hx, aft: hz[1] - CABIN.z - CABIN.hz, up: hy[1] - CABIN.y - CABIN.hy };
check('the wheelhouse is where the physics cabin is', house.length === 2 && Object.values(stands).every((v) => Math.abs(v) < 0.15),
  Object.entries(stands).map(([k, v]) => k + ' ' + v.toFixed(2)).join(', '), 'm');
// In front the roof hangs over further. The bow is 3.4 m ahead of it and touches first.
const brow = CABIN.z - CABIN.hz - hz[0];
check('and its roof stands out in front, but not much', brow > 0 && brow < 0.45, brow.toFixed(2), 'm ahead of the cabin,', (hz[0] + LENGTH / 2).toFixed(1), 'm behind the bow');

// Against a flat wall on every side: how far from the stone is the picture when the physics touches it?
let gap = 0, over = 0, side = 0;
for (let a = 0; a < 360; a++) {
  const dx = Math.sin(a * Math.PI / 180), dz = -Math.cos(a * Math.PI / 180);
  const reach = (list) => list.reduce((m, v) => Math.max(m, v[0] * dx + v[2] * dz), -Infinity);
  const d = reach(hullPoints()) - reach(all);
  if (d > gap) { gap = d; side = a; }
  over = Math.max(over, -d);
}
check('it meets a wall where the physics does', gap < 0.3 && over < 0.05,
  'gap up to', gap.toFixed(2), 'm at', side + '° from the bow, into the stone by up to', over.toFixed(2), 'm');

// Left alone in the lee: the propeller belongs under water and the edge of the stern in it. The boat floats bow down.
let bare = 0, high = 0, looks = 0;
const top = propeller.at[1] + span(propeller.verts, 1)[1], keelAft = span(hull.verts.filter((v) => v[2] > 4.3), 1)[0];
for (let seed = 1; seed <= 8; seed++) {
  const sim = await createSim({ seed });
  for (let i = 0; i < 1800; i++) {
    sim.step({});
    if (i < 120 || i % 10) continue;
    const { p, q } = sim.pose();
    const under = (y, z) => {
      const tx = 2 * (q.y * z - q.z * y), ty = -2 * q.x * z, tz = 2 * q.x * y;
      const x1 = p.x + q.w * tx + q.y * tz - q.z * ty, y1 = p.y + y + q.w * ty + q.z * tx - q.x * tz, z1 = p.z + z + q.w * tz + q.x * ty - q.y * tx;
      return sim.waterHeight(x1, z1) > y1;
    };
    looks++;
    if (!under(top, propeller.at[2])) bare++;
    if (!under(keelAft, 4.39)) high++;
  }
}
check('at rest the propeller is under water', bare / looks < 0.05, (100 * bare / looks).toFixed(0) + '% of the time it is not');
check('at rest the stern sits in the water', high / looks < 0.1, (100 * high / looks).toFixed(0) + '% of the time it does not');

console.log(bad ? bad + ' failed' : 'all passed');
process.exit(bad ? 1 : 0);
