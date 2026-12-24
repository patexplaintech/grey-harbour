// The page. Physics at a fixed 60 Hz, picture whenever the screen wants one.
// ?seed=n  ?boat=x,z,heading  ?replay=file  ?capture=1  ?check=1 (compare the drawn sea with the physics)
// ?layers=digits (show only these layers)  ?cost=1 (how long a frame takes the graphics chip)
// ?title=1 or 0 (begin with the title or at sea)  ?from=s (go on to this second first)  ?graphics=low|medium|high
// ?hands=... (test/hands.mjs plays the person at the keys)  ?sounds=1 (test/soundcheck.mjs listens to every sound)
import * as THREE from 'three';
import { createSim, DT } from './sim.mjs';
import { createChase } from './camera.mjs';
import { createKeyboard, layerKey } from './input.mjs';
import { createPlayer, createRecorder } from './record.mjs';
import { LAYERS, createView, loadBoat } from './view.mjs';
import { between } from './crew.mjs';
import { createJolt } from './jolt.mjs';
import { createScreens } from './screens.mjs';
import { createSound } from './sound.mjs';
import { createStore } from './store.mjs';
import { lightning } from './light.mjs';
import { shelter } from './waves.mjs';

// Turns of the propeller a second at full throttle. Slow for a real one, but four blades any faster seem to stand still.
const TURNS = 3.5;
const TITLE_FOR = 110;  // seconds until the boat on the title has drifted so far that it is put back

const query = new URLSearchParams(location.search);
const [note, layer] = ['note', 'layer'].map((id) => document.getElementById(id));

