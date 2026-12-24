// Input recordings. Everything the physics takes in, one entry per run of equal steps:
// {version, seed, boat, inputs: [[steps, throttle, steer, action, reset], ...], end}
// `end` is where the boat was, so a replay can tell whether it came out the same.
export const VERSION = 1;

export function createRecorder(sim) {
  const inputs = [];
  return {
    add({ throttle = 0, steer = 0, action = false, reset = false }) {
      const e = [throttle, steer, action ? 1 : 0, reset ? 1 : 0], last = inputs[inputs.length - 1];
      if (last && e.every((v, i) => v === last[i + 1])) last[0]++;
      else inputs.push([1, ...e]);
    },
    save: () => ({ version: VERSION, seed: sim.seed, boat: sim.start, inputs, end: ending(sim) }),
  };
}

export function ending(sim) {
  const { t, boat, capsized } = sim.state();
  return { t, x: boat.x, y: boat.y, z: boat.z, heading: boat.heading, capsized };
}

// next() gives the input for each step, or null when the recording is over.
export function createPlayer(rec) {
  if (rec?.version !== VERSION || !Array.isArray(rec.inputs)) throw new Error('not a version ' + VERSION + ' recording');
  let i = 0, used = 0;
  return {
    next() {
      while (i < rec.inputs.length && used >= rec.inputs[i][0]) { i++; used = 0; }
      if (i >= rec.inputs.length) return null;
      used++;
      const [, throttle, steer, action, reset] = rec.inputs[i];
      return { throttle, steer, action: !!action, reset: !!reset };
    },
    // Everything in ending() to the last bit. A recording that does not say where it ended proves nothing, so that is a no.
    same(sim) {
      return Object.entries(ending(sim)).every(([k, v]) => v === rec.end?.[k]);
    },
  };
}
