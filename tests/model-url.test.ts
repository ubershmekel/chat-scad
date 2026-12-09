import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { deflateRawSync, inflateRawSync } from 'node:zlib';
import { applyUrlParameters, compactModelUrl, compressedSourceHash, hasCompressedSourceHash, modelUrlParameters, sourceFromHash, syncModelUrl } from '../src/model-url.js';
import { MAX_SOURCE_BYTES } from '../src/shared.js';
import { findParameters } from '../src/scad-params.js';

const source = 'width = 10; // keep\nlabel = "old"; enabled = true; coords = [0,0,0];\ncube(width);';
const model = { open: './test.scad', source };
const url = new URL('https://example.com/chat-scad/?open=./test.scad&theme=dark#view');

test('compressed links interoperate with raw DEFLATE and unpadded Base64url from Node', async () => {
  const source = 'label = "☺ + & # = %20";\n// comment\ncube(1+2);';
  const hash = compressedSourceHash(source);
  assert.match(hash, /^#sourcez=[A-Za-z0-9_-]+$/);
  assert.equal(inflateRawSync(Buffer.from(hash.slice('#sourcez='.length), 'base64url')).toString('utf8'), source);
  const independent = deflateRawSync(Buffer.from(source)).toString('base64url');
  assert.equal(sourceFromHash('#sourcez=' + independent), source);
  const sample = await readFile(new URL('../samples/wide_dreidel_v6.scad', import.meta.url), 'utf8');
  assert.ok(compressedSourceHash(sample).length < encodeURIComponent(sample).length / 2);
  assert.equal(sourceFromHash(compressedSourceHash(sample)), sample);
});

test('compressed links reject malformed data, invalid UTF-8 and excessive decoded size', () => {
  for (const payload of ['', 'A', '_w', '%21', 'abc=', 'abcd+/', deflateRawSync(Buffer.from(source)).subarray(0, 3).toString('base64url'),
    deflateRawSync(new Uint8Array([0xff])).toString('base64url')]) {
    assert.throws(() => sourceFromHash('#sourcez=' + payload), /Invalid compressed source link/);
  }
  const empty = deflateRawSync(Buffer.from(' \n')).toString('base64url');
  assert.throws(() => sourceFromHash('#sourcez=' + empty), /no OpenSCAD source/);
  const atLimit = 'é'.repeat(MAX_SOURCE_BYTES / 2);
  assert.equal(sourceFromHash(compressedSourceHash(atLimit)), atLimit);
  const oversized = deflateRawSync(Buffer.from(atLimit + 'é')).toString('base64url');
  assert.throws(() => sourceFromHash('#sourcez=' + oversized), /2 MiB/);
  assert.throws(() => compressedSourceHash(atLimit + 'é'), /2 MiB/);
  assert.throws(() => sourceFromHash('#sourcez=' + 'a'.repeat(3 * MAX_SOURCE_BYTES)), /2 MiB/);
});

test('compact URLs embed edited source and discard only original model inputs', () => {
  const initial = new URL('https://example.com/chat-scad/?open=./test.scad&param.width=12&theme=dark#source=old&p.width=14');
  const edited = source.replace('width = 10', 'width = 20');
  const compact = compactModelUrl(initial, edited);
  assert.deepEqual([...compact.searchParams], [['theme', 'dark']]);
  assert.equal(sourceFromHash(compact.hash), edited);
  assert.equal(initial.searchParams.get('open'), './test.scad');
  assert.throws(() => compactModelUrl(initial, ' \n'), /no OpenSCAD source/);
});

test('compressed model edits preserve their format, parameter defaults and clearing behavior', () => {
  const model = { fragment: true as const, compressed: true, source };
  const initial = compactModelUrl(url, source);
  const edited = source.replace('width = 10', 'width = 20');
  const shared = syncModelUrl(initial, model, edited);
  assert.ok(shared.hash.startsWith('#sourcez='));
  assert.equal(sourceFromHash(shared.hash), source);
  assert.equal(applyUrlParameters(sourceFromHash(shared.hash)!, modelUrlParameters(shared)), edited);
  const reset = syncModelUrl(shared, model, source);
  assert.equal(modelUrlParameters(reset).has('p.width'), false);
  assert.equal(sourceFromHash(reset.hash), source);
  const rewritten = syncModelUrl(shared, model, source + '\nsphere(5);');
  assert.equal(sourceFromHash(rewritten.hash), source + '\nsphere(5);');
  assert.equal(modelUrlParameters(rewritten).has('p.width'), false);
  for (const value of ['', 'a'.repeat(MAX_SOURCE_BYTES + 1)]) assert.equal(syncModelUrl(shared, model, value).hash, '');
  assert.equal(syncModelUrl(shared, undefined, source).hash, '');
  assert.equal(syncModelUrl(shared, { open: './test.scad', source }, source).hash, '');
});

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
  assert.equal(modelUrlParameters(shared).get('p.width'), '20');
  assert.equal(applyUrlParameters(sourceFromHash(shared.hash)!, modelUrlParameters(shared)), edited);
  const reset = syncModelUrl(shared, model, source);
  assert.deepEqual([...reset.searchParams], [['theme', 'dark']]);
  assert.equal(sourceFromHash(reset.hash), source);
  const changed = source + '\nsphere(5);';
  const rewritten = syncModelUrl(shared, model, changed);
  assert.equal(sourceFromHash(rewritten.hash), changed);
  assert.equal(modelUrlParameters(rewritten).has('p.width'), false);
  assert.equal(syncModelUrl(shared, undefined, source).hash, '');
  assert.equal(syncModelUrl(shared, { open: './other.scad', source }, source).hash, '');
});

