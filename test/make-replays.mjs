// Writes the recordings in replays/. node test/make-replays.mjs
import { mkdirSync, writeFileSync } from 'node:fs';
import { createSim } from '../sim.mjs';
import { createRecorder } from '../record.mjs';
import { WIND } from '../waves.mjs';
import { TOUR, pilot, rescuer, route } from './pilot.mjs';

const hold = (heading, throttle) => pilot(() => ({ heading, throttle }));
const DRIVES = {
  tour: { seed: 3, secs: 150, go: route(TOUR) },
  headsea: { seed: 5, secs: 40, boat: { x: 0, z: -400, heading: -WIND }, go: hold(-WIND, 1) },
  beamsea: { seed: 5, secs: 60, boat: { x: 0, z: -600, heading: Math.PI / 2 - WIND }, go: hold(Math.PI / 2 - WIND, 1) },
  following: { seed: 5, secs: 40, boat: { x: 0, z: -900, heading: Math.PI - WIND }, go: hold(Math.PI - WIND, 1) },
  rescue: { seed: 1, secs: 300, go: rescuer({ careful: true }), home: true },  // a whole run, and three seconds more
  ram: { seed: 2, secs: 25, boat: { x: -60, z: -10, heading: 0 }, go: (s) => ({ throttle: s.t < 14 ? 1 : -1, steer: 0 }) },
};

mkdirSync(new URL('../replays', import.meta.url), { recursive: true });
for (const [name, { seed, boat, secs, go, home }] of Object.entries(DRIVES)) {
  const sim = await createSim({ seed, boat }), rec = createRecorder(sim);
  for (let i = 0, after = 0; i < secs * 60 && !go.done?.() && !sim.state().capsized && after < 180; i++) {
    if (home && sim.state().game.phase === 'won') after++;
    const input = go(sim.state());
    sim.step(input); rec.add(input);
  }
  const { t, boat: b, capsized } = sim.state();
  console.log(name, 'ends at', t.toFixed(1) + ' s', b.x.toFixed(0), b.z.toFixed(0), capsized ? 'CAPSIZED' : '', home ? `${sim.state().game.phase} in ${sim.state().game.time.toFixed(1)} s` : '');
  writeFileSync(new URL('../replays/' + name + '.json', import.meta.url), JSON.stringify(rec.save()) + '\n');
}
