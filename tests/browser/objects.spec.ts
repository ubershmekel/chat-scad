import { test, expect, type Download } from '@playwright/test';
import { strFromU8, unzipSync } from 'fflate';
import { openViewer } from './helpers.js';

const source = 'color("red") translate([10,20,30]) cube([12,4,6]); color("blue") translate([50,20,30]) cube(3);';

async function downloadBytes(download: Download) {
  const chunks: Buffer[] = [];
  for await (const chunk of (await download.createReadStream())!) chunks.push(chunk);
  return Buffer.concat(chunks);
}

test('View toggles actual solids in every render mode without recompiling, and shares export names', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await openViewer(page);
  let workers = 0;
  page.on('worker', () => workers++);
  await page.locator('#file').setInputFiles({ name: 'objects.scad', mimeType: 'text/plain', buffer: Buffer.from(source) });
  await expect(page.getByRole('status')).toContainText('24 triangles', { timeout: 60_000 });
  const workerCount = workers;
  const status = await page.getByRole('status').innerText();
  await expect(page.locator('#view-objects-list input')).toHaveCount(2);
  // Primitive solids have no module definitions, but can still be hidden individually.
  await expect(page.locator('#modules input')).toHaveCount(0);
  for (const mode of ['shaded', 'wireframe', 'shaded-wireframe']) {
    await page.getByRole('combobox', { name: 'Render mode', exact: true }).selectOption(mode);
    const both = await page.locator('canvas').screenshot();
    await page.getByRole('checkbox', { name: 'Show Object 1', exact: true }).uncheck();
    await expect(page.locator('#objects-visibility-status')).toHaveText('1 of 2 visible');
    const one = await page.locator('canvas').screenshot();
    expect(one.equals(both)).toBe(false);
    await page.getByRole('checkbox', { name: 'Show Object 2', exact: true }).uncheck();
    await expect(page.locator('#objects-visibility-status')).toHaveText('0 of 2 visible');
    const empty = await page.locator('canvas').screenshot();
    expect(empty.equals(one)).toBe(false);
    await page.getByRole('button', { name: 'Show all objects', exact: true }).click();
    await expect(page.getByRole('checkbox', { name: 'Show Object 1', exact: true })).toBeChecked();
    await expect(page.getByRole('checkbox', { name: 'Show Object 2', exact: true })).toBeChecked();
  }
  await page.getByRole('tab', { name: 'Export', exact: true }).click();
  await page.getByRole('textbox', { name: 'Object 2', exact: true }).fill('Handle & cap');
  await expect(page.getByRole('checkbox', { name: 'Export Handle & cap', exact: true })).toBeChecked();
  await page.getByRole('tab', { name: 'View', exact: true }).click();
  await expect(page.getByRole('checkbox', { name: 'Show Handle & cap', exact: true })).toBeChecked();
  await page.setViewportSize({ width: 320, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.getByRole('checkbox', { name: 'Show Handle & cap', exact: true }).scrollIntoViewIfNeeded();
  await page.screenshot({ path: 'test-results/view-objects-mobile.png' });
  await expect(page.getByRole('status')).toHaveText(status);
  await expect(page.locator('#source')).toHaveValue(source);
  expect(workers).toBe(workerCount);
  expect(errors).toEqual([]);
});

test('export checkboxes select original geometry for every mesh format independently of View', async ({ page }) => {
  await openViewer(page);
  let workers = 0;
  page.on('worker', () => workers++);
  await page.locator('#file').setInputFiles({ name: 'objects.scad', mimeType: 'text/plain', buffer: Buffer.from(source) });
  await expect(page.getByRole('status')).toContainText('24 triangles', { timeout: 60_000 });
  const workerCount = workers;
  // Export the hidden blue object, omitting the visible red object.
  await page.getByRole('checkbox', { name: 'Show Object 2', exact: true }).uncheck();
  const preview = await page.locator('canvas').screenshot();
  await page.getByRole('tab', { name: 'Export', exact: true }).click();
  await page.getByRole('checkbox', { name: 'Export Object 1', exact: true }).uncheck();
  await expect(page.locator('#export-selection-status')).toHaveText('1 of 2 selected for export');
  await page.getByRole('textbox', { name: 'Object 2', exact: true }).fill('');
  for (const label of ['Export STL', 'Export 3MF', 'Export 3MF multi-object']) {
    const pending = page.waitForEvent('download');
    await page.getByRole('button', { name: label, exact: true }).click();
    const bytes = await downloadBytes(await pending);
    if (label === 'Export STL') {
      expect(bytes.readUInt32LE(80)).toBe(12);
      expect(bytes.length).toBe(84 + 12 * 50);
      const vertices: number[][] = [];
      for (let face = 0; face < 12; face++) for (let vertex = 0; vertex < 3; vertex++) {
        const offset = 84 + face * 50 + 12 + vertex * 12;
        vertices.push([0, 4, 8].map(axis => bytes.readFloatLE(offset + axis)));
      }
      expect([0, 1, 2].map(axis => Math.min(...vertices.map(vertex => vertex[axis])))).toEqual([50, 20, 30]);
      expect([0, 1, 2].map(axis => Math.max(...vertices.map(vertex => vertex[axis])))).toEqual([53, 23, 33]);
    } else {
      const xml = strFromU8(unzipSync(bytes)['3D/3dmodel.model']);
      expect(xml.match(/<object /g)).toHaveLength(1);
      expect(xml.match(/<triangle /g)).toHaveLength(12);
      expect(xml).toContain('#0000FFFF');
      expect(xml).not.toContain('#FF0000FF');
      expect(xml).toContain('<vertex x="50"');
      if (label.endsWith('multi-object')) expect(xml).toContain('name="Object 2"');
    }
  }
  await page.getByRole('button', { name: 'Select no objects', exact: true }).click();
  for (const label of ['Export STL', 'Export 3MF', 'Export 3MF multi-object']) {
    await expect(page.getByRole('button', { name: label, exact: true })).toBeDisabled();
  }
  await expect(page.getByRole('button', { name: 'Download .scad', exact: true })).toBeEnabled();
  await expect(page.locator('#export-selection-status')).toHaveText('Select at least one object to export.');
  await page.getByRole('button', { name: 'Select all objects', exact: true }).click();
  await expect(page.locator('#export-parts-list input[type="checkbox"]:checked')).toHaveCount(2);
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export 3MF multi-object', exact: true }).click();
  const xml = strFromU8(unzipSync(await downloadBytes(await pending))['3D/3dmodel.model']);
  expect(xml.match(/<object /g)).toHaveLength(2);
  await page.getByRole('tab', { name: 'View', exact: true }).click();
  await expect(page.getByRole('checkbox', { name: 'Show Object 1', exact: true })).toBeChecked();
  await expect(page.getByRole('checkbox', { name: 'Show Object 2', exact: true })).not.toBeChecked();
  expect((await page.locator('canvas').screenshot()).equals(preview)).toBe(true);
  expect(workers).toBe(workerCount);
});

test('object controls reset after rerender and clear when source changes or compilation fails', async ({ page }) => {
  await openViewer(page);
  const load = async (text: string) => {
    await page.locator('#file').setInputFiles({ name: 'objects.scad', mimeType: 'text/plain', buffer: Buffer.from(text) });
    await expect(page.getByRole('status')).toContainText('triangles', { timeout: 60_000 });
  };
  await load(source);
  await page.getByRole('checkbox', { name: 'Show Object 1', exact: true }).uncheck();
  await page.getByRole('tab', { name: 'Export', exact: true }).click();
  await page.getByRole('checkbox', { name: 'Export Object 2', exact: true }).uncheck();
  await page.getByRole('textbox', { name: 'Object 1', exact: true }).fill('Custom');
  await load(source);
  await expect(page.locator('#view-objects-list input:checked')).toHaveCount(2);
  await expect(page.locator('#export-parts-list input[type="checkbox"]:checked')).toHaveCount(2);
  await expect(page.getByRole('textbox', { name: 'Object 1', exact: true })).toHaveValue('Object 1');
  await load('cube(5); translate([3,0,0]) cube(5);');
  await expect(page.locator('#view-objects-list input')).toHaveCount(1);
  await expect(page.locator('#parts-export')).toBeHidden();
  await page.getByRole('tab', { name: 'Source', exact: true }).click();
  await page.locator('#source').fill('cube(');
  await expect(page.locator('#view-objects-list input')).toHaveCount(0);
  await expect(page.locator('#export-parts-list input')).toHaveCount(0);
  await page.getByRole('button', { name: 'Render changes', exact: true }).click();
  await expect(page.getByRole('status')).toHaveText('Compilation failed.', { timeout: 60_000 });
  await expect(page.locator('#rendered-objects')).toBeHidden();
  await expect(page.locator('#export')).toBeDisabled();
});
