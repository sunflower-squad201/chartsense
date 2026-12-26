import { defineConfig, devices } from '@playwright/test';

// Starts the frontend dev server on its own port with scripted (offline) instructor answers,
// so these tests need no Sarvam credentials. Set E2E_BASE_URL to test a running deployment instead.
const PORT = Number(process.env.E2E_PORT ?? 5190);
const external = process.env.E2E_BASE_URL;

export default defineConfig({
  testDir: './tests',
  timeout: 30_000,
  fullyParallel: false,
  reporter: [['list'], ['html', { open: 'never', outputFolder: 'playwright-report' }]],
  use: {
    baseURL: external ?? `http://127.0.0.1:${PORT}`,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: external ? undefined : {
    command: `npm --prefix ../frontend run dev -- --port ${PORT} --strictPort --host 127.0.0.1`,
    url: `http://127.0.0.1:${PORT}`,
    reuseExistingServer: false,
    timeout: 60_000,
    env: { VITE_SARVAM_INSTRUCTOR: 'off', VITE_SARITA_PHONE: '' },
  },
});
