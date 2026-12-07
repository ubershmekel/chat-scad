// Test the exact Pages artifact under a repository subpath, without MCP or CSP headers.
// GitHub Pages must rely on the document's own CSP meta tag.
import { createServer } from 'node:http';
import { readFile, readdir } from 'node:fs/promises';

const root = new URL('../dist/public/', import.meta.url);
const files = new Set(await readdir(root));
const mime = { html: 'text/html', js: 'text/javascript', css: 'text/css', wasm: 'application/wasm', svg: 'image/svg+xml', png: 'image/png' };
createServer(async (request, response) => {
  const pathname = new URL(request.url, 'http://localhost').pathname;
  const name = pathname === '/chat-scad/' ? 'index.html' : pathname.replace(/^\/chat-scad\//, '');
  if (!pathname.startsWith('/chat-scad/') || !files.has(name)) {
    response.writeHead(404).end(); return;
  }
  try {
    response.writeHead(200, { 'Content-Type': mime[name.split('.').pop()] ?? 'text/plain' });
    response.end(await readFile(new URL(name, root)));
  } catch { response.writeHead(500).end(); }
}).listen(Number(process.env.PORT), '127.0.0.1');
