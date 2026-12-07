import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BoxGeometry } from 'three';
import { strFromU8, unzipSync } from 'fflate';
import { export3mf } from '../src/export-3mf.js';

test('3MF welds shared vertices, retains coordinates/colors, and links its model part', () => {
  const geometry = new BoxGeometry(10, 20, 30).translate(5, 10, 15).toNonIndexed();
  const positions = geometry.getAttribute('position').array as Float32Array;
  const colors = new Float32Array(positions.length);
  for (let i = 0; i < colors.length; i += 3) colors[i < colors.length / 2 ? i : i + 1] = 1;
  const archive = unzipSync(export3mf(positions, colors, 'A < B & "C"'));
  const model = strFromU8(archive['3D/3dmodel.model']);
  assert.equal((model.match(/<vertex /g) ?? []).length, 8);
  assert.equal((model.match(/<triangle /g) ?? []).length, 12);
  assert.match(model, /unit="millimeter"/);
  assert.match(model, /#FF0000FF/);
  assert.match(model, /#00FF00FF/);
  assert.match(model, /A &lt; B &amp; &quot;C&quot;/);
  assert.match(model, /<vertex x="10" y="20" z="30"/);
  assert.match(strFromU8(archive['_rels/.rels']), /Target="\/3D\/3dmodel.model"/);
  assert.match(strFromU8(archive['[Content_Types].xml']), /3dmanufacturing-3dmodel\+xml/);
  geometry.dispose();
});

test('3MF rejects invalid geometry instead of emitting a corrupt package', () => {
  assert.throws(() => export3mf(new Float32Array(), new Float32Array()));
  assert.throws(() => export3mf(new Float32Array(9), new Float32Array(6)));
  assert.throws(() => export3mf(new Float32Array([NaN, 0, 0, 1, 0, 0, 0, 1, 0]), new Float32Array(9)));
});