test('URL overrides preserve source structure and escape strings as SCAD literals', () => {
  const query = new URLSearchParams({ 'p.width': '12.5', 'p.label': '"; cube(999); // ☺ & + #',
    'p.enabled': 'false', 'p.coords': '[1, 2, 3]', theme: 'dark' });
  const result = applyUrlParameters(source, query);
  assert.deepEqual(findParameters(result).map(parameter => parameter.value), [12.5, '"; cube(999); // ☺ & + #', false, '[1, 2, 3]']);
  assert.ok(result.includes('// keep'));
  assert.ok(result.endsWith('cube(width);'));
});

test('rejects unknown overrides, invalid types and extra SCAD statements', () => {
  for (const [name, value] of [['width', ''], ['width', 'NaN'], ['width', '1e999'], ['width', '10; cube(2)'],
    ['enabled', 'yes'], ['coords', '[1,2'], ['coords', '1; injected = 2']]) {
    assert.throws(() => applyUrlParameters(source, new URLSearchParams({ [`p.${name}`]: value })), /Invalid URL parameter/);
  }
  assert.throws(() => applyUrlParameters(source, new URLSearchParams('p.typo=1')), /Unknown URL parameter: typo/);
  assert.equal(applyUrlParameters(source, new URLSearchParams('p.width=11&p.width=12')).includes('width = 12;'), true);
});

test('sync replaces overrides, removes defaults, and round trips changed values', () => {
  const edited = applyUrlParameters(source, new URLSearchParams({ 'p.width': '20', 'p.label': 'Boat & ☺ + #', 'p.enabled': 'false' }));
  const result = syncModelUrl(url, model, edited);
  assert.equal(modelUrlParameters(result).get('p.label'), 'Boat & ☺ + #');
  assert.equal(result.searchParams.get('theme'), 'dark');
  assert.ok(result.hash.startsWith('#view&p.'));
  assert.equal(applyUrlParameters(source, modelUrlParameters(result)), edited);
  const updated = syncModelUrl(result, model, edited.replace('width = 20;', 'width = 30;'));
  assert.deepEqual(modelUrlParameters(updated).getAll('p.width'), ['30']);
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
  assert.equal(modelUrlParameters(result).get('p.y'), '4');
  assert.equal(modelUrlParameters(result).has('p.x'), false);
  assert.equal(applyUrlParameters(source, modelUrlParameters(result)), edited);
  assert.equal(syncModelUrl(url, model, source.replace('x=2', 'x=5')).searchParams.has('open'), false);
});

test('benchy text, scale and quality are shareable without serializing its large arrays', async () => {
  const source = await readFile(new URL('../samples/benchy.scad', import.meta.url), 'utf8');
  const query = new URLSearchParams({ 'p.stern_text': 'My Boat', 'p.model_scale': '1.5', 'p.quality': '24' });
  const edited = applyUrlParameters(source, query);
  const result = syncModelUrl(url, { open: './benchy.scad', source }, edited);
  assert.equal(result.searchParams.get('open'), './benchy.scad');
  assert.equal([...modelUrlParameters(result).keys()].length, 3);
  assert.equal(applyUrlParameters(source, modelUrlParameters(result)), edited);
});

test('fragment fields allow either order, preserve source punctuation, and prefer compressed source', () => {
  const inline = 'width=10; label="+ & = # %20 ☺"; cube(width);';
  for (const hash of ['#source=' + encodeURIComponent(inline) + '&p.width=20',
    '#p.width=20&source=' + encodeURIComponent(inline),
    '#p.width=20&' + compressedSourceHash(inline).slice(1)]) {
    assert.equal(sourceFromHash(hash), inline);
    assert.equal(modelUrlParameters(new URL('https://example.com/' + hash)).get('p.width'), '20');
  }
  const combined = '#source=wrong&' + compressedSourceHash(inline).slice(1);
  assert.equal(sourceFromHash(combined), inline);
  assert.equal(hasCompressedSourceHash(combined), true);
  assert.throws(() => sourceFromHash('#p.width=20&sourcez=_w'), /Invalid compressed source link/);
  assert.throws(() => sourceFromHash('#p.width=20&source=%'), /Invalid source link/);
});

test('legacy query overrides load, fragment values win, and edits migrate to p.* fragments', () => {
  const initial = new URL('https://example.com/?open=./test.scad&param.width=15&param.label=Old&theme=dark#view&p.width=20&p.width=25');
  const edited = applyUrlParameters(source, modelUrlParameters(initial));
  assert.ok(edited.includes('width = 25;'));
  assert.ok(edited.includes('label = "Old";'));
  const shared = syncModelUrl(initial, model, edited);
  assert.deepEqual([...shared.searchParams], [['theme', 'dark'], ['open', './test.scad']]);
  assert.ok(shared.hash.startsWith('#view&p.'));
  assert.equal(applyUrlParameters(source, modelUrlParameters(shared)), edited);
  const reset = syncModelUrl(shared, model, source);
  assert.equal(reset.hash, '#view');
  assert.equal(syncModelUrl(shared, undefined, source).hash, '#view');
  const compact = compactModelUrl(shared, edited);
  assert.equal(sourceFromHash(compact.hash), edited);
  assert.deepEqual([...modelUrlParameters(compact)], []);
});
