import { test, expect } from '@playwright/test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

async function resource(sourceMode = false) {
  const client = new Client({ name: 'integration-test', version: '1.0.0' });
  await client.connect(new StreamableHTTPClientTransport(new URL(`http://localhost:${sourceMode ? 3001 : 3000}/mcp`)));
  try {
    const tools = await client.listTools();
    expect(tools.tools).toHaveLength(sourceMode ? 2 : 1);
    expect(tools.tools[0]._meta?.['openai/ui']).toEqual({ entrypoints: [{ type: 'file', extensions: ['.scad'] }] });
    expect(tools.tools[0]._meta?.ui).toEqual({ resourceUri: 'ui://chat-scad/viewer.html', visibility: ['app'] });
    const call = await client.callTool({ name: 'open_scad', arguments: { file: { name: 'model.scad', resourceUri: 'opaque://selected-file' } } });
    expect(call.isError).not.toBe(true);
    if (sourceMode) {
      const fallback = await client.callTool({ name: 'preview_scad_source', arguments: { source: 'cube(10);' } });
      expect(fallback.isError).not.toBe(true);
    }
    const result = await client.readResource({ uri: 'ui://chat-scad/viewer.html' });
    return result.contents[0];
  } finally { await client.close(); }
}

test('standalone compiles actual WASM, fits, navigates, and exports STL', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/');
  await page.getByRole('button', { name: 'Sample', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('triangles', { timeout: 60_000 });
  await expect(page.locator('canvas')).toBeVisible();
  await page.getByText('OpenSCAD source', { exact: true }).click();
  await expect(page.locator('#source')).toContainText('difference()');
  const box = await page.locator('canvas').boundingBox();
  await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2);
  await page.mouse.down();
  await page.mouse.move(box!.x + 70, box!.y + 70, { steps: 10 });
  await page.mouse.up();
  await page.mouse.wheel(0, 100);
  await page.getByRole('button', { name: 'Fit model' }).click();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export STL' }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe('bracket.stl');
  const stream = await file.createReadStream();
  const parts: Buffer[] = [];
  for await (const chunk of stream!) parts.push(chunk);
  const bytes = Buffer.concat(parts);
  expect(bytes.length).toBe(84 + bytes.readUInt32LE(80) * 50);
  expect(bytes.readUInt32LE(80)).toBeGreaterThan(12);
  const minimum = [Infinity, Infinity, Infinity], maximum = [-Infinity, -Infinity, -Infinity];
  for (let face = 84; face < bytes.length; face += 50) {
    for (let vertex = 0; vertex < 3; vertex++) for (let axis = 0; axis < 3; axis++) {
      const value = bytes.readFloatLE(face + 12 + vertex * 12 + axis * 4);
      minimum[axis] = Math.min(minimum[axis], value);
      maximum[axis] = Math.max(maximum[axis], value);
    }
  }
  expect(minimum).toEqual([0, 0, 0]);
  expect(maximum).toEqual([50, 30, 30]);
  await page.screenshot({ path: 'test-results/standalone.png' });
  expect(errors).toEqual([]);
});

test('invalid source clears the old export and recovers with another file', async ({ page }) => {
  await page.goto('/');
  await page.locator('#file').setInputFiles({ name: 'bad.scad', mimeType: 'text/plain', buffer: Buffer.from('cube([;') });
  await expect(page.getByRole('alert')).toContainText(/ERROR|Parser error/i, { timeout: 60_000 });
  await expect(page.getByRole('button', { name: 'Export STL' })).toBeDisabled();
  await page.locator('#file').setInputFiles({ name: 'cube.scad', mimeType: 'text/plain', buffer: Buffer.from('cube(10);') });
  await expect(page.getByRole('status')).toContainText('12 triangles', { timeout: 60_000 });
  await expect(page.getByRole('alert')).toBeHidden();
});

