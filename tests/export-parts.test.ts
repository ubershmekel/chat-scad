import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BoxGeometry } from 'three';
import { findSolidComponents, objectMeshes } from '../src/export-parts.js';

function box(size: number, x = 0, inward = false) {
  const geometry = new BoxGeometry(size, size, size).translate(x, 0, 0).toNonIndexed();
  const positions = (geometry.getAttribute('position').array as Float32Array).slice();
  geometry.dispose();
  if (inward) for (let face = 0; face < positions.length; face += 9) {
    const vertex = positions.slice(face + 3, face + 6);
    positions.copyWithin(face + 3, face + 6, face + 9);
    positions.set(vertex, face + 6);
  }
  return positions;
}
function join(...meshes: Float32Array[]) {
  const positions = new Float32Array(meshes.reduce((size, mesh) => size + mesh.length, 0));
  let offset = 0;
  for (const mesh of meshes) { positions.set(mesh, offset); offset += mesh.length; }
  return positions;
}

test('separates disconnected solids without changing coordinates or colors', () => {
  const positions = join(box(2, 10), box(3, 30));
  const before = positions.slice();
  const colors = Float32Array.from(positions, (_, index) => index < 108 ? 1 : 0);
  const components = findSolidComponents(positions);
  assert.deepEqual(components.map(faces => faces.length), [12, 12]);
  const objects = objectMeshes(positions, colors, components, ['Body & base', '']);
  assert.deepEqual(objects.map(object => object.name), ['Body & base', 'Object 2']);
  assert.deepEqual(objects[0].positions, positions.slice(0, 108));
  assert.deepEqual(objects[1].positions, positions.slice(108));
  assert.deepEqual(objects[0].colors, colors.slice(0, 108));
  assert.deepEqual(objects[1].colors, colors.slice(108));
  assert.deepEqual(positions, before);
});

test('exact contact connects solids while a small gap keeps them separate', () => {
  assert.equal(findSolidComponents(join(box(2), box(2, 2))).length, 1);
  assert.equal(findSolidComponents(join(box(2), box(2, 2.0001))).length, 2);
});

test('enclosed cavity walls stay with their solid; a solid floating in the cavity stays independent', () => {
  // Cavity first also checks that face ordering does not affect containment.
  const positions = join(box(6, 0, true), box(10), box(2), box(2, 20));
  const components = findSolidComponents(positions);
  assert.deepEqual(components.map(faces => faces.length), [24, 12, 12]);
  assert.deepEqual(Array.from(components[0]), Array.from({ length: 24 }, (_, index) => index));
});

test('multiple enclosed cavities and a separate hollow solid retain the right boundaries', () => {
  const positions = join(box(10), box(2, -2, true), box(2, 2, true), box(8, 20), box(4, 20, true));
  assert.deepEqual(findSolidComponents(positions).map(faces => faces.length), [36, 24]);
});

test('empty and malformed geometry do not invent export objects', () => {
  assert.deepEqual(findSolidComponents(new Float32Array()), []);
  assert.throws(() => findSolidComponents(new Float32Array(4)), /Invalid mesh/);
  assert.throws(() => findSolidComponents(new Float32Array([NaN, 0, 0, 1, 0, 0, 0, 1, 0])), /Invalid mesh/);
});
