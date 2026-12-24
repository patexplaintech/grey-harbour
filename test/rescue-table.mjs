// How whole runs go with different players. node test/rescue-table.mjs [storms]
import { execFile } from 'node:child_process';
import { createSim } from '../sim.mjs';
import { rescuer, seeker } from './pilot.mjs';

const PLAYERS = {
  'quick': { late: 12 }, 'careful': { late: 15, careful: true }, 'slow': { late: 24 }, 'other way round': { late: 15, order: [2, 1, 0] },
  'comes close': { late: 15, near: 4 }, 'stays off': { late: 15, near: 8.5 },
  'has to look': { late: 18, careful: true, sight: 180 }, 'sees badly': { late: 24, careful: true, sight: 90 },
};

// One run in each of the first `storms` storms. Times in seconds.
export async function play(how, storms) {
  const out = { times: [], beside: [], lost: [], long: [], moved: [], fine: storms };
  for (let seed = 1; seed <= storms; seed++) {
    const sim = await createSim({ seed }), go = rescuer(how.sight ? { ...how, eyes: seeker(sim, how.sight) } : how), home = sim.state().game.rafts;
    let near = null;
    for (let s; (s = sim.state()).game.phase === 'running'; sim.step(go(s))) {
      if (s.capsized) { out.lost.push(seed); break; }
      if (s.t > 480) { out.long.push(seed); break; }
      const r = sim.rafts.find((q) => q.gap?.dist < 12 && !q.rescued);
      if (r && !near) near = { id: r.id, t: s.t };
      if (near && sim.rafts[near.id].rescued) { out.beside.push(s.t - near.t); near = null; }
      s.game.rafts.forEach((q, i) => out.moved.push(Math.hypot(q.x - home[i].x, q.z - home[i].z)));
    }
    if (sim.state().game.phase === 'won') out.times.push(sim.state().game.time);
  }
  for (const k of ['times', 'beside', 'moved']) out[k].sort((a, b) => a - b);
  return out;
}
export const at = (sorted, p) => sorted[Math.floor(p * (sorted.length - 1))];

if (process.argv[1].endsWith('rescue-table.mjs')) {
  const n = Number(process.argv[2]) || 40, s = (a, p) => at(a, p)?.toFixed(0);
  // One process for each player, or this takes minutes.
  if (!process.argv[3]) {
    await Promise.all(Object.keys(PLAYERS).map((name) => new Promise((done) => {
      execFile(process.execPath, [process.argv[1], n, name], (e, out) => { process.stdout.write(out || String(e)); done(); });
    })));
  }
  for (const [name, how] of Object.entries(PLAYERS)) {
    if (process.argv[3] !== name) continue;
    const r = await play(how, n);
    console.log(name.padEnd(16), `won ${r.times.length} of ${n}`, `| time ${s(r.times, 0)} ${s(r.times, 0.5)} ${s(r.times, 1)} s`,
      `| beside a raft ${s(r.beside, 0.1)} ${s(r.beside, 0.5)} ${s(r.beside, 0.95)} s`, `| raft off its place ${s(r.moved, 0.5)} ${s(r.moved, 1)} m`,
      `| capsized ${r.lost.length}: ${r.lost.join()}`, `| too long ${r.long.join() || 'none'}`);
  }
}
