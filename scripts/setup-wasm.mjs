import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { unzipSync } from 'fflate';

// The exact single-threaded build pinned by openscad/openscad-playground.
const url = 'https://files.openscad.org/playground/OpenSCAD-2025.03.25.wasm24456-WebAssembly-web.zip';
const sha256 = '0968af31b9c9b3bba68d9031de1695ccae51c32231a1aab4ef27b18c86379f3b';
const response = await fetch(url);
if (!response.ok) throw new Error(`Compiler download failed: HTTP ${response.status}`);
const archive = new Uint8Array(await response.arrayBuffer());
if (createHash('sha256').update(archive).digest('hex') !== sha256) {
  throw new Error('Compiler archive checksum mismatch; refusing to install.');
}
const files = unzipSync(archive);
await mkdir('vendor', { recursive: true });
for (const name of ['openscad.js', 'openscad.wasm']) {
  if (!files[name]) throw new Error(`Compiler archive is missing ${name}`);
  await writeFile(`vendor/${name}`, files[name]);
}
// Keep the upstream compiler's license next to the redistributed binary.
// The pinned binary predates the playground's current source revision. Use the
// checked-in GPL text instead of depending on a moving upstream license URL.
await writeFile('vendor/COPYING', await readFile('licenses/OpenSCAD-COPYING.txt'));
console.log(`Installed verified OpenSCAD WASM (${files['openscad.wasm'].length} bytes).`);
