import { test, expect } from '@playwright/test';

const source = 'width = 10; label = "Boat"; enabled = true; coords = [0,0,0];\necho(label, enabled, coords); cube(width);';
const port = Number(process.env.CHAT_SCAD_TEST_PORT ?? 3000);

for (const base of ['/', `http://localhost:${port + 2}/chat-scad/`]) test(`source links compile without fetching a model and survive edits at ${base}`, async ({ page }) => {
  const inline = 'width = 10; label = "Boat + & # = %20 ☺";\necho(label); cube(width);';
  const fetched: string[] = [];
  page.on('request', request => { if (new URL(request.url()).pathname.endsWith('.scad')) fetched.push(request.url()); });
  await page.goto(base + '?open=./must-not-fetch.scad&param.width=15&theme=dark#source=' + encodeURIComponent(inline));
  await expect(page.getByRole('status')).toContainText('12 triangles', { timeout: 60_000 });
  await expect(page.locator('#log')).toContainText('Boat + & # = %20 ☺');
  await expect(page.locator('#source')).toHaveValue(inline.replace('width = 10', 'width = 15'));
  await page.getByRole('tab', { name: 'Params', exact: true }).click();
  const width = page.getByRole('spinbutton', { name: 'width', exact: true });
  await width.fill('20'); await width.press('Enter');
  await expect.poll(() => new URL(page.url()).searchParams.get('param.width')).toBe('20');
  expect(new URL(page.url()).searchParams.has('open')).toBe(false);
  await page.reload();
  await expect(page.getByRole('status')).toContainText('12 triangles', { timeout: 60_000 });
  await page.getByRole('tab', { name: 'Params', exact: true }).click();
  await page.getByRole('button', { name: 'Reset params', exact: true }).click();
  await expect(page.locator('#source')).toHaveValue(inline);
  expect(new URL(page.url()).searchParams.has('param.width')).toBe(false);
  await page.getByRole('tab', { name: 'Source', exact: true }).click();
  const edited = inline.replace('cube(width)', 'translate([1,2,3]) cube(width)');
  await page.locator('#source').fill(edited);
  await expect.poll(() => decodeURIComponent(new URL(page.url()).hash.slice('#source='.length))).toBe(edited);
  expect(new URL(page.url()).searchParams.get('theme')).toBe('dark');
  await page.reload();
  await expect(page.getByRole('status')).toContainText('12 triangles', { timeout: 60_000 });
  await expect(page.locator('#source')).toHaveValue(edited);
  const download = page.waitForEvent('download');
  await page.getByRole('tab', { name: 'Export', exact: true }).click();
  await page.getByRole('button', { name: 'Export STL', exact: true }).click();
  expect((await download).suggestedFilename()).toBe('model.stl');
  expect(fetched).toEqual([]);
  await page.locator('#file').setInputFiles({ name: 'local.scad', mimeType: 'text/plain', buffer: Buffer.from(source) });
  await expect(page.locator('#filename')).toHaveText('local.scad');
  await expect.poll(() => new URL(page.url()).hash).toBe('');
});

test('bad source links report errors without fetching and can be replaced in place', async ({ page }) => {
  const fetched: string[] = [];
  page.on('request', request => { if (new URL(request.url()).pathname.endsWith('.scad')) fetched.push(request.url()); });
  await page.goto('/?open=./must-not-fetch.scad#source=%E0%A4');
  await expect(page.getByRole('alert')).toContainText('Invalid source link');
  await page.evaluate(() => { location.hash = 'source='; });
  await expect(page.getByRole('alert')).toContainText('no OpenSCAD source');
  await page.evaluate(() => { location.hash = 'source=' + encodeURIComponent('cube(1+2);'); });
  await expect(page.getByRole('status')).toContainText('12 triangles', { timeout: 60_000 });
  await expect(page.locator('#source')).toHaveValue('cube(1+2);');
  expect(fetched).toEqual([]);
});

test('embedded viewers wait for host input instead of reading source fragments', async ({ page }) => {
  await page.goto('/?embedded=1#source=cube%2810%29%3B');
  await expect(page.getByRole('status')).toContainText('Waiting for selected file');
  await expect(page.locator('#source')).toHaveValue('');
});

