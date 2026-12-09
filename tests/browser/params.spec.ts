import { test, expect } from '@playwright/test';
import { openViewer, setViewToggle } from './helpers.js';

const source = `width = 10; // keep this comment
depth = 4;
unused = 0;
enabled = true;
origin = [0,0,0];
shift = width / 2;
part = "plate"; // [plate,pyramid,handle]
module body() { if(enabled) translate(origin) cube([width,depth,2]); }
module handle() { translate([30,0,0]) cube(2); }
body(); handle();`;

test('Open .scad opens the native file picker using the keyboard', async ({ page }) => {
  await page.goto('/');
  // Home and Source precede Open in the header's keyboard order.
  await page.getByRole('link', { name: 'Home', exact: true }).focus();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Open .scad', exact: true })).toBeFocused();
  const pending = page.waitForEvent('filechooser', { timeout: 10_000 });
  await page.getByRole('button', { name: 'Open .scad', exact: true }).press('Enter');
  await (await pending).setFiles({ name: 'keyboard.scad', mimeType: 'text/plain', buffer: Buffer.from('cube(3);') });
  await expect(page.getByRole('status')).toContainText('12 triangles', { timeout: 60_000 });
});

test('Params edits numbers, recenters sliders on release, and preserves hidden modules', async ({ page }) => {
  await openViewer(page);
  await page.locator('#file').setInputFiles({ name: 'params.scad', mimeType: 'text/plain', buffer: Buffer.from(source) });
  await expect(page.getByRole('status')).toContainText('24 triangles', { timeout: 60_000 });
  await setViewToggle(page, /^Show handle/, false);
  await expect(page.getByRole('status')).toContainText('12 triangles', { timeout: 60_000 });
  await page.getByRole('tab', { name: 'Params', exact: true }).click();
  const number = page.getByRole('spinbutton', { name: 'width', exact: true });
  const slider = page.getByRole('slider', { name: 'Scale width', exact: true });
  await expect(number).toHaveValue('10');
  const status = await page.getByRole('status').innerText();
  const box = (await slider.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width - 1, box.y + box.height / 2, { steps: 8 });
  await expect(number).toHaveValue('20');
  await expect(page.getByRole('status')).toHaveText(status);
  await expect(page.locator('#source')).toHaveValue(/width = 10;/);
  await page.mouse.up();
  await expect(slider).toHaveValue('0');
  await expect(page.locator('#source')).toHaveValue(/width = 20; \/\/ keep this comment/);
  await expect(page.getByRole('status')).toContainText('12 triangles', { timeout: 60_000 });
  await slider.focus();
  await slider.press('End');
  await expect(number).toHaveValue('40');
  await expect(slider).toHaveValue('0');
  await number.fill('15.5');
  await number.press('Enter');
  await slider.focus();
  await slider.press('Home');
  await expect(number).toHaveValue('7.75');
  const depth = page.getByRole('spinbutton', { name: 'depth', exact: true });
  await depth.fill('6'); await depth.press('Enter');
  await expect(page.locator('#source')).toHaveValue(/width = 7\.75;[\s\S]*depth = 6;/);
  await expect(page.getByRole('checkbox', { name: 'enabled', exact: true })).toBeChecked();
  const expression = page.getByRole('textbox', { name: 'origin', exact: true });
  await expression.fill('[1, 2, 3]'); await expression.press('Control+Enter');
  await expect(page.locator('#source')).toHaveValue(/origin = \[1, 2, 3\];/);
  const derived = page.getByRole('textbox', { name: 'shift', exact: true });
  await derived.fill('5'); await derived.press('Control+Enter');
  await derived.fill('7'); await derived.press('Control+Enter');
  await expect(page.locator('#source')).toHaveValue(/shift = 7;/);
  await page.getByRole('tab', { name: 'View', exact: true }).click();
  await expect(page.getByRole('checkbox', { name: /^Show handle/ })).not.toBeChecked();
  await page.getByRole('tab', { name: 'Params', exact: true }).click();
  const zero = page.getByRole('spinbutton', { name: 'unused', exact: true });
  const zeroSlider = page.getByRole('slider', { name: 'Scale unused', exact: true });
  await expect(zeroSlider).toBeDisabled();
  await zero.fill('-5'); await zero.press('Enter');
  await expect(zeroSlider).toBeEnabled();
  await page.setViewportSize({ width: 320, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: 'test-results/params-mobile.png' });
  await page.getByRole('button', { name: 'Reset params', exact: true }).click();
  await expect(number).toHaveValue('10');
  await expect(depth).toHaveValue('4');
  await expect(page.locator('#source')).toHaveValue(source);
  await expect(page.getByRole('status')).toContainText('12 triangles', { timeout: 60_000 });
  await page.getByRole('tab', { name: 'View', exact: true }).click();
  await expect(page.getByRole('checkbox', { name: /^Show handle/ })).not.toBeChecked();
});

