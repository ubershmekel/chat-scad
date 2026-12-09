import type { ExportObject } from './export-3mf.js';

type Shell = { faces: number[]; min: number[]; max: number[]; volume: number };

/** Exact shared vertices connect surfaces; inward cavity shells stay with their solid. */
export function findSolidComponents(positions: Float32Array): Uint32Array<ArrayBuffer>[] {
  if (positions.length % 9 || !positions.every(Number.isFinite)) throw new Error('Invalid mesh for object detection.');
  const count = positions.length / 9;
  const parent = Uint32Array.from({ length: count }, (_, index) => index);
  const root = (index: number): number => {
    while (parent[index] !== index) { parent[index] = parent[parent[index]]; index = parent[index]; }
    return index;
  };
  const vertices = new Map<string, number>();
  for (let face = 0; face < count; face++) {
    for (let vertex = face * 9; vertex < face * 9 + 9; vertex += 3) {
      const key = `${positions[vertex]},${positions[vertex + 1]},${positions[vertex + 2]}`;
      const other = vertices.get(key);
      if (other == null) vertices.set(key, face);
      else parent[root(face)] = root(other);
    }
  }
  const groups = new Map<number, Shell>();
  for (let face = 0; face < count; face++) {
    const id = root(face);
    let shell = groups.get(id);
    if (!shell) groups.set(id, shell = { faces: [], min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity], volume: 0 });
    shell.faces.push(face);
    for (let vertex = face * 9; vertex < face * 9 + 9; vertex += 3) for (let axis = 0; axis < 3; axis++) {
      shell.min[axis] = Math.min(shell.min[axis], positions[vertex + axis]);
      shell.max[axis] = Math.max(shell.max[axis], positions[vertex + axis]);
    }
  }
  const shells = [...groups.values()];
  for (const shell of shells) {
    const origin = positions.subarray(shell.faces[0] * 9, shell.faces[0] * 9 + 3);
    for (const face of shell.faces) {
      const offset = face * 9;
      const ax = positions[offset] - origin[0], ay = positions[offset + 1] - origin[1], az = positions[offset + 2] - origin[2];
      const bx = positions[offset + 3] - origin[0], by = positions[offset + 4] - origin[1], bz = positions[offset + 5] - origin[2];
      const cx = positions[offset + 6] - origin[0], cy = positions[offset + 7] - origin[1], cz = positions[offset + 8] - origin[2];
      shell.volume += ax * (by * cz - bz * cy) + ay * (bz * cx - bx * cz) + az * (bx * cy - by * cx);
    }
  }
  // Solid-angle containment avoids ray/edge intersection ambiguities on symmetric models.
  const contains = (shell: Shell, point: Float32Array): boolean => {
    let angle = 0;
    for (const face of shell.faces) {
      const offset = face * 9;
      const ax = positions[offset] - point[0], ay = positions[offset + 1] - point[1], az = positions[offset + 2] - point[2];
      const bx = positions[offset + 3] - point[0], by = positions[offset + 4] - point[1], bz = positions[offset + 5] - point[2];
      const cx = positions[offset + 6] - point[0], cy = positions[offset + 7] - point[1], cz = positions[offset + 8] - point[2];
      const a = Math.hypot(ax, ay, az), b = Math.hypot(bx, by, bz), c = Math.hypot(cx, cy, cz);
      const determinant = ax * (by * cz - bz * cy) + ay * (bz * cx - bx * cz) + az * (bx * cy - by * cx);
      angle += 2 * Math.atan2(determinant, a * b * c + (ax * bx + ay * by + az * bz) * c +
        (bx * cx + by * cy + bz * cz) * a + (cx * ax + cy * ay + cz * az) * b);
    }
    return Math.abs(angle) > 2 * Math.PI;
  };
  const owners = shells.map((_, index) => index);
  for (const [index, cavity] of shells.entries()) {
    if (cavity.volume >= 0) continue;
    const point = positions.subarray(cavity.faces[0] * 9, cavity.faces[0] * 9 + 3);
    const candidates = shells.map((shell, owner) => ({ shell, owner }))
      .filter(({ shell }) => shell.volume > 0 && shell.min.every((min, axis) => min <= cavity.min[axis] && shell.max[axis] >= cavity.max[axis]))
      .sort((a, b) => a.shell.volume - b.shell.volume);
    const enclosing = candidates.find(({ shell }) => contains(shell, point));
    if (enclosing) owners[index] = enclosing.owner;
  }
  const solids = new Map<number, number[]>();
  for (const [index, shell] of shells.entries()) {
    const owner = owners[index];
    let faces = solids.get(owner);
    if (!faces) solids.set(owner, faces = []);
    for (const face of shell.faces) faces.push(face);
  }
  return [...solids.values()].map(faces => Uint32Array.from(faces.sort((a, b) => a - b)))
    .sort((a, b) => a[0] - b[0]);
}

export function objectMeshes(positions: Float32Array, colors: Float32Array, components: Uint32Array[], names: string[]): ExportObject[] {
  return components.map((faces, index) => {
    const mesh = new Float32Array(faces.length * 9), faceColors = new Float32Array(mesh.length);
    faces.forEach((face, target) => {
      mesh.set(positions.subarray(face * 9, face * 9 + 9), target * 9);
      faceColors.set(colors.subarray(face * 9, face * 9 + 9), target * 9);
    });
    return { positions: mesh, colors: faceColors, name: names[index]?.trim() || `Object ${index + 1}` };
  });
}
