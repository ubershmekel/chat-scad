import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { applyUrlParameters, sourceFromHash, syncModelUrl } from '../src/model-url.js';
import { MAX_SOURCE_BYTES } from '../src/shared.js';
import { findParameters } from '../src/scad-params.js';

const source = 'width = 10; // keep\nlabel = "old"; enabled = true; coords = [0,0,0];\ncube(width);';
const model = { open: './test.scad', source };
const url = new URL('https://example.com/chat-scad/?open=./test.scad&theme=dark#view');

test('source fragments decode once and preserve Unicode, newlines and URL punctuation', () => {
  const source = 'label = "☺ + & # = %20";\n// comment\ncube(1+2);';
  assert.equal(sourceFromHash('#source=' + encodeURIComponent(source)), source);
  assert.equal(sourceFromHash('#source=cube(1+2);'), 'cube(1+2);');
  assert.equal(sourceFromHash('#view'), undefined);
  assert.equal(sourceFromHash(''), undefined);
  for (const hash of ['#source=%E0%A4', '#source=%']) assert.throws(() => sourceFromHash(hash), /Invalid source link/);
  assert.throws(() => sourceFromHash('#source=%20%0A'), /no OpenSCAD source/);
  assert.equal(sourceFromHash('#source=' + 'a'.repeat(MAX_SOURCE_BYTES))?.length, MAX_SOURCE_BYTES);
  assert.throws(() => sourceFromHash('#source=' + encodeURIComponent('é'.repeat(MAX_SOURCE_BYTES / 2 + 1))), /2 MiB/);
});

test('fragment models share parameters, reset defaults, and retain arbitrary source edits', () => {
  const model = { fragment: true as const, source };
  const edited = source.replace('width = 10', 'width = 20');
  const shared = syncModelUrl(url, model, edited);
  assert.equal(shared.searchParams.has('open'), false);
  assert.equal(shared.searchParams.get('theme'), 'dark');
  assert.equal(shared.searchParams.get('param.width'), '20');
  assert.equal(applyUrlParameters(sourceFromHash(shared.hash)!, shared.searchParams), edited);
  const reset = syncModelUrl(shared, model, source);
  assert.deepEqual([...reset.searchParams], [['theme', 'dark']]);
  assert.equal(sourceFromHash(reset.hash), source);
  const changed = source + '\nsphere(5);';
  const rewritten = syncModelUrl(shared, model, changed);
  assert.equal(sourceFromHash(rewritten.hash), changed);
  assert.equal(rewritten.searchParams.has('param.width'), false);
  assert.equal(syncModelUrl(shared, undefined, source).hash, '');
  assert.equal(syncModelUrl(shared, { open: './other.scad', source }, source).hash, '');
});

test('URL overrides preserve source structure and escape strings as SCAD literals', () => {
  const query = new URLSearchParams({ 'param.width': '12.5', 'param.label': '"; cube(999); // ☺ & + #',
    'param.enabled': 'false', 'param.coords': '[1, 2, 3]', theme: 'dark' });
  const result = applyUrlParameters(source, query);
  assert.deepEqual(findParameters(result).map(parameter => parameter.value), [12.5, '"; cube(999); // ☺ & + #', false, '[1, 2, 3]']);
  assert.ok(result.includes('// keep'));
  assert.ok(result.endsWith('cube(width);'));
});

test('rejects unknown overrides, invalid types and extra SCAD statements', () => {
  for (const [name, value] of [['width', ''], ['width', 'NaN'], ['width', '1e999'], ['width', '10; cube(2)'],
    ['enabled', 'yes'], ['coords', '[1,2'], ['coords', '1; injected = 2']]) {
    assert.throws(() => applyUrlParameters(source, new URLSearchParams({ [`param.${name}`]: value })), /Invalid URL parameter/);
  }
  assert.throws(() => applyUrlParameters(source, new URLSearchParams('param.typo=1')), /Unknown URL parameter: typo/);
  assert.equal(applyUrlParameters(source, new URLSearchParams('param.width=11&param.width=12')).includes('width = 12;'), true);
});

test('sync replaces overrides, removes defaults, and round trips changed values', () => {
  const edited = applyUrlParameters(source, new URLSearchParams({ 'param.width': '20', 'param.label': 'Boat & ☺ + #', 'param.enabled': 'false' }));
  const result = syncModelUrl(url, model, edited);
  assert.equal(result.searchParams.get('param.label'), 'Boat & ☺ + #');
  assert.equal(result.searchParams.get('theme'), 'dark');
  assert.equal(result.hash, '#view');
  assert.equal(applyUrlParameters(source, result.searchParams), edited);
  const updated = syncModelUrl(result, model, edited.replace('width = 20;', 'width = 30;'));
  assert.deepEqual(updated.searchParams.getAll('param.width'), ['30']);
  const reset = syncModelUrl(updated, model, source);
  assert.deepEqual([...reset.searchParams], [['theme', 'dark'], ['open', './test.scad']]);
});

test('clears model URLs for local files and edits that cannot be shared as parameters', () => {
  for (const edited of [source + '\nsphere(5);', source.replace('cube(width)', 'sphere(width)'), source.replace('width = 10', 'width = label')]) {
    const result = syncModelUrl(url, model, edited);
    assert.equal(result.searchParams.has('open'), false);
    assert.equal(result.searchParams.get('theme'), 'dark');
    assert.equal(syncModelUrl(result, model, source).searchParams.get('open'), './test.scad');
  }
  assert.equal(syncModelUrl(url, undefined, source).searchParams.has('open'), false);
});

test('unchanged duplicate assignments do not prevent sharing unrelated edits', () => {
  const source = 'x=1; x=2; y=3; cube(x+y);';
  const model = { open: './test.scad', source };
  const edited = source.replace('y=3', 'y=4');
  const result = syncModelUrl(url, model, edited);
  assert.equal(result.searchParams.get('open'), './test.scad');
  assert.equal(result.searchParams.get('param.y'), '4');
  assert.equal(result.searchParams.has('param.x'), false);
  assert.equal(applyUrlParameters(source, result.searchParams), edited);
  assert.equal(syncModelUrl(url, model, source.replace('x=2', 'x=5')).searchParams.has('open'), false);
});

test('benchy text, scale and quality are shareable without serializing its large arrays', async () => {
  const source = await readFile(new URL('../samples/benchy.scad', import.meta.url), 'utf8');
  const query = new URLSearchParams({ 'param.stern_text': 'My Boat', 'param.model_scale': '1.5', 'param.quality': '24' });
  const edited = applyUrlParameters(source, query);
  const result = syncModelUrl(url, { open: './benchy.scad', source }, edited);
  assert.equal(result.searchParams.get('open'), './benchy.scad');
  assert.equal([...result.searchParams.keys()].filter(key => key.startsWith('param.')).length, 3);
  assert.equal(applyUrlParameters(source, result.searchParams), edited);
});
