// The run and what the page keeps of it. node test/rescue.mjs [storms]
// The rules are not taken from rescue.mjs but measured from outside: a watcher sees only what state() says, step by step.
import { readFileSync } from 'node:fs';
import { PICKUP, createSim } from '../sim.mjs';
import { createRescue, placeRafts } from '../rescue.mjs';
import { createPlayer } from '../record.mjs';
import { createKeyboard } from '../input.mjs';
import { createStore, clock } from '../store.mjs';
import { createJolt } from '../jolt.mjs';
import { hint } from '../screens.mjs';
import { createSea } from '../waves.mjs';
import { BOXES, HARBOUR, ROCKS, START, WALL } from '../world.mjs';
import { pilot, rescuer } from './pilot.mjs';
import { at, play } from './rescue-table.mjs';

let failed = 0;
const check = (ok, name, detail = '') => { if (!ok) failed++; console.log(ok ? 'ok  ' : 'FAIL', name, detail); };
const STORMS = Number(process.argv[2]) || 24, far = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const toStone = (p) => Math.min(...ROCKS.map((o) => far(p, o) - o.r), ...BOXES.map((o) => Math.hypot(Math.max(Math.abs(p.x - o.x) - o.hx, 0), Math.max(Math.abs(p.z - o.z) - o.hz, 0))));

// What the game asks for besides PICKUP. way: m/s through the water, over about a second. pull: of the engine, 1 is all of it.
const SLOW = { way: 2.5, pull: 0.75 };

// Follows a run from outside and writes down every broken rule.
function watcher(sim) {
  let last = sim.state(), boarded = 0, missed = 0, wx = 0, wz = 0, pull = 0, lost = false;
  const wrong = new Set(), water = {};
  return {
    wrong, counts: () => ({ boarded, missed }),
    look() {
      const s = sim.state(), g = s.game, was = last.game;
      if (s.boat && g.time < was.time) { last = s; wx = wz = pull = 0; lost = false; return s; }  // a fresh run
      sim.sea.sample(s.boat.x, s.boat.z, s.t, water);
      wx += ((s.boat.x - last.boat.x) * 60 - water.vx - wx) / 60; wz += ((s.boat.z - last.boat.z) * 60 - water.vz - wz) / 60; pull += (sim.drive().engine - pull) / 60;
      lost ||= s.capsized;
      const way = Math.hypot(wx, wz), fit = way < SLOW.way && Math.abs(pull) < SLOW.pull && !lost && Math.cos(s.boat.roll) > 0;
      g.rafts.forEach((r, i) => {
        const p = was.rafts[i], x = s.boat.x - r.x - (last.boat.x - p.x), z = s.boat.z - r.z - (last.boat.z - p.z);
        const d = far(s.boat, r), v = Math.hypot(x, z) * 60, can = d < PICKUP.range && v < PICKUP.speed && fit && was.phase === 'running' && !p.rescued;
        const edge = Math.abs(d - PICKUP.range) < 1e-6 || Math.abs(v - PICKUP.speed) < 1e-3 || Math.abs(way - SLOW.way) < 0.02 || Math.abs(Math.abs(pull) - SLOW.pull) < 1e-6;
        if (r.boarding > p.boarding) { boarded++; if (!can && !edge) wrong.add(`raft ${i} boards at ${d.toFixed(2)} m and ${v.toFixed(2)} m/s, ${way.toFixed(2)} through the water, engine ${pull.toFixed(2)}`); }
        else if (can && !edge) { missed++; wrong.add(`raft ${i} does not board at ${d.toFixed(2)} m and ${v.toFixed(2)} m/s, ${way.toFixed(2)} through the water, engine ${pull.toFixed(2)}`); }
        if (r.boarding < p.boarding || r.boarding < 0 || r.boarding > 1) wrong.add('boarding goes back or leaves 0..1');
        if (r.rescued !== (r.boarding === 1)) wrong.add('rescued is not boarding 1');
        if (Math.hypot(r.x - p.x, r.z - p.z) > 0.6) wrong.add(`raft ${i} jumps ${Math.hypot(r.x - p.x, r.z - p.z).toFixed(2)} m`);
        if (toStone(r) < 1.7) wrong.add(`raft ${i} is in the stone`);
      });
      if (g.rescued !== g.rafts.filter((r) => r.rescued).length) wrong.add('rescued is not the number of rescued rafts');
      const won = g.rescued === 3 && far(s.boat, g.harbour) < g.harbour.r && !lost && Math.cos(s.boat.roll) > 0;
      if ((g.phase === 'won') !== (was.phase === 'won' || won)) wrong.add('won at the wrong moment');
      const ticks = (g.time - was.time) * 60;
      if (Math.abs(ticks - (was.phase === 'won' ? 0 : 1)) > 1e-6) wrong.add('the clock runs wrong');
      last = s;
      return s;
    },
  };
}

