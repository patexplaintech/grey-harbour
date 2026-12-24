// The words on the page: what is shown while driving, and the menus. It only shows and asks, main.mjs decides.
import { PEOPLE, PICKUP } from './rescue.mjs';
import { WALL } from './world.mjs';
import { clock } from './store.mjs';
import { wrap } from './num.mjs';

const COUNT = ['No', 'One', 'Two', 'All three'];
const MOUTH = { x: 3, z: WALL.z };

// What to say to somebody at the wheel. s: state(). since: seconds since the last raft was emptied, or null.
export function hint(s, since) {
  const { game: g, boat: b, capsized } = s;
  if (g.phase === 'won') return `Everybody is home in ${clock(g.time)}`;
  if (capsized) return '';
  const left = g.rafts.filter((r) => !r.rescued), near = left.map((r) => ({ r, d: Math.hypot(r.x - b.x, r.z - b.z) })).sort((p, q) => p.d - q.d)[0];
  if (near && near.d < PICKUP.range) {
    if (s.held) return `Hold her there. ${Math.min(PEOPLE, Math.floor(near.r.boarding * PEOPLE + 1e-6))} of ${PEOPLE} aboard`;
    return s.pulled ? 'Engine off, so that they can climb over' : 'Too fast to take anybody aboard. Ease off';
  }
  if (since !== null && since < 6) return left.length ? `${COUNT[PEOPLE]} aboard. ${COUNT[left.length]} ${left.length > 1 ? 'rafts' : 'raft'} to go` : 'That is everybody. Bring them home behind the breakwater';
  if (near && near.d < 28 && Math.abs(b.speed) > 4) return 'Raft close by. Come alongside slowly';
  if (g.time < 9) return 'Three rafts are out beyond the breakwater. Look for their flashing lights';
  // Running before a big sea is how most boats are lost, so the first lesson is given in time.
  if (b.z < WALL.z - 10 && b.speed > 8.2 && Math.cos(b.heading) < -0.1 && Math.abs(b.roll) > 0.3) return 'The sea is behind you. Ease off, or it rolls her over';
  return '';
}

export function createScreens(doc, act) {
  const id = (name) => doc.getElementById(name), menu = id('menu'), hud = id('hud'), over = id('capsized');
  const write = (el, text) => { if (el.textContent !== text) el.textContent = text; };

  // The compass: letters on a strip, and the way home.
  const marks = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW', 'Harbour'].map((text, i) => {
    const el = doc.createElement('span'); el.textContent = text; if (i === 8) el.className = 'home'; id('compass').append(el);
    return { el, at: i * Math.PI / 4 };
  });
  const rings = Array.from({ length: 3 }, () => {
    const svg = doc.createElementNS('http://www.w3.org/2000/svg', 'svg'), round = 2 * Math.PI * 14;
    svg.setAttribute('viewBox', '0 0 34 34');
    svg.innerHTML = `<circle cx="17" cy="17" r="14"/><circle class="done" cx="17" cy="17" r="14" stroke-dasharray="${round}" stroke-dashoffset="${round}"/><path d="M11 17.5l4 4 8-9"/>`;
    id('rafts').append(svg);
    return { svg, ring: svg.children[1], round };
  });

  let now = null, under = null;  // the screen that is open, and the one the settings were opened from
  function open(name) {
    if (name === 'settings') under = now;
    now = name; menu.hidden = !name; menu.dataset.now = name || '';
    if (!name) { doc.activeElement?.blur(); return; }
    menu.querySelector(`#${name} button, #${name} input:checked`)?.focus({ preventScroll: true });
  }
  doc.addEventListener('click', (e) => {
    const what = e.target.closest?.('button[data-do]')?.dataset.do;
    if (what === 'settings') open('settings');
    else if (what === 'back') { const to = under; open(to); if (to) menu.querySelector(`#${to} [data-do=settings]`)?.focus(); }
    else if (what) act[what]();
  });
  // Up and down go from button to button.
  menu.addEventListener('keydown', (e) => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.code], all = [...menu.querySelectorAll(`#${now} button`)], i = all.indexOf(doc.activeElement);
    if (!step || i < 0) return;
    e.preventDefault(); all[(i + step + all.length) % all.length].focus();
  });

  return {
    open, now: () => now,
    back() { if (now === 'settings') { open(under); return true; } return false; },
    // The controls show the settings, and tell every change.
    settings(values, change) {
      for (const el of menu.querySelectorAll('[name=graphics]')) { el.checked = el.value === values.graphics; el.addEventListener('change', () => change('graphics', el.value)); }
      for (const name of ['volume', 'shake']) {
        const el = id(name), out = menu.querySelector(`output[for=${name}]`), show = () => { out.textContent = el.value + '%'; };
        el.value = Math.round(values[name] * 100); show();
        el.addEventListener('input', () => { show(); change(name, el.value / 100); });
      }
    },
    storm(seed, best) { for (const el of menu.querySelectorAll('.storm')) el.textContent = `Storm ${seed}. ` + (best === null ? 'No time to beat yet' : `Best time ${clock(best)}`); write(id('best'), best === null ? '' : 'Best ' + clock(best)); },
    result(time, best, record) {
      const el = menu.querySelector('.result'), b = doc.createElement('b'); b.textContent = clock(time);
      el.replaceChildren(`${COUNT[3]} rafts, nine people, in `, b, record ? (best === null ? '' : `. ${clock(best - time)} faster than before`) : '');
    },
    cut() { const el = id('cut'); el.classList.remove('now'); void el.offsetWidth; el.classList.add('now'); },
    // Once for every picture while driving. s: state(), held and pulled, and capsized as long as the run is lost.
    draw(s, since, on) {
      hud.hidden = !on; over.hidden = !(on && s.capsized && s.overFor > 1.2);
      if (!on) return;
      const { boat: b, game: g } = s;
      write(id('time'), clock(g.time));
      write(id('speed'), Math.abs(b.speed * 1.944).toFixed(0) + ' kn' + (b.speed < -0.5 ? ' astern' : ''));
      const goal = b.z < WALL.z ? MOUTH : g.harbour;
      marks[8].at = Math.atan2(goal.x - b.x, b.z - goal.z);
      for (const { el, at } of marks) { const x = wrap(at - b.heading) * 150; el.style.transform = `translateX(calc(${x.toFixed(1)} * var(--u)))`; el.style.visibility = Math.abs(x) < 210 ? '' : 'hidden'; }
      // A letter that lies under the word for the harbour makes room.
      for (const { el, at } of marks.slice(0, 8)) el.style.opacity = Math.abs(wrap(at - marks[8].at)) < 0.36 ? 0 : 1;
      rings.forEach(({ svg, ring, round }, i) => { const r = g.rafts[i]; ring.setAttribute('stroke-dashoffset', (round * (1 - r.boarding)).toFixed(1)); svg.classList.toggle('in', r.rescued); });
      id('rafts').setAttribute('aria-label', `${g.rescued} of 3 rafts emptied`);
      write(id('say'), hint(s, since));
      if (!over.hidden) write(over.querySelector('p'), g.rescued ? `${g.rescued * PEOPLE} people were aboard. With the sea behind you, ease off before a crest lifts the stern.` : 'Meet the big ones with the bow, and ease off when they come from behind.');
    },
  };
}
