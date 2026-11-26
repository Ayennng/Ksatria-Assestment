/**
 * Pure layout math. Each layout maps a tile count to an array of targets:
 *   { position: {x, y, z}, lookAt: {x, y, z} | null, up?: {x, y, z} }
 * `lookAt` is the point a tile should face (null = face the camera, no rotation).
 * `up` is the tile's top direction when the world Y axis won't do (e.g. a face pointing straight down).
 * Keeping this free of three.js makes it unit-testable in Node.
 */

export const TILE_SIZE = Object.freeze({ width: 120, height: 160 });

/** 20 columns × 10 rows, filled left-to-right, top-to-bottom. */
export function tableLayout(count, { columns = 20, rows = 10, spacingX = 140, spacingY = 180 } = {}) {
  const rowCount = Math.max(rows, Math.ceil(count / columns));
  const centerCol = (columns - 1) / 2;
  const centerRow = (rowCount - 1) / 2;

  return times(count, (i) => ({
    position: {
      x: ((i % columns) - centerCol) * spacingX,
      y: -(Math.floor(i / columns) - centerRow) * spacingY,
      z: 0,
    },
    lookAt: null,
  }));
}

/** Evenly distributed points on a sphere (same spiral as the three.js demo), tiles facing outward. */
export function sphereLayout(count, { radius = 850 } = {}) {
  return times(count, (i) => {
    const phi = Math.acos(-1 + (2 * i) / count);
    const theta = Math.sqrt(count * Math.PI) * phi;
    const position = fromSpherical(radius, phi, theta);
    return { position, lookAt: scale(position, 2) };
  });
}

/**
 * Two intertwined strands offset by 180°. Even indices go on strand A,
 * odd indices on strand B, so each "base pair" sits at the same height.
 */
export function doubleHelixLayout(count, { radius = 850, angleStep = 0.175, verticalStep = 16 } = {}) {
  const perStrand = Math.ceil(count / 2);
  const centerStep = (perStrand - 1) / 2;

  return times(count, (i) => {
    const strand = i % 2;
    const step = Math.floor(i / 2);
    const theta = step * angleStep + Math.PI + strand * Math.PI;
    const y = -(step - centerStep) * verticalStep;
    const position = fromCylindrical(radius, theta, y);
    return { position, lookAt: { x: position.x * 2, y, z: position.z * 2 } };
  });
}

/** 5 (x) × 4 (y) × 10 (z) block of tiles. */
export function gridLayout(count, { columns = 5, rows = 4, layers = 10, spacingX = 300, spacingY = 300, spacingZ = 450 } = {}) {
  const perLayer = columns * rows;
  const layerCount = Math.max(layers, Math.ceil(count / perLayer));
  const centerCol = (columns - 1) / 2;
  const centerRow = (rows - 1) / 2;
  const centerLayer = (layerCount - 1) / 2;

  return times(count, (i) => ({
    position: {
      x: ((i % columns) - centerCol) * spacingX,
      y: -(Math.floor(i / columns) % rows - centerRow) * spacingY,
      z: -(Math.floor(i / perLayer) - centerLayer) * spacingZ,
    },
    lookAt: null,
  }));
}

/**
 * Regular tetrahedron (4-face pyramid), apex up, one face toward the viewer.
 * Tiles are split evenly over the four faces. On each face they sit in rows
 * that widen toward the base (1, 2, 3 … tiles), lie flat on the face, face
 * outward, and point "up" toward that face's top corner.
 */
export function tetrahedronLayout(count, { edge = 2200 } = {}) {
  const faces = tetrahedronFaces(edge);
  const perFace = Math.ceil(count / faces.length);
  const rows = rowsToFit(perFace);
  const slotCount = (rows * (rows + 1)) / 2;
  // Spread any unused slots evenly instead of leaving the base row half empty.
  const slotIndex = (k) => Math.floor((k * slotCount) / perFace);

  return times(count, (i) => {
    const face = faces[i % faces.length];
    const { row, col } = slotToRowCol(slotIndex(Math.floor(i / faces.length)));

    // Row 0 is near the top corner; rows are inset so tiles don't hang over edges.
    const t = (row + 0.75) / (rows + 0.5);
    const s = (col + 0.5) / (row + 1);
    const left = lerp(face.top, face.left, t);
    const right = lerp(face.top, face.right, t);
    const position = lerp(left, right, s);

    return { position, lookAt: add(position, face.normal), up: face.up };
  });
}

