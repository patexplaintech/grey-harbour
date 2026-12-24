// ?sounds=1. Nobody here has ears, so every sound is played into memory, alone, measured and drawn: loudness from 40 Hz to
// 16 kHz from bottom to top, time from left to right. The numbers are in window.renderStats.sounds.
import { createMaster, createVoices } from '../sound.mjs';

const RATE = 44100, AT_SEA = { engine: 0, dead: false, speed: 0, afloat: 1, open: 1, crest: 0, t: 0 };
// name, seconds, what happens (v: the voices, s: seconds so far, called 30 times a second, first: only once), which gains to keep
const SCENES = [
  ['engine: idle, full, in the air', 6, (v, s) => v.update({ ...AT_SEA, engine: s < 2 ? 0 : 1, afloat: s > 4.6 ? 0 : 1 }), 'engine'],
  ['wind: in the harbour, then outside', 10, (v, s) => v.update({ ...AT_SEA, open: s < 4 ? 0.3 : 1, t: s * 2 }), 'wind'],
  ['rain', 4, (v, s) => v.update({ ...AT_SEA, t: s }), 'rain'],
  ['sea and wash at 15 kn, a crest', 6, (v, s) => v.update({ ...AT_SEA, speed: 8, crest: s > 3 && s < 4 ? 1 : 0 }), 'sea'],
  ['slaps: soft, middling, hard', 4.5, (v, s, first) => { if (first) [0.1, 0.5, 1].forEach((h, i) => v.slap(h, 0.1 + 1.4 * i, i)); }],
  ['thunder: far', 8, (v, s, first) => { if (first) v.thunder(0, 0.1, 7); }],
  ['thunder: close', 8, (v, s, first) => { if (first) v.thunder(1, 0.1, 11); }],
  ['bell, horn', 8, (v, s, first) => { if (first) { v.bell(0.1); v.horn(3.5); } }],
  ['everything at once, volume 100%', 8, (v, s, first) => { v.update({ ...AT_SEA, engine: 1, speed: 8, crest: s % 3 < 1 ? 1 : 0, t: s * 3 }); if (first) { for (let i = 0; i < 9; i++) v.slap(1, 0.5 + 0.7 * i, i); v.thunder(1, 2, 3); } }, 'all'],
];

function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) { let bit = n >> 1; for (; j & bit; bit >>= 1) j ^= bit; j ^= bit; if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; } }
  for (let len = 2; len <= n; len <<= 1) {
    const a = -2 * Math.PI / len;
    for (let i = 0; i < n; i += len) for (let k = 0; k < len / 2; k++) {
      const c = Math.cos(a * k), s = Math.sin(a * k), p = i + k, q = p + len / 2, x = re[q] * c - im[q] * s, y = re[q] * s + im[q] * c;
      re[q] = re[p] - x; im[q] = im[p] - y; re[p] += x; im[p] += y;
    }
  }
}
const db = (v) => +(20 * Math.log10(v + 1e-9)).toFixed(1);

async function render([name, seconds, play, keep]) {
  const ctx = new OfflineAudioContext(1, seconds * RATE, RATE), master = createMaster(ctx), voices = createVoices(ctx, master, keep === 'all' ? undefined : keep);
  master.gain.value = keep === 'all' ? 1.1 : 0.54;
  play(voices, 0, true);
  // It can only be stopped at whole blocks, so the scene is moved on about thirty times a second.
  const every = Math.round(RATE / 30 / 128) * 128 / RATE;
  for (let s = every; s < seconds - 0.05; s += every) ctx.suspend(s).then(() => { play(voices, s, false); ctx.resume(); });
  const d = (await ctx.startRendering()).getChannelData(0);
  let peak = 0, clipped = 0, sum = 0, bad = 0, jump = 0;
  for (let i = 0; i < d.length; i++) { const v = Math.abs(d[i]); if (!Number.isFinite(d[i])) bad++; peak = Math.max(peak, v); sum += v * v; if (v > 1) clipped++; if (i) jump = Math.max(jump, Math.abs(d[i] - d[i - 1])); }
  const N = 2048, columns = [], secs = [], bands = [0, 0, 0, 0];
  for (let at = 0; at + N < d.length; at += 1024) {
    const re = new Float32Array(N), im = new Float32Array(N);
    for (let i = 0; i < N; i++) re[i] = d[at + i] * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / N));
    fft(re, im);
    const p = new Float32Array(N / 2); for (let i = 0; i < N / 2; i++) { p[i] = (re[i] ** 2 + im[i] ** 2) / N; const f = i * RATE / N; bands[f < 150 ? 0 : f < 600 ? 1 : f < 2500 ? 2 : 3] += p[i]; }
    columns.push(p);
  }
  for (let s = 0; s + 0.5 <= seconds; s += 0.5) { let e = 0; const a = Math.floor(s * RATE), n = RATE / 2; for (let i = a; i < a + n; i++) e += d[i] * d[i]; secs.push(Math.round(db(Math.sqrt(e / n)))); }
  const all = bands.reduce((a, b) => a + b, 1e-12);
  return { name, columns, numbers: { rms: db(Math.sqrt(sum / d.length)), peak: db(peak), clipped, bad, jump: +jump.toFixed(2), below150_600_2500_above: bands.map((b) => Math.round(100 * b / all)), halfSeconds: secs.join(' ') } };
}

export async function run() {
  document.body.innerHTML = '<canvas id="heard" style="position:fixed;inset:0"></canvas>';
  const c = document.getElementById('heard'), g = c.getContext('2d'), sounds = {};
  c.width = innerWidth; c.height = innerHeight; g.fillStyle = '#0b1013'; g.fillRect(0, 0, c.width, c.height); g.font = '14px sans-serif';
  const across = 3, w = c.width / across, h = c.height / Math.ceil(SCENES.length / across), low = Math.log(40), high = Math.log(16000);
  for (let k = 0; k < SCENES.length; k++) {
    const { name, columns, numbers } = await render(SCENES[k]), x0 = (k % across) * w + 8, y0 = Math.floor(k / across) * h + 24, W = w - 16, H = h - 34;
    sounds[name] = numbers;
    for (let x = 0; x < W; x += 2) for (let y = 0; y < H; y += 3) {
      const p = columns[Math.floor(x / W * columns.length)], f = Math.exp(low + (high - low) * (1 - y / H)), v = Math.max(0, Math.min(1, (10 * Math.log10(p[Math.min(1023, Math.round(f * 2048 / RATE))] + 1e-9) + 60) / 70));
      g.fillStyle = `rgb(${255 * v ** 0.8},${230 * v ** 1.5},${60 + 120 * v ** 3})`; g.fillRect(x0 + x, y0 + y, 2, 3);
    }
    g.fillStyle = '#fff'; g.fillText(`${name}   ${numbers.rms} dB, peak ${numbers.peak}`, x0, y0 - 8);
  }
  window.renderStats = { sounds };
  window.stepFrame = () => {};
}
