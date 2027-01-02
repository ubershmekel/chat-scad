import { test, expect, type Page } from '@playwright/test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { strFromU8, unzipSync } from 'fflate';
import { chooseSample, exportFile, openViewer, setViewToggle } from './helpers.js';

const testPort = Number(process.env.CHAT_SCAD_TEST_PORT ?? 3000);
const testOrigin = `http://localhost:${testPort}`;

async function expectSamePreview(page: Page, before: Buffer, after: Buffer) {
  const differentPixels = await page.evaluate(async ({ before, after }) => {
    const pixels = async (bytes: number[]) => {
      const bitmap = await createImageBitmap(new Blob([new Uint8Array(bytes).buffer], { type: 'image/png' }));
      const canvas = document.createElement('canvas');
      canvas.width = bitmap.width; canvas.height = bitmap.height;
      const context = canvas.getContext('2d')!;
      context.drawImage(bitmap, 0, 0);
      bitmap.close();
      return context.getImageData(0, 0, canvas.width, canvas.height).data;
    };
    const [a, b] = await Promise.all([pixels(before), pixels(after)]);
    if (a.length !== b.length) return Infinity;
    let different = 0;
    for (let i = 0; i < a.length; i += 4) {
      if ([0, 1, 2].some(channel => Math.abs(a[i + channel] - b[i + channel]) > 2)) different++;
    }
    return different;
  }, { before: Array.from(before), after: Array.from(after) });
  // Re-rendering can round a few edge pixels differently on software WebGL.
  expect(differentPixels).toBeLessThan(20);
}

test('Pages artifact compiles and exports under a repository subpath with document CSP', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  const responses: { path: string; status: number }[] = [];
  page.on('response', response => responses.push({ path: new URL(response.url()).pathname, status: response.status() }));
  await openViewer(page, `http://localhost:${testPort + 2}/chat-scad/`);
  await chooseSample(page);
  await expect(page.getByRole('status')).toContainText('triangles', { timeout: 60_000 });
  for (const file of ['viewer.js', 'viewer.css', 'bracket.scad', 'compiler.worker.js']) {
    expect(responses).toContainEqual({ path: `/chat-scad/${file}`, status: 200 });
  }
  for (const file of ['openscad.js', 'openscad.wasm']) {
    expect(responses).toContainEqual({ path: `/${file}`, status: 200 });
    expect((await page.request.get(`http://localhost:${testPort + 2}/chat-scad/${file}`)).status()).toBe(404);
  }
  const download = page.waitForEvent('download');
  await exportFile(page, 'Export STL');
  expect((await download).suggestedFilename()).toBe('bracket.stl');
  expect(errors).toEqual([]);
});

async function resource(sourceMode = false) {
  const client = new Client({ name: 'integration-test', version: '1.0.0' });
  await client.connect(new StreamableHTTPClientTransport(new URL(`http://localhost:${testPort + (sourceMode ? 1 : 0)}/mcp`)));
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
  await openViewer(page);
  await chooseSample(page);
  await expect(page.getByRole('status')).toContainText('triangles', { timeout: 60_000 });
  await expect(page.locator('canvas')).toBeVisible();
  await page.getByRole('tab', { name: 'Source', exact: true }).click();
  await expect(page.locator('#source')).toHaveValue(/difference\(\)/);
  const box = await page.locator('canvas').boundingBox();
  await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2);
  await page.mouse.down();
  await page.mouse.move(box!.x + 70, box!.y + 70, { steps: 10 });
  await page.mouse.up();
  await page.mouse.wheel(0, 100);
  await page.getByRole('tab', { name: 'View', exact: true }).click();
  await page.getByRole('button', { name: 'Zoom to fit' }).click();
  const download = page.waitForEvent('download');
  await exportFile(page, 'Export STL');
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

