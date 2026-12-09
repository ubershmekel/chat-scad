import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';

// Compare the silhouette, not surface brightness: moving lights must never count
// as a rotating model. A lopsided shape also avoids rotational symmetry.
export async function silhouette(page: Page): Promise<number[]> {
  const png = await page.locator('canvas').screenshot();
  return page.evaluate(async bytes => {
    const bitmap = await createImageBitmap(new Blob([new Uint8Array(bytes).buffer], { type: 'image/png' }));
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width; canvas.height = bitmap.height;
    const context = canvas.getContext('2d')!;
    context.drawImage(bitmap, 0, 0);
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
    // Fractional canvas bounds can include a one-pixel panel border in the
    // screenshot. Sample background inside the canvas instead of that border.
    const background = (Math.min(10, canvas.height - 1) * canvas.width + Math.min(10, canvas.width - 1)) * 4;
    const mask = [];
    for (let i = 0; i < pixels.length; i += 4) {
      mask.push(Math.max(Math.abs(pixels[i] - pixels[background]), Math.abs(pixels[i + 1] - pixels[background + 1]), Math.abs(pixels[i + 2] - pixels[background + 2])) > 8 ? 1 : 0);
    }
    bitmap.close();
    return mask;
  }, Array.from(png));
}

export function changedPixels(before: number[], after: number[]) {
  return before.reduce((total, value, index) => total + Number(value !== after[index]), 0);
}

test('default model rotation changes geometry and unchecking freezes geometry while lights continue', async ({ page }) => {
  // A browser may retain the old, unversioned bundle after a deployment. Fresh
  // HTML must request its own asset version instead of that cached resource.
  let staleBundleRequested = false;
  await page.route(url => url.pathname.endsWith('/viewer.js') && !url.search, async route => {
    staleBundleRequested = true;
    await route.fulfill({ contentType: 'text/javascript', body: '/* previously cached viewer */' });
  });
  await page.goto('/');
  expect(staleBundleRequested).toBe(false);
  await page.getByRole('tab', { name: 'View', exact: true }).click();
  await expect(page.getByRole('checkbox', { name: 'Auto rotate model', exact: true })).toBeChecked();
  await expect(page.getByRole('checkbox', { name: 'Auto rotate lights', exact: true })).toBeChecked();
  await page.getByRole('checkbox', { name: 'Show edges', exact: true }).uncheck();
  await page.getByRole('checkbox', { name: 'Surface grain', exact: true }).uncheck();
  await page.locator('#file').setInputFiles({ name: 'rotation.scad', mimeType: 'text/plain', buffer: Buffer.from(
    'color("white") union() { cube([40,10,8]); translate([3,10,0]) cube([8,15,20]); }',
  ) });
  await expect(page.getByRole('status')).toContainText('triangles', { timeout: 60_000 });
  const before = await silhouette(page);
  await page.waitForTimeout(1200);
  expect(changedPixels(before, await silhouette(page))).toBeGreaterThan(100);
  await page.getByRole('checkbox', { name: 'Auto rotate model', exact: true }).uncheck();
  const frozen = await silhouette(page);
  const lightingBefore = await page.locator('canvas').screenshot();
  await page.waitForTimeout(1200);
  expect(changedPixels(frozen, await silhouette(page))).toBeLessThan(50);
  expect((await page.locator('canvas').screenshot()).equals(lightingBefore)).toBe(false);
});