test('file drops compile locally, show a drop target, and validate the extension', async ({ page }) => {
  await page.goto('/');
  const transfer = await page.evaluateHandle(() => {
    const data = new DataTransfer();
    data.items.add(new File(['cube(10);'], 'dropped.scad', { type: 'text/plain' }));
    return data;
  });
  await page.locator('canvas').dispatchEvent('dragenter', { dataTransfer: transfer });
  await expect(page.locator('#drop-overlay')).toBeVisible();
  await page.locator('canvas').dispatchEvent('dragover', { dataTransfer: transfer });
  await page.locator('canvas').dispatchEvent('drop', { dataTransfer: transfer });
  await expect(page.locator('#drop-overlay')).toBeHidden();
  await expect(page.locator('#filename')).toHaveText('dropped.scad');
  await expect(page.getByRole('status')).toContainText('12 triangles', { timeout: 60_000 });
  await expect(page.getByRole('button', { name: 'Export STL' })).toBeEnabled();
  await transfer.dispose();

  const invalid = await page.evaluateHandle(() => {
    const data = new DataTransfer();
    data.items.add(new File(['cube(10);'], 'wrong.txt', { type: 'text/plain' }));
    return data;
  });
  await page.locator('canvas').dispatchEvent('drop', { dataTransfer: invalid });
  await expect(page.getByRole('alert')).toContainText('Choose an OpenSCAD .scad file.');
  await expect(page.getByRole('button', { name: 'Export STL' })).toBeDisabled();
  await expect(page).toHaveURL('http://localhost:3000/');
  await invalid.dispose();
});

test('half-millimeter bottom recesses are darker than an otherwise identical flat face', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error' && /THREE|WebGL|shader/i.test(message.text())) errors.push(message.text());
  });
  await page.goto('/');
  const load = async (source: string) => {
    await page.locator('#file').setInputFiles({ name: 'recess.scad', mimeType: 'text/plain', buffer: Buffer.from(source) });
    await expect(page.getByRole('status')).toContainText('triangles', { timeout: 60_000 });
  };
  const centerBrightness = async () => {
    // Read the composited screenshot; WebGL's drawing buffer may be discarded.
    const png = await page.locator('canvas').screenshot();
    return page.evaluate(async (bytes) => {
      const bitmap = await createImageBitmap(new Blob([new Uint8Array(bytes).buffer], { type: 'image/png' }));
      const canvas = document.createElement('canvas');
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      const context = canvas.getContext('2d')!;
      context.drawImage(bitmap, 0, 0);
      const pixels = context.getImageData(Math.floor(canvas.width / 2) - 2, Math.floor(canvas.height / 2) - 2, 5, 5).data;
      let brightness = 0;
      for (let i = 0; i < pixels.length; i += 4) brightness += pixels[i] * 0.2126 + pixels[i + 1] * 0.7152 + pixels[i + 2] * 0.0722;
      bitmap.close();
      return brightness / 25;
    }, Array.from(png));
  };
  await page.getByLabel('Surface grain').uncheck();
  await load('color("white") cube([60,60,10], center=true);');
  const box = (await page.locator('canvas').boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 - box.height * 0.31, { steps: 30 });
  await page.mouse.up();
  await expect.poll(centerBrightness).toBeGreaterThan(30);
  // Let orbit damping settle before comparing the same camera orientation.
  await page.waitForTimeout(700);
  const flat = await centerBrightness();
  await load('color("white") difference() { cube([60,60,10], center=true); translate([0,0,-5]) cube([4,4,1], center=true); }');
  await page.locator('canvas').screenshot({ path: 'test-results/recess-contrast.png' });
  await expect.poll(centerBrightness).toBeLessThan(flat * 0.85);
  expect(errors).toEqual([]);
});

