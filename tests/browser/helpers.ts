import type { FrameLocator, Page } from '@playwright/test';

export async function setViewToggle(page: Page | FrameLocator, name: string | RegExp, checked: boolean) {
  await page.getByRole('button', { name: 'View', exact: true }).click();
  await page.getByRole('dialog', { name: 'View', exact: true }).getByRole('checkbox', { name, exact: typeof name === 'string' }).setChecked(checked);
  await page.getByRole('button', { name: 'Close View', exact: true }).click();
}

export async function openViewer(page: Page, url = '/') {
  await page.goto(url);
  // Image comparisons need a stationary light rig; the product defaults to on.
  await setViewToggle(page, 'Animate lights', false);
}

export async function chooseSample(page: Page, name = 'bracket.scad') {
  await page.getByRole('button', { name: 'Sample', exact: true }).click();
  await page.getByRole('dialog', { name: 'Sample models' }).getByRole('link', { name, exact: true }).click();
  await setViewToggle(page, 'Animate lights', false);
}

export async function exportFile(page: Page | FrameLocator, name: string) {
  await page.getByRole('button', { name: 'Export', exact: true }).click();
  await page.getByRole('button', { name, exact: true }).click();
}
