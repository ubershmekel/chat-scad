import { test, expect } from '@playwright/test';

const port = Number(process.env.CHAT_SCAD_TEST_PORT ?? 3000);
const parts = 'module pyramid() { cube(10); }\nmodule handle() translate([20,0,0]) cube(5);\npyramid(); handle();';

test('edit, render, toggle modules and download the visible SCAD source', async ({ page }) => {
  await page.goto('/');
  await page.locator('#file').setInputFiles({ name: 'parts.scad', mimeType: 'text/plain', buffer: Buffer.from(parts) });
  await expect(page.getByRole('status')).toContainText('24 triangles', { timeout: 60_000 });
  await page.getByRole('checkbox', { name: /^Show handle/ }).uncheck();
  await expect(page.getByRole('status')).toContainText('12 triangles', { timeout: 60_000 });
  await page.getByRole('button', { name: /^Edit pyramid/ }).click();
  const editor = page.getByRole('textbox', { name: 'OpenSCAD source editor' });
  await expect(editor).toHaveValue(parts);
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download .scad' }).click();
  const download = await pending;
  expect(download.suggestedFilename()).toBe('parts.scad');
  const stream = await download.createReadStream();
  const chunks: Buffer[] = [];
  for await (const chunk of stream!) chunks.push(chunk);
  expect(Buffer.concat(chunks).toString()).not.toContain('cube(5)');
  await editor.fill('cube([2,3,4]);');
  await expect(page.getByRole('button', { name: 'Export STL', exact: true })).toBeDisabled();
  await expect(page.locator('#modules')).toContainText('No modules defined');
  await editor.press('Control+Enter');
  await expect(page.getByRole('status')).toContainText('12 triangles', { timeout: 60_000 });
  await expect(page.getByRole('button', { name: 'Export STL', exact: true })).toBeEnabled();
});

test('dreidel opens from a relative URL under the Pages subpath and its handle can be hidden', async ({ page }) => {
  await page.goto(`http://localhost:${port + 2}/chat-scad/?open=./wide_dreidel_v6.scad`);
  await expect(page.locator('#filename')).toHaveText('wide_dreidel_v6.scad');
  await expect(page.getByRole('status')).toContainText('triangles', { timeout: 60_000 });
  const initial = await page.getByRole('status').innerText();
  await page.getByRole('checkbox', { name: /^Show handle \(/ }).uncheck();
  await expect(page.getByRole('status')).toContainText('triangles', { timeout: 60_000 });
  expect((await page.getByRole('status').innerText()).split(' triangles')[0]).not.toBe(initial.split(' triangles')[0]);
  await expect(page.getByRole('button', { name: 'Export STL', exact: true })).toBeEnabled();
  await page.screenshot({ path: 'test-results/dreidel-no-handle.png', fullPage: true });
  await page.getByRole('checkbox', { name: /^Show handle \(/ }).check();
  await page.getByRole('checkbox', { name: /^Show pyramid \(/ }).uncheck();
  await expect(page.getByRole('status')).toContainText('triangles', { timeout: 60_000 });
  await expect(page.getByRole('button', { name: 'Export STL', exact: true })).toBeEnabled();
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
