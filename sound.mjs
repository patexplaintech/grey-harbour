// Every sound, made with Web Audio out of seeded noise and a few oscillators. createVoices() works in any audio context, so
// test/soundcheck.mjs can listen to each one alone. createSound() is what the page uses.
import { clamp, mulberry32 } from './num.mjs';

// One channel of a given length, filled by make(rnd, n, rate).
function buffer(ctx, seconds, seed, make) {
  const n = Math.round(seconds * ctx.sampleRate), b = ctx.createBuffer(1, n, ctx.sampleRate), data = make(mulberry32(seed), n, ctx.sampleRate);
  let top = 0;
  for (const v of data) top = Math.max(top, Math.abs(v));
  b.getChannelData(0).set(data.map((v) => v / (top || 1)));
  return b;
}
// The end runs into the beginning, so that a loop has no click.
function seamless(data, over) {
  const n = data.length - over, out = data.slice(0, n);
  for (let i = 0; i < over; i++) { const k = i / over; out[i] = data[i] * Math.sqrt(k) + data[n + i] * Math.sqrt(1 - k); }
  return out;
}
const white = (rnd, n) => Float32Array.from({ length: n }, () => 2 * rnd() - 1);
function brown(rnd, n) {
  const d = white(rnd, n); let s = 0;
  for (let i = 0; i < n; i++) { s = 0.985 * s + 0.12 * d[i]; d[i] = s; }
  return d;
}
function pink(rnd, n) {
  const d = white(rnd, n); let a = 0, b = 0, c = 0;
  for (let i = 0; i < n; i++) { const w = d[i]; a = 0.99765 * a + w * 0.0990460; b = 0.96300 * b + w * 0.2965164; c = 0.57000 * c + w * 1.0526913; d[i] = a + b + c + w * 0.1848; }
  return d;
}

