import * as THREE from 'three';

const plateSize = 257;
const plateThickness = 0.575; // 0.5 mm spring steel with a 0.075 mm PEI coating.

function plateOutline() {
  const half = plateSize / 2;
  const shoulder = half - 8;
  const radius = 7;
  const shape = new THREE.Shape();
  shape.moveTo(-half + radius, -half);
  shape.lineTo(47, -half);
  shape.quadraticCurveTo(50, -half, 52, -half + 2);
  shape.lineTo(58, -shoulder - 2);
  shape.quadraticCurveTo(60, -shoulder, 63, -shoulder);
  shape.lineTo(half - radius, -shoulder);
  shape.quadraticCurveTo(half, -shoulder, half, -shoulder + radius);
  shape.lineTo(half, shoulder - radius);
  shape.quadraticCurveTo(half, shoulder, half - radius, shoulder);
  shape.lineTo(36, shoulder);
  shape.quadraticCurveTo(32, shoulder, 29, shoulder + 3);
  shape.lineTo(26, half - 2);
  shape.quadraticCurveTo(24, half, 21, half);
  shape.lineTo(-21, half);
  shape.quadraticCurveTo(-24, half, -26, half - 2);
  shape.lineTo(-29, shoulder + 3);
  shape.quadraticCurveTo(-32, shoulder, -36, shoulder);
  shape.lineTo(-half + radius, shoulder);
  shape.quadraticCurveTo(-half, shoulder, -half, shoulder - radius);
  shape.lineTo(-half, -half + radius);
  shape.quadraticCurveTo(-half, -half, -half + radius, -half);

  const slot = new THREE.Path();
  const slotCenter = half - 4;
  slot.moveTo(-19, slotCenter - 1.3);
  slot.lineTo(19, slotCenter - 1.3);
  slot.quadraticCurveTo(21.6, slotCenter, 19, slotCenter + 1.3);
  slot.lineTo(-19, slotCenter + 1.3);
  slot.quadraticCurveTo(-21.6, slotCenter, -19, slotCenter - 1.3);
  shape.holes.push(slot);
  return shape;
}

function peiTexture() {
  const size = 256;
  const pixels = new Uint8Array(size * size * 4);
  let seed = 7391;
  for (let i = 0; i < pixels.length; i += 4) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const value = 200 + (seed >>> 26) * 0.85;
    pixels.fill(value, i, i + 3);
    pixels[i + 3] = 255;
  }
  const texture = new THREE.DataTexture(pixels, size, size, THREE.RGBAFormat);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  // The extrusion's top UVs are in millimeters.
  texture.repeat.set(1 / 80, 1 / 80);
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

export function createPrintPlate(surfaceColor: string, edgeColor: string) {
  const outline = plateOutline();
  const geometry = new THREE.ExtrudeGeometry(outline, { depth: plateThickness, bevelEnabled: false, curveSegments: 8 });
  geometry.translate(0, 0, -plateThickness);
  geometry.computeBoundingBox();
  // Leave out the bottom cap so the model shows through from below, including in
  // the depth and normal buffers. ExtrudeGeometry writes the bottom cap first.
  const [caps, sides] = geometry.groups;
  geometry.clearGroups();
  geometry.addGroup(caps.count / 2, caps.count / 2, 0);
  geometry.addGroup(sides.start, sides.count, 1);
  const texture = peiTexture();
  const surface = new THREE.MeshBasicMaterial({ color: surfaceColor, map: texture, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
  const edge = new THREE.MeshBasicMaterial({ color: edgeColor });
  const mesh = new THREE.Mesh(geometry, [surface, edge]);
  // Mark the plate's border when only its open underside faces the camera.
  const border = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(outline.getPoints(8)), new THREE.LineBasicMaterial({ color: edgeColor }));
  border.position.z = -plateThickness;
  mesh.add(border);
  return { mesh, dispose: () => {
    geometry.dispose(); surface.dispose(); edge.dispose(); texture.dispose();
    border.geometry.dispose(); border.material.dispose();
  } };
}
