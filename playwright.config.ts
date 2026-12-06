import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests/browser',
  timeout: 90_000,
  workers: 1,
  use: { baseURL: 'http://localhost:3000', channel: 'chrome', headless: true,
    launchOptions: { args: ['--enable-unsafe-swiftshader'] } },
  webServer: [
    { command: 'node dist/server.js', url: 'http://localhost:3000/healthz', reuseExistingServer: false },
    { command: 'node dist/server.js', url: 'http://localhost:3001/healthz', reuseExistingServer: false,
      env: { PORT: '3001', ENABLE_SOURCE_TOOL: '1' } },
  ],
});
