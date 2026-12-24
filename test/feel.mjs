// How the boat behaves on each course through the storm. node test/feel.mjs [seeds] [seconds]
import { createSim } from '../sim.mjs';
import { WIND } from '../waves.mjs';
import { pilot } from './pilot.mjs';

const args = process.argv.slice(2).map(Number), seeds = args[0] || 20, secs = args[1] || 120, DEG = 180 / Math.PI;
const UP = -WIND;  // the heading that meets the waves bow on
const COURSES = {
  'bow on, full': [UP, 1], 'bow on, half': [UP, 0.5], 'bow quarter, full': [UP + 0.8, 1],
  'beam on, full': [UP + Math.PI / 2, 1], 'beam on, adrift': [UP + Math.PI / 2, null],
  'stern quarter, full': [UP + 2.4, 1], 'stern on, full': [UP + Math.PI, 1],
};
const pc = (a, p) => a.sort((x, y) => x - y)[Math.floor(p * (a.length - 1))];

for (const [name, [heading, throttle]] of Object.entries(COURSES)) {
  let over = 0, flights = 0, longest = 0, hit = 0, off = 0, n = 0, steps = 0;
  const roll = [], pitch = [], speed = [];
  for (let seed = 1; seed <= seeds; seed++) {
    const sim = await createSim({ seed, boat: { x: 0, z: -1400, heading } });
    const go = pilot(() => ({ heading, throttle }));
    let fly = 0, vy = 0, y = sim.state().boat.y;
    for (let i = 0; i < secs * 60; i++) {
      sim.step(throttle === null ? {} : go(sim.state()));
      const { boat: b, capsized } = sim.state(), v = (b.y - y) * 60;
      steps++;
      if (i > 600) {
        roll.push(Math.abs(b.roll) * DEG); pitch.push(b.pitch * DEG); speed.push(b.speed); n++;
        hit = Math.max(hit, (v - vy) * 60 / 9.81);
        if (sim.afloat() < 0.05) fly++;
        else { if (fly > 12) flights++; longest = Math.max(longest, fly); fly = 0; }
        if (Math.cos(b.heading - heading) < 0.77) off++;
      }
      y = b.y; vy = v;
      if (capsized) { over++; break; }
    }
  }
  // Capsizes are counted from the start, flights only after the first ten seconds.
  const mins = steps / 3600, watched = n / 3600;
  console.log(name.padEnd(20), 'capsizes/min', (over / mins).toFixed(2),
    '| roll', pc(roll, .5).toFixed(0), pc(roll, .99).toFixed(0), '| pitch', pc(pitch, .01).toFixed(0), pc(pitch, .99).toFixed(0),
    '| m/s', pc(speed, .05).toFixed(1), pc(speed, .5).toFixed(1), pc(speed, .95).toFixed(1),
    '| flights/min', (flights / watched).toFixed(1), 'longest', (longest / 60).toFixed(2) + 's | max g', hit.toFixed(1),
    '| off course', (100 * off / n).toFixed(0) + '%');
}