// only: for the test, 'engine', 'wind', 'rain' or 'sea'. The other lasting sounds are then left out.
export function createVoices(ctx, out, only) {
  const loop = (seconds, make, seed) => buffer(ctx, seconds, seed, (rnd, n, rate) => seamless(make(rnd, n + Math.round(rate / 4), rate), Math.round(rate / 4)));
  const noise = { white: loop(3.1, white, 1), pink: loop(5.3, pink, 2), brown: loop(7.7, brown, 3) };
  // Rain on the roof of the wheelhouse: single drops, each a short ring.
  noise.drops = loop(4.3, (rnd, n, rate) => {
    const d = new Float32Array(n);
    for (let k = 0; k < 230 * n / rate; k++) {
      const at = Math.floor(rnd() * n), f = 900 + 2600 * rnd(), loud = 0.15 + 0.85 * rnd() ** 4, dies = 200 + 500 * rnd(), long = Math.min(n - at, Math.round(rate * 0.02));
      for (let i = 0; i < long; i++) d[at + i] += loud * Math.exp(-i / rate * dies) * Math.sin(i / rate * f * 6.283);
    }
    return d;
  }, 4);

  const gain = (value, to) => { const g = ctx.createGain(); g.gain.value = value; g.connect(to); return g; };
  const filter = (type, f, q, to) => { const b = ctx.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; b.connect(to); return b; };
  const nowhere = ctx.createGain(), into = (kind) => (only && only !== kind ? nowhere : out);
  const play = (buf, to, looped = true, at = 0) => { const s = ctx.createBufferSource(); s.buffer = buf; s.loop = looped; s.connect(to); if (looped) s.start(0, at % buf.duration); return s; };
  const glide = (param, value, slow = 0.09) => param.setTargetAtTime(value, ctx.currentTime, slow);

  // The engine. One turn of the wave is one working cycle of six cylinders that are not quite alike, so the beat of the
  // firing has a lope in it. Two of them a hair apart, and the clatter of the valves on top.
  const engine = gain(0, into('engine')), body = filter('lowpass', 260, 0.8, engine), box = filter('peaking', 115, 1.1, body); box.gain.value = 7;
  const rnd = mulberry32(5), N = 64, re = new Float32Array(N), im = new Float32Array(N);
  for (let k = 1; k < N; k++) { const fires = k % 6 === 0 ? 1 : k % 3 === 0 ? 0.32 : 0.10, a = fires * Math.pow(k / 6, -0.75) * (0.7 + 0.6 * rnd()), p = 6.283 * rnd(); re[k] = a * Math.cos(p); im[k] = a * Math.sin(p); }
  const wave = ctx.createPeriodicWave(re, im), turning = [1, 1.007].map((by) => { const o = ctx.createOscillator(); o.setPeriodicWave(wave); o.frequency.value = 5.4 * by; o.connect(gain(0.5, box)); o.start(); return [o, by]; });
  const clatter = gain(0, engine), beat = gain(0, clatter.gain), tick = ctx.createOscillator(); tick.type = 'sawtooth'; tick.frequency.value = 32; tick.connect(beat); tick.start();
  play(noise.white, filter('bandpass', 1500, 0.9, clatter));

  // Water along the hull, the sea all round, a breaking crest close by.
  const wash = gain(0, into('sea')), washTone = filter('lowpass', 500, 0.3, wash); play(noise.pink, washTone, true, 1);
  const sea = gain(0, into('sea')); play(noise.brown, filter('lowpass', 420, 0.3, sea));
  const crest = gain(0, into('sea')); play(noise.pink, filter('bandpass', 1300, 0.5, crest), true, 3);
  // Wind: its body, and two notes in the mast and the wires that wander with the gusts.
  const wind = gain(0, into('wind')), windTone = filter('bandpass', 380, 0.6, wind); play(noise.pink, windTone, true, 2);
  const howls = [[0.9, 0], [1.42, 1.5]].map(([by, at]) => { const g = gain(0, into('wind')), f = filter('bandpass', 560 * by, 14, g); play(noise.white, f, true, at); return { g, f, by }; });
  const rain = gain(0, into('rain')); play(noise.white, filter('highpass', 2600, 0.4, filter('lowpass', 8500, 0.4, rain)), true, 2);
  const roof = gain(0, into('rain')); play(noise.drops, roof);

  // A short thing: noise through a filter that closes. Gone by itself when it is over.
  function burst(at, buf, type, f0, f1, loud, attack, dies, from = 0) {
    const g = gain(0, out), b = filter(type, f0, 0.6, g), s = play(buf, b, false);
    b.frequency.setValueAtTime(f0, at); b.frequency.exponentialRampToValueAtTime(f1, at + dies);
    g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(loud, at + attack); g.gain.setTargetAtTime(0, at + attack, dies / 4);
    s.start(at, from % buf.duration); s.stop(at + attack + dies * 1.6);
  }
  function tone(at, type, f0, f1, loud, attack, dies, to = out) {
    const o = ctx.createOscillator(), g = gain(0, to); o.type = type; o.connect(g);
    o.frequency.setValueAtTime(f0, at); o.frequency.exponentialRampToValueAtTime(f1, at + dies);
    g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(loud, at + attack); g.gain.setTargetAtTime(0, at + attack, dies / 4);
    o.start(at); o.stop(at + attack + dies * 1.6);
  }

  return {
    // What the boat is doing now. engine 0..1 how hard it works, speed m/s, afloat 0 in the air, open 0.3 behind the wall and 1
    // outside, crest 0..1 a breaking sea right here, t the clock of the storm.
    update({ engine: works, dead, speed, afloat, open, crest: near, t }) {
      const loose = clamp(1 - afloat * 2.5, 0, 1) * works, turns = 5.4 + 8.6 * works + 3.2 * loose;  // the screw races in the air
      for (const [o, by] of turning) glide(o.frequency, turns * by);
      glide(tick.frequency, turns * 6);
      glide(engine.gain, dead ? 0 : 0.20 + 0.12 * works, dead ? 0.5 : 0.09); glide(body.frequency, 240 + 620 * works + 500 * loose);
      glide(clatter.gain, 0.05 + 0.07 * works); glide(beat.gain, 0.045 + 0.065 * works);
      const fast = clamp(Math.abs(speed) / 9, 0, 1);
      glide(wash.gain, 0.30 * fast * Math.min(1, afloat * 1.5)); glide(washTone.frequency, 350 + 1300 * fast);
      // Gusts: slow and never quite the same.
      const gust = clamp(0.5 + 0.28 * Math.sin(t * 0.37) + 0.22 * Math.sin(t * 0.83 + 1.7) + 0.16 * Math.sin(t * 1.9 + 0.6), 0, 1), blow = 0.35 + 0.65 * clamp((open - 0.3) / 0.7, 0, 1);
      glide(wind.gain, blow * (0.50 + 0.80 * gust), 0.3); glide(windTone.frequency, 260 + 330 * gust, 0.3);
      for (const { g, f, by } of howls) { glide(g.gain, 1.5 * blow * gust * gust, 0.25); glide(f.frequency, (430 + 330 * gust) * by, 0.35); }
      glide(sea.gain, 0.08 + 0.24 * blow, 0.3); glide(crest.gain, 0.42 * near, 0.12);
      glide(rain.gain, 0.075 + 0.05 * gust, 0.3); glide(roof.gain, 0.22);
    },
    // The hull comes down on the water. hard: 0..1.
    slap(hard, at = ctx.currentTime, seed = 0) {
      const loud = 0.25 + 0.75 * hard;
      tone(at, 'sine', 120 + 30 * hard, 38, 0.85 * loud, 0.004, 0.30 + 0.25 * hard);
      burst(at, noise.pink, 'lowpass', 900 + 2600 * hard, 130, 1.1 * loud, 0.003, 0.28 + 0.30 * hard, seed);
      burst(at + 0.05, noise.white, 'bandpass', 3800, 1400, 0.20 * loud * loud, 0.05, 0.6 + 0.8 * hard, seed + 1);  // and what flies up from it
    },
    // near: 0 far off .. 1 close. Rolls for some seconds, in lumps.
    thunder(near, at = ctx.currentTime, seed = 1) {
      const rnd2 = mulberry32(seed), long = 8 - 1.5 * near, n = 160, curve = new Float32Array(n);
      const lumps = Array.from({ length: 7 }, (_, i) => [i === 0 ? 0.10 : 0.3 + 4.4 * rnd2(), 0.18 + 0.50 * rnd2(), i === 0 ? 1 : 0.35 + 0.65 * rnd2()]);
      for (let i = 1; i < n - 1; i++) {
        const s = i / n * long; let v = 0;
        for (const [when, wide, much] of lumps) v = Math.max(v, much * (s < when ? Math.exp(-(((s - when) / (0.35 * wide)) ** 2)) : Math.exp(-(s - when) / (1.6 * wide))));
        curve[i] = (v + 0.12) * Math.exp(-s * 0.24) * Math.min(1, (long - s) / 1.5) * Math.min(1, s / 0.05);
      }
      const g = gain(0, out), loud = gain(0.8 + 0.7 * near, g), low = filter('lowpass', 200 + 900 * near, 0.3, loud), s = play(noise.brown, low, false); s.loop = true;
      low.frequency.setValueAtTime(200 + 900 * near, at); low.frequency.exponentialRampToValueAtTime(110, at + long);
      g.gain.setValueAtTime(0, at); g.gain.setValueCurveAtTime(curve, at + 0.001, long); s.start(at, 7 * rnd2()); s.stop(at + long + 0.05);
      if (near > 0.55) for (let i = 0; i < 6; i++) burst(at + 0.02 + 0.07 * i * rnd2() * 2, noise.white, 'bandpass', 2600, 500, 0.30 * near * (0.4 + 0.6 * rnd2()), 0.002, 0.12, i);
    },
    // Everybody from one raft is aboard.
    bell(at = ctx.currentTime) { for (const [f, loud, dies] of [[587, 0.20, 2.6], [1174, 0.10, 1.8], [1621, 0.08, 1.1], [3170, 0.03, 0.5]]) tone(at, 'sine', f, f * 0.999, loud, 0.003, dies); },
    // The harbour answers when they are home.
    horn(at = ctx.currentTime) {
      const f = filter('lowpass', 620, 0.7, out);
      for (const hz of [146.8, 185, 293.7]) for (const when of [0, 1.5]) { const o = ctx.createOscillator(), g = gain(0, f), a = at + when, end = a + (when ? 2.0 : 0.9); o.type = 'sawtooth'; o.frequency.value = hz; o.connect(g); g.gain.setValueAtTime(0, a); g.gain.linearRampToValueAtTime(0.10, a + 0.08); g.gain.setValueAtTime(0.10, end); g.gain.linearRampToValueAtTime(0, end + 0.35); o.start(a); o.stop(end + 0.4); }
    },
  };
}

