import { test, expect } from '@playwright/test';
import type { Download } from '@playwright/test';
import { strFromU8, unzipSync } from 'fflate';
import { openViewer } from './helpers.js';

async function modelXml(download: Download) {
  const chunks: Buffer[] = [];
  for await (const chunk of (await download.createReadStream())!) chunks.push(chunk);
  return strFromU8(unzipSync(Buffer.concat(chunks))['3D/3dmodel.model']);
}
const source = `part("Body & <base>") color("red") translate([10,20,30]) cube([12,4,6]);
part("Handle") color("blue") translate([50,20,30]) cube(3);`;

function bounds(object: string) {
  const vertices = [...object.matchAll(/<vertex x="([^"]+)" y="([^"]+)" z="([^"]+)"/g)].map(match => match.slice(1).map(Number));
  return { min: [0,1,2].map(axis => Math.min(...vertices.map(vertex => vertex[axis]))), max: [0,1,2].map(axis => Math.max(...vertices.map(vertex => vertex[axis]))) };
}

test('multi-object 3MF uses source names without naming fields or compiling again', async ({ page }) => {
  await openViewer(page);
  let workers = 0;
  page.on('worker', () => workers++);
  await page.locator('#file').setInputFiles({ name: 'layout.scad', mimeType: 'text/plain', buffer: Buffer.from(source) });
  await expect(page.getByRole('status')).toContainText('24 triangles', { timeout: 60_000 });
  await page.getByRole('tab', { name: 'Export', exact: true }).click();
  const button = page.getByRole('button', { name: 'Export 3MF multi-object', exact: true });
  await expect(button).toBeEnabled();
  await expect(page.locator('#export-parts-list input[type="text"]')).toHaveCount(0);
  await expect(page.getByRole('checkbox', { name: 'Export Body & <base>', exact: true })).toBeChecked();
  await expect(page.getByRole('checkbox', { name: 'Export Handle', exact: true })).toBeChecked();
  const preview = await page.getByRole('status').innerText();
  const workerCount = workers;
  const pending = page.waitForEvent('download');
  await button.click();
  const file = await pending;
  expect(file.suggestedFilename()).toBe('layout-multi-object.3mf');
  const model = await modelXml(file);
  const objects = [...model.matchAll(/<object .*?<\/object>/gs)].map(match => match[0]);
  expect(objects).toHaveLength(2);
  expect(objects[0]).toContain('name="Body &amp; &lt;base&gt;"');
  expect(objects[1]).toContain('name="Handle"');
  for (const object of objects) expect(object.match(/<triangle /g)).toHaveLength(12);
  expect(bounds(objects[0])).toEqual({ min: [10,20,30], max: [22,24,36] });
  expect(bounds(objects[1])).toEqual({ min: [50,20,30], max: [53,23,33] });
  expect(model).toContain('<build><item objectid="1"/><item objectid="2"/></build>');
  expect(model).toContain('#FF0000FF');
  expect(model).toContain('#0000FFFF');
  expect(workers).toBe(workerCount);
  await expect(page.locator('#source')).toHaveValue(source);
  await expect(page.getByRole('status')).toHaveText(preview);
  await expect(page.getByRole('button', { name: 'Export STL', exact: true })).toBeEnabled();
  await expect(page.getByRole('button', { name: 'Export 3MF', exact: true })).toBeEnabled();
  await expect(page.getByRole('button', { name: /ZIP/ })).toHaveCount(0);
});

