import { findParameters, replaceParameter } from './scad-params.js';
import type { ScadParameter } from './scad-params.js';
import { MAX_SOURCE_BYTES, toBase64 } from './shared.js';
import { deflateSync, Inflate } from 'fflate';

const prefix = 'p.';
const legacyPrefix = 'param.';

export type UrlModel = { open: string; source: string } | { fragment: true; source: string; compressed?: boolean };

const sourceLimitMessage = 'Source exceeds the 2 MiB limit.';
const maxCompressedBytes = MAX_SOURCE_BYTES + 65536;

function validateSource(source: string): Uint8Array<ArrayBuffer> {
  if (!source.trim()) throw new Error('The source link contains no OpenSCAD source.');
  const bytes = new TextEncoder().encode(source);
  if (bytes.length > MAX_SOURCE_BYTES) throw new Error(sourceLimitMessage);
  return bytes;
}

function base64url(bytes: Uint8Array<ArrayBuffer>): string {
  return toBase64(bytes.buffer).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** Raw DEFLATE of UTF-8 source, encoded as unpadded Base64url. */
export function compressedSourceHash(source: string): string {
  return '#sourcez=' + base64url(deflateSync(validateSource(source), { level: 9 }));
}

function decompressSource(payload: string): string {
  if (payload.length > Math.ceil(maxCompressedBytes * 4 / 3)) throw new Error(sourceLimitMessage);
  try {
    if (!/^[A-Za-z0-9_-]+$/.test(payload) || payload.length % 4 === 1) throw new Error('Invalid Base64url.');
    const bytes = Uint8Array.from(atob(payload.replace(/-/g, '+').replace(/_/g, '/')), char => char.charCodeAt(0));
    if (base64url(bytes) !== payload) throw new Error('Invalid Base64url.');
    const chunks: Uint8Array<ArrayBuffer>[] = [];
    let size = 0;
    const inflater = new Inflate(chunk => {
      size += chunk.length;
      if (size > MAX_SOURCE_BYTES) throw new Error(sourceLimitMessage);
      chunks.push(chunk);
    });
    // Bound output per push so an oversized compressed source cannot allocate its entire output.
    for (let offset = 0; offset < bytes.length; offset += 1024) {
      inflater.push(bytes.subarray(offset, offset + 1024), offset + 1024 >= bytes.length);
    }
    const result = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) { result.set(chunk, offset); offset += chunk.length; }
    return new TextDecoder('utf-8', { fatal: true }).decode(result);
  } catch (error) {
    if (error instanceof Error && error.message === sourceLimitMessage) throw error;
    throw new Error('Invalid compressed source link. Use raw DEFLATE of UTF-8 text, then unpadded Base64url.');
  }
}

