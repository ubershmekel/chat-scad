import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseOff } from '../src/off.js';

test('keeps compiler face colors aligned with their triangles', () => {
  const mesh = parseOff('OFF\n4 2 0\n0 0 0\n2 0 0\n0 2 0\n0 0 1\n3 0 1 2 249 215 44\n3 0 1 3 157 203 81');
  assert.deepEqual(Array.from(mesh.positions.slice(0, 9)), [0, 0, 0, 2, 0, 0, 0, 2, 0]);
  assert.equal(mesh.colors.length, mesh.positions.length);
  assert.ok(mesh.colors[0] > mesh.colors[1]); // Yellow body.
  assert.ok(mesh.colors[10] > mesh.colors[9]); // Green cut face.
  assert.deepEqual(mesh.colors.slice(0, 3), mesh.colors.slice(6, 9));
});

test('triangulates a polygon without losing its per-face color', () => {
  const mesh = parseOff('OFF 4 1 0\n0 0 0\n2 0 0\n2 2 0\n0 2 0\n4 0 1 2 3 255 0 0');
  assert.equal(mesh.positions.length, 18);
  for (let i = 0; i < mesh.colors.length; i += 3) assert.deepEqual(Array.from(mesh.colors.slice(i, i + 3)), [1, 0, 0]);
});

test('rejects empty or invalid meshes before creating preview buffers', () => {
  for (const text of [
    'STL', 'OFF\n0 0 0', 'OFF\n999999999 1 0',
    'OFF\n3 1 0\nNaN 0 0\n1 0 0\n0 1 0\n3 0 1 2',
    'OFF\n3 1 0\n0 0 0\n1 0 0\n0 1 0\n3 0 1 9',
  ]) assert.throws(() => parseOff(text));
});