test('surface grain can be switched off without recompiling the model', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/');
  await page.locator('#file').setInputFiles({ name: 'red.scad', mimeType: 'text/plain', buffer: Buffer.from('color("red") cube(10);') });
  await expect(page.getByRole('status')).toContainText('12 triangles', { timeout: 60_000 });
  const status = await page.getByRole('status').innerText();
  const textured = await page.locator('canvas').screenshot();
  await page.getByLabel('Surface grain').uncheck();
  await expect.poll(async () => (await page.locator('canvas').screenshot()).equals(textured)).toBe(false);
  await expect(page.getByRole('status')).toHaveText(status);
  await expect(page.getByRole('button', { name: 'Export STL' })).toBeEnabled();
  expect(errors).toEqual([]);
});

test('45-degree pyramid faces have distinct lighting without outlines or grain', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('Show edges').uncheck();
  await page.getByLabel('Surface grain').uncheck();
  await page.locator('#file').setInputFiles({ name: 'pyramid.scad', mimeType: 'text/plain', buffer: Buffer.from(
    'color("white") hull() { translate([-30,-30,0]) cube([60,60,0.02]); translate([0,0,12]) sphere(r=1, $fn=48); }',
  ) });
  await expect(page.getByRole('status')).toContainText('triangles', { timeout: 60_000 });
  const png = await page.locator('canvas').screenshot();
  const faces = await page.evaluate(async (bytes) => {
    const bitmap = await createImageBitmap(new Blob([new Uint8Array(bytes).buffer], { type: 'image/png' }));
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width; canvas.height = bitmap.height;
    const context = canvas.getContext('2d')!;
    context.drawImage(bitmap, 0, 0);
    const levels = [-40, 40].map((offset) => {
      const pixels = context.getImageData(Math.floor(canvas.width / 2) + offset - 2, Math.floor(canvas.height / 2) + 38, 5, 5).data;
      let total = 0;
      for (let i = 0; i < pixels.length; i += 4) total += pixels[i] * 0.2126 + pixels[i + 1] * 0.7152 + pixels[i + 2] * 0.0722;
      return total / 25;
    });
    bitmap.close();
    return levels;
  }, Array.from(png));
  expect(Math.min(...faces)).toBeGreaterThan(30);
  expect(Math.max(...faces) / Math.min(...faces)).toBeGreaterThan(1.2);
});

test('rounded pyramid ridges remain outlined inside the model silhouette', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error' && /THREE|WebGL|shader/i.test(message.text())) errors.push(message.text());
  });
  await page.goto('/');
  await page.locator('#file').setInputFiles({ name: 'pyramid.scad', mimeType: 'text/plain', buffer: Buffer.from(
    'hull() { translate([-30,-30,0]) cube([60,60,0.02]); translate([0,0,12]) sphere(r=1, $fn=48); }',
  ) });
  await expect(page.getByRole('status')).toContainText('triangles', { timeout: 60_000 });
  await page.getByLabel('Show edges').uncheck();
  const smooth = await page.locator('canvas').screenshot();
  await page.getByLabel('Show edges').check();
  const outlined = await page.locator('canvas').screenshot();
  const darkerInteriorPixels = await page.evaluate(async ({ smooth, outlined }) => {
    const sample = async (bytes: number[]) => {
      const bitmap = await createImageBitmap(new Blob([new Uint8Array(bytes).buffer], { type: 'image/png' }));
      const canvas = document.createElement('canvas');
      canvas.width = bitmap.width; canvas.height = bitmap.height;
      const context = canvas.getContext('2d')!;
      context.drawImage(bitmap, 0, 0);
      const pixels = context.getImageData(Math.floor(canvas.width / 2) - 60, Math.floor(canvas.height / 2) - 60, 120, 120).data;
      bitmap.close();
      return pixels;
    };
    const [before, after] = await Promise.all([sample(smooth), sample(outlined)]);
    let darker = 0;
    for (let i = 0; i < before.length; i += 4) {
      if (before[i] > 70 && before[i + 1] > 70 && (before[i] + before[i + 1]) - (after[i] + after[i + 1]) > 35) darker++;
    }
    return darker;
  }, { smooth: Array.from(smooth), outlined: Array.from(outlined) });
  expect(darkerInteriorPixels).toBeGreaterThan(80);
  expect(errors).toEqual([]);
});

