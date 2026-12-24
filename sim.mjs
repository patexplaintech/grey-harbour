// The physics. Runs in plain Node and in the browser, 60 steps a second.
// Angles are radians. heading: 0 along -z, + to starboard. roll: + starboard side down. pitch: + bow up.
// speed is metres a second along the bow, negative astern.
import RAPIER from './vendor/rapier/rapier.mjs';
import { createSea, GRAVITY } from './waves.mjs';
import { BED, BOXES, ROCKS, START } from './world.mjs';
import { CABIN, PROP, hullCells, hullPoints } from './boat.mjs';
import { sin, cos, clamp } from './num.mjs';
import { createRescue } from './rescue.mjs';

export { PICKUP } from './rescue.mjs';

export const DT = 1 / 60;
const RHO = 1025;

export const TUNE = {
  mass: 7500,
  gyr: { x: 2.7, y: 2.7, z: 1.35 },  // radii of gyration, with some water moving along
  // drag per kilo of water pushed aside: a * v + b * v * |v|, for each boat axis
  along: [0.07, 0.022], side: [0.7, 0.45], up: [3.5, 0.5],
  thrust: 23000, astern: 0.45, spool: 0.5, helmTime: 0.35,
  helmThrust: 0.4, helmFlow: 170,
  breakDepth: 0.8,  // how deep the running crest of a breaking wave reaches, m
};

