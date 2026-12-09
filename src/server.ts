import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { createMcpHandler, McpServer } from '@modelcontextprotocol/server';
import { OpenAIExtensions, OpenAIFileEntrypointInputSchema } from '@openai/mcp-extensions/server';
import type { OpenAIUiToolMetadata } from '@openai/mcp-extensions/server';
import { z } from 'zod';

const port = Number(process.env.PORT ?? 3000);
const publicUrl = new URL(process.env.PUBLIC_ORIGIN ?? `http://localhost:${port}`);
if (!['http:', 'https:'].includes(publicUrl.protocol) || publicUrl.pathname !== '/' || publicUrl.search || publicUrl.hash || publicUrl.username || publicUrl.password) {
  throw new Error('PUBLIC_ORIGIN must be an HTTP(S) origin without a path or credentials.');
}
const origin = publicUrl.origin;
const appUri = 'ui://chat-scad/viewer.html';
const base = new URL('./', import.meta.url);
const html = (await readFile(new URL('app.html', base), 'utf8'))
  .replace('<head>', `<head><meta name="viewer-origin" content="${origin}">`);

const mcp = createMcpHandler(() => {
  const server = new McpServer({ name: 'chat-scad', version: '0.1.0' });
  new OpenAIExtensions(server);
  server.registerResource('openscad-viewer', appUri, { mimeType: 'text/html;profile=mcp-app' }, async () => ({
    contents: [{ uri: appUri, mimeType: 'text/html;profile=mcp-app', text: html,
      _meta: {
        ui: { csp: { frameDomains: [origin], resourceDomains: [], connectDomains: [] } },
      },
    }],
  }));
  server.registerTool('open_scad', {
    title: 'OpenSCAD preview',
    description: 'Interactive preview for an opened .scad file. Compiles locally in the viewer.',
    inputSchema: OpenAIFileEntrypointInputSchema,
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
    _meta: {
      ui: { resourceUri: appUri, visibility: ['app'] },
      'openai/ui': { entrypoints: [{ type: 'file', extensions: ['.scad'] }] } satisfies OpenAIUiToolMetadata,
    },
  }, async () => ({ content: [] }));
  // Optional portable MCP Apps entrypoint for hosts without file handlers.
  // Disabled by default so ChatGPT's primary experience remains file opening.
  if (process.env.ENABLE_SOURCE_TOOL === '1') {
    server.registerTool('preview_scad_source', {
      title: 'Preview OpenSCAD source',
      description: 'Show an interactive 3D preview of self-contained OpenSCAD source. Compilation runs in the viewer.',
      inputSchema: z.object({ source: z.string().max(200_000), name: z.string().max(150).default('model.scad') }),
      annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
      _meta: { ui: { resourceUri: appUri } },
    }, async () => ({ content: [{ type: 'text', text: 'OpenSCAD source is ready for client-side preview.' }] }));
  }
  return server;
});

// Explicit static routes: never map a host resource URI to a server file path.
const sampleFiles = JSON.parse(await readFile(new URL('public/samples.json', base), 'utf8')) as string[];
const assets: Record<string, [string, string]> = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/viewer.js': ['viewer.js', 'text/javascript; charset=utf-8'],
  '/viewer.css': ['viewer.css', 'text/css; charset=utf-8'],
  '/logo.svg': ['logo.svg', 'image/svg+xml'],
  '/favicon.svg': ['favicon.svg', 'image/svg+xml'],
  '/favicon-32.png': ['favicon-32.png', 'image/png'],
  '/apple-touch-icon.png': ['apple-touch-icon.png', 'image/png'],
  '/social-preview.png': ['social-preview.png', 'image/png'],
  '/compiler.worker.js': ['compiler.worker.js', 'text/javascript; charset=utf-8'],
  '/openscad.js': ['openscad.js', 'text/javascript; charset=utf-8'],
  '/openscad.wasm': ['openscad.wasm', 'application/wasm'],
  '/liberation-fonts.zip': ['liberation-fonts.zip', 'application/zip'],
  '/Liberation-Fonts-LICENSE.txt': ['Liberation-Fonts-LICENSE.txt', 'text/plain; charset=utf-8'],
  ...Object.fromEntries(sampleFiles.map(name => [`/${encodeURIComponent(name)}`, [name, 'text/plain; charset=utf-8'] as [string, string]])),
  '/OPENSCAD-COPYING.txt': ['OPENSCAD-COPYING.txt', 'text/plain; charset=utf-8'],
  '/LICENSE.txt': ['LICENSE.txt', 'text/plain; charset=utf-8'],
  '/THIRD_PARTY_NOTICES.md': ['THIRD_PARTY_NOTICES.md', 'text/plain; charset=utf-8'],
};
const csp = "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self'; connect-src 'self' https: http:; style-src 'self'; img-src 'self' data:; base-uri 'none'; form-action 'none'";

createServer(async (req, res) => {
  try {
    const path = new URL(req.url ?? '/', origin).pathname;
    if (path === '/mcp') {
      const chunks: Buffer[] = [];
      let size = 0;
      for await (const chunk of req) {
        size += chunk.length;
        if (size > 1024 * 1024) { res.writeHead(413).end(); return; }
        chunks.push(chunk);
      }
      const headers = new Headers();
      for (const [key, value] of Object.entries(req.headers)) {
        if (value != null) headers.set(key, Array.isArray(value) ? value.join(', ') : value);
      }
      const request = new Request(`${origin}/mcp`, { method: req.method, headers,
        ...(['GET', 'HEAD'].includes(req.method ?? 'GET') ? {} : { body: new Uint8Array(Buffer.concat(chunks)).buffer }),
      });
      const response = await mcp.fetch(request);
      res.writeHead(response.status, Object.fromEntries(response.headers));
      if (response.body) Readable.fromWeb(response.body as import('node:stream/web').ReadableStream).pipe(res);
      else res.end();
      return;
    }
    if (path === '/healthz') { res.writeHead(200, { 'Content-Type': 'text/plain' }).end('ok'); return; }
    const asset = assets[path];
    if (!asset) { res.writeHead(404).end('Not found'); return; }
    if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405, { Allow: 'GET, HEAD' }).end(); return; }
    const body = await readFile(fileURLToPath(new URL(`public/${asset[0]}`, base)));
    res.writeHead(200, { 'Content-Type': asset[1], 'Content-Length': body.length,
      'Content-Security-Policy': csp, 'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer', 'Cache-Control': 'no-cache',
    });
    res.end(req.method === 'HEAD' ? undefined : body);
  } catch (error) {
    console.error(error);
    if (!res.headersSent) res.writeHead(500);
    res.end('Server error');
  }
}).listen(port, process.env.HOST ?? '127.0.0.1', () => {
  console.log(`OpenSCAD preview: http://localhost:${port} | MCP: ${origin}/mcp`);
});
