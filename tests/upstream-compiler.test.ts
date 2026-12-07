import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createHash } from 'node:crypto';
import { fetchVerifiedCompilerFile } from '../src/upstream-compiler.js';

test('upstream compiler files are checksum-verified and fetched without credentials', async () => {
  const originalFetch = globalThis.fetch;
  const fixture = 'compiler test fixture';
  const hash = createHash('sha256').update(fixture).digest('hex');
  try {
    globalThis.fetch = async (url, options) => {
      assert.equal(url, 'https://test.example/compiler');
      assert.equal(options?.credentials, 'omit');
      assert.equal(options?.referrerPolicy, 'no-referrer');
      assert.equal(options?.redirect, 'error');
      return new Response(fixture);
    };
    assert.equal(new TextDecoder().decode(await fetchVerifiedCompilerFile('https://test.example/compiler', hash)), fixture);
    await assert.rejects(fetchVerifiedCompilerFile('https://test.example/compiler', '0'.repeat(64)), /checksum mismatch/);
    globalThis.fetch = async () => new Response('unavailable', { status: 503 });
    await assert.rejects(fetchVerifiedCompilerFile('https://test.example/compiler', hash), /HTTP 503/);
  } finally { globalThis.fetch = originalFetch; }
});