test('the print plate toggles without reframing, supports Zoom to fit, and stays out of STL exports', async ({ page }) => {
  await openViewer(page);
  const toggle = page.getByRole('checkbox', { name: 'Show print plate', exact: true });
  const size = page.getByText('257 × 257 mm', { exact: true });
  const fit = page.getByRole('button', { name: 'Zoom to fit' });
  const canvas = page.locator('canvas');
  const previewColors = async () => page.evaluate(async bytes => {
    const bitmap = await createImageBitmap(new Blob([new Uint8Array(bytes).buffer], { type: 'image/png' }));
    const context = document.createElement('canvas').getContext('2d')!;
    context.canvas.width = bitmap.width;
    context.canvas.height = bitmap.height;
    context.drawImage(bitmap, 0, 0);
    bitmap.close();
    // Sample the rendered scene inside the viewport, away from the size badge and UI edges.
    const x = Math.floor(context.canvas.width / 5);
    const y = Math.floor(context.canvas.height / 5);
    const pixels = context.getImageData(x, y, context.canvas.width - 2 * x, context.canvas.height - 2 * y).data;
    let gold = 0, blue = 0;
    for (let i = 0; i < pixels.length; i += 4) {
      const [r, g, b] = pixels.subarray(i, i + 3);
      if (r > 90 && r > g && g > b && r - b > 35) gold++;
      if (b > 110 && b > 2 * r && b > 1.5 * g) blue++;
    }
    return { plate: gold > 50, model: blue > 50, modelPixels: blue };
  }, Array.from(await canvas.screenshot()));
  const expectSameModelScale = async (modelPixels: number) => {
    // The background can change the color of antialiased pixels at the model's edge.
    await expect.poll(async () => Math.abs((await previewColors()).modelPixels - modelPixels) / modelPixels).toBeLessThan(0.05);
  };
  await expect(toggle).not.toBeChecked();
  await expect(size).toBeHidden();
  await expect(fit).toBeDisabled();
  await toggle.check();
  await expect(size).toBeVisible();
  await expect(fit).toBeEnabled();
  await fit.click();
  await expect.poll(previewColors).toMatchObject({ plate: true, model: false });

  await page.locator('#file').setInputFiles({ name: 'plate-reference.scad', mimeType: 'text/plain', buffer: Buffer.from(
    'translate([20,30,40]) color("blue") cube([60,35,25]);',
  ) });
  await expect(page.getByRole('status')).toContainText('12 triangles', { timeout: 60_000 });
  await expect(toggle).toBeChecked();
  await fit.click();
  await expect.poll(previewColors).toMatchObject({ plate: true, model: true });
  const together = (await previewColors()).modelPixels;
  await canvas.screenshot({ path: 'test-results/print-plate.png' });
  const downloadStl = async () => {
    const pending = page.waitForEvent('download');
    await exportFile(page, 'Export STL');
    const stream = await (await pending).createReadStream();
    const chunks: Buffer[] = [];
    for await (const chunk of stream!) chunks.push(chunk);
    return Buffer.concat(chunks);
  };
  const stl = await downloadStl();
  expect(stl.readUInt32LE(80)).toBe(12);
  await setViewToggle(page, 'Show print plate', false);
  await expect(size).toBeHidden();
  await expect.poll(previewColors).toMatchObject({ plate: false, model: true });
  await expectSameModelScale(together);
  expect(await downloadStl()).toEqual(stl);

  await page.getByRole('tab', { name: 'View', exact: true }).click();
  await fit.click();
  await expect.poll(async () => (await previewColors()).modelPixels).toBeGreaterThan(together * 2);
  const modelOnly = (await previewColors()).modelPixels;
  await toggle.check();
  await expect(size).toBeVisible();
  await expectSameModelScale(modelOnly);
});

test('the print plate turns with the model and is see-through from below', async ({ page }) => {
  await openViewer(page);
  await setViewToggle(page, 'Show edges', false);
  await setViewToggle(page, 'Show print plate', true);
  // The disc looks the same at every angle, so only the plate can change the outline.
  await page.locator('#file').setInputFiles({ name: 'disc.scad', mimeType: 'text/plain', buffer: Buffer.from(
    'color("blue") cylinder(h=10, r=60, $fn=180);',
  ) });
  await expect(page.getByRole('status')).toContainText('triangles', { timeout: 60_000 });
  await page.getByRole('button', { name: 'Zoom to fit' }).click();
  const canvas = page.locator('canvas');
  const goldPixels = async () => page.evaluate(async bytes => {
    const bitmap = await createImageBitmap(new Blob([new Uint8Array(bytes).buffer], { type: 'image/png' }));
    const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d')!;
    context.drawImage(bitmap, 0, 0);
    const { data } = context.getImageData(0, 0, bitmap.width, bitmap.height);
    bitmap.close();
    const gold: number[] = [];
    let blue = 0;
    for (let i = 0; i < data.length; i += 4) {
      const [r, g, b] = data.subarray(i, i + 3);
      gold.push(Number(r > 90 && r > g && g > b && r - b > 35));
      if (b > 60 && b > 2 * r && b > 1.5 * g) blue++;
    }
    return { gold, goldCount: gold.reduce((total, value) => total + value, 0), blue };
  }, Array.from(await canvas.screenshot()));

  const before = await goldPixels();
  expect(before.goldCount).toBeGreaterThan(1000);
  await setViewToggle(page, 'Auto rotate model', true);
  await page.waitForTimeout(2000);
  await setViewToggle(page, 'Auto rotate model', false);
  await canvas.screenshot({ path: 'test-results/print-plate-turned.png' });
  const turned = await goldPixels();
  expect(turned.gold.filter((value, index) => value !== before.gold[index]).length).toBeGreaterThan(200);

  const box = (await canvas.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height * 0.75);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height * 0.35, { steps: 30 });
  await page.mouse.up();
  await page.waitForTimeout(700);
  await canvas.screenshot({ path: 'test-results/print-plate-below.png' });
  const below = await goldPixels();
  expect(below.goldCount).toBeLessThan(before.goldCount * 0.02);
  expect(below.blue).toBeGreaterThan(1000);
});

