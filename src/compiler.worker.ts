import { MAX_SOURCE_BYTES, MAX_STL_BYTES } from './shared.js';
import type { CompileStatus } from './shared.js';
import { parseOff } from './off.js';
import { BufferAttribute, BufferGeometry, Mesh } from 'three';
import { STLExporter } from 'three/addons/exporters/STLExporter.js';
import { export3mf, export3mfObjects } from './export-3mf.js';
import { findSolidComponents, objectMeshes } from './export-parts.js';
import { hasColorCalls, hasPartCalls, portablePartSource, preparePartDiscovery, splitPartCsg } from './scad-parts.js';
import type { PartProgram } from './scad-parts.js';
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
  const report = (status: Omit<CompileStatus, 'type'>) => worker.postMessage({ type: 'status', ...status });
  try {
    if (typeof data.source !== 'string' || new TextEncoder().encode(data.source).length > MAX_SOURCE_BYTES) throw new Error('Source exceeds the 2 MiB limit.');
    report({ stage: 'load', message: 'Loading OpenSCAD WebAssembly…' });
    const [{ OpenSCAD, wasmBinary }, fonts] = await Promise.all([UPSTREAM_COMPILER
      ? loadUpstreamCompiler()
      : import('./openscad.js').then(({ default: OpenSCAD }) => ({ OpenSCAD, wasmBinary: undefined })),
      loadCompilerFonts(new URL(FONT_ASSET, import.meta.url)),
    ]);
    const invoke = async (source: string, format: 'off' | 'csg', readLog?: (line: string) => boolean): Promise<string | undefined> => {
      let failure = '', empty = false;
      const output = (line: string) => {
        if (readLog?.(line)) return;
        if (line.startsWith('ERROR:')) failure = line;
        if (line.includes('Current top level object is empty.')) empty = true;
        print(line);
      };
      const module = await OpenSCAD({ noInitialRun: true, wasmBinary,
        locateFile: name => new URL(name, import.meta.url).href, print: output, printErr: output });
      installCompilerFonts(module, fonts);
      module.FS.writeFile('/input.scad', source);
      const exit = module.callMain(['/input.scad', '--backend=Manifold', ...format === 'off' ? ['--export-format=off'] : [], '-o', `/output.${format}`]);
      if (failure) throw new Error(failure);
      if (empty) return undefined;
      if (exit !== 0) throw new Error(`OpenSCAD exited with code ${exit}.`);
      const bytes = module.FS.readFile(`/output.${format}`);
      if (bytes.length > MAX_STL_BYTES) throw new Error('The compiled mesh exceeds the 64 MiB limit.');
      return new TextDecoder().decode(bytes);
    };
    let namedParts = false;
    let programs: PartProgram[] = [{ source: data.source }];
    const meshes: Array<{ positions: Float32Array<ArrayBuffer>; colors: Float32Array<ArrayBuffer>; components: Uint32Array<ArrayBuffer>[]; names: string[] }> = [];
    if (hasPartCalls(data.source)) {
      report({ stage: 'discover', message: 'Discovering named parts…' });
      const discovery = preparePartDiscovery(data.source);
      const tree = await invoke(discovery.source, 'csg', discovery.readLog);
      const boundaries = splitPartCsg(tree ?? '', discovery.names);
      namedParts = boundaries.some(program => program.name !== undefined);
      if (namedParts) {
        if (boundaries.some(program => program.name === undefined)) {
          throw new Error('When using part(), wrap all printable geometry in named parts. Geometry outside part() is unsupported.');
        }
        programs = boundaries.map(({ name }) => ({ name, source: discovery.sourceFor(name!) }));
      } else programs = [{ source: portablePartSource(data.source) }];
    }
    let total = 0;
    for (const [index, program] of programs.entries()) {
      report({ stage: 'compile', part: index + 1, parts: programs.length,
        message: namedParts ? `Compiling ${program.name} (${index + 1}/${programs.length})…` : 'Compiling model…' });
      const off = await invoke(program.source, 'off');
      if (!off) continue;
      const mesh = parseOff(off);
      total += mesh.positions.length / 9;
      if (84 + total * 50 > MAX_STL_BYTES) throw new Error('The compiled mesh exceeds the 64 MiB limit.');
      const components = namedParts
        ? [Uint32Array.from({ length: mesh.positions.length / 9 }, (_, face) => face)] : findSolidComponents(mesh.positions);
      meshes.push({ ...mesh, components, names: components.map((_, i) => program.name ?? `Object ${i + 1}`) });
    }
    report({ stage: 'finish', message: 'Preparing preview and exports…' });
    const length = meshes.reduce((sum, mesh) => sum + mesh.positions.length, 0);
    if (!length) throw new Error('The model is empty; no mesh was produced.');
    const positions = new Float32Array(length), colors = new Float32Array(length);
    const components: ArrayBuffer[] = [], names: string[] = [];
    let offset = 0;
    for (const mesh of meshes) {
      positions.set(mesh.positions, offset);
      colors.set(mesh.colors, offset);
      for (const faces of mesh.components) components.push(Uint32Array.from(faces, face => face + offset / 9).buffer);
      names.push(...mesh.names);
      offset += mesh.positions.length;
    }
    // Serialize before centering/texturing the preview; export keeps the original geometry.
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(positions, 3));
    const model = new Mesh(geometry);
    const output = new STLExporter().parse(model, { binary: true });
    const stl = output.buffer as ArrayBuffer;
    const hasColors = hasColorCalls(data.source);
    const threeMf = (namedParts ? export3mfObjects(objectMeshes(positions, colors, components.map(buffer => new Uint32Array(buffer)), names), hasColors) : export3mf(positions, colors, undefined, hasColors)).buffer;
    geometry.dispose();
    if (!Array.isArray(model.material)) model.material.dispose();
    worker.postMessage({ type: 'done', stl, threeMf, positions: positions.buffer, colors: colors.buffer, components, names, namedParts, hasColors, log: logs.join('\n') }, [stl, threeMf, positions.buffer, colors.buffer, ...components]);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    worker.postMessage({ type: 'error', message: [message, ...logs].join('\n') });
  }
};
