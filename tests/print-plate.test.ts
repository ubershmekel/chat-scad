import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Vector3 } from 'three';
import { createPrintPlate } from '../src/print-plate.js';

test('the print plate measures 257 mm overall and its top sits at Z zero', () => {
  const plate = createPrintPlate('#a88c54', '#736853');
  try {
    const bounds = plate.mesh.geometry.boundingBox!;
    const size = bounds.getSize(new Vector3());
    assert.equal(size.x, 257);
    assert.equal(size.y, 257);
    assert.ok(Math.abs(size.z - 0.575) < 0.000001);
    assert.ok(Math.abs(bounds.max.z) < 0.000001);
  } finally {
    plate.dispose();
  }
});
