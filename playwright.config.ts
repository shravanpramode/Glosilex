import { defineConfig } from '@playwright/test';

// Three lanes at once. Each lane is the built site with its server functions,
// talking to its own stand-in from tests/fake (see tests/click/servers.mjs).
// Uses the Edge browser already on Windows, so nothing is downloaded; set
// CLICK_BROWSER=chrome or chromium elsewhere.
const LANES = 3;
const channel = process.env.CLICK_BROWSER ?? 'msedge';

export default defineConfig({
  testDir: 'tests/click',
  fullyParallel: true,
  workers: LANES,
  timeout: 20_000,
  expect: { timeout: 8_000 },
  reporter: 'list',
  use: { channel: channel === 'chromium' ? undefined : channel, screenshot: 'only-on-failure' },
  webServer: {
    command: `node tests/click/servers.mjs ${LANES} ${process.env.CLICK_SITE ?? '.test-site'}`,
    url: 'http://127.0.0.1:4399',
    reuseExistingServer: false,
  },
});
