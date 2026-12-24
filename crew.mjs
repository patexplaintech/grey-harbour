// The rafts and the people in them, as they are seen: who sits where, who is climbing over, the line between raft and boat,
// and the flares. The rules are in rescue.mjs, this only follows them.
import * as THREE from 'three';
import { PEOPLE } from './rescue.mjs';
import { RAFTS } from './light.mjs';
import { RAFT_LIGHT, personShape, raftShape } from './shapes.mjs';
import { meshOf } from './solid.mjs';
import { smooth, wrap } from './num.mjs';

const RAFT_SEAT = [-0.5, 0, 0.5].map((a) => new THREE.Vector3(1.52 * Math.sin(a), 0.60, 1.52 * Math.cos(a)));
// On the rescue deck behind the wheelhouse, one row for each raft.
const DECK_SEAT = (raft, i) => new THREE.Vector3((i - 1) * 0.72 + (raft - 1) * 0.12, 0.05, 2.62 + raft * 0.56);
const CLEAT = new THREE.Vector3(1.42, 0.42, 2.9), RING = new THREE.Vector3(0, 0.45, 1.75), UP = new THREE.Vector3(0, 1, 0);

// Every so often one of the rafts sends up a flare, each in its turn, as long as there are people in it.
const EVERY = 20, FIRST = 7, BURNS = 8, HIGH = 42;

export function createCrew(solid, glowing) {
  const group = new THREE.Group(), cloth = solid({ rough: 0.75, crew: true }), rubber = solid({ rough: 0.45, crew: true }), r = raftShape();
  const rafts = Array.from({ length: RAFTS }, (_, id) => {
    const bulb = meshOf(r.glow, new THREE.MeshBasicMaterial({ color: 0 })), raft = new THREE.Group();
    raft.add(meshOf(r.body, rubber)); glowing.add(bulb); group.add(raft);
    const people = Array.from({ length: PEOPLE }, (_, i) => { const m = meshOf(personShape(id * PEOPLE + i), cloth); m.frustumCulled = false; group.add(m); return m; });
    const line = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 1, 6).translate(0, 0.5, 0), cloth);
    line.geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(line.geometry.attributes.position.count * 3).fill(0.32), 3));
    line.frustumCulled = false; group.add(line);
    return { raft, bulb, people, line, lamp: new THREE.Vector3() };
  });
  const from = new THREE.Vector3(), to = new THREE.Vector3(), v = new THREE.Vector3(), tilt = new THREE.Quaternion(), turn = new THREE.Quaternion(), face = new THREE.Quaternion(), wave = {};
  const flare = { n: -1, x: 0, z: 0, at: 0, on: false };

  return {
    group, rafts,
    // One step of the physics has passed: does a flare go up?
    step(sim) {
      const { time, rafts: all, phase } = sim.state().game, n = Math.floor((time - FIRST) / EVERY), raft = all[((n % RAFTS) + RAFTS) % RAFTS];
      if (n === flare.n) return;
      const b = sim.state().boat;
      Object.assign(flare, { n, x: raft.x, z: raft.z, at: sim.state().t, on: n >= 0 && phase === 'running' && !raft.rescued && Math.hypot(raft.x - b.x, raft.z - b.z) > 45 });
    },
    cut() { flare.n = -1; flare.on = false; },
    // Place and strength of the flare: up fast, then slowly down under its parachute, carried along by the wind.
    flareAt(t, out) {
      const s = t - flare.at;
      if (!flare.on || s < 0 || s > BURNS) return out.set(0, 0, 0, 0);
      const up = 1 - Math.exp(-s * 2.2), much = s < 1.1 ? 0.35 : smooth(0, 1.2, BURNS - s) * (0.85 + 0.15 * Math.sin(s * 31) * Math.sin(s * 17));
      return out.set(flare.x + 0.8 * s, 1.5 + HIGH * up - 1.5 * s, flare.z + 3 * s, much);
    },
    // list: {x, z, yaw, boarding, held} for each raft at time t. boat: its place and how it lies.
    draw(sea, t, list, boatAt, boatTurn, lampOn) {
      rafts.forEach(({ raft, bulb, people, line, lamp }, id) => {
        const s = list[id];
        sea.sample(s.x, s.z, t, wave);
        raft.position.set(s.x, wave.h - 0.04, s.z);
        raft.quaternion.setFromAxisAngle(UP, s.yaw).premultiply(tilt.setFromUnitVectors(UP, v.set(-wave.hx, 1, -wave.hz).normalize()));
        bulb.position.copy(raft.position); bulb.quaternion.copy(raft.quaternion);
        bulb.material.color.setScalar(0.03 + 14 * lampOn[id]);
        lamp.set(0, RAFT_LIGHT + 0.05, 0).applyQuaternion(raft.quaternion).add(raft.position);

        // One after the other. Each waits for the raft to be hauled in, then climbs over.
        people.forEach((m, i) => {
          const p = smooth(0.45, 1, s.boarding * PEOPLE - i);
          from.copy(RAFT_SEAT[i]).applyQuaternion(raft.quaternion).add(raft.position);
          to.copy(DECK_SEAT(id, i)).applyQuaternion(boatTurn).add(boatAt);
          m.position.lerpVectors(from, to, p); m.position.y += 1.7 * p * (1 - p);
          if (p > 0 && p < 1) m.position.y = Math.max(m.position.y, sea.height(m.position.x, m.position.z, t) - 0.1);
          turn.setFromAxisAngle(UP, (i - 1) * 0.35); face.copy(raft.quaternion).multiply(turn);
          m.quaternion.copy(boatTurn).multiply(turn).slerp(face, 1 - p);
        });

        line.visible = s.held;
        if (!s.held) return;
        from.copy(RING).applyQuaternion(raft.quaternion).add(raft.position);
        // To whichever side of the boat the raft lies on.
        to.set(1, 0, 0).applyQuaternion(boatTurn); const side = v.copy(raft.position).sub(boatAt).dot(to) < 0 ? -1 : 1;
        to.copy(CLEAT); to.x *= side;
        to.applyQuaternion(boatTurn).add(boatAt);
        v.copy(to).sub(from); const long = v.length();
        line.position.copy(from); line.scale.set(1, long, 1); line.quaternion.setFromUnitVectors(UP, v.divideScalar(long));
      });
    },
  };
}

// Between two steps. The way it lies turns the short way round.
export const between = (a, b, k) => a.map((p, i) => {
  const q = b[i];
  return { x: p.x + (q.x - p.x) * k, z: p.z + (q.z - p.z) * k, yaw: p.yaw + wrap(q.yaw - p.yaw) * k, boarding: p.boarding + (q.boarding - p.boarding) * k, held: q.held, rescued: q.rescued };
});
