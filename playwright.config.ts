import { defineConfig, devices } from "@playwright/test";

const production = process.env.E2E_PRODUCTION === "true";
const port = production ? 3101 : 3100;
const baseURL = `http://127.0.0.1:${port}`;

export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  workers: process.env.CI ? 1 : undefined,
  reporter: process.env.CI ? [["github"], ["html"]] : "list",
  use: {
    baseURL,
    trace: "retain-on-failure",
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
  webServer: {
    command: production
      ? `npm run start -- --hostname 127.0.0.1 --port ${port}`
      : `npm run dev -- --hostname 127.0.0.1 --port ${port}`,
    url: baseURL,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
    env: {
      APP_URL: baseURL,
      AUTH_URL: `${baseURL}/api/auth`,
      AUTH_ENABLE_CREDENTIALS: "true",
      ...(production
        ? {
            AUTH_ALLOW_LOCAL_PRODUCTION_E2E: "true",
            AUTH_SECRET: "production-e2e-secret-with-at-least-32-chars",
          }
        : {}),
    },
  },
});
