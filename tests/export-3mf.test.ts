import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BoxGeometry } from 'three';
import { strFromU8, unzipSync } from 'fflate';
import { export3mf, export3mfObjects } from '../src/export-3mf.js';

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

test('3MF without colors keeps geometry and names but has no material references', () => {
  const positions = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]);
  const part = { positions, colors: new Float32Array(9) };
  const model = strFromU8(unzipSync(export3mfObjects([{ ...part, name: 'a' }, { ...part, name: 'b' }], false))['3D/3dmodel.model']);
  assert.doesNotMatch(model, /basematerials|displaycolor|pid=|pindex=|p1=/);
  assert.match(model, /<object id="2" type="model" name="b"><mesh>/);
  assert.equal((model.match(/<triangle v1="0" v2="1" v3="2"\/>/g) ?? []).length, 2);
});

test('3MF rejects invalid geometry instead of emitting a corrupt package', () => {
  assert.throws(() => export3mf(new Float32Array(), new Float32Array()));
  assert.throws(() => export3mf(new Float32Array(9), new Float32Array(6)));
  assert.throws(() => export3mf(new Float32Array([NaN, 0, 0, 1, 0, 0, 0, 1, 0]), new Float32Array(9)));
});

test('3MF object names replace XML-forbidden characters and preserve valid Unicode', () => {
  const positions = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]);
  const name = 'Handle\u0001\uFFFE\uFFFF\uD800x\uDC00 \u{1F680}';
  const archive = unzipSync(export3mf(positions, new Float32Array(9), name));
  const model = strFromU8(archive['3D/3dmodel.model']);
  assert.ok(model.includes('name="Handle\uFFFD\uFFFD\uFFFD\uFFFDx\uFFFD \u{1F680}"'));
  assert.doesNotMatch(model, /[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/u);
});

test('3MF keeps overlapping meshes as named objects with independent indices and build items', () => {
  const geometry = new BoxGeometry(2, 4, 6).translate(10, 20, 30).toNonIndexed();
  const positions = geometry.getAttribute('position').array as Float32Array;
  const red = new Float32Array(positions.length), blue = new Float32Array(positions.length);
  for (let i = 0; i < positions.length; i += 3) { red[i] = 1; blue[i + 2] = 1; }
  const archive = unzipSync(export3mfObjects([
    { name: 'body & base', positions, colors: red },
    { name: 'handle', positions, colors: blue },
  ]));
  const model = strFromU8(archive['3D/3dmodel.model']);
  assert.equal((model.match(/<object /g) ?? []).length, 2);
  assert.equal((model.match(/<vertex /g) ?? []).length, 16);
  assert.equal((model.match(/<triangle /g) ?? []).length, 24);
  assert.match(model, /<object id="1" type="model" name="body &amp; base"/);
  assert.match(model, /<object id="2" type="model" name="handle"/);
  assert.match(model, /<basematerials id="3">/);
  assert.match(model, /<build><item objectid="1"\/><item objectid="2"\/><\/build>/);
  assert.match(model, /#FF0000FF/);
  assert.match(model, /#0000FFFF/);
  for (const object of model.matchAll(/<object .*?<\/object>/gs)) {
    assert.match(object[0], /<vertex x="11" y="22" z="33"/);
    for (const triangle of object[0].matchAll(/v[123]="(\d+)"/g)) assert.ok(Number(triangle[1]) < 8);
  }
  assert.throws(() => export3mfObjects([]), /no objects/);
  assert.throws(() => export3mfObjects([{ name: 'empty', positions: new Float32Array(), colors: new Float32Array() }]), /Invalid mesh/);
  geometry.dispose();
});
