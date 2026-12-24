// What is fixed in the world. Every wall is upright from the sea bed to `top`. What is drawn on it (shapes.mjs) keeps
// inside this shape and fills it at the waterline, so what is seen is what is hit. test/shore.mjs checks that.
export const BED = -12;

// Two arms along x with the harbour mouth between them. Harbour on the +z side, open sea on the -z side.
export const WALL = { z: -70, hz: 3.5, top: 5.5, arms: [[-150, -20], [26, 130]] };

export const START = { x: -34, z: 0, heading: 0.48 };  // in the lee, pointing at the mouth

// The town side: a quay with houses on it, and the land behind.
export const QUAY = { x: -10, z: 88, hx: 140, hz: 30, heading: 0, top: 2.6 };
export const LAND = { x: -10, z: 178, hx: 460, hz: 60, heading: 0, top: 9 };

export const BOXES = [...WALL.arms.map(([x0, x1]) => ({
  x: (x0 + x1) / 2, z: WALL.z, hx: (x1 - x0) / 2, hz: WALL.hz, heading: 0, top: WALL.top,
})), QUAY, LAND];
export const ROCKS = [
  { x: 62, z: -138, r: 5, top: 5 },
  { x: -58, z: -152, r: 6.5, top: 6.5 },
  { x: -84, z: -120, r: 4, top: 4.5 },
  { x: 26, z: -222, r: 7, top: 7 },
  { x: 98, z: -192, r: 4.5, top: 5 },
];

// The run ends here: calm water behind the longer arm.
export const HARBOUR = { x: -28, z: -22, r: 28 };
