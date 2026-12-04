import { defineConfig } from "@playwright/test";

/**
 * Smoke suite against the live Vesh beta.
 * Set PLAYWRIGHT_BASE_URL to point at a local Vite server instead.
 * Known product gaps are marked test.fail in e2e/smoke.spec.ts.
 */
export default defineConfig({
  testDir: "e2e",
  timeout: 60_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  retries: 0,
  reporter: "list",
  use: {
    baseURL: process.env.PLAYWRIGHT_BASE_URL || "https://electrascan-app.vercel.app",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    { name: "desktop", use: { viewport: { width: 1440, height: 900 } } },
    { name: "tablet", use: { viewport: { width: 768, height: 1024 } } },
    { name: "phone", use: { viewport: { width: 390, height: 844 } } },
  ],
});
