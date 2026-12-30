import { test, expect } from '@playwright/test';
import { exportFile, openViewer, setViewToggle } from './helpers.js';
import { readFile, readdir } from 'node:fs/promises';

const port = Number(process.env.CHAT_SCAD_TEST_PORT ?? 3000);
const parts = 'module pyramid() { cube(10); }\nmodule handle() translate([20,0,0]) cube(5);\npyramid(); handle();';

test('bottom tabs keep the canvas unobscured and support keyboard navigation', async ({ page }) => {
  await page.goto('/');
  const toolbar = page.getByRole('navigation', { name: 'Viewer controls' });
  await expect(toolbar.getByRole('button')).toHaveText(['Open .scad']);
  await expect(toolbar.getByRole('checkbox')).toHaveCount(0);
  await expect(page.getByRole('tab')).toHaveText(['Sample', 'View', 'Params', 'Source', 'Export']);
  await expect(page.getByRole('tab', { name: 'Sample', exact: true })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('tabpanel', { name: 'Sample', exact: true }).getByRole('link', { name: 'utah_teapot.scad', exact: true })).toBeVisible();
  await page.getByRole('tab', { name: 'View', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Zoom to fit' })).toBeDisabled();
  await expect(page.getByRole('checkbox', { name: 'Auto rotate model' })).toBeChecked();
  await page.locator('#file').setInputFiles({ name: 'parts.scad', mimeType: 'text/plain', buffer: Buffer.from(parts) });
  await expect(page.getByRole('status')).toContainText('24 triangles', { timeout: 60_000 });
  const view = page.getByRole('tabpanel', { name: 'View', exact: true });
  await expect(view.getByRole('checkbox', { name: 'Auto rotate lights', exact: true })).toBeChecked();
  await expect(view.getByRole('checkbox', { name: 'Surface grain', exact: true })).toBeChecked();
  await expect(view.getByRole('checkbox', { name: 'Show edges', exact: true })).toBeChecked();
  await expect(view.getByRole('checkbox', { name: /^Show handle/ })).toBeVisible();
  await expect(view.getByRole('group', { name: 'Animation' }).getByRole('checkbox')).toHaveCount(2);
  await expect(view.getByRole('button', { name: 'Zoom to fit' })).toBeEnabled();
  const canvas = await page.locator('canvas').boundingBox();
  const panel = await page.locator('#bottom-panel').boundingBox();
  expect(panel!.y).toBeGreaterThanOrEqual(canvas!.y + canvas!.height);
  await page.screenshot({ path: 'test-results/view-tab.png' });
  await page.getByRole('tab', { name: 'View', exact: true }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(view).not.toBeVisible();
  await expect(page.getByRole('tab', { name: 'Params', exact: true })).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('tab', { name: 'Source', exact: true })).toBeFocused();
  await expect(page.getByRole('tabpanel', { name: 'Source', exact: true })).toBeVisible();
  await expect(page.locator('#source-panel #log-panel')).toBeAttached();
  await page.keyboard.press('End');
  await expect(page.getByRole('tabpanel', { name: 'Export', exact: true }).locator('.export-options').getByRole('button')).toHaveText([
    'Export STLGeometry for 3D printing', 'Export 3MFGeometry with color() colors',
    'Export 3MF multi-objectSelected solids as separate objects', 'Download .scadEditable source with module choices',
    'Copy compact linkShare source without uploading a file',
  ]);
  await page.keyboard.press('Home');
  await expect(page.getByRole('tab', { name: 'Sample', exact: true })).toBeFocused();
  await expect(page.getByRole('tabpanel', { name: 'Sample', exact: true })).toBeVisible();
  await page.keyboard.press('ArrowRight');
  await expect(view).toBeVisible();
  expect(await page.locator('canvas').boundingBox()).toEqual(canvas);
  await expect(page.locator('dialog')).toHaveCount(0);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(view).toBeInViewport();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  const mobileCanvas = await page.locator('canvas').boundingBox();
  const mobilePanel = await page.locator('#bottom-panel').boundingBox();
  expect(mobileCanvas!.height).toBeGreaterThanOrEqual(200);
  expect(mobilePanel!.y).toBeGreaterThanOrEqual(mobileCanvas!.y + mobileCanvas!.height);
  await page.screenshot({ path: 'test-results/view-tab-mobile.png' });
});

for (const base of [`http://localhost:${port}/`, `http://localhost:${port + 2}/chat-scad/`]) {
  test(`Sample lists and serves every repository example at ${base}`, async ({ page }) => {
    const samples = (await readdir(new URL('../../samples/', import.meta.url))).filter(name => /\.scad$/i.test(name)).sort();
    await page.goto(base);
    await expect(page.getByRole('tab', { name: 'Sample', exact: true })).toHaveAttribute('aria-selected', 'true');
    const links = page.getByRole('tabpanel', { name: 'Sample', exact: true }).getByRole('link');
    await expect(links).toHaveText(samples);
    for (const name of samples) {
      await expect(links.filter({ hasText: name })).toHaveAttribute('href', `?open=./${encodeURIComponent(name)}`);
      const response = await page.request.get(new URL(encodeURIComponent(name), base).href);
      expect(response.ok()).toBe(true);
      expect(await response.text()).toBe(await readFile(new URL(`../../samples/${name}`, import.meta.url), 'utf8'));
    }
    await page.screenshot({ path: `test-results/samples-${new URL(base).port}.png` });
    await page.getByRole('link', { name: 'wide_dreidel_v6.scad', exact: true }).click();
    await expect(page).toHaveURL(new URL('?open=./wide_dreidel_v6.scad', base).href);
    await expect(page.getByRole('status')).toContainText('triangles', { timeout: 60_000 });
    await expect(page.getByRole('tabpanel', { name: 'View', exact: true })).toBeVisible();
  });
}

test('edit, render, toggle modules and download the visible SCAD source', async ({ page }) => {
  await page.goto('/');
  await page.locator('#file').setInputFiles({ name: 'parts.scad', mimeType: 'text/plain', buffer: Buffer.from(parts) });
  await expect(page.getByRole('status')).toContainText('24 triangles', { timeout: 60_000 });
  await setViewToggle(page, /^Show handle/, false);
  await expect(page.getByRole('status')).toContainText('12 triangles', { timeout: 60_000 });
  await page.getByRole('tab', { name: 'View', exact: true }).click();
  await page.getByRole('button', { name: /^Edit pyramid/ }).click();
  const editor = page.getByRole('textbox', { name: 'OpenSCAD source editor' });
  await expect(editor).toHaveValue(parts);
  const pending = page.waitForEvent('download');
  await exportFile(page, 'Download .scad');
  const download = await pending;
  expect(download.suggestedFilename()).toBe('parts.scad');
  const stream = await download.createReadStream();
  const chunks: Buffer[] = [];
  for await (const chunk of stream!) chunks.push(chunk);
  expect(Buffer.concat(chunks).toString()).not.toContain('cube(5)');
  await page.getByRole('tab', { name: 'Source', exact: true }).click();
  await editor.fill('cube([2,3,4]);');
  await expect(page.getByRole('button', { name: 'Export STL', exact: true, includeHidden: true })).toBeDisabled();
  await expect(page.locator('#modules')).toContainText('No modules defined');
  await editor.press('Control+Enter');
  await expect(page.getByRole('status')).toContainText('12 triangles', { timeout: 60_000 });
  await expect(page.getByRole('button', { name: 'Export STL', exact: true, includeHidden: true })).toBeEnabled();
});

test('model auto rotation moves with stationary lights, freezes, and preserves exports', async ({ page }) => {
  await openViewer(page);
  await page.locator('#file').setInputFiles({ name: 'parts.scad', mimeType: 'text/plain', buffer: Buffer.from(parts) });
  await expect(page.getByRole('status')).toContainText('24 triangles', { timeout: 60_000 });
  const downloadStl = async () => {
    const pending = page.waitForEvent('download');
    await exportFile(page, 'Export STL');
    const stream = await (await pending).createReadStream();
    const chunks: Buffer[] = [];
    for await (const chunk of stream!) chunks.push(chunk);
    return Buffer.concat(chunks);
  };
  const original = await downloadStl();
  await page.getByRole('tab', { name: 'View', exact: true }).click();
  const rotation = page.getByRole('checkbox', { name: 'Auto rotate model' });
  const status = await page.getByRole('status').innerText();
  const before = await page.locator('canvas').screenshot();
  await rotation.click();
  await expect(rotation).toBeChecked();
  await page.waitForTimeout(1000);
  expect((await page.locator('canvas').screenshot()).equals(before)).toBe(false);
  await rotation.click();
  await expect(rotation).not.toBeChecked();
  const frozen = await page.locator('canvas').screenshot();
  await page.waitForTimeout(300);
  expect((await page.locator('canvas').screenshot()).equals(frozen)).toBe(true);
  await expect(page.getByRole('status')).toHaveText(status);
  expect(await downloadStl()).toEqual(original);
});

test('dreidel opens from a relative URL under the Pages subpath and its handle can be hidden', async ({ page }) => {
  await page.goto(`http://localhost:${port + 2}/chat-scad/?open=./wide_dreidel_v6.scad`);
  await expect(page.locator('#filename')).toHaveText('wide_dreidel_v6.scad');
  await expect(page.getByRole('status')).toContainText('triangles', { timeout: 60_000 });
  const initial = await page.getByRole('status').innerText();
  await setViewToggle(page, /^Show handle \(/, false);
  await expect(page.getByRole('status')).toContainText('triangles', { timeout: 60_000 });
  expect((await page.getByRole('status').innerText()).split(' triangles')[0]).not.toBe(initial.split(' triangles')[0]);
  await expect(page.getByRole('button', { name: 'Export STL', exact: true, includeHidden: true })).toBeEnabled();
  await page.screenshot({ path: 'test-results/dreidel-no-handle.png', fullPage: true });
  await setViewToggle(page, /^Show handle \(/, true);
  await setViewToggle(page, /^Show pyramid \(/, false);
  await expect(page.getByRole('status')).toContainText('triangles', { timeout: 60_000 });
  await expect(page.getByRole('button', { name: 'Export STL', exact: true, includeHidden: true })).toBeEnabled();
});

test('opens an absolute cross-origin raw SCAD URL with CORS', async ({ page }) => {
  await page.route('https://models.example.test/model.scad', route => route.fulfill({
    status: 200, contentType: 'text/plain', headers: { 'access-control-allow-origin': '*' }, body: parts,
  }));
  await page.goto('/?open=' + encodeURIComponent('https://models.example.test/model.scad'));
  await expect(page.locator('#filename')).toHaveText('model.scad');
  await expect(page.getByRole('status')).toContainText('24 triangles', { timeout: 60_000 });
});

test('URL errors are recoverable and unsupported schemes are rejected', async ({ page }) => {
  await page.goto('/?open=./missing.scad');
  await expect(page.getByRole('alert')).toContainText('HTTP 404');
  await page.locator('#file').setInputFiles({ name: 'cube.scad', mimeType: 'text/plain', buffer: Buffer.from('cube(1);') });
  await expect(page.getByRole('status')).toContainText('12 triangles', { timeout: 60_000 });
  await expect(page.getByRole('alert')).toBeHidden();
  await page.goto('/?open=' + encodeURIComponent('data:text/plain,cube(1);'));
  await expect(page.getByRole('alert')).toContainText('HTTP(S)');
});

test('a slow URL response cannot overwrite a newer local file', async ({ page }) => {
  // Match the resource pathname, not the navigation's ?open=./slow.scad query.
  await page.route(url => url.pathname === '/slow.scad', () => {});
  await page.goto('/?open=./slow.scad', { waitUntil: 'commit' });
  await expect(page.getByRole('status')).toContainText('Fetching');
  await page.locator('#file').setInputFiles({ name: 'new.scad', mimeType: 'text/plain', buffer: Buffer.from('cube(1);') });
  await expect(page.getByRole('status')).toContainText('12 triangles', { timeout: 60_000 });
  await expect(page.locator('#filename')).toHaveText('new.scad');
});

test.describe('with reduced motion', () => {
  test.use({ reducedMotion: 'reduce' });
  test('auto rotation starts off', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('tab', { name: 'View', exact: true }).click();
    const view = page.getByRole('tabpanel', { name: 'View', exact: true });
    await expect(view.getByRole('checkbox', { name: 'Auto rotate model', exact: true })).not.toBeChecked();
    await expect(view.getByRole('checkbox', { name: 'Auto rotate lights', exact: true })).not.toBeChecked();
  });
});
