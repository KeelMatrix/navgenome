import { defineConfig } from '@playwright/test';

const port = Number(process.env.NAVGENOME_BROWSER_PORT ?? 4178);
const externalUrl = process.env.NAVGENOME_BROWSER_URL;

export default defineConfig({
  testDir: './browser',
  workers: 1,
  timeout: 35_000,
  reporter: 'line',
  outputDir: process.env.NAVGENOME_BROWSER_OUTPUT,
  use: {
    baseURL: externalUrl ?? 'http://127.0.0.1:' + port + '/navgenome/',
    viewport: { width: 1024, height: 768 },
  },
  webServer: externalUrl ? undefined : {
    command: 'node scripts/serve-static.mjs --base /navgenome/ --port ' + port,
    url: 'http://127.0.0.1:' + port + '/navgenome/',
    reuseExistingServer: false,
  },
});