test('vertical rotation continues through repeated pole crossings', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await openViewer(page);
  await page.locator('#file').setInputFiles({ name: 'asymmetric.scad', mimeType: 'text/plain', buffer: Buffer.from(
    'color("red") cube([30,20,10]); translate([5,5,10]) color("blue") cube([4,4,8]);',
  ) });
  await expect(page.getByRole('status')).toContainText('triangles', { timeout: 60_000 });
  const box = (await page.locator('canvas').boundingBox())!;
  let previous: Buffer | undefined;
  for (let turn = 0; turn < 4; turn++) {
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 4);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height * 3 / 4, { steps: 30 });
    await page.mouse.up();
    await page.waitForTimeout(700);
    const current = await page.locator('canvas').screenshot();
    if (previous) expect(current.equals(previous)).toBe(false);
    previous = current;
  }
  await expect(page.getByRole('button', { name: 'Zoom to fit' })).toBeEnabled();
  expect(errors).toEqual([]);
});

test('a slow compilation shows progress past one minute and stops at the limit', async ({ page }) => {
  await page.clock.install();
  // A worker that reports its stages and then never finishes.
  await page.route('**/compiler.worker.js*', route => route.fulfill({ contentType: 'text/javascript', body: `onmessage = () => {
    postMessage({ type: 'status', stage: 'load', message: 'Loading OpenSCAD WebAssembly…' });
    postMessage({ type: 'status', stage: 'compile', part: 1, parts: 1, message: 'Compiling model…' });
  };` }));
  await openViewer(page);
  const status = page.getByRole('status');
  const indicator = page.locator('#compile-indicator');
  const progress = () => page.locator('#compile-progress').evaluate((bar: HTMLProgressElement) => bar.value);
  await expect(indicator).toBeHidden();
  await page.locator('#file').setInputFiles({ name: 'slow.scad', mimeType: 'text/plain', buffer: Buffer.from('cube(10);') });
  await expect(status).toHaveText('Compiling model…');
  await expect(indicator).toBeVisible();
  await expect(page.locator('#compile-hint')).toBeHidden();
  const early = await progress();
  await page.clock.runFor(61_000);
  await expect(page.locator('#compile-elapsed')).toHaveText(/^1:0\d$/);
  await expect(page.locator('#compile-hint')).toBeVisible();
  await expect(status).toHaveText('Compiling model… Still working.');
  const late = await progress();
  expect(late).toBeGreaterThan(early);
  expect(late).toBeLessThan(0.92);
  await indicator.screenshot({ path: 'test-results/compile-progress.png' });
  await page.clock.runFor(540_000);
  await expect(status).toHaveText('Compilation timed out.');
  await expect(indicator).toBeHidden();
  await expect(page.locator('#error')).toContainText('exceeded 10 minutes');
  // A later compilation starts over instead of inheriting the old bar.
  await page.locator('#file').setInputFiles({ name: 'again.scad', mimeType: 'text/plain', buffer: Buffer.from('cube(5);') });
  await expect(status).toHaveText('Compiling model…');
  await expect(page.locator('#compile-elapsed')).toHaveText(/^0:0\d$/);
  expect(await progress()).toBeLessThan(late / 2);
  await expect(page.locator('#compile-hint')).toBeHidden();
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(indicator).toBeHidden();
});

test('invalid source clears the old export and recovers with another file', async ({ page }) => {
  await openViewer(page);
  await page.locator('#file').setInputFiles({ name: 'bad.scad', mimeType: 'text/plain', buffer: Buffer.from('cube([;') });
  await expect(page.getByRole('alert')).toContainText(/ERROR|Parser error/i, { timeout: 60_000 });
  await expect(page.getByRole('button', { name: 'Export STL', includeHidden: true })).toBeDisabled();
  await page.locator('#file').setInputFiles({ name: 'cube.scad', mimeType: 'text/plain', buffer: Buffer.from('cube(10);') });
  await expect(page.getByRole('status')).toContainText('12 triangles', { timeout: 60_000 });
  await expect(page.getByRole('alert')).toBeHidden();
});

