import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { findParameters, replaceParameter, resetParameters, scaleParameter } from '../src/scad-params.js';

test('finds top-level variables without listing scoped assignments or comment/string contents', () => {
  const source = `// fake = 9;
include <settings.scad>
use <library.scad>
width = 20; enabled = true;
module body(local=10) { hidden=5; cube(hidden); }
function f(x=1) = let(n=2) x+n;
module simple(x=1) translate([x,0,0]) cube(x);
for(i=[0:2]) { hidden=3; cube(i); }
if (true) { hidden=4; } else { hidden=6; }
label = "not_a_param=1; // ] }";
vector = [for(i=[0:2]) i*2];
derived = width / 2;
$fn = 48; negative = - .25; exponent = 1e-3;`;
  const params = findParameters(source);
  assert.deepEqual(params.map(param => param.name), ['width', 'enabled', 'label', 'vector', 'derived', '$fn', 'negative', 'exponent']);
  assert.deepEqual(params.map(param => param.kind), ['number', 'boolean', 'string', 'expression', 'expression', 'number', 'number', 'number']);
  assert.equal(params[0].line, 4);
  assert.equal(params[6].value, -0.25);
  assert.equal(params[7].value, 0.001);
});

test('string suggestions support bare and quoted options and escaped text', () => {
  const params = findParameters('part = "plate"; // [plate,pyramid,handle]\nlabel = "a\\\"b"; // ["a,b", "quoted\\\"value", plain]');
  assert.equal(params[0].kind, 'string');
  assert.deepEqual(params[0].kind === 'string' && params[0].options, ['plate', 'pyramid', 'handle']);
  assert.equal(params[1].value, 'a"b');
  assert.deepEqual(params[1].kind === 'string' && params[1].options, ['a,b', 'quoted"value', 'plain']);
  const edited = replaceParameter('name = "old"; // keep this', findParameters('name = "old"; // keep this')[0], 'quote" slash\\\nnew');
  assert.equal(findParameters(edited)[0].value, 'quote" slash\\\nnew');
  assert.ok(edited.endsWith('; // keep this'));
});

test('SCAD Unicode escapes and options decode once and edits preserve their string values', () => {
  const source = String.raw`label = "\u263A \U01F680 \x41 \\u263A"; // ["\u263A", "\U01F680"]`;
  const parameter = findParameters(source)[0];
  assert.equal(parameter.value, '☺ 🚀 A \\u263A');
  assert.deepEqual(parameter.kind === 'string' && parameter.options, ['☺', '🚀']);
  const edited = replaceParameter(source, parameter, `${parameter.value}!`);
  assert.equal(findParameters(edited)[0].value, '☺ 🚀 A \\u263A!');
  assert.equal(findParameters(String.raw`s = "\U0001F600";`)[0].value, 'Ƕ00');
});

test('SCAD invalid and unknown escapes match the pinned compiler', () => {
  assert.equal(findParameters(String.raw`s = "\q \b \f \v \a \0 \u12 \xG1 \x80 \xFF";`)[0].value, 'q b f v a 0 u12 xG1 x80 xFF');
  assert.equal(findParameters(String.raw`s = "\u0000 \uD800 \U110000 \UFFFFFF \uD83D\uDE00";`)[0].value, ' '.repeat(10));
  assert.equal(findParameters('s = "a\\\nb";')[0].value, 'ab');
  const source = 's = "original";';
  const value = '\b\f\t\n\r"\\☺🚀';
  const edited = replaceParameter(source, findParameters(source)[0], value);
  assert.ok(edited.includes('\\u0008\\u000c'));
  assert.equal(findParameters(edited)[0].value, value);
});

test('updates only the value, reparses shifted offsets, and preserves other code and comments', () => {
  let source = 'width = 20; // dimensions\npart = "plate"; // [plate,pyramid]\ncoords = [1,2,3];\ncube(width);';
  source = replaceParameter(source, findParameters(source)[0], 123.5);
  source = replaceParameter(source, findParameters(source)[1], 'pyramid');
  source = replaceParameter(source, findParameters(source)[2], '[2, 3, 4]');
  assert.equal(source, 'width = 123.5; // dimensions\npart = "pyramid"; // [plate,pyramid]\ncoords = [2, 3, 4];\ncube(width);');
  assert.throws(() => replaceParameter(source, findParameters(source)[0], Infinity), /finite/);
  assert.throws(() => replaceParameter(source, findParameters(source)[2], '[1, 2'), /balanced/);
  assert.throws(() => replaceParameter(source, findParameters(source)[2], '1; injected = 2'), /balanced/);
});

test('numeric scaling has a centered 1x and handles fractions, negatives and zero', () => {
  for (const value of [150, -2.5, 0, 0.02]) {
    assert.equal(scaleParameter(value, -1), value * 0.5);
    assert.equal(scaleParameter(value, 0), value);
    assert.equal(scaleParameter(value, 1), value * 2);
  }
});

test('reset restores original expressions and duplicate assignments without discarding source edits', () => {
  const original = 'width = 10; width = 20; label = "old"; enabled = true; coords = [0,0,0]; shift = width / 2; cube(width);';
  const edited = 'width = 99; width = 88; label = "tweak"; enabled = false; coords = [1,2,3]; shift = 7; sphere(width); extra = 5; // keep';
  assert.equal(resetParameters(edited, original), original.replace('cube(width);', 'sphere(width); extra = 5; // keep'));
  assert.equal(resetParameters('cube(3);', original), 'cube(3);');
});

test('dreidel exposes the part options, every top-level assignment, and arrays', async () => {
  const source = await readFile(new URL('../samples/wide_dreidel_v6.scad', import.meta.url), 'utf8');
  const params = findParameters(source);
  assert.deepEqual(params[0].kind === 'string' && params[0].options, ['plate', 'pyramid', 'handle', 'handle_upright', 'assembled', 'fit_tests']);
  for (const name of ['base_width', 'stem_height', '$fn', 'eps', 'glyphs']) assert.ok(params.some(param => param.name === name));
  assert.ok(!params.some(param => param.name === 'x'));
  assert.equal(params.find(param => param.name === 'glyphs')?.kind, 'expression');
});
