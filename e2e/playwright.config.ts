import { defineConfig, devices } from '@playwright/test'

// Isolated services for the browser test. Ports, origin and database differ
// from development (3000 / 5173 / helpdesk), and reuseExistingServer is false:
// if a port is already taken the run fails instead of testing another service.
// Run `npm test` (prepares helpdesk_test first, then runs Playwright).
// The running node binary, quoted: works even when `node` is not on PATH.
const NODE = `"${process.execPath}"`
const API = 'http://localhost:3100'
const CLIENT = 'http://localhost:5174'

export default defineConfig({
  testDir: './tests',
  timeout: 90_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  outputDir: '../reports/playwright-artifacts',
  reporter: [
    ['list'],
    ['html', { outputFolder: '../reports/playwright-html', open: 'never' }],
    ['junit', { outputFile: '../reports/playwright-junit.xml' }],
  ],
  use: {
    baseURL: CLIENT,
    locale: 'he-IL',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: [
    {
      name: 'api',
      command: `${NODE} --env-file=.env.test --import tsx src/index.ts`,
      cwd: '../server',
      url: `${API}/api/health`,
      reuseExistingServer: false,
      stdout: 'ignore',
      timeout: 60_000,
    },
    {
      name: 'worker',
      command: `${NODE} --env-file=.env.test --import tsx src/worker/index.ts`,
      cwd: '../server',
      wait: { stdout: /"event":"start".*"database":"helpdesk_test"/ },
      reuseExistingServer: false,
      stdout: 'pipe',
      timeout: 60_000,
    },
    {
      name: 'client',
      command: `${NODE} node_modules/vite/bin/vite.js --port 5174 --strictPort --bypass-lock`,
      cwd: '../client',
      url: CLIENT,
      // --bypass-lock: allows this test client next to a running dev client (5173).
      env: { VITE_API_URL: API },
      reuseExistingServer: false,
      timeout: 60_000,
    },
  ],
})