test('rerendering preserves source names, respects hidden modules, and disables stale exports', async ({ page }) => {
  await openViewer(page);
  const model = `module body() { part("Body") cube(4); }
module handle() { part("Handle") translate([20,0,0]) cube(2); }
body(); handle();`;
  await page.locator('#file').setInputFiles({ name: 'modules.scad', mimeType: 'text/plain', buffer: Buffer.from(model) });
  await expect(page.getByRole('status')).toContainText('24 triangles', { timeout: 60_000 });
  await page.getByRole('tab', { name: 'Export', exact: true }).click();
  await expect(page.getByRole('checkbox', { name: 'Export Body', exact: true })).toBeChecked();
  await page.getByRole('tab', { name: 'View', exact: true }).click();
  await page.getByRole('checkbox', { name: /^Show handle/ }).uncheck();
  await expect(page.getByRole('status')).toContainText('12 triangles', { timeout: 60_000 });
  await page.getByRole('tab', { name: 'Export', exact: true }).click();
  await expect(page.locator('#export-parts-3mf')).toBeHidden();
  await expect(page.locator('#parts-export')).toBeHidden();
  await expect(page.locator('#export-parts-list input[type="text"]')).toHaveCount(0);
  // Restoring a second part brings back its source name.
  await page.getByRole('tab', { name: 'View', exact: true }).click();
  await page.getByRole('checkbox', { name: /^Show handle/ }).check();
  await expect(page.getByRole('status')).toContainText('24 triangles', { timeout: 60_000 });
  await page.getByRole('tab', { name: 'Export', exact: true }).click();
  await expect(page.getByRole('checkbox', { name: 'Export Handle', exact: true })).toBeChecked();
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export 3MF multi-object', exact: true }).click();
  expect((await modelXml(await pending)).match(/<object /g)).toHaveLength(2);
  await page.getByRole('tab', { name: 'Source', exact: true }).click();
  await page.locator('#source').fill('cube(');
  await expect(page.locator('#export-parts-3mf')).toBeDisabled();
  await expect(page.locator('#export-parts-list input[type="text"]')).toHaveCount(0);
});

test('plate mode keeps the dreidel parts apart and fused geometry remains one object', async ({ page }) => {
  await page.goto('/?open=./wide_dreidel_v6.scad');
  await expect(page.getByRole('status')).toContainText('triangles', { timeout: 60_000 });
  await page.getByRole('tab', { name: 'Params', exact: true }).click();
  await expect(page.getByRole('combobox', { name: 'part', exact: true })).toHaveValue('plate');
  await page.getByRole('tab', { name: 'Export', exact: true }).click();
  await expect(page.getByRole('checkbox', { name: 'Export Pyramid', exact: true })).toBeChecked();
  await expect(page.getByRole('checkbox', { name: 'Export Handle', exact: true })).toBeChecked();
  await expect(page.locator('#export-parts-list input[type="text"]')).toHaveCount(0);
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export 3MF multi-object', exact: true }).click();
  const model = await modelXml(await pending);
  const objects = [...model.matchAll(/<object .*?<\/object>/gs)].map(match => match[0]);
  expect(objects).toHaveLength(2);
  const [first, second] = objects.map(bounds);
  expect(second.min[1]).toBeGreaterThan(first.max[1]);
  await page.setViewportSize({ width: 320, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: 'test-results/export-objects-mobile.png' });
  await page.locator('#file').setInputFiles({ name: 'fused.scad', mimeType: 'text/plain', buffer: Buffer.from('cube(5); translate([3,0,0]) cube(5);') });
  await expect(page.getByRole('status')).toContainText('triangles', { timeout: 60_000 });
  await expect(page.locator('#export-parts-3mf')).toBeHidden();
  await expect(page.locator('#parts-export')).toBeHidden();
  await expect(page.locator('#export-parts-list input[type="text"]')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Export 3MF', exact: true })).toBeEnabled();
});

test('sealed cavities stay with their solids through the actual compiler', async ({ page }) => {
  await openViewer(page);
  await page.locator('#file').setInputFiles({ name: 'hollow.scad', mimeType: 'text/plain', buffer: Buffer.from(
    'difference() { cube(10); translate([2,2,2]) cube(6); } translate([20,0,0]) cube(2);',
  ) });
  await expect(page.getByRole('status')).toContainText('triangles', { timeout: 60_000 });
  await page.getByRole('tab', { name: 'Export', exact: true }).click();
  await expect(page.locator('#export-parts-list input[type="checkbox"]')).toHaveCount(2);
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export 3MF multi-object', exact: true }).click();
  const model = await modelXml(await pending);
  const counts = [...model.matchAll(/<object .*?<\/object>/gs)].map(match => (match[0].match(/<triangle /g) ?? []).length).sort((a,b) => a-b);
  expect(counts).toEqual([12,24]);
});
