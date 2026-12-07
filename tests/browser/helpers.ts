import type { FrameLocator, Page } from '@playwright/test';

export async function setViewToggle(page: Page | FrameLocator, name: string | RegExp, checked: boolean) {
  await page.getByRole('tab', { name: 'View', exact: true }).click();
  await page.getByRole('tabpanel', { name: 'View', exact: true }).getByRole('checkbox', { name, exact: typeof name === 'string' }).setChecked(checked);
}

export async function openViewer(page: Page, url = '/') {
  await page.goto(url);
  // Image comparisons need a stationary model and lights; both default to on.
  await setViewToggle(page, 'Auto rotate lights', false);
  await setViewToggle(page, 'Auto rotate model', false);
}

export async function chooseSample(page: Page, name = 'bracket.scad') {
  await page.getByRole('tab', { name: 'Sample', exact: true }).click();
  await page.getByRole('tabpanel', { name: 'Sample', exact: true }).getByRole('link', { name, exact: true }).click();
  await setViewToggle(page, 'Auto rotate lights', false);
  await setViewToggle(page, 'Auto rotate model', false);
}

export async function exportFile(page: Page | FrameLocator, name: string) {
  await page.getByRole('tab', { name: 'Export', exact: true }).click();
  await page.getByRole('button', { name, exact: true }).click();
}
