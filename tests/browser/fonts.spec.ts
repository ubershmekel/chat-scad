import { test, expect } from '@playwright/test';
import { exportFile, openViewer } from './helpers.js';

const port = Number(process.env.CHAT_SCAD_TEST_PORT ?? 3000);

for (const hosted of [false, true]) {
  test(`${hosted ? 'Pages subpath' : 'local viewer'} exports underside text engraved with Liberation Sans Bold`, async ({ page }) => {
    const base = hosted ? `http://localhost:${port + 2}/chat-scad/` : `http://localhost:${port}/`;
    const responses: string[] = [];
    page.on('response', response => { if (response.ok()) responses.push(new URL(response.url()).pathname); });
    await openViewer(page, base);
    // Same font, orientation, and 0.3 mm cutting depth as benchy.scad.
    await page.locator('#file').setInputFiles({ name: 'engraving.scad', mimeType: 'text/plain', buffer: Buffer.from(`
      difference() {
        translate([-20,-7.5,0]) cube([40,15,2]);
        translate([0,0,-0.01]) linear_extrude(0.31) mirror([0,1,0])
          text("CT3D.xyz", size=5.8, font="Liberation Sans:style=Bold", halign="center", valign="center");
      }
    `) });
    await expect(page.getByRole('status')).toContainText('triangles', { timeout: 60_000 });
    await expect(page.locator('#log')).not.toContainText(/Fontconfig error|Can't get font/);
    expect(responses).toContain(new URL('liberation-fonts.zip', base).pathname);
    expect((await page.request.get(new URL('Liberation-Fonts-LICENSE.txt', base).href)).status()).toBe(200);
    const pending = page.waitForEvent('download');
    await exportFile(page, 'Export STL');
    const stream = await (await pending).createReadStream();
    const chunks: Buffer[] = [];
    for await (const chunk of stream!) chunks.push(chunk);
    const stl = Buffer.concat(chunks);
    expect(stl.readUInt32LE(80)).toBeGreaterThan(100);
    const heights = new Set<number>();
    for (let face = 84; face < stl.length; face += 50) {
      for (let vertex = 0; vertex < 3; vertex++) heights.add(Math.round(stl.readFloatLE(face + 12 + vertex * 12 + 8) * 100));
    }
    // A missing font would leave a plain 12-triangle box with only z=0 and z=2.
    expect([...heights].sort((a, b) => a - b)).toEqual([0, 30, 200]);
  });
}

test('font download failure is visible and does not silently export a model without lettering', async ({ page }) => {
  await page.route('**/liberation-fonts.zip?*', route => route.fulfill({ status: 503, body: 'unavailable' }));
  await openViewer(page);
  await page.locator('#file').setInputFiles({ name: 'text.scad', mimeType: 'text/plain', buffer: Buffer.from('linear_extrude(1) text("hello");') });
  await expect(page.getByRole('alert')).toContainText('Font download failed: HTTP 503', { timeout: 60_000 });
  await expect(page.getByRole('button', { name: 'Export STL', includeHidden: true })).toBeDisabled();
});