/** Layout registry: target builder + the camera position that frames it best. */
export const LAYOUTS = Object.freeze({
  table: { label: 'Table', build: tableLayout, camera: { x: 0, y: 0, z: 3000 } },
  sphere: { label: 'Sphere', build: sphereLayout, camera: { x: 0, y: 0, z: 3000 } },
  helix: { label: 'Helix', build: doubleHelixLayout, camera: { x: 0, y: 0, z: 4200 } },
  grid: { label: 'Grid', build: gridLayout, camera: { x: -3400, y: 1000, z: 2600 } },
  pyramid: { label: 'Pyramid', build: tetrahedronLayout, camera: { x: 1400, y: 700, z: 4200 } },
});

/**
 * The four faces of a regular tetrahedron centred on the origin, each as
 * { top, left, right, normal, up }. Viewed from outside, left/right run
 * counter-clockwise from top, so normals point outward.
 */
export function tetrahedronFaces(edge) {
  const R = (edge * Math.sqrt(6)) / 4; // circumradius
  const ring = (R * Math.sqrt(8)) / 3; // base vertices' distance from the y axis
  const baseY = -R / 3;
  const base = (deg) => ({ x: ring * Math.sin((deg * Math.PI) / 180), y: baseY, z: ring * Math.cos((deg * Math.PI) / 180) });

  const apex = { x: 0, y: R, z: 0 };
  const frontLeft = base(-60);
  const frontRight = base(60);
  const back = base(180);

  return [
    makeFace(apex, frontLeft, frontRight), // front, toward the camera
    makeFace(apex, frontRight, back),
    makeFace(apex, back, frontLeft),
    makeFace(back, frontRight, frontLeft), // base, seen from below
  ];
}

function makeFace(top, left, right) {
  const normal = normalize(cross(sub(left, top), sub(right, top)));
  const baseMid = lerp(left, right, 0.5);
  return { top, left, right, normal: flipOutward(normal, top), up: normalize(sub(top, baseMid)) };
}

/** Smallest k with 1 + 2 + … + k ≥ n. */
function rowsToFit(n) {
  let rows = 0;
  while ((rows * (rows + 1)) / 2 < n) rows++;
  return rows;
}

/** Slot index → (row, col) in a triangle with row r holding r + 1 slots. */
function slotToRowCol(index) {
  let row = 0;
  while (((row + 1) * (row + 2)) / 2 <= index) row++;
  return { row, col: index - (row * (row + 1)) / 2 };
}

// The face plane passes through `point`; an outward normal points away from the centre.
function flipOutward(normal, point) {
  return dot(normal, point) < 0 ? scale(normal, -1) : normal;
}

const add = (a, b) => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z });
const sub = (a, b) => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;
const lerp = (a, b, t) => add(a, scale(sub(b, a), t));
const cross = (a, b) => ({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x });
const normalize = (v) => scale(v, 1 / Math.hypot(v.x, v.y, v.z));

function times(n, fn) {
  return Array.from({ length: Math.max(0, n | 0) }, (_, i) => fn(i));
}

/** Matches THREE.Vector3#setFromSphericalCoords(radius, phi, theta). */
function fromSpherical(radius, phi, theta) {
  const sinPhiRadius = Math.sin(phi) * radius;
  return {
    x: sinPhiRadius * Math.sin(theta),
    y: Math.cos(phi) * radius,
    z: sinPhiRadius * Math.cos(theta),
  };
}

/** Matches THREE.Vector3#setFromCylindricalCoords(radius, theta, y). */
function fromCylindrical(radius, theta, y) {
  return { x: radius * Math.sin(theta), y, z: radius * Math.cos(theta) };
}

function scale({ x, y, z }, k) {
  return { x: x * k, y: y * k, z: z * k };
}