for (const sourceMode of [false, true]) test(`sandboxed host ${sourceMode ? 'portable source input' : 'official file registration and resource read'} → WASM → host export`, async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const content = await resource(sourceMode);
  const origin = `http://localhost:${sourceMode ? 3001 : 3000}`;
  expect(content._meta?.ui).toEqual({ csp: { frameDomains: [origin], resourceDomains: [], connectDomains: [] } });
  if (!('text' in content)) throw new Error('Expected HTML');
  const ui = content.text;
  // Use a real local response so Chrome classifies the parent as local too.
  // Route.fulfill creates a public address-space document, even for loopback.
  await page.goto('http://127.0.0.1:3000/healthz');
  await page.setContent('<html><body></body></html>');
  await page.evaluate(({ html, sourceMode, origin }) => {
    const state = window as unknown as { reads: unknown[]; exports: unknown[] };
    state.reads = [];
    state.exports = [];
    const frame = document.createElement('iframe');
    frame.id = 'mcp-app';
    frame.style.cssText = 'width:900px;height:800px';
    frame.sandbox.add('allow-scripts', 'allow-same-origin');
    // Match the host's strict wrapper CSP. The remote child gets its own CSP.
    frame.srcdoc = html.replace('<head>', `<head><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; frame-src ${origin}">`);
    window.addEventListener('message', (event) => {
      if (event.source !== frame.contentWindow) return;
      const message = event.data;
      const reply = (result: unknown) => frame.contentWindow!.postMessage({ jsonrpc: '2.0', id: message.id, result }, '*');
      if (message.method === 'ui/initialize') reply({ protocolVersion: '2026-01-26', hostInfo: { name: 'test-host', version: '1' },
        hostCapabilities: { experimental: sourceMode ? {} : { 'openai/resource': {} }, serverResources: {}, downloadFile: {} }, hostContext: {},
      });
      else if (message.method === 'ui/notifications/initialized') frame.contentWindow!.postMessage({ jsonrpc: '2.0', method: 'ui/notifications/tool-input', params: { arguments: sourceMode
        ? { source: 'cube([20, 15, 10]);', name: 'host-cube.scad' }
        : { file: { name: 'host-cube.scad', resourceUri: 'opaque://selected-file' } } } }, '*');
      else if (message.method === 'resources/read') {
        state.reads.push(message.params);
        reply({ contents: [{ uri: 'opaque://selected-file', text: 'cube([20, 15, 10]);' }] });
      } else if (message.method === 'ui/download-file') { state.exports.push(message.params); reply({}); }
    });
    document.body.append(frame);
  }, { html: ui, sourceMode, origin });
  const viewer = page.frameLocator('#mcp-app').frameLocator('iframe');
  await expect(page.frameLocator('#mcp-app').locator('iframe')).toBeAttached({ timeout: 5000 });
  await expect(viewer.getByRole('status')).not.toHaveText('Waiting for selected file…', { timeout: 5000 });
  await expect(viewer.getByRole('status')).toContainText('12 triangles', { timeout: 60_000 });
  await expect(viewer.locator('#filename')).toHaveText('host-cube.scad');
  await viewer.getByRole('button', { name: 'Export STL' }).click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { exports: unknown[] }).exports.length)).toBe(1);
  const reads = await page.evaluate(() => (window as unknown as { reads: unknown[] }).reads);
  expect(reads).toEqual(sourceMode ? [] : [{ uri: 'opaque://selected-file', _meta: { 'openai/resource': { representation: 'text' } } }]);
  await page.screenshot({ path: `test-results/${sourceMode ? 'portable' : 'host'}-preview.png` });
  expect(errors).toEqual([]);
});
