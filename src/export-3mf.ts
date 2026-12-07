import { strToU8, zipSync } from 'fflate';
import { MAX_STL_BYTES } from './shared.js';

const xml = (text: string) => text.replace(/[<>&"']/g, (char) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' })[char]!);
const hex = (linear: number) => {
  const srgb = linear <= 0.0031308 ? linear * 12.92 : 1.055 * linear ** (1 / 2.4) - 0.055;
  return Math.round(Math.min(1, Math.max(0, srgb)) * 255).toString(16).padStart(2, '0').toUpperCase();
};

// Core 3MF package: shared vertex indices, millimeter units, and face materials.
// Coordinates and colors come from the compiler, before preview transforms.
export function export3mf(positions: Float32Array, colors: Float32Array, name = 'OpenSCAD model'): Uint8Array<ArrayBuffer> {
  if (!positions.length || positions.length % 9 || colors.length !== positions.length ||
      !positions.every(Number.isFinite) || !colors.every((n) => Number.isFinite(n) && n >= 0 && n <= 1)) {
    throw new Error('Invalid mesh for 3MF export.');
  }
  const vertices: string[] = [], triangles: string[] = [], palette: string[] = [];
  const vertexIds = new Map<string, number>(), colorIds = new Map<string, number>();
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
    const color = `#${hex(colors[face])}${hex(colors[face + 1])}${hex(colors[face + 2])}FF`;
    let material = colorIds.get(color);
    if (material == null) {
      material = palette.length;
      colorIds.set(color, material);
      palette.push(`<base name="Color ${material + 1}" displaycolor="${color}"/>`);
    }
    triangles.push(`<triangle v1="${indices[0]}" v2="${indices[1]}" v3="${indices[2]}" pid="2" p1="${material}"/>`);
  }
  const model = `<?xml version="1.0" encoding="UTF-8"?>
<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">
<metadata name="Application">chat-scad</metadata>
<resources><basematerials id="2">${palette.join('')}</basematerials>
<object id="1" type="model" name="${xml(name)}" pid="2" pindex="0"><mesh>
<vertices>${vertices.join('')}</vertices><triangles>${triangles.join('')}</triangles>
</mesh></object></resources><build><item objectid="1"/></build></model>`;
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