test('exports a valid colored 3MF package with original dimensions and shared mesh edges', async ({ page }) => {
  await openViewer(page);
  await page.locator('#file').setInputFiles({ name: 'colored.scad', mimeType: 'text/plain', buffer: Buffer.from(
    'difference() { cube(10); translate([3,3,8]) cube([4,4,3]); } if (false) color("red") cube(1);',
  ) });
  await expect(page.getByRole('status')).toContainText('triangles', { timeout: 60_000 });
  const pending = page.waitForEvent('download');
  await exportFile(page, 'Export 3MF');
  const download = await pending;
  expect(download.suggestedFilename()).toBe('colored.3mf');
  const stream = await download.createReadStream();
  const chunks: Buffer[] = [];
  for await (const chunk of stream!) chunks.push(chunk);
  const archive = unzipSync(Buffer.concat(chunks));
  const info = await page.evaluate((xml) => {
    const doc = new DOMParser().parseFromString(xml, 'application/xml');
    if (doc.querySelector('parsererror')) throw new Error('Invalid 3MF XML');
    const vertices = Array.from(doc.querySelectorAll('vertex')).map((vertex) => ['x', 'y', 'z'].map((axis) => Number(vertex.getAttribute(axis))));
    const edges = new Map<string, number>();
    for (const face of doc.querySelectorAll('triangle')) {
      const indices = ['v1', 'v2', 'v3'].map((attr) => Number(face.getAttribute(attr)));
      if (!indices.every((index) => Number.isInteger(index) && index >= 0 && index < vertices.length)) throw new Error('Invalid vertex reference');
      for (let i = 0; i < 3; i++) {
        const key = [indices[i], indices[(i + 1) % 3]].sort((a, b) => a - b).join(',');
        edges.set(key, (edges.get(key) ?? 0) + 1);
      }
    }
    return { unit: doc.documentElement.getAttribute('unit'), colors: Array.from(doc.querySelectorAll('base')).map((base) => base.getAttribute('displaycolor')),
      minimum: [0, 1, 2].map((axis) => Math.min(...vertices.map((v) => v[axis]))),
      maximum: [0, 1, 2].map((axis) => Math.max(...vertices.map((v) => v[axis]))),
      closed: Array.from(edges.values()).every((count) => count === 2),
    };
  }, strFromU8(archive['3D/3dmodel.model']));
  expect(info).toEqual({ unit: 'millimeter', colors: expect.arrayContaining(['#F9D72CFF', '#9DCB51FF']), minimum: [0, 0, 0], maximum: [10, 10, 10], closed: true });
});

test('3MF omits default colors when the source never calls color()', async ({ page }) => {
  await openViewer(page);
  await page.locator('#file').setInputFiles({ name: 'plain.scad', mimeType: 'text/plain', buffer: Buffer.from(
    '// color("red")\ndifference() { cube(10); translate([3,3,8]) cube([4,4,3]); } translate([20,0,0]) cube(5);',
  ) });
  await expect(page.getByRole('status')).toContainText('triangles', { timeout: 60_000 });
  await page.getByRole('tab', { name: 'Export', exact: true }).click();
  const exportXml = async (button: string) => {
    const pending = page.waitForEvent('download');
    await page.getByRole('button', { name: button, exact: true }).click();
    const chunks: Buffer[] = [];
    for await (const chunk of (await (await pending).createReadStream())!) chunks.push(chunk);
    return strFromU8(unzipSync(Buffer.concat(chunks))['3D/3dmodel.model']);
  };
  const files = [await exportXml('Export 3MF'), await exportXml('Export 3MF multi-object')];
  await page.locator('#export-parts-list input').first().uncheck();
  files.push(await exportXml('Export 3MF'));
  for (const xml of files) {
    expect(xml).toContain('<triangle ');
    expect(xml).not.toMatch(/basematerials|pid=|p1=/);
  }
});

test('lights move slowly when enabled and freeze when disabled', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await openViewer(page);
  await page.locator('#file').setInputFiles({ name: 'cube.scad', mimeType: 'text/plain', buffer: Buffer.from('cube(10);') });
  await expect(page.getByRole('status')).toContainText('12 triangles', { timeout: 60_000 });
  await expect(page.getByLabel('Auto rotate lights')).not.toBeChecked();
  const initial = await page.locator('canvas').screenshot();
  await setViewToggle(page, 'Auto rotate lights', true);
  await page.waitForTimeout(1500);
  expect((await page.locator('canvas').screenshot()).equals(initial)).toBe(false);
  await setViewToggle(page, 'Auto rotate lights', false);
  const frozen = await page.locator('canvas').screenshot();
  await page.waitForTimeout(400);
  expect((await page.locator('canvas').screenshot()).equals(frozen)).toBe(true);
  expect(errors).toEqual([]);
});

