import { defineConfig, devices } from '@playwright/test';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';

/**
 * End-to-end tests run against the production build (web/dist served by server/dist) with a fresh,
 * throwaway data folder. Build first: `npm run build` from the repository root.
 *
 * Browsers: by default the locally installed Microsoft Edge is used (no download needed).
 * Set PW_BROWSERS=webkit (after `npx playwright install webkit`) to also run Safari's engine,
 * the closest stand-in for an iPad — but it is not a substitute for testing on the real device.
 */
// The config is evaluated in the runner and again in each worker; only the runner creates the fresh folder.
if (!process.env.HOMEHUB_E2E_ROOT) {
  process.env.HOMEHUB_E2E_ROOT = path.join(os.tmpdir(), `homehub-e2e-${process.pid}`);
  fs.rmSync(process.env.HOMEHUB_E2E_ROOT, { recursive: true, force: true });
}
export const E2E_ROOT = process.env.HOMEHUB_E2E_ROOT;
const PORT = 3100;

const ipad = { viewport: { width: 1024, height: 768 }, hasTouch: true, isMobile: false };
const extra = (process.env.PW_BROWSERS ?? '').split(',').filter(Boolean);

export default defineConfig({
  testDir: './e2e',
  globalTeardown: './e2e/teardown.ts',
  fullyParallel: false,
  workers: 1, // tests share one HomeHub instance and run in order
  retries: 0,
  reporter: [['list']],
  use: { baseURL: `http://localhost:${PORT}`, trace: 'retain-on-failure', ...ipad },
  projects: [
    { name: 'edge-ipad-landscape', use: { ...devices['Desktop Edge'], channel: process.env.PW_CHANNEL ?? 'msedge', ...ipad } },
    ...(extra.includes('webkit') ? [{ name: 'webkit-ipad', use: { ...devices['iPad (gen 7) landscape'] } }] : []),
  ],
  webServer: {
    command: 'node ../server/dist/index.js',
    url: `http://localhost:${PORT}/api/health`,
    reuseExistingServer: false,
    timeout: 30_000,
    env: { PORT: String(PORT), HOMEHUB_ROOT: E2E_ROOT, TZ: 'America/Chicago', NODE_ENV: 'production' },
  },
});
