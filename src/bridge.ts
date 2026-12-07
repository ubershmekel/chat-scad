import { App } from '@modelcontextprotocol/ext-apps';
import { OpenAIExtensions, OpenAIFileEntrypointInputSchema } from '@openai/mcp-extensions/app';
import { decodeResource, MAX_SOURCE_BYTES, MAX_STL_BYTES, safeName, toBase64 } from './shared.js';

declare const BUILD_VERSION: string;

const notice = document.querySelector<HTMLParagraphElement>('#notice')!;
const origin = document.querySelector<HTMLMetaElement>('meta[name="viewer-origin"]')!.content;
const channel = Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, '0')).join('');
const frame = document.createElement('iframe');
frame.title = 'Interactive OpenSCAD model';
frame.src = `${origin}/?embedded=1&v=${BUILD_VERSION}#${channel}`;
frame.setAttribute('sandbox', 'allow-scripts allow-same-origin');
const app = new App({ name: 'chat-scad', version: '0.1.0' }, {}, { autoResize: false });
const extensions = new OpenAIExtensions(app);
let ready = false;
let connected = false;
let revision = 0;
let currentFile: { name: string; source: string } | undefined;
let pendingName: string | undefined;
let currentError: string | undefined;

function send(payload: Record<string, unknown>) {
  frame.contentWindow?.postMessage({ ...payload, channel }, origin);
}
function flush() {
  if (!ready || !connected) return;
  send({ type: 'capabilities', export: !!app.getHostCapabilities()?.downloadFile });
  if (currentError) send({ type: 'error', message: currentError });
  else if (currentFile) send({ type: 'source', ...currentFile });
  else if (pendingName) send({ type: 'loading', name: pendingName });
}
function fail(error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  currentError = message;
  notice.textContent = message;
  if (ready) send({ type: 'error', message });
}

window.addEventListener('message', async (event) => {
  if (event.source !== frame.contentWindow || event.origin !== origin || event.data?.channel !== channel) return;
  if (event.data.type === 'ready') {
    ready = true;
    clearTimeout(frameTimeout);
    if (!currentError) notice.textContent = '';
    flush();
  } else if (event.data.type === 'export') {
    const { bytes, mimeType, name } = event.data;
    if (!(bytes instanceof ArrayBuffer) || bytes.byteLength > (mimeType === 'text/plain' ? MAX_SOURCE_BYTES : MAX_STL_BYTES) || typeof name !== 'string' || !['model/stl', 'model/3mf', 'text/plain'].includes(mimeType)) return;
    try {
      if (!connected || !app.getHostCapabilities()?.downloadFile) throw new Error('This host does not support file exports. Use the standalone viewer to export.');
      const result = await app.downloadFile({ contents: [{ type: 'resource', resource: {
        uri: `file:///${encodeURIComponent(safeName(name))}`, mimeType, blob: toBase64(bytes),
      } }] });
      if (result.isError) throw new Error('Export was cancelled or denied by the host.');
      send({ type: 'export-result' });
    } catch (error) {
      send({ type: 'export-result', error: error instanceof Error ? error.message : String(error) });
    }
  }
});

// Register before connect: initial file input can arrive during initialization.
app.ontoolinput = async ({ arguments: args }) => {
  const thisRevision = ++revision;
  currentFile = undefined;
  currentError = undefined;
  pendingName = undefined;
  if (typeof args?.source === 'string') {
    currentFile = { name: safeName(typeof args.name === 'string' ? args.name : 'model.scad'), source: args.source };
    notice.textContent = '';
    flush();
    return;
  }
  const input = OpenAIFileEntrypointInputSchema.safeParse(args);
  if (!input.success) { fail(new Error('Open a .scad file to use this viewer.')); return; }
  notice.textContent = `Reading ${safeName(input.data.file.name)}…`;
  pendingName = safeName(input.data.file.name);
  flush();
  try {
    if (!extensions.resources) throw new Error('This host does not support OpenAI file resources. Use the standalone viewer.');
    const resource = await extensions.resources.read({ uri: input.data.file.resourceUri, representation: 'text' });
    if (thisRevision !== revision) return;
    currentFile = { name: safeName(input.data.file.name), source: decodeResource(resource.contents, input.data.file.resourceUri) };
    pendingName = undefined;
    notice.textContent = '';
    flush();
  } catch (error) { if (thisRevision === revision) fail(error); }
};
app.onteardown = async () => { frame.remove(); return {}; };

const frameTimeout = window.setTimeout(() => fail(new Error('Viewer could not load. Check PUBLIC_ORIGIN, HTTPS access, and the host frameDomains policy.')), 20_000);
document.querySelector('#shell')!.append(frame);
void (async () => {
  try {
    await app.connect();
    connected = true;
    flush();
  } catch (error) { fail(error); }
})();
