import { findParameters, replaceParameter } from './scad-params.js';
import type { ScadParameter } from './scad-params.js';
import { MAX_SOURCE_BYTES } from './shared.js';

const prefix = 'param.';

export type UrlModel = { open: string; source: string } | { fragment: true; source: string };

/** Decode the entire fragment value, preserving literal +, & and = characters. */
export function sourceFromHash(hash: string): string | undefined {
  if (!hash.startsWith('#source=')) return;
  let source: string;
  try { source = decodeURIComponent(hash.slice('#source='.length)); }
  catch { throw new Error('Invalid source link. Encode SCAD text with encodeURIComponent.'); }
  if (!source.trim()) throw new Error('The source link contains no OpenSCAD source.');
  if (new TextEncoder().encode(source).length > MAX_SOURCE_BYTES) throw new Error('Source exceeds the 2 MiB limit.');
  return source;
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

/** Keep unrelated URL values; fragment models can also share arbitrary source edits. */
export function syncModelUrl(url: URL, model: UrlModel | undefined, source: string): URL {
  const result = new URL(url);
  for (const key of new Set(result.searchParams.keys())) {
    if (key === 'open' || key.startsWith(prefix)) result.searchParams.delete(key);
  }
  const changes = model && parameterChanges(model.source, source);
  if (result.hash.startsWith('#source=')) result.hash = '';
  if (model && 'fragment' in model) {
    result.hash = 'source=' + encodeURIComponent(changes ? model.source : source);
    if (changes) {
      for (const [name, value] of [...changes].sort(([a], [b]) => a.localeCompare(b))) result.searchParams.set(prefix + name, value);
    }
    return result;
  }
  if (model && 'open' in model && changes) {
    result.searchParams.set('open', model.open);
    for (const [name, value] of [...changes].sort(([a], [b]) => a.localeCompare(b))) result.searchParams.set(prefix + name, value);
  }
  return result;
}
