// ?hands=... plays the person at the page: real key events and clicks on what is really there, at set moments.
//   30:Escape     press a key            30:+KeyW / 60:-KeyW   hold it, let it go
//   45:!settings  click that button, if it can be seen and clicked     50:volume=30  move a slider     50:graphics=low
//   60:recording   play what the page has recorded so far in a sim of its own, and see that it comes out the same
// Moments are frames with capture=1 and seconds without. What came of each is in window.renderStats.log.
// ears=n: a browser gives no sound to made-up clicks, so the page gets a context that only writes down what is played for
// n seconds. At the end it is worked out, and its loudness in each fifth of a second is in window.renderStats.heard.
const visible = (el) => { const r = el.getBoundingClientRect(), top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return r.width > 0 && (el === top || el.contains(top)); };

export function createHands(list, { mode, sim, sound, capture }) {
  const todo = list.split(',').map((s) => { const i = s.indexOf(':'); return [Number(s.slice(0, i)), s.slice(i + 1)]; }), log = [], began = performance.now();
  let n = 0;
  const key = (type, code) => (document.activeElement || document.body).dispatchEvent(new KeyboardEvent(type, { code, key: code, bubbles: true, cancelable: true }));
  function act(what) {
    if (what[0] === '!') {
      const all = [...document.querySelectorAll(`[data-do=${what.slice(1)}]`)].filter(visible);
      if (all.length !== 1) return `${all.length} such buttons can be clicked`;
      all[0].click();
    } else if (what === 'recording') {
      const rec = JSON.parse(JSON.stringify(window.recording())), row = { steps: rec.inputs.reduce((n, e) => n + e[0], 0) };
      Promise.all([import('../sim.mjs'), import('../record.mjs')]).then(async ([{ createSim }, { createPlayer }]) => {
        const s = await createSim(rec), p = createPlayer(rec);
        for (let e; (e = p.next());) s.step(e);
        row.same = p.same(s);
      });
      return row;
    } else if (what.includes('=')) {
      const [name, value] = what.split('='), radio = document.querySelector(`input[name=${name}][value="${value}"]`), el = radio || document.getElementById(name);
      if (!el || !visible(el)) return 'cannot be reached';
      if (radio) radio.click(); else { el.value = value; el.dispatchEvent(new Event('input', { bubbles: true })); }
    } else if (what[0] === '+') key('keydown', what.slice(1));
    else if (what[0] === '-') key('keyup', what.slice(1));
    else { key('keydown', what); key('keyup', what); }
    return 'done';
  }
  const hands = () => {
    const now = capture ? ++n : (performance.now() - began) / 1000;
    while (todo.length && todo[0][0] <= now) {
      const [, what] = todo.shift(), did = act(what), row = { at: +now.toFixed(1), what, did };
      log.push(row);
      // Seen a moment later, when a new storm has been made.
      const look = () => Object.assign(row, {
        mode: mode(), menu: document.getElementById('menu').dataset.now, focus: document.activeElement?.dataset?.do || document.activeElement?.tagName, seed: sim().seed,
        time: +sim().state().game.time.toFixed(2), speed: +sim().state().boat.speed.toFixed(1), sound: sound.state(), kept: localStorage.getItem('grey-harbour'),
      });
      if (capture) look(); else setTimeout(look, 120);
    }
  };
  hands.stats = { log };
  return hands;
}

// drive=file: the keys of a recording, but the page takes them for a person's. So the end of a run can be seen with its menu.
export async function takeWheel(keys, file, createPlayer) {
  const player = createPlayer(await (await fetch(file)).json()), read = keys.read;
  let over = false;
  keys.read = () => { const next = over ? null : player.next(); over ||= !next; return next || read(); };
}

export function lendEars(seconds, stats) {
  let ctx = null, began = 0, stood = 0, still = 0;
  const clock = () => ((still || performance.now()) - began - stood) / 1000;
  window.AudioContext = function () {
    ctx = new OfflineAudioContext(1, 44100 * seconds, 44100); began = still = performance.now();
    Object.defineProperty(ctx, 'currentTime', { get: clock });
    Object.defineProperty(ctx, 'state', { get: () => (still ? 'suspended' : 'running') });
    ctx.resume = async () => { if (still) { stood += performance.now() - still; still = 0; } };
    ctx.suspend = async () => { still ||= performance.now(); };
    setTimeout(async () => {
      const d = (await OfflineAudioContext.prototype.startRendering.call(ctx)).getChannelData(0), n = 44100 / 5, out = [];
      for (let i = 0; i + n <= d.length; i += n) { let e = 0; for (let k = i; k < i + n; k++) e += d[k] * d[k]; out.push(Math.round(10 * Math.log10(e / n + 1e-12))); }
      stats.heard = out.join(' '); stats.loudest = d.reduce((a, v) => Math.max(a, Math.abs(v)), 0).toFixed(2);
    }, 1000 * seconds);
    return ctx;
  };
}