{ // Where the rafts lie, in many storms
  let stone = 99, apart = 999, shore = 999, west = 999, east = -999, deep = 999, ways = [];
  const places = new Set();
  for (let seed = 0; seed < 3000; seed++) {
    const p = placeRafts(seed);
    places.add(p.map((r) => r.x).join());
    for (const r of p) { stone = Math.min(stone, toStone(r)); shore = Math.min(shore, WALL.z - WALL.hz - r.z); deep = Math.min(deep, r.z); west = Math.min(west, r.x); east = Math.max(east, r.x); }
    apart = Math.min(apart, far(p[0], p[1]), far(p[1], p[2]), far(p[0], p[2]));
    ways.push(p.reduce((s, r, i) => s + far(r, p[i + 1] || { x: 3, z: WALL.z }), far(p[0], { x: 3, z: WALL.z })));
  }
  ways.sort((a, b) => a - b);
  check(stone > 24 && apart >= 80 && shore > 60 && places.size === 3000, 'three rafts at sea in every storm, clear of stone and of each other',
    `3000 storms: ${stone.toFixed(0)} m from stone, ${apart.toFixed(0)} m apart, ${shore.toFixed(0)} m off the breakwater at least, x ${west.toFixed(0)} to ${east.toFixed(0)}, way round ${ways[0].toFixed(0)} to ${ways[2999].toFixed(0)} m`);
}
{ // The agreed shape
  const sim = await createSim({ seed: 1 }), g = sim.state().game;
  check(Object.keys(g).join() === 'phase,time,rescued,harbour,rafts' && g.phase === 'running' && g.time === 0 && g.rescued === 0 && Object.keys(g.harbour).join() === 'x,z,r'
    && g.rafts.length === 3 && g.rafts.every((r) => Object.keys(r).join() === 'id,x,z,rescued,boarding' && !r.rescued && r.boarding === 0) && new Set(g.rafts.map((r) => r.id)).size === 3,
  'state().game has the agreed fields', JSON.stringify(g.harbour));
  check(Object.keys(PICKUP).join() === 'range,speed' && PICKUP.range > 0 && PICKUP.speed > 0, 'PICKUP is exported', JSON.stringify(PICKUP));
  g.rafts[0].x = 1e9; g.harbour.r = 1e9;
  check(sim.state().game.rafts[0].x < 1e3 && sim.state().game.harbour.r < 1e3, 'what is handed out can be spoilt without harm');
  const { harbour: h } = sim.state().game, reach = [-1, 1].flatMap((a) => [-1, 1].map((b) => [h.x + a * h.r, h.z + b * h.r]));
  check(h.z - h.r > WALL.z + WALL.hz && reach.every(([x, z]) => toStone({ x, z }) > 0) && far(START, h) < h.r, 'the harbour circle is all water, all behind the breakwater, and holds the start');
}
{ // Whole runs under the eyes of the watcher
  const wrong = [], ends = []; let steps = 0, boarded = 0;
  for (let seed = 1; seed <= 8; seed++) {
    const sim = await createSim({ seed }), go = rescuer({ late: 15, careful: seed % 2 === 0 }), watch = watcher(sim);
    let s = sim.state(), after = 0;
    while (after < 300 && !s.capsized && s.t < 400) { sim.step(go(s)); s = watch.look(); steps++; if (s.game.phase === 'won') after++; }
    wrong.push(...[...watch.wrong].map((w) => `seed ${seed}: ${w}`)); boarded += watch.counts().boarded; ends.push(s.game.phase === 'won' ? s.game.time.toFixed(0) + ' s' : 'capsized');
  }
  check(wrong.length === 0 && boarded > 3000, 'people come aboard exactly when range, speed and engine allow it, and the run is won exactly at home', `${steps} steps, ${boarded} with boarding. ${ends.join(', ')}. ${wrong.slice(0, 4).join('; ')}`);
}
{ // A boat that tears past, or straight into it. The first version of this test passed 7 m off and never touched a raft
  let near = 0, fast = 0; const wrong = [];
  for (let seed = 1; seed <= 6; seed++) for (const off of [0, 3, 7]) {
    const r0 = (await createSim({ seed })).state().game.rafts[1], sim = await createSim({ seed, boat: { x: r0.x, z: r0.z + 45, heading: 0 } }), watch = watcher(sim);
    const go = pilot((s) => { const r = s.game.rafts[1], z = r.z; return { heading: Math.atan2(r.x + off - s.boat.x, Math.max(6, s.boat.z - z)), throttle: 1 }; });
    for (let i = 0; i < 60 * 14; i++) { sim.step(go(sim.state())); const s = watch.look(); if (far(s.boat, s.game.rafts[1]) < PICKUP.range) { near++; if (s.game.rafts[1].boarding > 0) fast++; } }
    wrong.push(...watch.wrong); sim.free();
  }
  check(near > 1000 && fast === 0 && wrong.length === 0, 'nobody jumps aboard a boat that tears past or rams', `${near} steps in range, in ${fast} of them somebody had begun to board. ${wrong.slice(0, 3).join('; ')}`);
}
{ // Come alongside slowly, and once people climb over, open the throttle and keep it open. The raft goes along, on the bow or on the line
  const WAYS = { 'ahead, wheel straight': [1, 0], 'ahead, raft kept on the bow': [1], 'astern, wheel straight': [-1, 0], 'astern, wheel hard over': [-1, 1] }, said = [], wrong = [];
  let tries = 0, begun = 0, done = 0;
  for (const [name, [throttle, steer]] of Object.entries(WAYS)) {
    let here = 0;
    for (let seed = 1; seed <= 8; seed++) for (let k = 0; k < 3; k++) {
      const a = seed * 1.7, r0 = placeRafts(seed)[k], sim = await createSim({ seed, boat: { x: r0.x + 40 * Math.sin(a), z: r0.z + 40 * Math.cos(a), heading: -a } }), watch = watcher(sim);
      const at = (s) => Math.atan2(s.game.rafts[k].x - s.boat.x, s.boat.z - s.game.rafts[k].z), come = rescuer({ late: 6, near: 5, order: [k], out: true }), push = pilot((s) => ({ heading: at(s), throttle }), 6);
      let s = sim.state(), since = 0;
      while (!s.capsized && !s.game.rafts[k].rescued && s.t < 120 && since < 60 * 25) {
        sim.step(!since ? come(s) : steer === undefined ? push(s) : { throttle, steer }); s = watch.look();
        if (since || s.game.rafts[k].boarding > 0) since++;
      }
      tries++; if (since) begun++; if (s.game.rafts[k].rescued) { here++; done++; }
      wrong.push(...watch.wrong); sim.free();
    }
    said.push(`${name} ${here}`);
  }
  check(begun > 0.9 * tries && done === 0 && wrong.length === 0, 'nobody is rescued with the throttle held open', `${begun} of ${tries} tries began to board, ${done} finished: ${said.join(', ')}. ${wrong.slice(0, 2).join('; ')}`);
}
{ // The rules by themselves, with a boat that is put where it is wanted. It lies 5 m off a raft and goes where the raft goes
  const trip = () => {
    const g = createRescue(createSea(1), 1); let t = 0;
    const put = (x, z, over) => { g.step({ y: 0, vx: 0, vz: 0, fx: 0, fz: -1, engine: 0, capsized: false, over: false, ...over, x, z }, t += 1 / 60); };
    return {
      g, beside(i, secs, over) { for (let n = 0; n < secs * 60; n++) { const r = g.rafts[i]; put(r.x + 5, r.z, { vx: r.vx, vz: r.vz, ...over }); } return g.rafts[i].boarding; },
      home(secs, over) { for (let n = 0; n < secs * 60; n++) put(HARBOUR.x, HARBOUR.z, over); return g.state().phase; },
    };
  };
  const all = (t) => [0, 1, 2].map((i) => t.beside(i, 8)).join() === '1,1,1';
  const still = trip().beside(0, 8), pushed = trip().beside(0, 8, { engine: 1 }), pulled = trip().beside(0, 8, { engine: -1 }), blip = trip();
  for (let n = 0; n < 12; n++) blip.beside(0, 1, { engine: n % 2 ? -1 : 1 });
  check(still === 1 && pushed < 0.4 && pulled < 0.4 && blip.g.rafts[0].boarding === 1, 'the engine must not be held open even if the boat stands still, but short bursts are for holding her there', `off ${still}, ahead ${pushed.toFixed(2)}, astern ${pulled.toFixed(2)}, in bursts ${blip.g.rafts[0].boarding.toFixed(2)}`);
  const fine = trip(), keel = trip(), late = trip(), half = trip(), mid = trip(), over = { capsized: true, over: true };
  const won = all(fine) && fine.home(1), upside = all(keel) && keel.home(5, over);
  half.beside(0, 8); half.beside(1, 3); const had = half.g.rafts[1].boarding; half.beside(1, 4, over); const after = half.beside(1, 8);
  mid.beside(0, 3); const was = mid.g.rafts[0].boarding, rolled = mid.beside(0, 0.5, { over: true });
  check(won === 'won' && upside === 'running', 'a boat that drifts home upside down has brought nobody home', `${won}, ${upside}`);
  const full = all(late); late.beside(2, 4, over);
  check(full && late.home(5) === 'running' && after === had && had > 0 && had < 1 && rolled === was, 'and one that went over and came up again has nobody aboard and takes nobody', `${late.g.state().phase}, boarding ${had.toFixed(2)} then ${after.toFixed(2)}`);
  late.g.reset(); const hot = trip(), cold = trip();
  hot.beside(0, 3, { engine: 1 }); hot.g.reset(); hot.beside(0, 0.5); cold.beside(0, 0.5);
  check(all(late) && late.home(1) === 'won' && hot.g.rafts[0].boarding === cold.g.rafts[0].boarding && cold.g.rafts[0].boarding > 0, 'R puts that right, and forgets how fast she was');
}
{ // Home without everybody is not home
  const sim = await createSim({ seed: 3 });
  for (let i = 0; i < 1200; i++) sim.step({});
  const { game: g, boat: b } = sim.state();
  check(far(b, g.harbour) < g.harbour.r && g.phase === 'running' && Math.abs(g.time - 20) < 1e-9, 'lying in the harbour alone wins nothing', `${g.time.toFixed(2)} s`);
}
{ // And neither is home with two of them
  let home = 0, won = 0;
  for (let seed = 1; seed <= 6; seed++) {
    const sim = await createSim({ seed }), go = rescuer({ careful: true, order: [2, 0] }), watch = watcher(sim);
    let s = sim.state(), inside = 0;
    while (inside < 120 && !s.capsized && s.t < 300) { sim.step(go(s)); s = watch.look(); if (s.game.rescued === 2 && far(s.boat, s.game.harbour) < s.game.harbour.r) inside++; }
    if (inside === 120) home++;
    if (s.game.phase === 'won' || watch.wrong.size) won++;
  }
  check(home >= 3 && won === 0, 'two rafts are not enough', `${home} boats lay in the harbour with two of three`);
}
{ // R in the middle, and after a win
  const one = await createSim({ seed: 2 }), go = rescuer({ careful: true }), homes = one.state().game.rafts;
  let s = one.state();
  while (s.game.rescued < 1 && s.t < 200) { one.step(go(s)); s = one.state(); }
  const had = s.game.rescued; one.step({ reset: true }); const g = one.state().game;
  check(had === 1 && g.time === 0 && g.phase === 'running' && g.rescued === 0 && JSON.stringify(g.rafts) === JSON.stringify(homes), 'R begins a fresh run', `after ${s.t.toFixed(0)} s, all rafts back`);
  const again = rescuer({ careful: true });
  s = one.state(); const from = s.t;
  while (s.game.phase === 'running' && !s.capsized && s.t < from + 400) { one.step(again(s)); s = one.state(); }
  const won = s.game.phase; one.step({ reset: true });
  check(won === 'won' && one.state().game.phase === 'running', 'and that run can be won, and left for another', `${s.game.time.toFixed(0)} s`);
}
{ // The boat shoves a raft, and never into the stone
  let least = 99, inside = 0, most = 0, wrong = [];
  for (let seed = 1; seed <= 10; seed++) {
    const base = (await createSim({ seed })).state().game.rafts, r = base[seed % 3], o = [...ROCKS].sort((a, b) => far(a, r) - far(b, r))[0], d = far(o, r);
    // From behind the raft straight at the nearest rock, and on.
    const boat = { x: r.x + (r.x - o.x) / d * 14, z: r.z + (r.z - o.z) / d * 14, heading: Math.atan2(o.x - r.x, r.z - o.z) }, sim = await createSim({ seed, boat }), watch = watcher(sim);
    const go = pilot((s) => { const q = s.game.rafts[seed % 3]; return { heading: Math.atan2(q.x - s.boat.x, s.boat.z - q.z) * 0.5 + 0.5 * Math.atan2(o.x - s.boat.x, s.boat.z - o.z), throttle: 1 }; });
    for (let i = 0; i < 60 * 25 && !sim.state().capsized; i++) {
      sim.step(go(sim.state())); const s = watch.look(), q = s.game.rafts[seed % 3];
      least = Math.min(least, toStone(q)); most = Math.max(most, far(q, r));
      if (far(q, s.boat) < 3 && toStone(q) > 2.5) inside++;
    }
    wrong.push(...watch.wrong);
  }
  check(least > 1.7 && inside === 0 && most > 15 && wrong.length === 0, 'a raft gives way to the boat', `shoved up to ${most.toFixed(0)} m. ${wrong.slice(0, 3).join('; ')}`);
}
{ // None of those boats gets a raft as far as the stone. So a boat on rails pushes one against every rock, both walls and an end of a wall
  const [west, east] = WALL.arms, spots = [...ROCKS.map((o) => [o, o.r]), [{ x: -60, z: WALL.z }, WALL.hz], [{ x: 80, z: WALL.z }, WALL.hz], [{ x: west[1], z: WALL.z }, WALL.hz], [{ x: east[0], z: WALL.z }, WALL.hz]];
  let least = 99, jump = 0, touched = 0; const missed = [];
  for (const [o, r] of spots) for (const from of [-0.5, 0, 0.6]) {
    const g = createRescue(createSea(2), 2), q = g.rafts[0]; let t = 0, close = 99;
    Object.assign(q, { x: o.x + (r + 9) * Math.sin(from), z: o.z - (r + 9) * Math.cos(from) });
    for (let n = 0; n < 60 * 8; n++) {
      const d = far(q, o), fx = (o.x - q.x) / d, fz = (o.z - q.z) / d, back = Math.max(r + 4.7, r + 16 - n / 12), was = { x: q.x, z: q.z };
      g.step({ x: o.x - fx * back, y: 0, z: o.z - fz * back, vx: 5 * fx, vz: 5 * fz, fx, fz, engine: 1, over: false, capsized: false }, t += 1 / 60);
      least = Math.min(least, toStone(q)); close = Math.min(close, toStone(q)); jump = Math.max(jump, far(q, was));
    }
    if (close < 2) touched++; else missed.push(`${o.x},${o.z} from ${from}: ${close.toFixed(1)} m`);
  }
  check(touched === 3 * spots.length && least > 1.7 && jump < 0.6, 'and stays out of the stone when it is squeezed against it', `${touched} of ${3 * spots.length} squeezed, ${least.toFixed(2)} m from stone at least, at most ${jump.toFixed(2)} m in a step. Slipped past: ${missed.join('; ') || 'none'}`);
}
{ // Left alone for a quarter of an hour
  const sim = await createSim({ seed: 5 }), home = sim.state().game.rafts; let away = 0;
  for (let i = 0; i < 60 * 900; i++) { sim.step({}); if (i % 60 === 0) sim.state().game.rafts.forEach((r, k) => { away = Math.max(away, far(r, home[k])); }); }
  check(away > 5 && away < 45, 'rafts drift, and not away', `${away.toFixed(0)} m in 15 minutes`);
}
{ // How long, and how hard
  const [quick, careful] = await Promise.all([play({ late: 12 }, STORMS), play({ late: 15, careful: true }, STORMS)]);
  const all = [...quick.times, ...careful.times].sort((a, b) => a - b);
  check(at(all, 0.5) > 135 && at(all, 0.5) < 200 && all[0] > 110, 'a run takes two and a half minutes for somebody who sees every light', `${all[0].toFixed(0)} to ${all[all.length - 1].toFixed(0)} s, half of them under ${at(all, 0.5).toFixed(0)}`);
  check(quick.times.length >= 0.65 * STORMS && careful.times.length >= 0.8 * STORMS && !quick.long.length && !careful.long.length, 'most runs can be won, and care pays', `quick ${quick.times.length}, careful ${careful.times.length} of ${STORMS}`);
}
{ // The recorded run
  const rec = JSON.parse(readFileSync(new URL('../replays/rescue.json', import.meta.url))), run = async () => {
    const sim = await createSim(rec), p = createPlayer(rec); let all = '';
    for (let e, i = 0; (e = p.next()); i++) { sim.step(e); if (i % 97 === 0) all += JSON.stringify(sim.state().game); }
    return [p.same(sim), sim.state().game, all];
  };
  const [a, b] = [await run(), await run()];
  check(a[0] && b[0] && a[1].phase === 'won' && a[2] === b[2] && a[2].length > 1000, 'replays/rescue.json brings the whole run back, rafts and all', `won in ${a[1].time.toFixed(2)} s`);
}
{ // Kept on this computer
  const shelf = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), m }; }, box = shelf();
  let s = createStore(box);
  const first = [s.best(1), s.finish(1, 180.5), s.finish(1, 190), s.finish(1, 180.5), s.finish(1, 170.25), s.finish(2, 200)];
  s.set('volume', 0.25); s.set('graphics', 'low');
  s = createStore(box);
  check(first.join() === ',true,false,false,true,true' && s.best(1) === 170.25 && s.best(2) === 200 && s.settings.volume === 0.25 && s.settings.graphics === 'low' && s.settings.shake === 0.7, 'best times and settings are kept, and only a better time counts');
  const odd = ['{', 'null', '[]', '7', '{"settings":{"volume":9,"shake":"x","graphics":"ultra"},"best":{"1":"fast","2":-4,"3":null}}', '{"settings":null,"best":null}'].map((t) => { const b = shelf(); b.setItem('grey-harbour', t); return createStore(b); });
  check(odd.every((o) => o.settings.volume === 0.7 && o.settings.shake === 0.7 && o.settings.graphics === 'high' && [1, 2, 3].every((n) => o.best(n) === null)), 'nonsense in the storage does no harm');
  const none = createStore(null), full = createStore({ getItem: () => null, setItem() { throw new Error('full'); } });
  none.set('volume', 0.1); full.set('volume', 0.1);
  check(none.finish(1, 100) && full.finish(1, 100) && full.best(1) === 100 && createStore(null, true).settings.shake === 0, 'no storage, a full one, and a system that asks for less motion');
  check([[0, '0:00.0'], [59.99, '0:59.9'], [60, '1:00.0'], [187.4667, '3:07.4'], [600.1, '10:00.1'], [3725, '62:05.0']].every(([t, w]) => clock(t) === w), 'the clock', clock(187.4667));
}
{ // A menu takes the keys away from the boat
  const page = new EventTarget(), keys = createKeyboard(page), press = (type, code) => { const e = Object.assign(new Event(type, { cancelable: true }), { code }); page.dispatchEvent(e); return e.defaultPrevented; };
  press('keydown', 'KeyW'); keys.listen(false); const held = keys.read().throttle, taken = press('keydown', 'ArrowDown'), shut = keys.read();
  keys.listen(true); const back = press('keydown', 'KeyS'), now = keys.read(); keys.reset(); const r = [keys.read().reset, keys.read().reset];
  check(held === 0 && !taken && shut.throttle === 0 && back && now.throttle === -1 && r.join() === 'true,false', 'keys go to the menu while one is open, and nothing stays pressed');
}
{ // Slaps
  const count = async (boat, heading) => {
    const sim = await createSim({ seed: 4, boat }), jolt = createJolt(), go = pilot(() => ({ heading, throttle: 1 })); let n = 0, hard = 0, most = 0, ok = true;
    for (let i = 0; i < 3600; i++) { sim.step(boat ? go(sim.state()) : {}); const h = jolt.step(sim), a = jolt.at(i / 60, 1); if (h) n++; hard = Math.max(hard, h); most = Math.max(most, Math.abs(a.x), Math.abs(a.y), Math.abs(a.roll)); ok &&= Object.values(jolt.at(i / 60, 0)).every((v) => v === 0) && h >= 0 && h <= 1; }
    return { n, hard, most, ok };
  };
  const calm = await count(undefined), storm = await count({ x: 0, z: -1400, heading: -0.21 }, -0.21);
  check(calm.n === 0 && storm.n > 8 && storm.n < 60 && storm.hard > 0.5 && storm.most < 0.05 && calm.ok && storm.ok, 'the hull slaps in a head sea and not in the harbour, and shake 0 is none at all', `${storm.n} in a minute, hardest ${storm.hard.toFixed(2)}, picture thrown by ${(storm.most * 57.3).toFixed(1)}° at most`);
}
{ // What is said to the player
  const s = (over, game) => ({ capsized: false, held: false, boat: { x: 0, z: -200, heading: 0, roll: 0, speed: 0 }, ...over, game: { phase: 'running', time: 60, rescued: 0, rafts: [0, 1, 2].map((id) => ({ id, x: 100 * id + 60, z: -200, rescued: false, boarding: 0 })), ...game } });
  const raftAt = (x, boarding = 0) => ({ rafts: [{ id: 0, x, z: -200, rescued: false, boarding }, { id: 1, x: 200, z: -200, rescued: true, boarding: 1 }, { id: 2, x: 300, z: -200, rescued: false, boarding: 0 }] });
  const said = [hint(s(), null), hint(s({}, { time: 3 }), null), hint(s({ boat: { x: 0, z: -200, heading: 0, roll: 0, speed: 6 } }, raftAt(22)), null), hint(s({}, raftAt(8)), null), hint(s({ held: true }, raftAt(8, 0.4)), null), hint(s({ pulled: true }, raftAt(8, 0.4)), null), hint(s({}, raftAt(80)), 1), hint(s({ boat: { x: 0, z: -200, heading: 3, roll: 0.4, speed: 9 } }), null), hint(s({ capsized: true }), null), hint(s({}, { phase: 'won', time: 170 }), null)];
  const want = [/^$/, /beyond the breakwater/, /slowly/, /Too fast/, /1 of 3/, /Engine off/, /Two rafts to go/, /Ease off/, /^$/, /home in 2:50\.0/];
  check(want.every((w, i) => w.test(said[i])), 'the words fit the moment', said.filter((v, i) => !want[i].test(v)).join(' | '));
}
{ // What stands over the sea grows with the window, and is never smaller than it is at 900x500
  const css = readFileSync(new URL('../page.css', import.meta.url), 'utf8'), unit = /--u: *([^;]+);/.exec(css)?.[1], sizes = { '#time': 30, '#compass span': 15, '#say': 19, '#speed': 24 };
  const u = (w, h) => (unit ? new Function('min', 'max', 'return ' + unit.replace(/100vw/g, w).replace(/100vh/g, h).replace(/px/g, ''))(Math.min, Math.max) : NaN);
  const grows = Object.entries(sizes).filter(([name, size]) => !new RegExp(`^${name} \\{[^}]*font-size: calc\\(${size} \\* var\\(--u\\)\\)`, 'm').test(css)).map(([name]) => name);
  check(grows.length === 0 && u(900, 500) === 1 && u(700, 400) === 1 && u(1920, 1080) > 1.8 && u(1920, 1080) <= 1080 / 500, 'timer, compass, speed and hints grow with the window', `${u(1920, 1080).toFixed(2)} times as large at 1920x1080. ${grows.length ? 'do not grow: ' + grows.join() : ''}`);
}
console.log(failed ? `${failed} FAILED` : 'all passed');
process.exit(failed ? 1 : 0);
