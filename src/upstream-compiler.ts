// The Pages viewer loads these files directly from the upstream Playground.
// Keep the two hashes together: a changed loader or WASM must never run silently.
const origin = 'https://openscad.ochafik.com/';
const loaderHash = '89a67c936c1cbd2617812be49940a4728db2f5ce8ba189c7a28168dc65a37ebc';
const wasmHash = 'f72ce246c02c0e501990837102be383326b153fd761774ebfacce5c80c5ecf26';

export async function fetchVerifiedCompilerFile(url: string, expectedHash: string): Promise<Uint8Array<ArrayBuffer>> {
  const response = await fetch(url, { credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer' });
  if (!response.ok) throw new Error(`OpenSCAD download failed: HTTP ${response.status}. Try again when the upstream compiler is available.`);
  const bytes = new Uint8Array(await response.arrayBuffer());
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  const actualHash = Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join('');
  if (actualHash !== expectedHash) throw new Error('OpenSCAD checksum mismatch. The upstream compiler changed; this viewer needs its compiler pins updated.');
  return bytes;
}

export async function loadUpstreamCompiler() {
  const [loader, wasmBinary] = await Promise.all([
    fetchVerifiedCompilerFile(`${origin}openscad.js`, loaderHash),
    fetchVerifiedCompilerFile(`${origin}openscad.wasm`, wasmHash),
  ]);
  // Import only the verified loader. The compiler receives its already-verified
  // WASM bytes, so the loader cannot silently fetch a different binary.
  const url = URL.createObjectURL(new Blob([loader], { type: 'text/javascript' }));
  try {
    const { default: OpenSCAD } = await import(url) as typeof import('./openscad.js');
    return { OpenSCAD, wasmBinary };
  } finally { URL.revokeObjectURL(url); }
}
