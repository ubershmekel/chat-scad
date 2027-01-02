export const MAX_SOURCE_BYTES = 2 * 1024 * 1024;
export const MAX_STL_BYTES = 64 * 1024 * 1024;
// A backstop for runaway models, not a speed target: compilation runs off the main
// thread and can be cancelled, and large models legitimately take over a minute.
export const COMPILE_TIMEOUT_MS = 10 * 60_000;

export function safeName(name: string): string {
  return name.split(/[\\/]/).pop()?.replace(/[^\p{L}\p{N}_. -]/gu, '_').slice(0, 150) || 'model.scad';
}

export function decodeResource(contents: Array<{ uri: string; text?: string; blob?: string }>, uri: string): string {
  const item = contents.find((entry) => entry.uri === uri) ?? (contents.length === 1 ? contents[0] : undefined);
  if (!item) throw new Error('The host returned no content for this file.');
  let text: string;
  if (typeof item.text === 'string') text = item.text;
  else if (typeof item.blob === 'string') {
    if (item.blob.length > Math.ceil(MAX_SOURCE_BYTES / 3) * 4) throw new Error('Source exceeds the 2 MiB limit.');
    text = new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(atob(item.blob), (char) => char.charCodeAt(0)));
  } else throw new Error('The host returned an unsupported resource representation.');
  if (new TextEncoder().encode(text).length > MAX_SOURCE_BYTES) throw new Error('Source exceeds the 2 MiB limit.');
  return text;
}

export function toBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 32768) binary += String.fromCharCode(...bytes.subarray(i, i + 32768));
  return btoa(binary);
}

export type CompileStatus = { type: 'status'; stage: 'load' | 'discover' | 'compile' | 'finish'; part?: number; parts?: number; message: string };
export type CompileResult = CompileStatus
  | { type: 'done'; stl: ArrayBuffer; threeMf: ArrayBuffer; positions: ArrayBuffer; colors: ArrayBuffer; components: ArrayBuffer[]; names: string[]; namedParts: boolean; hasColors: boolean; log: string }
  | { type: 'error'; message: string };
