import { defineConfig } from '@playwright/test';

const port = Number(process.env.CHAT_SCAD_TEST_PORT ?? 3000);

export default defineConfig({
  testDir: './tests/browser',
  timeout: 90_000,
  workers: 1,
  use: { baseURL: `http://localhost:${port}`, channel: 'chrome', headless: true,
    launchOptions: { args: ['--enable-unsafe-swiftshader'] } },
  webServer: [
    { command: 'node dist/server.js', url: `http://localhost:${port}/healthz`, reuseExistingServer: false, env: { PORT: String(port) } },
    { command: 'node dist/server.js', url: `http://localhost:${port + 1}/healthz`, reuseExistingServer: false,
      env: { PORT: String(port + 1), ENABLE_SOURCE_TOOL: '1' } },
    { command: 'npm run build:pages && node tests/static-server.mjs', url: `http://localhost:${port + 2}/chat-scad/`, reuseExistingServer: false,
      env: { PORT: String(port + 2) } },
  ],
});
