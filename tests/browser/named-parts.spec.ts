import { test, expect } from '@playwright/test';
import { strFromU8, unzipSync } from 'fflate';
import { openViewer } from './helpers.js';

test('evaluated parts keep overlapping meshes, source names, transforms and independent selections', async ({ page }) => {
  await openViewer(page);
  const source = `module piece(i) {
    part(str("Piece ", i)) color(i == 0 ? "red" : "blue") cube(5);
  }
  translate([10,20,30]) for (i=[0:1]) translate([3*i,0,0]) piece(i);
  if(false) part("Inactive") cube(1);`;
  await page.locator('#file').setInputFiles({ name: 'parts.scad', mimeType: 'text/plain', buffer: Buffer.from(source) });
  await expect(page.getByRole('status')).toContainText('24 triangles', { timeout: 60_000 });
  for (const name of ['Piece 0', 'Piece 1']) await expect(page.getByRole('checkbox', { name: `Show ${name}`, exact: true })).toBeChecked();
  await expect(page.locator('#view-objects-list input')).toHaveCount(2);
  await page.getByRole('checkbox', { name: 'Show Piece 1', exact: true }).uncheck();
  await expect(page.locator('#objects-visibility-status')).toHaveText('1 of 2 visible');
  await page.getByRole('tab', { name: 'Export', exact: true }).click();
  await expect(page.locator('#export-parts-list input[type="text"]')).toHaveCount(0);
  const downloadXml = async (button: string) => {
    const pending = page.waitForEvent('download');
    await page.getByRole('button', { name: button, exact: true }).click();
    const chunks: Buffer[] = [];
    for await (const chunk of (await (await pending).createReadStream())!) chunks.push(chunk);
    return strFromU8(unzipSync(Buffer.concat(chunks))['3D/3dmodel.model']);
  };
  // Ordinary 3MF also preserves source-defined part identity.
  const xml = await downloadXml('Export 3MF');
  const objects = [...xml.matchAll(/<object .*?<\/object>/gs)].map(match => match[0]);
  expect(objects).toHaveLength(2);
  expect(objects[0]).toContain('name="Piece 0"');
  expect(objects[1]).toContain('name="Piece 1"');
  expect(objects[0]).toContain('<vertex x="10" y="20" z="30"/>');
  expect(objects[1]).toContain('<vertex x="13" y="20" z="30"/>');
  expect(xml).toContain('#FF0000FF');
  expect(xml).toContain('#0000FFFF');
  await page.getByRole('checkbox', { name: 'Export Piece 0', exact: true }).uncheck();
  const selected = await downloadXml('Export 3MF');
  expect(selected.match(/<object /g)).toHaveLength(1);
  expect(selected).toContain('name="Piece 1"');
  expect(selected).not.toContain('#FF0000FF');
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download .scad', exact: true }).click();
  const chunks: Buffer[] = [];
  for await (const chunk of (await (await pending).createReadStream())!) chunks.push(chunk);
  expect(Buffer.concat(chunks).toString()).toContain('module part(name) { children(); }');
});

test('same-name disconnected pieces form one object and empty parts are omitted', async ({ page }) => {
  await openViewer(page);
  const source = `module part(name) { children(); }
  for(i=[0:1]) translate([20*i,0,0]) part("Legs & \\"feet\\"") cube(2);
  part("Empty") difference(){ cube(2); cube(2); }
  part("Cap") translate([50,0,0]) cube(2);`;
  await page.locator('#file').setInputFiles({ name: 'grouped.scad', mimeType: 'text/plain', buffer: Buffer.from(source) });
  await expect(page.getByRole('status')).toContainText('36 triangles', { timeout: 60_000 });
  await expect(page.getByRole('checkbox', { name: 'Show Legs & "feet"', exact: true })).toBeChecked();
  await expect(page.getByRole('checkbox', { name: 'Show Cap', exact: true })).toBeChecked();
  await expect(page.locator('#view-objects-list input')).toHaveCount(2);
  await expect(page.locator('#modules input')).toHaveCount(0);
});

test('nested parts and Boolean operations around boundaries produce actionable errors', async ({ page }) => {
  await openViewer(page);
  for (const [source, message] of [
    ['difference(){ part("Body") cube(10); cube(5); }', /Put Boolean operations inside each part/],
    ['part("Outer") part("Inner") cube(5);', /Nested part\(\) is unsupported/],
    ['part("   ") cube(5);', /names must contain a visible character/],
    ['part("Body") cube(5); translate([20,0,0]) cube(2);', /wrap all printable geometry in named parts/],
  ] as const) {
    await page.locator('#file').setInputFiles({ name: 'unsupported.scad', mimeType: 'text/plain', buffer: Buffer.from(source) });
    await expect(page.getByRole('status')).toHaveText('Compilation failed.', { timeout: 60_000 });
    await page.getByRole('tab', { name: 'Source', exact: true }).click();
    await expect(page.locator('#error')).toContainText(message);
    await expect(page.locator('#export-3mf')).toBeDisabled();
  }
});

test('part meshes use render branches and retain thin features lost in CSG serialization', async ({ page }) => {
  await openViewer(page);
  const source = `part("Fine feature")
    if($preview) cube(10);
    else translate([-1,0,0]) difference() { cube([1.000001,1,1]); cube([1,1,1]); }`;
  await page.locator('#file').setInputFiles({ name: 'precision.scad', mimeType: 'text/plain', buffer: Buffer.from(source) });
  await expect(page.getByRole('status')).toContainText('12 triangles', { timeout: 60_000 });
  await expect(page.getByRole('checkbox', { name: 'Show Fine feature', exact: true })).toBeChecked();
  await page.getByRole('tab', { name: 'Export', exact: true }).click();
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export 3MF', exact: true }).click();
  const chunks: Buffer[] = [];
  for await (const chunk of (await (await pending).createReadStream())!) chunks.push(chunk);
  const xml = strFromU8(unzipSync(Buffer.concat(chunks))['3D/3dmodel.model']);
  const xs = [...xml.matchAll(/<vertex x="([^"]+)"/g)].map(match => Number(match[1]));
  expect(Math.min(...xs)).toBe(0);
  expect(Math.max(...xs)).toBeGreaterThan(0);
  expect(Math.max(...xs)).toBeLessThan(0.000002);
});

test('background-only part labels keep ordinary printable geometry on the original path', async ({ page }) => {
  await openViewer(page);
  await page.locator('#file').setInputFiles({ name: 'guide.scad', mimeType: 'text/plain', buffer: Buffer.from('%part("Guide") cube(10); cube(2);') });
  await expect(page.getByRole('status')).toContainText('12 triangles', { timeout: 60_000 });
  await expect(page.getByRole('checkbox', { name: 'Show Object 1', exact: true })).toBeChecked();
  await expect(page.locator('#view-objects-list input')).toHaveCount(1);
});