// The way out: the setting, then a brake so that a slap on top of a gust does not crackle.
export function createMaster(ctx) {
  const brake = ctx.createDynamicsCompressor(), volume = ctx.createGain();
  brake.threshold.value = -14; brake.knee.value = 10; brake.ratio.value = 8; brake.attack.value = 0.003; brake.release.value = 0.2;
  volume.gain.value = 0; volume.connect(brake); brake.connect(ctx.destination);
  return volume;
}

export function createSound(volume) {
  let ctx = null, master, voices, quiet = true;
  const level = () => master && master.gain.setTargetAtTime(quiet ? 0 : volume * volume * 1.1, ctx.currentTime, 0.06);
  const live = () => voices && !quiet && ctx.state === 'running';
  return {
    // A browser lets a page make noise only after a click or a key, so this is called from one.
    wake() {
      if (!ctx) {
        const Context = window.AudioContext || window.webkitAudioContext;
        if (!Context) return;
        ctx = new Context({ latencyHint: 'interactive' }); master = createMaster(ctx); voices = createVoices(ctx, master);
      }
      quiet = false; ctx.resume().catch(() => {}); level();
    },
    // Silence, and the clock of the sounds stands still too: thunder that was on its way comes later.
    hush() { if (!ctx || quiet) return; quiet = true; level(); setTimeout(() => { if (quiet) ctx.suspend().catch(() => {}); }, 250); },
    volume(v) { volume = v; if (ctx) level(); },
    update(s) { if (live()) voices.update(s); },
    slap(hard, seed) { if (live()) voices.slap(hard, ctx.currentTime, seed); },
    thunder(near, after, seed) { if (live()) voices.thunder(near, ctx.currentTime + after, seed); },
    bell() { if (live()) voices.bell(); },
    horn() { if (live()) voices.horn(); },
    state: () => (ctx ? ctx.state : 'none'),
  };
}