async function start() {
  const file = query.get('replay'), capture = query.get('capture') === '1';
  let recording = null;
  if (file) {
    const res = await fetch(file);
    if (!res.ok) throw new Error('cannot read ' + file + ' (' + res.status + ')');
    recording = await res.json();
  }
  const [x, z, heading] = (query.get('boat') || '').split(',').map(Number), place = query.has('boat') ? { x, z, heading: heading || 0 } : undefined;
  let seed = recording ? recording.seed : query.has('seed') ? Number(query.get('seed')) || 0 : 1;

  let storage = null;
  try { storage = localStorage; } catch { /* switched off */ }
  const store = createStore(storage, matchMedia('(prefers-reduced-motion: reduce)').matches), { settings } = store;
  const level = query.get('graphics') || settings.graphics;
  const keys = createKeyboard(window), jolt = createJolt(), sound = createSound(settings.volume);

  // A storm: its sea, its boat, and what belongs to them.
  let sim, recorder, chase, player;
  async function storm(n) {
    const made = await createSim(recording ? { seed, boat: recording.boat } : { seed: n, boat: place });
    sim?.free();
    seed = n; window.sim = sim = made;
    recorder = createRecorder(sim); chase = createChase(sim.sea); player = recording && createPlayer(recording);
  }
  await storm(seed);
  const view = createView(document.getElementById('view'), capture, await loadBoat(), seed, level);
  if (query.has('layers')) LAYERS.forEach((_, i) => view.show(i, query.get('layers').includes(i + 1)));

  // title: the boat lies in the harbour behind the menu. run: somebody drives. pause: all stands still. over: home.
  let mode = 'run', fresh = true;
  let before, now, shaft = 0, finished = false, emptied = null, seen = 0, held = 0, overFor = 0;
  const eye = { x: 0, y: 0, z: 0 }, look = { x: 0, y: 0, z: 0 };

  // On the title the eye stands on the water behind the boat, with the tower and the way out ahead.
  function titleEye(t) {
    const a = 0.05 * Math.sin(t * 0.11);
    Object.assign(eye, { x: -49 + 26 * a, y: 2.5 + 0.2 * Math.sin(t * 0.17), z: 16 }); Object.assign(look, { x: -32 + 10 * a, y: 5.4, z: -30 });
  }
  function nearest({ boat: b, game: g }) {
    let least = 60, raft = null;
    for (const r of g.rafts) { const d = Math.hypot(r.x - b.x, r.z - b.z); if (!r.rescued && d < least) { least = d; raft = r; } }
    return raft;
  }
  const follow = (dt) => {
    const s = sim.state();
    if (dt) chase.update(s.boat, s.t, dt, nearest(s)); else chase.snap(s.boat, s.t);
    if (mode === 'title') titleEye(s.t); else { Object.assign(eye, chase.eye); Object.assign(look, chase.look); }
  };
  // The last two steps, to draw between them.
  const snapshot = () => ({ t: sim.state().t, ...sim.pose(), helm: sim.drive().helm, shaft, eye: { ...eye }, look: { ...look }, rafts: sim.rafts.map((r) => ({ ...r })) });
  function cut() {
    follow(0); jolt.cut(); before = now = snapshot(); view.cut(seed);
    emptied = null; seen = held = overFor = 0; fresh = true;
    screens.cut();
  }

  function tick() {
    let input = mode !== 'run' ? {} : player ? player.next() : keys.read();
    if (!input) {
      if (!finished) {
        finished = player.same(sim) ? 'End of replay, same as the recording' : 'End of replay, NOT the same as the recording';
        if (!player.same(sim)) console.error('replay ended in a different place from the recording');
        note.textContent = finished;
      }
      input = {};
    }
    if (mode === 'title' && sim.state().t > TITLE_FOR && sim.state().t % TITLE_FOR < DT) input = { reset: true };
    sim.step(input);
    if (!player) recorder.add(input);
    if (input.reset) { if (mode === 'over') to('run'); cut(); return; }
    follow(DT); view.step(sim, DT);
    shaft += sim.drive().engine * TURNS * 2 * Math.PI * DT;
    before = now; now = snapshot();
    hear(sim.state(), jolt.step(sim));
  }

  // What the last step was heard and felt like, and whether the run has come further.
  const w = {};
  function hear(s, hit) {
    const { t, boat: b, game: g } = s;
    if (hit) sound.slap(hit, t);
    const l = lightning(seed, t);
    if (before.t < l.at && l.at <= t) { const near = (l.power - 0.35) / 0.65; sound.thunder(near, 5 - 3.8 * near, Math.round(l.at * 60)); }
    overFor = sim.lost() ? overFor + DT : 0;
    held = sim.rafts.some((r) => r.held) ? 0.5 : Math.max(0, held - DT);
    if (emptied !== null) emptied += DT;
    if (g.rescued > seen) { seen = g.rescued; emptied = 0; sound.bell(); }
    if (g.phase !== 'won' || !fresh || mode !== 'run') return;
    fresh = false; sound.horn();
    if (player) return;
    const best = store.best(seed), record = !place && store.finish(seed, g.time);
    screens.result(g.time, best, record); screens.storm(seed, store.best(seed));
    to('over');
  }
  function hum() {
    const s = sim.state(), { engine } = sim.drive();
    sim.sea.sample(s.boat.x, s.boat.z, s.t, w);
    sound.update({ engine: Math.abs(engine), dead: s.capsized, speed: s.boat.speed, afloat: sim.afloat(), open: shelter(s.boat.x, s.boat.z), crest: w.b, t: s.t });
  }

  const p = new THREE.Vector3(), q = new THREE.Quaternion(), q1 = new THREE.Quaternion(), from = new THREE.Vector3(), at = new THREE.Vector3();
  function draw(a) {
    const t = before.t + (now.t - before.t) * a, mix = (k) => before[k] + (now[k] - before[k]) * a;
    p.lerpVectors(before.p, now.p, a);
    q.copy(before.q).slerp(q1.copy(now.q), a);
    from.lerpVectors(before.eye, now.eye, a); at.lerpVectors(before.look, now.look, a);
    chase.keepDry(from, t);
    view.draw(sim.sea, t, p, q, from, at, mix('helm'), mix('shaft'), between(before.rafts, now.rafts, a), mode === 'title' ? null : jolt.at(t, settings.shake));
    screens.draw({ ...sim.state(), capsized: sim.lost(), held: held > 0, pulled: sim.rafts.some((r) => r.pulled), overFor }, emptied, mode === 'run');
  }

  // From one mode to another. Whatever is shown over the sea takes the keys away from the boat.
  let stale = true;
  function to(next) {
    mode = next; stale = true;
    keys.listen(next === 'run');
    screens.open(next === 'run' ? null : next);
    if (next === 'pause') sound.hush();
  }
  const act = {
    async start() { sound.wake(); await storm(seed); to('run'); cut(); },
    async again() {
      sound.wake();
      // A replay begins again from its first step.
      if (player) { await storm(seed); finished = false; note.textContent = ''; cut(); return; }
      if (mode !== 'run') to('run');
      keys.reset();
    },
    resume() { sound.wake(); to('run'); },
    async storm() { await storm(seed + 1); screens.storm(seed, store.best(seed)); cut(); },
    async next() { await storm(seed + 1); screens.storm(seed, store.best(seed)); await act.start(); },
    async title() { sound.wake(); await storm(seed); to('title'); cut(); },
    save() {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([JSON.stringify(recorder.save())], { type: 'application/json' }));
      a.download = 'replay-seed' + sim.seed + '.json';
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    },
  };
  const screens = createScreens(document, act);
  screens.storm(seed, store.best(seed));
  screens.settings(settings, (name, value) => {
    store.set(name, value); stale = true;
    if (name === 'volume') sound.volume(value);
    if (name === 'graphics') view.setLevel(value);
  });
  const pause = () => { if (mode === 'run' && !player) to('pause'); };

  window.recording = () => recorder.save();
  addEventListener('keydown', (e) => {
    if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    if (mode !== 'pause') sound.wake();
    if (e.code === 'Escape' || e.code === 'KeyP') {
      if (screens.back()) return;
      if (mode === 'pause') act.resume(); else pause();
    } else if (e.code === 'KeyR' && (player || mode === 'pause' || mode === 'over') && screens.now() !== 'settings') act.again();
  });
  // Sound begins with the first key or click, whatever is open.
  addEventListener('pointerdown', () => { if (mode !== 'pause') sound.wake(); });
  // Nobody is at the wheel when the window is not in front.
  if (!capture) {
    addEventListener('blur', pause);
    document.addEventListener('visibilitychange', () => { if (document.hidden) { pause(); sound.hush(); } else if (mode !== 'pause' && sound.state() !== 'none') sound.wake(); });
  }
  addEventListener('resize', () => { stale = true; });
  document.getElementById('view').addEventListener('webglcontextlost', () => { pause(); note.textContent = 'The graphics chip has dropped the picture. Please reload the page'; });
  // 1 to 6 switch a layer of the picture on and off.
  let told = 0;
  addEventListener('keydown', (e) => {
    const i = mode === 'run' ? layerKey(e) : -1;
    if (i < 0) return;
    view.show(i, !view.on[i]);
    layer.textContent = `${i + 1} ${LAYERS[i]}: ${view.on[i] ? 'on' : 'off'}`; layer.hidden = false;
    clearTimeout(told); told = setTimeout(() => { layer.hidden = true; }, 1500);
    if (capture) draw(1);
  });

  // The screen caps the frame rate, so the headroom has to be measured: ten frames at once, then wait for the last.
  // Other work on the machine only ever adds time, so `best` is the nearest to what a frame really takes.
  // &without=5 leaves out layer 5 every second time, so that both are measured under the same load.
  function cost() {
    const without = Number(query.get('without')) - 1, times = [[], []], middle = (a) => [...a].sort((p, q) => p - q)[a.length >> 1];
    const gl = view.renderer.getContext(), px = new Uint8Array(4), wait = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    let sum = 0, worst = 0, best = Infinity, n = 0;
    const loop = () => {
      requestAnimationFrame(loop);
      if (without >= 0) view.show(without, n % 2 === 0);
      wait();
      const since = performance.now();
      for (let i = 0; i < 10; i++) { tick(); draw(1); }
      wait();
      const ms = (performance.now() - since) / 10;
      if (n > 3) times[n % 2].push(ms);
      if (++n > 3) { sum += ms; worst = Math.max(worst, ms); best = Math.min(best, ms); }
      window.renderStats = { frames: 10 * n, msPerFrame: sum / Math.max(1, n - 3), best, worst, ...(without >= 0 && { whole: middle(times[0]), without: middle(times[1]) }), ...view.stats() };
    };
    requestAnimationFrame(loop);
  }

  // Straight to sea for tools, replays and measurements. Everybody else begins with the title.
  const measured = query.get('cost') === '1', title = query.has('title') ? query.get('title') === '1' : !(capture || player || measured);
  to(title ? 'title' : 'run'); cut();
  const helper = query.has('hands') && await import('./test/hands.mjs'), hands = helper && helper.createHands(query.get('hands'), { mode: () => mode, sim: () => sim, sound, capture });
  if (hands && query.has('ears')) helper.lendEars(Number(query.get('ears')), hands.stats);
  if (hands && query.has('drive')) await helper.takeWheel(keys, query.get('drive'), createPlayer);
  for (let i = Math.round(60 * (Number(query.get('from')) || 0)); i > 0; i--) tick();
  before = now; note.textContent = finished || '';
  const sea = query.get('check') === '1' && await import('./test/seacheck.mjs'), check = () => { if (sea) { layer.hidden = false; sea.run(view, sim, layer); } };
  draw(1); check();
  if (capture) {
    window.stepFrame = () => { if (hands) hands(); if (mode !== 'pause') { tick(); tick(); } draw(1); check(); };
    return;
  }
  if (measured) { cost(); return; }
  let last = performance.now(), owed = 0, frames = 0;
  const loop = (t) => {
    requestAnimationFrame(loop);
    if (hands) hands();
    window.renderStats = { frames: ++frames, mode, ...hands?.stats, ...view.stats() };
    if (mode === 'pause') { last = t; owed = 0; if (stale) { stale = false; draw(1); } return; }
    // After a pause the sea carries on from where it was.
    owed += Math.min(Math.max(t - last, 0) / 1000, 0.1); view.pace(t - last); last = t;
    while (owed >= DT) { tick(); owed -= DT; if (mode === 'pause') return; }
    hum(); draw(owed / DT);
  };
  requestAnimationFrame(loop);
}

if (query.get('sounds') === '1') import('./test/soundcheck.mjs').then((m) => m.run()).catch((e) => { console.error(e); note.textContent = e.message; });
else start().catch((e) => { console.error(e); note.textContent = 'Could not start: ' + e.message; });