test('file drops compile locally, show a drop target, and validate the extension', async ({ page }) => {
  await openViewer(page);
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
  await expect(page.getByRole('button', { name: 'Export STL', includeHidden: true })).toBeEnabled();
  await transfer.dispose();

  const invalid = await page.evaluateHandle(() => {
    const data = new DataTransfer();
    data.items.add(new File(['cube(10);'], 'wrong.txt', { type: 'text/plain' }));
    return data;
  });
  await page.locator('canvas').dispatchEvent('drop', { dataTransfer: invalid });
  await expect(page.getByRole('alert')).toContainText('Choose an OpenSCAD .scad file.');
  await expect(page.getByRole('button', { name: 'Export STL', includeHidden: true })).toBeDisabled();
  await expect(page).toHaveURL(`${testOrigin}/`);
  await invalid.dispose();
});

test('half-millimeter bottom recesses are darker than an otherwise identical flat face', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error' && /THREE|WebGL|shader/i.test(message.text())) errors.push(message.text());
  });
  await openViewer(page);
  const load = async (source: string) => {
    await page.locator('#file').setInputFiles({ name: 'recess.scad', mimeType: 'text/plain', buffer: Buffer.from(source) });
    await expect(page.getByRole('status')).toContainText('triangles', { timeout: 60_000 });
  };
  const canvas = page.locator('canvas');
  // Find the recess by comparing screenshots, then compare its brightness with
  // the same pixels of the flat face. Its position depends on the camera angle.
  const compareRecess = async (flat: Buffer, recessed: Buffer) => page.evaluate(async images => {
    const [before, after] = await Promise.all(images.map(async bytes => {
      const bitmap = await createImageBitmap(new Blob([new Uint8Array(bytes).buffer], { type: 'image/png' }));
      const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d')!;
      context.drawImage(bitmap, 0, 0);
      // Stay near the center, away from the silhouette's antialiased pixels.
      const size = Math.floor(bitmap.height / 4);
      const { data } = context.getImageData(Math.floor((bitmap.width - size) / 2), Math.floor((bitmap.height - size) / 2), size, size);
      bitmap.close();
      return Array.from({ length: size * size }, (_, i) => data[i * 4] * 0.2126 + data[i * 4 + 1] * 0.7152 + data[i * 4 + 2] * 0.0722);
    }));
    let pixels = 0, flatTotal = 0, recessTotal = 0;
    before.forEach((brightness, i) => {
      if (Math.abs(after[i] - brightness) <= 8) return;
      pixels++; flatTotal += brightness; recessTotal += after[i];
    });
    return { pixels, brightness: pixels ? recessTotal / flatTotal : 1 };
  }, [Array.from(flat), Array.from(recessed)]);
  await setViewToggle(page, 'Surface grain', false);
  // Outlines would darken the recess even without any shading.
  await setViewToggle(page, 'Show edges', false);
  await load('color("white") cube([60,60,10], center=true);');
  const box = (await canvas.boundingBox())!;
  const above = await canvas.screenshot();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  // Trackball inertia depends on how far the last frame moved, so several steps
  // end at different angles on a busy machine. A single step always turns the
  // same amount: about 105 degrees with inertia, for an angled underside view.
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 - box.height * 0.085);
  await page.mouse.up();
  await expect.poll(async () => (await canvas.screenshot()).equals(above)).toBe(false);
  // Let trackball damping settle before comparing the same camera orientation.
  await expect.poll(async () => {
    const earlier = await canvas.screenshot();
    await page.waitForTimeout(300);
    return (await canvas.screenshot()).equals(earlier);
  }, { timeout: 15_000 }).toBe(true);
  const flat = await canvas.screenshot({ path: 'test-results/recess-flat.png' });
  await load('color("white") difference() { cube([60,60,10], center=true); translate([0,0,-5]) cube([4,4,1], center=true); }');
  let recess = { pixels: 0, brightness: 1 };
  await expect(async () => {
    recess = await compareRecess(flat, await canvas.screenshot({ path: 'test-results/recess-contrast.png' }));
    expect(recess.pixels).toBeGreaterThan(50);
    // Before the new model is drawn, the empty background changes the whole sample.
    expect(recess.pixels).toBeLessThan(400);
  }).toPass({ timeout: 10_000 });
  expect(recess.brightness).toBeLessThan(0.85);
  expect(errors).toEqual([]);
});

