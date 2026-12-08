import { test, expect } from '@playwright/test';
import { Mesh, MeshBasicMaterial, Raycaster, Vector3 } from 'three';
import { STLLoader } from 'three/addons/loaders/STLLoader.js';
import { chooseSample, exportFile, openViewer } from './helpers.js';

test('teapot spout and handle have outward-facing surfaces on both sides', async ({ page }) => {
  await openViewer(page);
  await chooseSample(page, 'utah_teapot.scad');
  await expect(page.getByRole('status')).toContainText('triangles', { timeout: 60_000 });
  await page.locator('canvas').screenshot({ path: 'test-results/teapot.png' });

  const pending = page.waitForEvent('download');
  await exportFile(page, 'Export STL');
  const stream = await (await pending).createReadStream();
  const chunks: Buffer[] = [];
  for await (const chunk of stream!) chunks.push(chunk);
  const bytes = Buffer.concat(chunks);
  const geometry = new STLLoader().parse(new Uint8Array(bytes).buffer);
  // Front-sided ray tests catch inverted triangles even though the viewer
  // renders both sides. Probe beyond the body so only each appendage is hit.
  const material = new MeshBasicMaterial();
  const mesh = new Mesh(geometry, material);
  try {
    for (const [part, x, z] of [['spout', 40, 25], ['handle', -42, 23]] as const) {
      for (const side of [-1, 1]) {
        const ray = new Raycaster(new Vector3(x, side * 100, z), new Vector3(0, -side, 0));
        const hits = ray.intersectObject(mesh);
        expect(hits.length, `${part}, side ${side}`).toBeGreaterThan(0);
        // The first visible surface must be the near wall, not the far wall.
        expect(hits[0].point.y * side, `${part}, side ${side}`).toBeGreaterThan(0);
        expect(hits[0].face!.normal.y * side, `${part}, side ${side}`).toBeGreaterThan(0);
      }
    }
  } finally {
    geometry.dispose();
    material.dispose();
  }
});