for (const base of ['/', `http://localhost:${port + 2}/chat-scad/`]) test(`URL parameters compile, update, and survive sharing at ${base}`, async ({ page }) => {
  await page.route('**/share.scad', route => route.fulfill({ contentType: 'text/plain', body: source }));
  await page.goto(base + '?open=./share.scad&param.width=15&param.label=My+Boat&param.enabled=false&param.coords=%5B1%2C2%2C3%5D&theme=dark#view');
  await expect(page.getByRole('status')).toContainText('12 triangles', { timeout: 60_000 });
  await expect(page.locator('#log')).toContainText('ECHO: "My Boat", false, [1, 2, 3]');
  await page.getByRole('tab', { name: 'Params', exact: true }).click();
  const width = page.getByRole('spinbutton', { name: 'width', exact: true });
  await expect(width).toHaveValue('15');
  const history = await page.evaluate(() => window.history.length);
  await width.fill('20'); await width.press('Enter');
  await expect.poll(() => new URL(page.url()).searchParams.getAll('param.width')).toEqual(['20']);
  const label = page.getByRole('textbox', { name: 'label', exact: true });
  await label.fill('Boat & ☺ + #'); await label.press('Enter');
  await expect.poll(() => new URL(page.url()).searchParams.get('param.label')).toBe('Boat & ☺ + #');
  expect(await page.evaluate(() => window.history.length)).toBe(history);
  expect(new URL(page.url()).searchParams.get('theme')).toBe('dark');
  expect(new URL(page.url()).hash).toBe('#view');
  await page.reload();
  await expect(page.getByRole('status')).toContainText('12 triangles', { timeout: 60_000 });
  await expect(page.locator('#log')).toContainText('ECHO: "Boat & ☺ + #", false, [1, 2, 3]');
  await page.getByRole('tab', { name: 'Params', exact: true }).click();
  await expect(width).toHaveValue('20');
  await width.fill('10'); await width.press('Enter');
  await expect.poll(() => new URL(page.url()).searchParams.has('param.width')).toBe(false);
  await page.getByRole('tab', { name: 'Source', exact: true }).click();
  await page.locator('#source').fill(source.replace('width = 10', 'width = 12'));
  await expect.poll(() => new URL(page.url()).searchParams.get('param.width')).toBe('12');
  expect(new URL(page.url()).searchParams.has('param.label')).toBe(false);
  await page.locator('#source').fill(source + '\nsphere(5);');
  await expect.poll(() => new URL(page.url()).searchParams.has('open')).toBe(false);
  expect([...new URL(page.url()).searchParams.keys()]).toEqual(['theme']);
});

test('URL parameter errors explain the value and a local file clears stale sharing state', async ({ page }) => {
  await page.route('**/share.scad', route => route.fulfill({ contentType: 'text/plain', body: source }));
  await page.goto('/?open=./share.scad&param.width=nope');
  await expect(page.getByRole('alert')).toContainText('Invalid URL parameter width');
  await page.locator('#file').setInputFiles({ name: 'local.scad', mimeType: 'text/plain', buffer: Buffer.from(source) });
  await expect(page.getByRole('status')).toContainText('12 triangles', { timeout: 60_000 });
  expect(new URL(page.url()).search).toBe('');
});

test('Reset params restores model defaults after a shared URL reload and clears overrides', async ({ page }) => {
  await page.route('**/share.scad', route => route.fulfill({ contentType: 'text/plain', body: source }));
  await page.goto('/?open=./share.scad&param.width=15&param.label=Tweak&param.enabled=false&param.coords=%5B1,2,3%5D&theme=dark#view');
  await expect(page.getByRole('status')).toContainText('12 triangles', { timeout: 60_000 });
  await page.reload();
  await expect(page.getByRole('status')).toContainText('12 triangles', { timeout: 60_000 });
  await page.getByRole('tab', { name: 'Params', exact: true }).click();
  await page.getByRole('button', { name: 'Reset params', exact: true }).click();
  await expect(page.getByRole('spinbutton', { name: 'width', exact: true })).toHaveValue('10');
  await expect(page.getByRole('textbox', { name: 'label', exact: true })).toHaveValue('Boat');
  await expect(page.getByRole('checkbox', { name: 'enabled', exact: true })).toBeChecked();
  await expect(page.getByRole('textbox', { name: 'coords', exact: true })).toHaveValue('[0,0,0]');
  await expect(page.getByRole('status')).toContainText('12 triangles', { timeout: 60_000 });
  await expect(page.locator('#source')).toHaveValue(source);
  const url = new URL(page.url());
  expect([...url.searchParams]).toEqual([['theme', 'dark'], ['open', './share.scad']]);
  expect(url.hash).toBe('#view');
  await page.reload();
  await expect(page.getByRole('status')).toContainText('12 triangles', { timeout: 60_000 });
  await expect(page.locator('#log')).toContainText('ECHO: "Boat", true, [0, 0, 0]');
});
