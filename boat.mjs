// The boat as the physics knows it: one shape for the collider and the buoyancy cells. The picture is boat.glb,
// made by tools/boat.py to fit this shape. After a change here run test/boat.mjs.
// Boat axes: x starboard, y up, bow at -z. The origin is the centre of gravity.
export const LENGTH = 9, BEAM = 3.2;

// z, keel y, chine half beam and y, deck half beam and y
const SECTIONS = [
  { z: 4.5, keel: -0.95, bc: 1.5, yc: -0.6, bd: 1.6, yd: 0.5 },
  { z: -1.5, keel: -0.95, bc: 1.5, yc: -0.6, bd: 1.6, yd: 0.55 },
  { z: -4.5, keel: -0.2, bc: 0.7, yc: 0.05, bd: 1.0, yd: 0.8 },
];
export const CABIN = { x: 0, y: 1.2, z: 0.7, hx: 1.05, hy: 0.7, hz: 1.4 };
export const PROP = { y: -0.85, z: 4.3 };

export function hullPoints() {
  return SECTIONS.flatMap((s) => [
    [0, s.keel, s.z], [-s.bc, s.yc, s.z], [-s.bd, s.yd, s.z], [s.bd, s.yd, s.z], [s.bc, s.yc, s.z],
  ]);
}

function sectionAt(z) {
  const i = z > SECTIONS[1].z ? 0 : 1, a = SECTIONS[i], b = SECTIONS[i + 1], t = (a.z - z) / (a.z - b.z);
  const mix = (k) => a[k] + (b[k] - a[k]) * t;
  return { keel: mix('keel'), bc: mix('bc'), yc: mix('yc'), bd: mix('bd'), yd: mix('yd') };
}

// The hull cut into small blocks: centre, half sizes, volume.
export function hullCells(nx = 4, ny = 3, nz = 10) {
  const cells = [], hz = LENGTH / 2 / nz;
  for (let k = 0; k < nz; k++) {
    const z = LENGTH / 2 - hz * (2 * k + 1), s = sectionAt(z), half = (s.bc + s.bd) / 2, hx = half / nx;
    for (let i = 0; i < nx; i++) {
      const x = -half + hx * (2 * i + 1);
      const low = s.keel + (s.yc - s.keel) * Math.min(1, Math.abs(x) / s.bc), hy = (s.yd - low) / 2 / ny;
      for (let j = 0; j < ny; j++) cells.push({ x, y: low + hy * (2 * j + 1), z, hx, hy, hz, v: 8 * hx * hy * hz });
    }
  }
  return cells;
}