let ready;
export async function createSim({ seed = 1, boat = START } = {}) {
  await (ready ??= RAPIER.init());
  const sea = createSea(seed), cells = hullCells(), start = { ...START, ...boat };
  const obstacles = [
    ...BOXES.map(({ x, z, hx, hz, heading }) => ({ x, z, hx, hz, heading })),
    ...ROCKS.map(({ x, z, r }) => ({ x, z, r })),
  ];
  const w = {}, F = [0, 0, 0], T = [0, 0, 0], rescue = createRescue(sea, seed);
  let world, body, n = 0, engine, helm, overFor, uprightFor, capsized, lastHeading, wet;

  const time = () => n * DT;

  // A new world each time, so a reset leaves nothing behind from the last run.
  function place() {
    world?.free();
    world = new RAPIER.World({ x: 0, y: -GRAVITY, z: 0 });
    world.timestep = DT;
    const turned = (a) => ({ x: 0, y: -sin(a / 2), z: 0, w: cos(a / 2) });
    const fixed = (desc, o) => world.createCollider(desc
      .setTranslation(o.x, (o.top + BED) / 2, o.z).setFriction(0.35).setRestitution(0.15));
    for (const o of BOXES) {
      fixed(RAPIER.ColliderDesc.cuboid(o.hx, (o.top - BED) / 2, o.hz).setRotation(turned(o.heading)), o);
    }
    for (const o of ROCKS) fixed(RAPIER.ColliderDesc.cylinder((o.top - BED) / 2, o.r), o);

    sea.sample(start.x, start.z, time(), w);
    const { mass: m, gyr: g } = TUNE;
    body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(start.x, w.h + 0.35, start.z).setRotation(turned(start.heading))
      .setLinvel(w.vx, w.vy, w.vz).setCanSleep(false)
      .setAdditionalMassProperties(m, { x: 0, y: 0, z: 0 },
        { x: m * g.x * g.x, y: m * g.y * g.y, z: m * g.z * g.z }, { x: 0, y: 0, z: 0, w: 1 }));
    const part = (desc) => world.createCollider(desc.setDensity(0).setFriction(0.35).setRestitution(0.15), body);
    part(RAPIER.ColliderDesc.convexHull(new Float32Array(hullPoints().flat())));
    part(RAPIER.ColliderDesc.cuboid(CABIN.hx, CABIN.hy, CABIN.hz).setTranslation(CABIN.x, CABIN.y, CABIN.z));
    engine = helm = overFor = uprightFor = wet = 0;
    capsized = false;
    lastHeading = start.heading;
  }

  // Columns of the rotation: starboard, up, aft.
  function axes() {
    const { x, y, z, w: q } = body.rotation();
    return [
      1 - 2 * (y * y + z * z), 2 * (x * y + q * z), 2 * (x * z - q * y),
      2 * (x * y - q * z), 1 - 2 * (x * x + z * z), 2 * (y * z + q * x),
      2 * (x * z + q * y), 2 * (y * z - q * x), 1 - 2 * (x * x + y * y),
    ];
  }

  function push(rx, ry, rz, fx, fy, fz) {
    F[0] += fx; F[1] += fy; F[2] += fz;
    T[0] += ry * fz - rz * fy; T[1] += rz * fx - rx * fz; T[2] += rx * fy - ry * fx;
  }

  function water(t) {
    const p = body.translation(), v = body.linvel(), o = body.angvel(), R = axes();
    const { along, side, up } = TUNE;
    wet = 0;
    for (const c of cells) {
      const rx = R[0] * c.x + R[3] * c.y + R[6] * c.z;
      const ry = R[1] * c.x + R[4] * c.y + R[7] * c.z;
      const rz = R[2] * c.x + R[5] * c.y + R[8] * c.z;
      sea.sample(p.x + rx, p.z + rz, t, w);
      const tall = Math.abs(R[1]) * c.hx + Math.abs(R[4]) * c.hy + Math.abs(R[7]) * c.hz;
      const deep = w.h - p.y - ry, part = clamp(0.5 + deep / (2 * tall), 0, 1);
      if (part === 0) continue;
      const m = RHO * c.v * part, lift = m * GRAVITY;
      wet += m;
      // A breaking crest is a thin fast layer: it hits what is near the surface, not the keel.
      const b = clamp(1 - deep / TUNE.breakDepth, 0, 1);
      const ux = v.x + o.y * rz - o.z * ry - w.vx - w.bx * b;
      const uy = v.y + o.z * rx - o.x * rz - w.vy;
      const uz = v.z + o.x * ry - o.y * rx - w.vz - w.bz * b;
      const s = ux * R[0] + uy * R[1] + uz * R[2], a = ux * R[3] + uy * R[4] + uz * R[5],
        l = ux * R[6] + uy * R[7] + uz * R[8];
      const ds = -m * s * (side[0] + side[1] * Math.abs(s)), da = -m * a * (up[0] + up[1] * Math.abs(a)),
        dl = -m * l * (along[0] + along[1] * Math.abs(l));
      // Water pushes square to its own surface, so a slope carries the boat down it.
      push(rx, ry, rz,
        -lift * w.hx + ds * R[0] + da * R[3] + dl * R[6],
        lift + ds * R[1] + da * R[4] + dl * R[7],
        -lift * w.hz + ds * R[2] + da * R[5] + dl * R[8]);
    }

    // The propeller and the rudder work only while they are in the water.
    const rx = R[3] * PROP.y + R[6] * PROP.z, ry = R[4] * PROP.y + R[7] * PROP.z, rz = R[5] * PROP.y + R[8] * PROP.z;
    sea.sample(p.x + rx, p.z + rz, t, w);
    const bite = clamp(0.5 + (w.h - p.y - ry) / 0.5, 0, 1);
    if (bite > 0) {
      const flow = -((v.x - w.vx) * R[6] + (v.y - w.vy) * R[7] + (v.z - w.vz) * R[8]);
      const go = engine * TUNE.thrust * (engine < 0 ? TUNE.astern : 1) * bite;
      const turn = -helm * (TUNE.helmThrust * go + TUNE.helmFlow * flow * Math.abs(flow) * bite);
      push(rx, ry, rz, turn * R[0] - go * R[6], turn * R[1] - go * R[7], turn * R[2] - go * R[8]);
    }
  }

  // `action` is accepted and does nothing: people come aboard by themselves when the boat lies still beside them.
  function step({ throttle = 0, steer = 0, reset = false } = {}) {
    if (reset) { n++; place(); rescue.reset(); return; }
    const gas = capsized ? 0 : clamp(+throttle || 0, -1, 1), wheel = clamp(+steer || 0, -1, 1);
    engine += (gas - engine) * DT / TUNE.spool;
    helm += clamp(wheel - helm, -DT / TUNE.helmTime, DT / TUNE.helmTime);
    F.fill(0); T.fill(0);
    water(time());
    body.resetForces(true); body.resetTorques(true);
    body.addForce({ x: F[0], y: F[1], z: F[2] }, true);
    body.addTorque({ x: T[0], y: T[1], z: T[2] }, true);
    world.step();
    n++;
    // Over for a second counts as capsized. If the sea rolls the boat back up, the engine starts again.
    const upright = axes()[4];
    overFor = upright < 0 ? overFor + DT : 0;
    uprightFor = upright > 0.7 ? uprightFor + DT : 0;
    if (overFor > 1) capsized = true;
    if (uprightFor > 2) capsized = false;

    const p = body.translation(), v = body.linvel(), R = axes(), l = Math.sqrt(R[6] * R[6] + R[8] * R[8]) || 1;
    rescue.step({ x: p.x, y: p.y, z: p.z, vx: v.x, vz: v.z, fx: -R[6] / l, fz: -R[8] / l, engine, over: upright < 0, capsized }, time());
  }

  function state() {
    const p = body.translation(), v = body.linvel(), R = axes();
    if (R[6] * R[6] + R[8] * R[8] > 0.0025) lastHeading = Math.atan2(-R[6], R[8]);
    return {
      t: time(),
      boat: {
        x: p.x, y: p.y, z: p.z, heading: lastHeading,
        roll: Math.atan2(-R[1], R[4]), pitch: Math.asin(clamp(-R[7], -1, 1)),
        speed: -(v.x * R[6] + v.y * R[7] + v.z * R[8]),
      },
      capsized, obstacles, game: rescue.state(),
    };
  }

  place();
  return {
    step, state, free: () => world.free(), waterHeight: (x, z) => sea.height(x, z, time()),
    // for the picture and the tests
    sea, start, seed,
    pose: () => ({ p: body.translation(), q: body.rotation() }),
    drive: () => ({ engine, helm }),  // -1..1 each, as they are now, after the lag
    rafts: rescue.rafts,  // more than state() tells: which way each lies and how the boat stands to it
    lost: rescue.lost,  // has it capsized in this run? True until a reset, even if the sea rolls it up again
    afloat: () => wet / TUNE.mass,  // 0 in the air, about 1 at rest
  };
}
