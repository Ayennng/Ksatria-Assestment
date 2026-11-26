import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  tableLayout,
  sphereLayout,
  doubleHelixLayout,
  gridLayout,
  tetrahedronLayout,
  tetrahedronFaces,
  LAYOUTS,
} from '../js/layouts.js';

const N = 200;
const distinct = (values) => new Set(values.map((v) => Math.round(v * 1000) / 1000)).size;
const xs = (targets) => targets.map((t) => t.position.x);
const ys = (targets) => targets.map((t) => t.position.y);
const zs = (targets) => targets.map((t) => t.position.z);

test('every layout returns one target per tile', () => {
  for (const { build } of Object.values(LAYOUTS)) {
    assert.equal(build(N).length, N);
    assert.equal(build(0).length, 0);
  }
});

test('table is 20 columns × 10 rows, centred on the origin', () => {
  const targets = tableLayout(N);
  assert.equal(distinct(xs(targets)), 20);
  assert.equal(distinct(ys(targets)), 10);
  assert.ok(targets.every((t) => t.position.z === 0 && t.lookAt === null));

  const sum = targets.reduce((acc, t) => acc + t.position.x + t.position.y, 0);
  assert.ok(Math.abs(sum) < 1e-6);
  // First tile top-left, 21st tile starts the second row.
  assert.ok(targets[0].position.x < 0 && targets[0].position.y > 0);
  assert.equal(targets[20].position.x, targets[0].position.x);
  assert.ok(targets[20].position.y < targets[0].position.y);
});

test('table grows extra rows rather than overflowing columns', () => {
  assert.equal(distinct(ys(tableLayout(230))), 12);
  assert.equal(distinct(xs(tableLayout(230))), 20);
});

test('sphere places every tile on the radius, facing outward', () => {
  const radius = 850;
  for (const { position, lookAt } of sphereLayout(N, { radius })) {
    assert.ok(Math.abs(Math.hypot(position.x, position.y, position.z) - radius) < 1e-6);
    assert.deepEqual(lookAt, { x: position.x * 2, y: position.y * 2, z: position.z * 2 });
  }
});

test('helix is a double helix: two strands 180° apart, paired at equal heights', () => {
  const radius = 850;
  const targets = doubleHelixLayout(N, { radius });

  for (let i = 0; i < N; i += 2) {
    const a = targets[i].position;
    const b = targets[i + 1].position;
    assert.ok(Math.abs(a.y - b.y) < 1e-9, 'pair shares a height');
    assert.ok(Math.abs(a.x + b.x) < 1e-6 && Math.abs(a.z + b.z) < 1e-6, 'pair is diametrically opposite');
    assert.ok(Math.abs(Math.hypot(a.x, a.z) - radius) < 1e-6, 'on the cylinder');
  }

  // 100 distinct heights (one per base pair), centred vertically.
  assert.equal(distinct(ys(targets)), N / 2);
  const allY = ys(targets);
  assert.ok(Math.abs(Math.max(...allY) + Math.min(...allY)) < 1e-6);
});

test('grid is 5 × 4 × 10', () => {
  const targets = gridLayout(N);
  assert.equal(distinct(xs(targets)), 5);
  assert.equal(distinct(ys(targets)), 4);
  assert.equal(distinct(zs(targets)), 10);

  // No two tiles share a cell.
  const cells = new Set(targets.map(({ position: p }) => `${p.x},${p.y},${p.z}`));
  assert.equal(cells.size, N);
});

const sub = (a, b) => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;
const len = (v) => Math.hypot(v.x, v.y, v.z);

test('tetrahedron has 4 equilateral faces with outward unit normals', () => {
  const edge = 2200;
  const faces = tetrahedronFaces(edge);
  assert.equal(faces.length, 4);

  for (const { top, left, right, normal, up } of faces) {
    for (const [a, b] of [[top, left], [left, right], [right, top]]) {
      assert.ok(Math.abs(len(sub(a, b)) - edge) < 1e-6, 'every edge has the same length');
    }
    assert.ok(Math.abs(len(normal) - 1) < 1e-9);
    assert.ok(dot(normal, top) > 0, 'normal points away from the centre');
    assert.ok(Math.abs(dot(normal, sub(left, top))) < 1e-6, 'normal is perpendicular to the face');
    assert.ok(Math.abs(dot(up, normal)) < 1e-9, 'tile up lies in the face');
  }

  // Apex up, one face toward the camera (+z).
  assert.ok(faces[0].top.y > 0 && faces[0].normal.z > 0);
});

test('pyramid splits 200 tiles evenly, 50 lying flat on each face, facing outward', () => {
  const faces = tetrahedronFaces(2200);
  const targets = tetrahedronLayout(N, { edge: 2200 });

  const perFace = [0, 0, 0, 0];
  targets.forEach(({ position, lookAt, up }, i) => {
    const face = faces[i % 4];
    perFace[i % 4]++;
    // On the face plane…
    assert.ok(Math.abs(dot(sub(position, face.top), face.normal)) < 1e-6);
    // …inside the triangle (all barycentric weights positive)…
    const v0 = sub(face.left, face.top);
    const v1 = sub(face.right, face.top);
    const v2 = sub(position, face.top);
    const d00 = dot(v0, v0), d01 = dot(v0, v1), d11 = dot(v1, v1), d20 = dot(v2, v0), d21 = dot(v2, v1);
    const denom = d00 * d11 - d01 * d01;
    const v = (d11 * d20 - d01 * d21) / denom;
    const w = (d00 * d21 - d01 * d20) / denom;
    assert.ok(v > 0 && w > 0 && v + w < 1, `tile ${i} inside its face`);
    // …facing outward, with "up" toward the face's top corner.
    assert.ok(len(sub(sub(lookAt, position), face.normal)) < 1e-9);
    assert.deepEqual(up, face.up);
  });
  assert.deepEqual(perFace, [50, 50, 50, 50]);

  const cells = new Set(targets.map(({ position: p }) => `${p.x.toFixed(3)},${p.y.toFixed(3)},${p.z.toFixed(3)}`));
  assert.equal(cells.size, N, 'no two tiles overlap');
});

test('pyramid tiles keep enough spacing not to overlap on a face', () => {
  const targets = tetrahedronLayout(N);
  for (let f = 0; f < 4; f++) {
    const onFace = targets.filter((_, i) => i % 4 === f).map((t) => t.position);
    let closest = Infinity;
    for (let a = 0; a < onFace.length; a++) {
      for (let b = a + 1; b < onFace.length; b++) closest = Math.min(closest, len(sub(onFace[a], onFace[b])));
    }
    assert.ok(closest >= 125, `face ${f}: nearest tiles ${closest.toFixed(0)}px apart`);
  }
});
