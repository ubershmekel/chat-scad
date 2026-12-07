import { build } from 'esbuild';
import { cp, mkdir, readFile, writeFile } from 'node:fs/promises';

const pages = process.argv.includes('--pages');
const publicDir = pages ? 'dist/pages' : 'dist/public';
// Social crawlers need absolute image URLs; regular assets stay path-relative.
const siteUrl = new URL(process.env.SITE_URL ?? 'https://ubershmekel.github.io/chat-scad/');
if (!['http:', 'https:'].includes(siteUrl.protocol) || siteUrl.username || siteUrl.password || siteUrl.search || siteUrl.hash) {
  throw new Error('SITE_URL must be an HTTP(S) URL without credentials, query, or fragment.');
}
if (!siteUrl.pathname.endsWith('/')) siteUrl.pathname += '/';
let viewerHtml = (await readFile('src/viewer.html', 'utf8')).replaceAll('__SITE_URL__', siteUrl.href.replaceAll('&', '&amp;').replaceAll('"', '&quot;'));
if (pages) {
  viewerHtml = viewerHtml
    .replace("script-src 'self' 'wasm-unsafe-eval'", "script-src 'self' blob: 'wasm-unsafe-eval'")
    .replace("connect-src 'self';", "connect-src 'self' https://openscad.ochafik.com;");
}

await mkdir(publicDir, { recursive: true });
if (!pages) {
  try { await readFile('vendor/openscad.wasm'); }
  catch { throw new Error('Missing compiler. Run npm run setup:wasm first.'); }
}
await Promise.all([
  build({ entryPoints: ['src/viewer.ts'], outfile: `${publicDir}/viewer.js`, bundle: true,
    format: 'esm', platform: 'browser', target: 'es2022', minify: true }),
  build({ entryPoints: ['src/compiler.worker.ts'], outfile: `${publicDir}/compiler.worker.js`,
    bundle: true, format: 'esm', platform: 'browser', target: 'es2022', minify: true, external: ['./openscad.js'],
    define: { UPSTREAM_COMPILER: String(pages) } }),
  ...pages ? [] : [
  build({ entryPoints: ['src/bridge.ts'], outfile: 'dist/bridge.js', bundle: true,
    format: 'iife', platform: 'browser', target: 'es2022', minify: true }),
  build({ entryPoints: ['src/server.ts'], outfile: 'dist/server.js', bundle: true,
    packages: 'external', format: 'esm', platform: 'node', target: 'node22' }),
  cp('vendor/openscad.js', 'dist/public/openscad.js'),
  cp('vendor/openscad.wasm', 'dist/public/openscad.wasm'),
  ],
  writeFile(`${publicDir}/index.html`, viewerHtml),
  ...['logo.svg', 'favicon.svg', 'favicon-32.png', 'apple-touch-icon.png', 'social-preview.png'].map(name => cp(`assets/${name}`, `${publicDir}/${name}`)),
  cp('src/viewer.css', `${publicDir}/viewer.css`),
  cp('licenses/OpenSCAD-COPYING.txt', `${publicDir}/OPENSCAD-COPYING.txt`),
  cp('LICENSE', `${publicDir}/LICENSE.txt`),
  cp('THIRD_PARTY_NOTICES.md', `${publicDir}/THIRD_PARTY_NOTICES.md`),
  cp('samples/bracket.scad', `${publicDir}/bracket.scad`),
]);
if (!pages) {
const js = (await readFile('dist/bridge.js', 'utf8')).replace(/<\/script/gi, '<\\/script');
await writeFile('dist/app.html', `<!doctype html><html><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>OpenSCAD preview</title><style>
html,body{margin:0;width:100%;height:100%;font:14px system-ui;background:#111923;color:#e5edf5}
#shell{height:100vh;min-height:480px}iframe{border:0;width:100%;height:100%;display:block}
#notice{padding:12px;margin:0}#notice:empty{display:none}
</style></head><body><p id="notice" role="status">Connecting to file viewer…</p>
<div id="shell"></div><script>${js}</script></body></html>`);
}
console.log(pages ? 'Built Pages viewer in dist/pages (compiler loaded directly from upstream).' : 'Built viewer, worker, MCP UI resource, and server.');
