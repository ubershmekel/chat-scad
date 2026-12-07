// Optional maintenance command; normal builds copy the checked-in assets.
// Requires the project's Playwright dev dependency and installed Google Chrome.
import { chromium } from '@playwright/test';
import { readFile, writeFile } from 'node:fs/promises';

const logo = await readFile('assets/logo.svg', 'utf8');
const insetLogo = logo.replace('<svg ', '<svg x="16" y="52" ').replace('width="424" height="288"', 'width="224" height="152"');
const favicon = `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 256 256"><title>chat-scad</title><rect width="256" height="256" rx="44" fill="#F5F7FC"/>${insetLogo}</svg>`;
const socialLogo = logo.replace('<svg ', '<svg x="388" y="82" ');
const social = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630"><title>chat-scad — OpenSCAD preview</title><rect width="1200" height="630" fill="#F5F7FC"/>${socialLogo}<g font-family="Arial, sans-serif" text-anchor="middle"><text x="600" y="455" font-size="64" font-weight="700" fill="#15171C">chat-scad</text><text x="600" y="514" font-size="28" fill="#43536B">OpenSCAD previews. Right in your browser.</text></g></svg>`;
await writeFile('assets/favicon.svg', favicon + '\n');
await writeFile('assets/social-preview.svg', social + '\n');

const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  const page = await browser.newPage({ deviceScaleFactor: 1 });
  for (const [source, width, height, name] of [
    [favicon, 32, 32, 'favicon-32.png'],
    [favicon, 180, 180, 'apple-touch-icon.png'],
    [social, 1200, 630, 'social-preview.png'],
  ]) {
    await page.setViewportSize({ width, height });
    await page.setContent(`<style>html,body{margin:0}body>svg{display:block;width:100vw;height:100vh}</style>${source}`);
    await page.screenshot({ path: `assets/${name}` });
  }
} finally { await browser.close(); }
console.log('Generated favicon, touch icon, and social preview from assets/logo.svg.');