test('wireframe and shadow toggles update immediately and restore solid shading', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => {
    if (message.type() === 'error' && /THREE|WebGL|shader/i.test(message.text())) errors.push(message.text());
  });
  await openViewer(page);
  await page.locator('#file').setInputFiles({ name: 'recess.scad', mimeType: 'text/plain', buffer: Buffer.from(
    'difference() { cube(10); translate([3,3,8]) cube([4,4,3]); }',
  ) });
  await expect(page.getByRole('status')).toContainText('triangles', { timeout: 60_000 });
  const status = await page.getByRole('status').innerText();
  const solid = await page.locator('canvas').screenshot({ path: 'test-results/solid-before.png' });
  const shadows = page.getByRole('checkbox', { name: 'Show shadows', exact: true });
  await expect(shadows).toBeChecked();
  await shadows.uncheck();
  await expect(shadows).not.toBeChecked();
  const unshadowed = await page.locator('canvas').screenshot();
  expect(unshadowed.equals(solid)).toBe(false);
  await page.getByRole('combobox', { name: 'Render mode', exact: true }).selectOption('wireframe');
  const wireframe = await page.locator('canvas').screenshot();
  expect(wireframe.equals(unshadowed)).toBe(false);
  // Edges must not draw filled faces or stale normal buffers over the wireframe.
  await setViewToggle(page, 'Show edges', false);
  await expectSamePreview(page, wireframe, await page.locator('canvas').screenshot());
  await setViewToggle(page, 'Show edges', true);
  await page.getByRole('combobox', { name: 'Render mode', exact: true }).selectOption('shaded');
  await expectSamePreview(page, unshadowed, await page.locator('canvas').screenshot());
  await shadows.check();
  await expectSamePreview(page, solid, await page.locator('canvas').screenshot());
  await expect(page.getByRole('status')).toHaveText(status);
  expect(errors).toEqual([]);
});

test('view preferences persist across tabs and reset to defaults', async ({ page, context }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const openView = async (viewer: Page) => {
    await viewer.goto('/');
    await viewer.getByRole('tab', { name: 'View', exact: true }).click();
  };
  const toggles = [
    { name: 'Auto rotate model', defaultChecked: false },
    { name: 'Auto rotate lights', defaultChecked: false },
    { name: 'Show edges', defaultChecked: true },
    { name: 'Surface grain', defaultChecked: true },
    { name: 'Show shadows', defaultChecked: true },
    { name: 'Show print plate', defaultChecked: false },
  ];
  const colors = [
    { name: 'Body', defaultColor: '#f9d72c', color: '#3366ff' },
    { name: 'Cut faces', defaultColor: '#9dcb51', color: '#ff33cc' },
    { name: 'Background', defaultColor: '#111923', color: '#204060' },
  ];
  await openView(page);
  for (const { name, defaultChecked } of toggles) {
    await page.getByRole('checkbox', { name, exact: true }).setChecked(!defaultChecked);
  }
  for (const { name, color } of colors) await page.getByLabel(name, { exact: true }).fill(color);
  await page.getByRole('combobox', { name: 'Render mode' }).selectOption('wireframe');

  const next = await context.newPage();
  await next.emulateMedia({ reducedMotion: 'reduce' });
  await openView(next);
  for (const { name, defaultChecked } of toggles) {
    await expect(next.getByRole('checkbox', { name, exact: true })).toBeChecked({ checked: !defaultChecked });
  }
  for (const { name, color } of colors) await expect(next.getByLabel(name, { exact: true })).toHaveValue(color);
  await expect(next.getByRole('combobox', { name: 'Render mode' })).toHaveValue('wireframe');
  await expect(next.locator('#print-plate-size')).toBeVisible();

  await next.getByRole('button', { name: 'Reset view settings' }).click();
  await expect(next.locator('#print-plate-size')).toBeHidden();
  const expectDefaults = async () => {
    for (const { name, defaultChecked } of toggles) {
      await expect(next.getByRole('checkbox', { name, exact: true })).toBeChecked({ checked: defaultChecked });
    }
    for (const { name, defaultColor } of colors) await expect(next.getByLabel(name, { exact: true })).toHaveValue(defaultColor);
    await expect(next.getByRole('combobox', { name: 'Render mode' })).toHaveValue('shaded');
  };
  await expectDefaults();
  await openView(next);
  await expectDefaults();
});

