// The publisher must verify this archive contains the pinned compiler's complete
// corresponding source, including dependency sources and build scripts.
// The checksum verifies integrity, not source completeness or build provenance.
import { createHash } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { readFile, unlink, writeFile } from 'node:fs/promises';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';

const { OPENSCAD_SOURCE_URL: sourceUrl, OPENSCAD_SOURCE_SHA256: expectedHash } = process.env;
if (!sourceUrl || !/^[a-f0-9]{64}$/i.test(expectedHash ?? '')) {
  throw new Error('Pages deployment requires OPENSCAD_SOURCE_URL and OPENSCAD_SOURCE_SHA256 for a verified complete corresponding-source .tar.gz archive. See README.md.');
}
if (new URL(sourceUrl).protocol !== 'https:') throw new Error('Compiler source URL must use HTTPS.');
const response = await fetch(sourceUrl);
if (!response.ok || !response.body) throw new Error(`Compiler source download failed: HTTP ${response.status}`);
if (new URL(response.url).protocol !== 'https:') throw new Error('Compiler source download redirected away from HTTPS.');
const hash = createHash('sha256');
const destination = 'dist/public/openscad-source.tar.gz';
try {
  await pipeline(Readable.fromWeb(response.body), new Transform({
    transform(chunk, encoding, callback) { hash.update(chunk); callback(null, chunk); },
  }), createWriteStream(destination));
  if (hash.digest('hex') !== expectedHash.toLowerCase()) throw new Error('Compiler source archive checksum mismatch.');
} catch (error) {
  await unlink(destination).catch(() => {});
  throw error;
}
await writeFile('dist/public/SOURCE.txt', `OpenSCAD 2025.03.25.wasm24456 (git ce5039f8a)\nComplete corresponding source: ./openscad-source.tar.gz\nArchive SHA-256: ${expectedHash.toLowerCase()}\nViewer source: https://github.com/ubershmekel/chat-scad\nViewer code is MIT; OpenSCAD and combined distributions retain GPL obligations.\n`);
console.log('Prepared Pages artifact with compiler corresponding source.');
const html = await readFile('dist/public/index.html', 'utf8');
await writeFile('dist/public/index.html', html.replace('</main>', '<p class="hint"><a href="./openscad-source.tar.gz" download>OpenSCAD complete corresponding source</a></p></main>'));