function sourceField(hash: string): string | undefined {
  const fields = hash.replace(/^#/, '').split('&');
  return fields.find(field => field.startsWith('sourcez=')) ?? fields.find(field => field.startsWith('source='));
}

export function hasSourceHash(hash: string): boolean {
  return sourceField(hash) !== undefined;
}

export function hasCompressedSourceHash(hash: string): boolean {
  return sourceField(hash)?.startsWith('sourcez=') ?? false;
}

/** Decode source once, preserving literal +; source punctuation such as & must be percent-encoded. */
export function sourceFromHash(hash: string): string | undefined {
  const field = sourceField(hash);
  if (field === undefined) return;
  let source: string;
  if (field.startsWith('sourcez=')) source = decompressSource(field.slice('sourcez='.length));
  else {
    try { source = decodeURIComponent(field.slice('source='.length)); }
    catch { throw new Error('Invalid source link. Encode SCAD text with encodeURIComponent.'); }
  }
  validateSource(source);
  return source;
}

/** Old query overrides remain readable; fragment overrides take precedence. */
export function modelUrlParameters(url: URL): URLSearchParams {
  const parameters = new URLSearchParams();
  for (const [key, value] of url.searchParams) {
    if (key.startsWith(legacyPrefix)) parameters.set(prefix + key.slice(legacyPrefix.length), value);
  }
  for (const [key, value] of new URLSearchParams(url.hash.slice(1))) {
    if (key.startsWith(prefix)) parameters.set(key, value);
  }
  return parameters;
}

function clearModelInputs(url: URL) {
  for (const key of new Set(url.searchParams.keys())) {
    if (key === 'open' || key.startsWith(legacyPrefix)) url.searchParams.delete(key);
  }
  // Keep unrelated fragments byte-for-byte, including bare anchors such as #view.
  url.hash = url.hash.slice(1).split('&').filter(field => {
    const key = new URLSearchParams(field).keys().next().value;
    return key && key !== 'source' && key !== 'sourcez' && !key.startsWith(prefix);
  }).join('&');
}

function appendParameters(url: URL, changes: Map<string, string>) {
  const fields = new URLSearchParams([...changes].sort(([a], [b]) => a.localeCompare(b))
    .map(([name, value]) => [prefix + name, value]));
  if (fields.size) url.hash += (url.hash ? '&' : '#') + fields.toString();
}

/** Embed current source without requiring the original model URL or its parameter overrides. */
export function compactModelUrl(url: URL, source: string): URL {
  const result = new URL(url);
  clearModelInputs(result);
  result.hash = compressedSourceHash(source);
  return result;
}

function parameterValue(parameter: ScadParameter): string {
  return String(parameter.value);
}

/** Values are unquoted text for strings, decimal numbers, true/false, or SCAD expressions. */
export function applyUrlParameters(source: string, query: URLSearchParams): string {
  const overrides = new Map([...query].filter(([key]) => key.startsWith(prefix))
    .map(([key, value]) => [key.slice(prefix.length), value]));
  const parameters = findParameters(source);
  for (const name of overrides.keys()) {
    if (!parameters.some(parameter => parameter.name === name)) throw new Error(`Unknown URL parameter: ${name}.`);
  }
  // Work backwards so replacing one expression cannot shift the remaining offsets.
  for (const parameter of parameters.reverse()) {
    const value = overrides.get(parameter.name);
    if (value == null) continue;
    try {
      let typed: string | number | boolean = value;
      if (parameter.kind === 'number') {
        if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(value.trim())) throw new Error('Enter a finite decimal number.');
        typed = Number(value);
      } else if (parameter.kind === 'boolean') {
        if (value !== 'true' && value !== 'false') throw new Error('Use true or false.');
        typed = value === 'true';
      }
      source = replaceParameter(source, parameter, typed);
    } catch (error) {
      throw new Error(`Invalid URL parameter ${parameter.name}: ${error instanceof Error ? error.message : error}`);
    }
  }
  return source;
}

/** Returns undefined when source edits cannot be reproduced by parameter overrides. */
function parameterChanges(original: string, source: string): Map<string, string> | undefined {
  const before = findParameters(original);
  const after = findParameters(source);
  if (before.length !== after.length) return;
  const values = new Map<string, string>();
  const conflictingNames = new Set<string>();
  const changes = new Map<string, string>();
  let reconstructed = original;
  for (let i = before.length - 1; i >= 0; i--) {
    const base = before[i], current = after[i];
    if (base.name !== current.name || (base.kind !== 'expression' && base.kind !== current.kind)) return;
    const value = base.kind === 'expression' ? current.expression : parameterValue(current);
    if (values.has(base.name) && values.get(base.name) !== value) conflictingNames.add(base.name);
    values.set(base.name, value);
    if (value !== parameterValue(base)) changes.set(base.name, value);
    reconstructed = reconstructed.slice(0, base.valueStart) + current.expression + reconstructed.slice(base.valueEnd);
  }
  if ([...changes.keys()].some(name => conflictingNames.has(name))) return;
  return reconstructed === source ? changes : undefined;
}

/** Write overrides in the fragment; fragment models can also share arbitrary source edits. */
export function syncModelUrl(url: URL, model: UrlModel | undefined, source: string): URL {
  const result = new URL(url);
  clearModelInputs(result);
  const changes = model && parameterChanges(model.source, source);
  if (model && 'fragment' in model) {
    const sharedSource = changes ? model.source : source;
    // Editing can temporarily empty the source or exceed its load limit.
    if (model.compressed && (!sharedSource.trim() || new TextEncoder().encode(sharedSource).length > MAX_SOURCE_BYTES)) return result;
    result.hash = model.compressed ? compressedSourceHash(sharedSource) : 'source=' + encodeURIComponent(sharedSource);
    if (changes) appendParameters(result, changes);
    return result;
  }
  if (model && 'open' in model && changes) {
    result.searchParams.set('open', model.open);
    appendParameters(result, changes);
  }
  return result;
}