test('preview colors update independently, persist across renders, and preserve export colors', async ({ page }) => {
  await openViewer(page);
  // An unused color() call keeps the default colors in the 3MF.
  const source = 'difference() { cube(10); translate([3,3,8]) cube([4,4,3]); } if (false) color("red") cube(1);';
  const load = async (source: string) => {
    await page.locator('#file').setInputFiles({ name: 'colors.scad', mimeType: 'text/plain', buffer: Buffer.from(source) });
    await expect(page.getByRole('status')).toContainText('triangles', { timeout: 60_000 });
  };
  await load(source);
  const status = await page.getByRole('status').innerText();
  const initial = await page.locator('canvas').screenshot();
  await page.getByLabel('Body', { exact: true }).fill('#3366ff');
  const body = await page.locator('canvas').screenshot();
  expect(body.equals(initial)).toBe(false);
  await page.getByLabel('Cut faces', { exact: true }).fill('#ff33cc');
  const cut = await page.locator('canvas').screenshot();
  expect(cut.equals(body)).toBe(false);
  await page.getByLabel('Background', { exact: true }).fill('#204060');
  const allColors = await page.locator('canvas').screenshot({ path: 'test-results/colors-before.png' });
  const background = await page.evaluate(async bytes => {
    const bitmap = await createImageBitmap(new Blob([new Uint8Array(bytes).buffer], { type: 'image/png' }));
    const context = document.createElement('canvas').getContext('2d')!;
    context.drawImage(bitmap, 0, 0);
    bitmap.close();
    return Array.from(context.getImageData(10, 10, 1, 1).data);
  }, Array.from(allColors));
  expect(background).toEqual([32, 64, 96, 255]);
  await expect(page.getByRole('status')).toHaveText(status);
  await load(source);
  await expectSamePreview(page, allColors, await page.locator('canvas').screenshot());

  const pending = page.waitForEvent('download');
  await exportFile(page, 'Export 3MF');
  const stream = await (await pending).createReadStream();
  const chunks: Buffer[] = [];
  for await (const chunk of stream!) chunks.push(chunk);
  const xml = strFromU8(unzipSync(Buffer.concat(chunks))['3D/3dmodel.model']);
  expect(xml).toContain('#F9D72CFF');
  expect(xml).toContain('#9DCB51FF');
  expect(xml).not.toContain('#3366FFFF');
  expect(xml).not.toContain('#FF33CCFF');

  await page.getByRole('tab', { name: 'View', exact: true }).click();
  await page.getByRole('button', { name: 'Reset colors', exact: true }).click();
  await expectSamePreview(page, initial, await page.locator('canvas').screenshot());
  await expect(page.getByLabel('Body', { exact: true })).toHaveValue('#f9d72c');
  await expect(page.getByLabel('Cut faces', { exact: true })).toHaveValue('#9dcb51');
  await expect(page.getByLabel('Background', { exact: true })).toHaveValue('#111923');

  await load('color("red") cube(10);');
  const explicit = await page.locator('canvas').screenshot();
  await page.getByLabel('Body', { exact: true }).fill('#3366ff');
  await page.getByLabel('Cut faces', { exact: true }).fill('#ff33cc');
  await expectSamePreview(page, explicit, await page.locator('canvas').screenshot());
});

test('shaded wireframe keeps filled faces with visible triangle lines and restores clean shading', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await openViewer(page);
  await setViewToggle(page, 'Show edges', false);
  await setViewToggle(page, 'Surface grain', false);
  const load = async () => {
    await page.locator('#file').setInputFiles({ name: 'cube.scad', mimeType: 'text/plain', buffer: Buffer.from('cube(10);') });
    await expect(page.getByRole('status')).toContainText('12 triangles', { timeout: 60_000 });
  };
  await load();
  const shaded = await page.locator('canvas').screenshot();
  const mode = page.getByRole('combobox', { name: 'Render mode', exact: true });
  await mode.selectOption('shaded-wireframe');
  const combined = await page.locator('canvas').screenshot();
  expect(combined.equals(shaded)).toBe(false);
  await mode.selectOption('wireframe');
  expect((await page.locator('canvas').screenshot()).equals(combined)).toBe(false);
  await mode.selectOption('shaded-wireframe');
  await expectSamePreview(page, combined, await page.locator('canvas').screenshot());
  await load();
  await expectSamePreview(page, combined, await page.locator('canvas').screenshot());
  await page.screenshot({ path: 'test-results/shaded-wireframe.png' });
  await mode.selectOption('shaded');
  await expectSamePreview(page, shaded, await page.locator('canvas').screenshot());
  await page.setViewportSize({ width: 320, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: 'test-results/view-mobile.png' });
  expect(errors).toEqual([]);
});

