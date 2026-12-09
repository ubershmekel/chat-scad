import { MAX_SOURCE_BYTES, MAX_STL_BYTES } from './shared.js';
import { parseOff } from './off.js';
import { BufferAttribute, BufferGeometry, Mesh } from 'three';
import { STLExporter } from 'three/addons/exporters/STLExporter.js';
import { export3mf } from './export-3mf.js';
import { findSolidComponents } from './export-parts.js';
import { loadUpstreamCompiler } from './upstream-compiler.js';
import { installCompilerFonts, loadCompilerFonts } from './compiler-fonts.js';

declare const UPSTREAM_COMPILER: boolean;
declare const FONT_ASSET: string;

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
    const [{ OpenSCAD, wasmBinary }, fonts] = await Promise.all([UPSTREAM_COMPILER
      ? loadUpstreamCompiler()
      : import('./openscad.js').then(({ default: OpenSCAD }) => ({ OpenSCAD, wasmBinary: undefined })),
      loadCompilerFonts(new URL(FONT_ASSET, import.meta.url)),
    ]);
    const module = await OpenSCAD({ noInitialRun: true,
      wasmBinary,
      locateFile: (name) => new URL(name, import.meta.url).href, print, printErr: print,
    });
    installCompilerFonts(module, fonts);
    worker.postMessage({ type: 'status', message: 'Compiling model…' });
    module.FS.writeFile('/input.scad', data.source);
    const exit = module.callMain(['/input.scad', '--backend=Manifold', '--export-format=off', '-o', '/output.off']);
    if (exit !== 0) throw new Error(`OpenSCAD exited with code ${exit}.`);
    const bytes = module.FS.readFile('/output.off');
    if (!bytes.length) throw new Error('The model is empty; no mesh was produced.');
    if (bytes.length > MAX_STL_BYTES) throw new Error('The compiled mesh exceeds the 64 MiB limit.');
    const { positions, colors } = parseOff(new TextDecoder().decode(bytes));
    const components = findSolidComponents(positions).map(faces => faces.buffer);
    // Serialize before centering/texturing the preview; export keeps the original geometry.
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(positions, 3));
    const model = new Mesh(geometry);
    const output = new STLExporter().parse(model, { binary: true });
    const stl = output.buffer as ArrayBuffer;
    const threeMf = export3mf(positions, colors).buffer;
    geometry.dispose();
    if (!Array.isArray(model.material)) model.material.dispose();
    worker.postMessage({ type: 'done', stl, threeMf, positions: positions.buffer, colors: colors.buffer, components, log: logs.join('\n') }, [stl, threeMf, positions.buffer, colors.buffer, ...components]);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    worker.postMessage({ type: 'error', message: [message, ...logs].join('\n') });
  }
};
