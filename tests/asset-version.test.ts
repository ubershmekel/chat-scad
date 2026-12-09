import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { promisify } from 'node:util';
import { test } from 'node:test';
import { createHash } from 'node:crypto';

test('Pages HTML, CSS, viewer, and compiler worker use the same deterministic build version', async () => {
  const build = () => promisify(execFile)(process.execPath, ['scripts/build.mjs', '--pages']);
  await build();
  const root = new URL('../dist/pages/', import.meta.url);
  const html = await readFile(new URL('index.html', root), 'utf8');
  const version = /name="chat-scad-build" content="([a-f0-9]{16})"/.exec(html)?.[1];
  assert.ok(version, 'Built HTML must identify its build');
  assert.ok(html.includes(`src="./viewer.js?v=${version}"`));
  assert.ok(html.includes(`href="./viewer.css?v=${version}"`));
  const viewer = await readFile(new URL('viewer.js', root), 'utf8');
  assert.ok(viewer.includes(`compiler.worker.js?v=${version}`), 'Compiler worker must share the viewer build version');
  const fonts = await readFile(new URL('liberation-fonts.zip', root));
  assert.deepEqual(fonts, await readFile(new URL('../assets/liberation-fonts.zip', import.meta.url)));
  const fontVersion = createHash('sha256').update(fonts).digest('hex').slice(0, 16);
  const worker = await readFile(new URL('compiler.worker.js', root), 'utf8');
  assert.ok(worker.includes(`liberation-fonts.zip?v=${fontVersion}`), 'Compiler must request the matching font archive');
  assert.ok(!html.includes('__BUILD_VERSION__'));
  await build();
  assert.equal(await readFile(new URL('index.html', root), 'utf8'), html, 'Unchanged sources must retain cache keys');
});
