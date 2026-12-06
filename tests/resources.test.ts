import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decodeResource, MAX_SOURCE_BYTES, safeName, toBase64 } from '../src/shared.js';

test('reads selected text or Unicode base64 without treating the URI as a URL', () => {
  const uri = 'opaque-host-resource://not-a-download-url';
  const source = '// café ⚙\ncube(12);';
  assert.equal(decodeResource([{ uri, text: source }], uri), source);
  const data = new TextEncoder().encode(source).buffer;
  assert.equal(decodeResource([{ uri, blob: toBase64(data) }], uri), source);
});

test('rejects missing, ambiguous, invalid UTF-8 and oversized resource content', () => {
  assert.throws(() => decodeResource([], 'x'), /no content/);
  assert.throws(() => decodeResource([{ uri: 'a', text: '' }, { uri: 'b', text: '' }], 'x'), /no content/);
  assert.throws(() => decodeResource([{ uri: 'x', blob: '/w==' }], 'x'));
  assert.throws(() => decodeResource([{ uri: 'x', text: 'a'.repeat(MAX_SOURCE_BYTES + 1) }], 'x'), /2 MiB/);
});

test('export names cannot contain paths or markup', () => {
  assert.equal(safeName('../../my-model.scad'), 'my-model.scad');
  assert.equal(safeName('C:\\tmp\\model.scad'), 'model.scad');
  assert.equal(safeName('<script>.scad'), '_script_.scad');
});