test('surface grain can be switched off without recompiling the model', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await openViewer(page);
  await page.locator('#file').setInputFiles({ name: 'red.scad', mimeType: 'text/plain', buffer: Buffer.from('color("red") cube(10);') });
  await expect(page.getByRole('status')).toContainText('12 triangles', { timeout: 60_000 });
  const status = await page.getByRole('status').innerText();
  const textured = await page.locator('canvas').screenshot();
  await setViewToggle(page, 'Surface grain', false);
  await expect.poll(async () => (await page.locator('canvas').screenshot()).equals(textured)).toBe(false);
  await expect(page.getByRole('status')).toHaveText(status);
  await expect(page.getByRole('button', { name: 'Export STL', includeHidden: true })).toBeEnabled();
  expect(errors).toEqual([]);
});

test('45-degree pyramid faces have distinct lighting without outlines or grain', async ({ page }) => {
  await openViewer(page);
  await setViewToggle(page, 'Show edges', false);
  await setViewToggle(page, 'Surface grain', false);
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
  await openViewer(page);
  await page.locator('#file').setInputFiles({ name: 'pyramid.scad', mimeType: 'text/plain', buffer: Buffer.from(
    'hull() { translate([-30,-30,0]) cube([60,60,0.02]); translate([0,0,12]) sphere(r=1, $fn=48); }',
  ) });
  await expect(page.getByRole('status')).toContainText('triangles', { timeout: 60_000 });
  await setViewToggle(page, 'Show edges', false);
  const smooth = await page.locator('canvas').screenshot();
  await setViewToggle(page, 'Show edges', true);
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
  const origin = `http://localhost:${testPort + (sourceMode ? 1 : 0)}`;
  expect(content._meta?.ui).toEqual({ csp: { frameDomains: [origin], resourceDomains: [], connectDomains: [] } });
  if (!('text' in content)) throw new Error('Expected HTML');
  const ui = content.text;
  // Use a real local response so Chrome classifies the parent as local too.
  // Route.fulfill creates a public address-space document, even for loopback.
  await page.goto(`http://127.0.0.1:${testPort}/healthz`);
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
        ? { source: 'part("Body") cube([20, 15, 10]); part("Handle") translate([30,0,0]) cube(3);', name: 'host-cube.scad' }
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
  await expect(viewer.getByRole('status')).toContainText(sourceMode ? '24 triangles' : '12 triangles', { timeout: 60_000 });
  await expect(viewer.locator('#filename')).toHaveText('host-cube.scad');
  await exportFile(viewer, 'Export STL');
  await expect.poll(() => page.evaluate(() => (window as unknown as { exports: unknown[] }).exports.length)).toBe(1);
  await exportFile(viewer, 'Export 3MF');
  await expect.poll(() => page.evaluate(() => (window as unknown as { exports: unknown[] }).exports.length)).toBe(2);
  await viewer.getByRole('tab', { name: 'Source', exact: true }).click();
  await exportFile(viewer, 'Download .scad');
  await expect.poll(() => page.evaluate(() => (window as unknown as { exports: unknown[] }).exports.length)).toBe(3);
  const types = await page.evaluate(() => (window as unknown as { exports: Array<{ contents: Array<{ resource: { mimeType: string } }> }> }).exports.map((item) => item.contents[0].resource.mimeType));
  expect(types).toEqual(['model/stl', 'model/3mf', 'text/plain']);
  const reads = await page.evaluate(() => (window as unknown as { reads: unknown[] }).reads);
  expect(reads).toEqual(sourceMode ? [] : [{ uri: 'opaque://selected-file', _meta: { 'openai/resource': { representation: 'text' } } }]);
  if (sourceMode) {
    await expect(viewer.locator('#export-parts-list input[type="text"]')).toHaveCount(0);
    await viewer.getByRole('button', { name: 'Export 3MF multi-object', exact: true }).click();
    await expect.poll(() => page.evaluate(() => (window as unknown as { exports: unknown[] }).exports.length), { timeout: 60_000 }).toBe(4);
    const resources = await page.evaluate(() => (window as unknown as { exports: Array<{ contents: Array<{ resource: { mimeType: string; blob: string } }> }> }).exports.slice(3).map(item => item.contents[0].resource));
    expect(resources.map(item => item.mimeType)).toEqual(['model/3mf']);
    const model = strFromU8(unzipSync(Buffer.from(resources[0].blob, 'base64'))['3D/3dmodel.model']);
    expect([...model.matchAll(/<object [^>]+name="([^"]+)"/g)].map(match => match[1])).toEqual(['Body', 'Handle']);
  }
  await page.screenshot({ path: `test-results/${sourceMode ? 'portable' : 'host'}-preview.png` });
  expect(errors).toEqual([]);
});
