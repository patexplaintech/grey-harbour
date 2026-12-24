// Everything that can be checked without a browser. node test/run.mjs
import { readdirSync, readFileSync } from 'node:fs';
import { createSim } from '../sim.mjs';
import { createSea } from '../waves.mjs';
import { createPlayer, createRecorder, ending } from '../record.mjs';
import { createKeyboard, layerKey } from '../input.mjs';
import { LEAST, createPacer } from '../pace.mjs';
import { START } from '../world.mjs';
import { TOUR, pilot, route } from './pilot.mjs';
import { gap, impact, worldsFreed } from './stone.mjs';

let failed = 0;
const check = (ok, name, detail = '') => { if (!ok) failed++; console.log(ok ? 'ok  ' : 'FAIL', name, detail); };
const OPEN = { x: 0, z: -1400, heading: 0 }, finite = (b) => Object.values(b).every(Number.isFinite);

{ // The sea
  const heights = [];
  for (let seed = 1; seed <= 20; seed++) {
    const sea = createSea(seed);
    let hi = 0, lo = 0, last = 0;
    for (let t = 0; t < 900; t += 0.1) {
      const h = sea.height(40, -300, t);
      if (last < 0 && h >= 0) { heights.push(hi - lo); hi = lo = 0; }
      hi = Math.max(hi, h); lo = Math.min(lo, h); last = h;
    }
  }
  heights.sort((a, b) => a - b);
  const at = (p) => heights[Math.floor(p * (heights.length - 1))];
  check(at(1) < 4.6 && at(0.99) > 3.5, 'waves up to about 4 m', `median ${at(0.5).toFixed(2)}, 1 in 100 ${at(0.99).toFixed(2)}, tallest of ${heights.length} ${at(1).toFixed(2)}`);
}
{ // The shape of the API
  const sim = await createSim({ seed: 1 }), s = sim.state();
  check(Object.keys(s).join() === 't,boat,capsized,obstacles,game' && Object.keys(s.boat).join() === 'x,y,z,heading,roll,pitch,speed', 'state() has the agreed fields');
  check(s.obstacles.length >= 4 && s.obstacles.every((o) => (o.r > 0) !== (o.hx > 0 && o.hz > 0 && Number.isFinite(o.heading))), 'obstacles are circles and boxes');
  for (const bad of [undefined, {}, { throttle: NaN, steer: NaN }, { throttle: 99, steer: -99 }]) sim.step(bad);
  check(finite(sim.state().boat) && Math.abs(sim.state().t - 4 / 60) < 1e-12, 'odd inputs do no harm, a step is 1/60 s');
}
{ // Which way is which. Measured against a boat nobody touches in the same sea: the waves alone can carry it 3 m.
  let right = 0, left = 0, ahead = 0, astern = 0;
  for (let seed = 1; seed <= 8; seed++) {
    let idle;
    for (const [steer, throttle] of [[0, 0], [1, 1], [-1, 1], [0, 1], [0, -1]]) {
      const sim = await createSim({ seed, boat: OPEN });
      for (let i = 0; i < 240; i++) sim.step({ throttle, steer });
      const b = sim.state().boat;
      idle ??= b;
      if (steer > 0 && b.heading > idle.heading + 0.4) right++;
      if (steer < 0 && b.heading < idle.heading - 0.4) left++;
      if (!steer && throttle > 0 && b.z < idle.z - 6) ahead++;
      if (!steer && throttle < 0 && b.z > idle.z + 3) astern++;
    }
  }
  check(right === 8 && left === 8 && ahead === 8 && astern === 8, 'all four controls do what they say', `${right} ${left} ${ahead} ${astern} of 8`);
}
{ // It floats on that water
  let worst = 0, sum = 0, n = 0;
  for (let seed = 1; seed <= 10; seed++) {
    const sim = await createSim({ seed, boat: OPEN });
    for (let i = 0; i < 3600; i++) {
      sim.step({});
      const b = sim.state().boat, d = Math.abs(b.y - sim.waterHeight(b.x, b.z) - 0.4);
      if (i > 120) { worst = Math.max(worst, d); sum += d; n++; }
    }
  }
  check(sum / n < 0.25 && worst < 1.3, 'an idle boat stays on the surface', `off by ${(sum / n).toFixed(2)} m on average, ${worst.toFixed(2)} at worst`);
}
{ // Stone, rammed from all sides. Each boat is steered at a place on the stone, and only one that touches it is a ram.
  let deep = 0, broken = 0, high = 0, pinned = 0, over = 0;
  const RAMS = [], hits = [], missed = [], stuck = [];
  for (const a of [-1, -0.4, 0, 0.4, 1]) {
    RAMS.push(['wall, harbour side', { x: -70, z: -40, heading: a }, [-70 + 26.5 * Math.tan(a), -66.5]]);
    RAMS.push(['wall, sea side', { x: -80, z: -110, heading: Math.PI + a }, [-80 - 36.5 * Math.tan(a), -73.5]]);
    RAMS.push(['wall end', { x: a < 0 ? -5 : 11, z: -70 + 4 * a, heading: (a < 0 ? -1 : 1) * Math.PI / 2 }, [a < 0 ? -24 : 30, -70 + 3 * a]]);
    RAMS.push(['rock', { x: 62 - 40 * Math.sin(a * 3), z: -138 + 40 * Math.cos(a * 3), heading: a * 3 }, [62, -138]]);
  }
  for (const [what, boat, [x, z]] of RAMS) {
    for (let seed = 1; seed <= 4; seed++) {
      const sim = await createSim({ seed, boat }), aim = pilot(({ boat: b }) => ({ heading: Math.atan2(x - b.x, b.z - z), throttle: 1 }));
      const who = `${what} from ${boat.x.toFixed(0)},${boat.z.toFixed(0)} seed ${seed}`;
      // One step. Returns whether boat and stone pushed on each other in it.
      const go = (input) => {
        sim.step(input);
        const b = sim.state().boat;
        if (!finite(b)) broken++;
        deep = Math.max(deep, -gap(sim)); high = Math.max(high, b.y);
        return impact() > 0;
      };
      let hit = false, speed = 0;
      for (let i = 0; i < 60 * 20 && !hit && !sim.state().capsized; i++) { speed = sim.state().boat.speed; hit = go(aim(sim.state())); }
      if (!hit) { missed.push(who); continue; }
      hits.push(speed);
      for (let i = 0; i < 60 * 6; i++) go({ throttle: 1 });
      // Many have slid along or past the stone by now. The ones that still lie against it must get off by the engine:
      // the waves alone carry a boat up to 11 m astern in these ten seconds.
      const lies = gap(sim) < 0.3 && Math.abs(sim.state().boat.speed) < 2 && !sim.state().capsized;
      let astern = 0;
      for (let i = 0; i < 60 * 10; i++) { go({ throttle: -1 }); astern -= sim.state().boat.speed / 60; }
      if (sim.state().capsized) over++;
      if (!lies) continue;
      pinned++;
      if (sim.state().capsized || astern < 14 || gap(sim) < 1) stuck.push(`${who} (${astern.toFixed(0)} m astern)`);
    }
  }
  hits.sort((a, b) => a - b);
  const n = hits.length, all = n + missed.length;
  check(n === all && hits[0] > 1, 'every ram touches the stone', `${n} of ${all}, at ${hits[0].toFixed(1)} to ${hits[n - 1].toFixed(1)} m/s, half of them over ${hits[n >> 1].toFixed(1)}. Missed: ${missed.join(', ') || 'none'}`);
  check(deep < 0.3 && broken === 0, 'the boat does not go into the stone', `${n} rams, deepest ${deep.toFixed(2)} m, highest boat ${high.toFixed(1)} m`);
  check(pinned >= 40 && stuck.length < pinned * 0.1, 'a boat that lies against the stone can back away', `${pinned - stuck.length} of ${pinned}, the other ${n - pinned} had slid off. Not: ${stuck.join(', ') || 'none'}. Capsized at the end: ${over} of ${n}`);
}
{ // Thrown against the sea side of the wall, then driving off
  let free = 0, over = 0, deep = 0, thrown = 0;
  for (let seed = 1; seed <= 12; seed++) {
    const sim = await createSim({ seed, boat: { x: -70, z: -78, heading: Math.PI / 2 } });
    const go = pilot(() => ({ heading: -0.2, throttle: 1 }));
    let touched = false;
    for (let i = 0; i < 3600; i++) {
      sim.step(i < 1200 ? {} : go(sim.state()));
      deep = Math.max(deep, -gap(sim));
      if (i < 1200 && impact() > 0) touched = true;
    }
    if (touched) thrown++;
    if (sim.state().capsized) over++;
    else if (touched && sim.state().boat.z < -100) free++;
  }
  check(thrown === 12 && free >= 9 && deep < 0.3, 'a boat thrown against the wall can drive off it', `${thrown} of 12 hit the wall, ${free} free, ${over} capsized, deepest ${deep.toFixed(2)} m`);
}
{ // A whole trip: out, round and home
  for (const [who, late] of [['a quick player', 12], ['a slow player', 24]]) {
    let home = 0, over = 0, time = 0;
    const N = 40;
    for (let seed = 1; seed <= N; seed++) {
      const sim = await createSim({ seed }), go = route(TOUR, 1, late);
      while (!go.done() && !sim.state().capsized && sim.state().t < 240) sim.step(go(sim.state()));
      if (go.done()) { home++; time += sim.state().t; } else if (sim.state().capsized) over++;
    }
    check(home >= N * 0.7 && home < N, `most trips of ${who} come home, not all`, `${home} of ${N} home in ${(time / home).toFixed(0)} s on average, ${over} capsized`);
  }
}
{ // R, over and over
  const sim = await createSim({ seed: 4 }), before = worldsFreed();
  for (let i = 0; i < 3000; i++) { sim.step({ reset: true }); sim.step({ throttle: 1 }); }
  const freed = worldsFreed() - before;
  check(finite(sim.state().boat) && freed === 3000, '3000 resets leave no old world behind', `${freed} given back`);
}
{ // Capsizing and R
  let sim, seed = 0;
  do {
    sim = await createSim({ seed: ++seed, boat: { ...OPEN, heading: 2.1 } });
    const go = pilot(() => ({ heading: 2.1, throttle: 1 }));
    for (let i = 0; i < 7200 && !sim.state().capsized; i++) sim.step(go(sim.state()));
  } while (!sim.state().capsized && seed < 40);
  check(sim.state().capsized && Math.abs(sim.state().boat.roll) > 1.4, 'a badly taken wave can capsize it', `seed ${seed} at ${sim.state().t.toFixed(0)} s`);
  let over = 0;
  for (let i = 0; i < 1800; i++) { sim.step({ throttle: 1 }); over += sim.state().capsized; }
  check(over > 1500, 'and it stays over', `${over} of 1800 steps`);
  sim.step({ reset: true });
  let b = sim.state().boat;
  check(!sim.state().capsized && b.x === OPEN.x && b.z === OPEN.z && Math.abs(b.roll) < 0.01, 'R puts it back on its start, upright');
  for (let i = 0; i < 300; i++) sim.step({ throttle: 1 });
  check(sim.state().boat.speed > 5, 'and it drives again', sim.state().boat.speed.toFixed(1) + ' m/s');
}
{ // A new game must not begin with an accident
  let calm = 0, moved = 0;
  for (let seed = 1; seed <= 40; seed++) {
    const sim = await createSim({ seed });
    let worst = 0;
    for (let i = 0; i < 1800; i++) {
      sim.step({});
      worst = Math.max(worst, Math.abs(sim.state().boat.roll), Math.abs(sim.state().boat.pitch));
      moved = Math.max(moved, Math.hypot(sim.state().boat.x - START.x, sim.state().boat.z - START.z));
    }
    if (worst < 0.5) calm++;
  }
  check(calm === 40, 'half a minute at the start without touching a key is safe', `${calm} of 40, drifts at most ${moved.toFixed(0)} m`);
}
{ // The same every time
  const play = async (r) => { const s = await createSim(r), p = createPlayer(r); for (let e; (e = p.next());) s.step(e); return p.same(s); };
  const go = () => { let a = 7; return () => { a = (a * 16807) % 2147483647; return { throttle: a % 3 - 1, steer: (a >> 4) % 3 - 1, reset: a % 40 === 0 }; }; };
  const sim = await createSim({ seed: 9 }), rec = createRecorder(sim), keys = go();
  let input, resets = 0;
  for (let i = 0; i < 9000; i++) {
    if (i % 23 === 0) input = keys();
    const one = { ...input, reset: input.reset && i % 23 === 0 };
    sim.step(one); rec.add(one); resets += one.reset;
  }
  const saved = JSON.parse(JSON.stringify(rec.save()));
  check(resets >= 5 && await play(saved), 'a replay with resets ends to the last bit where it was recorded', `${resets} resets, ${JSON.stringify(saved.end)}`);

  // It must also say no. Each part of the recording is spoilt in turn.
  const wrong = {}, spoil = (what, change) => { change(wrong[what] = structuredClone(saved)); };
  spoil('no end', (r) => { delete r.end; });
  spoil('end null', (r) => { r.end = null; });
  spoil('end empty', (r) => { r.end = {}; });
  spoil('another seed', (r) => { r.seed++; });
  spoil('another start', (r) => { r.boat.x += 1; });
  spoil('the last input gone', (r) => { r.inputs.pop(); });
  spoil('the last input steers the other way', (r) => { const e = r.inputs[r.inputs.length - 1]; e[2] = e[2] ? -e[2] : 1; });
  for (const k of Object.keys(ending(sim))) {
    spoil('end.' + k + ' changed', ({ end }) => { end[k] = k === 'capsized' ? !end[k] : end[k] + 1e-9; });
    spoil('end.' + k + ' gone', ({ end }) => { delete end[k]; });
  }
  const taken = [];
  for (const [what, r] of Object.entries(wrong)) if (await play(r)) taken.push(what);
  const count = Object.keys(wrong).length;
  check(taken.length === 0, 'a wrong recording is refused', `${count - taken.length} of ${count}. Accepted: ${taken.join(', ') || 'none'}`);

  check((await createSim({ seed: 10 })).waterHeight(5, -300) !== (await createSim({ seed: 9 })).waterHeight(5, -300), 'another seed is another sea');
  const files = readdirSync(new URL('../replays', import.meta.url)), read = (file) => JSON.parse(readFileSync(new URL('../replays/' + file, import.meta.url)));
  check(['beamsea', 'following', 'headsea', 'ram', 'tour'].every((name) => files.includes(name + '.json')), 'all five recordings are there');
  for (const file of files) check(await play(read(file)), 'replays/' + file + ' still ends where it was recorded');
  const ram = read('ram.json'), s = await createSim(ram), p = createPlayer(ram);
  let touching = 0;
  for (let e; (e = p.next());) { s.step(e); if (impact() > 0) touching++; }
  check(touching > 0, 'replays/ram.json really rams', `touches the stone in ${touching} steps`);
}
{ // The keyboard
  const page = new EventTarget(), keys = createKeyboard(page), seen = [];
  const press = (type, code, more) => page.dispatchEvent(Object.assign(new Event(type, { cancelable: true }), { code }, more));
  const read = () => { const k = keys.read(); seen.push([k.throttle, k.steer, k.reset].join()); };
  press('keydown', 'KeyW'); press('keydown', 'ArrowRight'); read();
  press('keydown', 'ArrowUp'); press('keyup', 'KeyW'); read();   // two keys for one thing: the other still holds
  press('keyup', 'ArrowUp'); read();                              // let go
  press('keydown', 'KeyA'); read();                               // opposites cancel
  press('keyup', 'ArrowRight'); press('keydown', 'KeyS'); read();
  press('blur'); read();                                          // focus lost: nothing stays pressed
  press('keydown', 'KeyR'); press('keydown', 'KeyR', { repeat: true }); read(); read();  // one press, one reset
  press('keydown', 'KeyR', { metaKey: true }); read();            // reloading the page is not R
  check(seen.join(' ') === '1,1,false 1,1,false 0,1,false 0,0,false -1,-1,false 0,0,false 0,0,true 0,0,false 0,0,false', 'keyboard', seen.join(' '));
}
{ // The layer keys
  const got = ['Digit1', 'Digit6', 'Numpad3', 'Digit7', 'Digit0', 'KeyW'].map((code) => layerKey({ code }));
  check(got.join() === '0,5,2,-1,-1,-1' && layerKey({ code: 'Digit1', repeat: true }) === -1 && layerKey({ code: 'Digit1', metaKey: true }) === -1, 'keys 1 to 6 are the layers', got.join());
}
{ // Fewer pixels under load, and all of them back afterwards
  let scale = 1, changes = 0;
  const pace = createPacer(1, (s) => { scale = s; changes++; }), run = (ms, secs) => { for (let i = 0; i < secs * 1000 / ms; i++) pace(ms); };
  run(16.7, 60); const steady = changes;
  run(40, 30); const low = scale;
  run(16.7, 120);
  check(steady === 0 && low === LEAST && scale === 1, 'the resolution goes down under load and comes back', `${low}, then ${scale}`);
  changes = 0;
  // A machine that can only do it at less than full size must not swing all the time.
  for (let i = 0; i < 60 * 300; i++) pace(scale > 0.8 ? 24 : 16.7);
  check(changes <= 24, 'and does not swing to and fro', `${changes} changes in 5 minutes on a slow machine`);
}
console.log(failed ?`${failed} FAILED` : 'all passed');
process.exit(failed ? 1 : 0);
