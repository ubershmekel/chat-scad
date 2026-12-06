import { MAX_STL_BYTES } from './shared.js';

// OpenSCAD's OFF output retains the face colors that STL cannot represent.
export function parseOff(text: string): { positions: Float32Array<ArrayBuffer>; colors: Float32Array<ArrayBuffer> } {
  const lines = text.split(/\r?\n/).map((line) => line.replace(/#.*/, '').trim()).filter(Boolean);
  if (!/^OFF(?:\s|$)/.test(lines[0] ?? '')) throw new Error('Invalid OpenSCAD mesh header.');
  let line = 1;
  const counts = lines[0].slice(3).trim() || lines[line++];
  const [vertexCount, faceCount] = (counts ?? '').split(/\s+/).map(Number);
  if (![vertexCount, faceCount].every((n) => Number.isSafeInteger(n) && n > 0) || vertexCount + faceCount > lines.length - line) {
    throw new Error('The model is empty or its mesh counts are invalid.');
  }
  const vertices = new Float32Array(vertexCount * 3);
  for (let i = 0; i < vertexCount; i++) {
    const xyz = lines[line++].split(/\s+/).slice(0, 3).map(Number);
    if (xyz.length !== 3 || !xyz.every(Number.isFinite)) throw new Error('The mesh has invalid coordinates.');
    vertices.set(xyz, i * 3);
  }
  const firstFace = line;
  let triangles = 0;
  for (let i = 0; i < faceCount; i++) {
    const count = Number(lines[line++].split(/\s+/, 1)[0]);
    if (!Number.isSafeInteger(count) || count < 3 || count > vertexCount) throw new Error('The mesh has an invalid face.');
    triangles += count - 2;
    if (84 + triangles * 50 > MAX_STL_BYTES) throw new Error('The compiled mesh exceeds the 64 MiB limit.');
  }
  const positions = new Float32Array(triangles * 9);
  const colors = new Float32Array(triangles * 9);
  const linear = (byte: number) => {
    const srgb = byte / 255;
    return srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
  };
  let offset = 0;
  for (let i = 0; i < faceCount; i++) {
    const values = lines[firstFace + i].split(/\s+/).map(Number);
    const count = values[0];
    const indices = values.slice(1, count + 1);
    if (indices.length !== count || !indices.every((n) => Number.isSafeInteger(n) && n >= 0 && n < vertexCount)) throw new Error('The mesh has an invalid vertex index.');
    const rgb = values.length >= count + 4 ? values.slice(count + 1, count + 4) : [249, 215, 44];
    if (!rgb.every((n) => Number.isFinite(n) && n >= 0 && n <= 255)) throw new Error('The mesh has invalid face colors.');
    const color = rgb.map(linear);
    for (let j = 1; j < count - 1; j++) {
      for (const index of [indices[0], indices[j], indices[j + 1]]) {
        positions.set(vertices.subarray(index * 3, index * 3 + 3), offset);
        colors.set(color, offset);
        offset += 3;
      }
    }
  }
  if (!positions.every(Number.isFinite)) throw new Error('The mesh has invalid dimensions.');
  return { positions, colors };
}
