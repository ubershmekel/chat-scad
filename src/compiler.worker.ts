import { MAX_SOURCE_BYTES, MAX_STL_BYTES } from './shared.js';

// Keep the upstream Emscripten loader separate. It finds its .wasm beside itself.
// A fresh worker per compilation also isolates the compiler's exit/runtime state.
const worker = globalThis as unknown as {
  onmessage: ((event: MessageEvent<{ source: string }>) => void) | null;
  postMessage: (data: unknown, transfer?: Transferable[]) => void;
};
worker.onmessage = async ({ data }) => {
  const logs: string[] = [];
  let logLength = 0;
  const print = (line: string) => {
    if (logLength < 32_000) { logs.push(line.slice(0, 4000)); logLength += line.length; }
  };
  try {
    if (typeof data.source !== 'string' || new TextEncoder().encode(data.source).length > MAX_SOURCE_BYTES) throw new Error('Source exceeds the 2 MiB limit.');
    worker.postMessage({ type: 'status', message: 'Loading OpenSCAD WebAssembly…' });
    const { default: OpenSCAD } = await import('./openscad.js');
    const module = await OpenSCAD({ noInitialRun: true,
      locateFile: (name) => new URL(name, import.meta.url).href, print, printErr: print,
    });
    worker.postMessage({ type: 'status', message: 'Compiling model…' });
    module.FS.writeFile('/input.scad', data.source);
    const exit = module.callMain(['/input.scad', '--backend=Manifold', '--export-format=binstl', '-o', '/output.stl']);
    if (exit !== 0) throw new Error(`OpenSCAD exited with code ${exit}.`);
    const bytes = module.FS.readFile('/output.stl');
    if (!bytes.length) throw new Error('The model is empty; no STL was produced.');
    if (bytes.length > MAX_STL_BYTES) throw new Error('The compiled mesh exceeds the 64 MiB limit.');
    const stl = new Uint8Array(bytes).buffer;
    worker.postMessage({ type: 'done', stl, log: logs.join('\n') }, [stl]);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    worker.postMessage({ type: 'error', message: [message, ...logs].join('\n') });
  }
};
