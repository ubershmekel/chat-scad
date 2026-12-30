import { strToU8, zipSync } from 'fflate';
import { MAX_STL_BYTES } from './shared.js';

// User-entered names must remain valid XML 1.0, including pasted control characters.
const xml = (text: string) => text
  .replace(/[^\u0009\u000A\u000D\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu, '\uFFFD')
  .replace(/[<>&"']/g, (char) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' })[char]!);
const hex = (linear: number) => {
  const srgb = linear <= 0.0031308 ? linear * 12.92 : 1.055 * linear ** (1 / 2.4) - 0.055;
  return Math.round(Math.min(1, Math.max(0, srgb)) * 255).toString(16).padStart(2, '0').toUpperCase();
};

// Core 3MF package: shared vertex indices, millimeter units, and face materials.
// Coordinates and colors come from the compiler, before preview transforms.
export function export3mf(positions: Float32Array, colors: Float32Array, name = 'OpenSCAD model', includeColors = true): Uint8Array<ArrayBuffer> {
  return export3mfObjects([{ positions, colors, name }], includeColors);
}

export interface ExportObject {
  positions: Float32Array;
  colors: Float32Array;
  name: string;
}

/**
 * Each mesh has its own object and build item, even when meshes overlap.
 * Any color data makes Bambu Studio open its color-matching dialog on import,
 * so callers omit it when the source never calls color().
 */
export function export3mfObjects(objects: ExportObject[], includeColors = true): Uint8Array<ArrayBuffer> {
  if (!objects.length) throw new Error('There are no objects to export.');
  const palette: string[] = [];
  const colorIds = new Map<string, number>();
  const materialId = objects.length + 1;
  const meshes = objects.map(({ positions, colors, name }, objectIndex) => {
    if (!positions.length || positions.length % 9 || colors.length !== positions.length ||
        !positions.every(Number.isFinite) || !colors.every((n) => Number.isFinite(n) && n >= 0 && n <= 1)) {
      throw new Error('Invalid mesh for 3MF export.');
    }
    const vertices: string[] = [], triangles: string[] = [];
    const vertexIds = new Map<string, number>();
    for (let face = 0; face < positions.length; face += 9) {
      const indices: number[] = [];
      for (let vertex = face; vertex < face + 9; vertex += 3) {
        const [x, y, z] = positions.subarray(vertex, vertex + 3);
        const key = `${x},${y},${z}`;
        let index = vertexIds.get(key);
        if (index == null) {
          index = vertices.length;
          vertexIds.set(key, index);
          vertices.push(`<vertex x="${x}" y="${y}" z="${z}"/>`);
        }
        indices.push(index);
      }
      const corners = `v1="${indices[0]}" v2="${indices[1]}" v3="${indices[2]}"`;
      if (!includeColors) { triangles.push(`<triangle ${corners}/>`); continue; }
      const color = `#${hex(colors[face])}${hex(colors[face + 1])}${hex(colors[face + 2])}FF`;
      let material = colorIds.get(color);
      if (material == null) {
        material = palette.length;
        colorIds.set(color, material);
        palette.push(`<base name="Color ${material + 1}" displaycolor="${color}"/>`);
      }
      triangles.push(`<triangle ${corners} pid="${materialId}" p1="${material}"/>`);
    }
    return `<object id="${objectIndex + 1}" type="model" name="${xml(name)}"${includeColors ? ` pid="${materialId}" pindex="0"` : ''}><mesh>
  <vertices>${vertices.join('')}</vertices><triangles>${triangles.join('')}</triangles>
  </mesh></object>`;
  });
  const model = `<?xml version="1.0" encoding="UTF-8"?>
<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">
<metadata name="Application">chat-scad</metadata>
<resources>${includeColors ? `<basematerials id="${materialId}">${palette.join('')}</basematerials>` : ''}
${meshes.join('')}</resources><build>${objects.map((_, index) => `<item objectid="${index + 1}"/>`).join('')}</build></model>`;
  const result = zipSync({
    '3D/3dmodel.model': strToU8(model),
    '[Content_Types].xml': strToU8(`<?xml version="1.0" encoding="UTF-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/>
</Types>`),
    '_rels/.rels': strToU8(`<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="model" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel" Target="/3D/3dmodel.model"/>
</Relationships>`),
  }, { level: 6 });
  if (result.byteLength > MAX_STL_BYTES) throw new Error('3MF export exceeds the 64 MiB limit.');
  return result;
}