test('dreidel part select shows all modes and supports keyboard selection without clearing its value', async ({ page }) => {
  await page.goto('/?open=./wide_dreidel_v6.scad');
  await expect(page.getByRole('status')).toContainText('triangles', { timeout: 60_000 });
  await page.getByRole('tab', { name: 'Params', exact: true }).click();
  const part = page.getByRole('combobox', { name: 'part', exact: true });
  await expect(part).toHaveValue('plate');
  expect(await part.locator('option').evaluateAll(options => options.map(option => (option as HTMLOptionElement).value))).toEqual([
    'plate', 'pyramid', 'handle', 'handle_upright', 'assembled', 'fit_tests',
  ]);
  await page.screenshot({ path: 'test-results/params-dreidel.png' });
  const original = await page.getByRole('status').innerText();
  await part.focus();
  await part.press('h');
  await part.press('Enter');
  await expect(part).toHaveValue('handle');
  await expect(page.locator('#source')).toHaveValue(/part = "handle"; \/\/ \[plate,pyramid/);
  await expect(page.getByRole('status')).toContainText('triangles', { timeout: 60_000 });
  expect((await page.getByRole('status').innerText()).split(' triangles')[0]).not.toBe(original.split(' triangles')[0]);
});

test('Unicode parameter edits preserve the actual OpenSCAD string value', async ({ page }) => {
  await page.goto('/');
  const source = String.raw`s = "\u263A \U01F680"; // ["\u263A", "\U01F680"]
echo(s); cube(2);`;
  await page.locator('#file').setInputFiles({ name: 'unicode.scad', mimeType: 'text/plain', buffer: Buffer.from(source) });
  await expect(page.getByRole('status')).toContainText('triangles', { timeout: 60_000 });
  await expect(page.locator('#log')).toContainText('ECHO: "☺ 🚀"');
  await page.getByRole('tab', { name: 'Params', exact: true }).click();
  const input = page.getByRole('combobox', { name: 's', exact: true });
  await expect(input).toHaveValue('☺ 🚀');
  expect(await input.locator('option').evaluateAll(options => options.map(option => (option as HTMLOptionElement).value))).toEqual(['☺ 🚀', '☺', '🚀']);
  await input.selectOption('🚀');
  await expect(page.getByRole('status')).toContainText('triangles', { timeout: 60_000 });
  await expect(page.locator('#log')).toContainText('ECHO: "🚀"');
});

test('a cached page restores a responsive viewer when navigating Back', async ({ playwright, baseURL }) => {
  const browser = await playwright.chromium.launch({ channel: 'chrome', headless: true,
    ignoreDefaultArgs: ['--disable-back-forward-cache'], args: ['--enable-unsafe-swiftshader'] });
  try {
    const page = await browser.newPage();
    await page.addInitScript(() => {
      window.addEventListener('pageshow', event => { document.documentElement.dataset.cachedRestore = String(event.persisted); });
    });
    await openViewer(page, baseURL);
    await page.locator('#file').setInputFiles({ name: 'cached.scad', mimeType: 'text/plain', buffer: Buffer.from('cube(10);') });
    await expect(page.getByRole('status')).toContainText('12 triangles', { timeout: 60_000 });
    await page.goto(new URL('/healthz', baseURL).href);
    // A cached document fires pageshow rather than a new load event. Navigate
    // history directly so Playwright does not wait for a load that never occurs.
    const cdp = await page.context().newCDPSession(page);
    const history = await cdp.send('Page.getNavigationHistory');
    await cdp.send('Page.navigateToHistoryEntry', { entryId: history.entries[history.currentIndex - 1].id });
    await expect(page.locator('html')).toHaveAttribute('data-cached-restore', 'true');
    const before = await page.locator('canvas').screenshot();
    await setViewToggle(page, 'Surface grain', false);
    await expect.poll(async () => (await page.locator('canvas').screenshot()).equals(before)).toBe(false);
    await expect(page.getByRole('button', { name: 'Zoom to fit' })).toBeEnabled();
  } finally { await browser.close(); }
});
