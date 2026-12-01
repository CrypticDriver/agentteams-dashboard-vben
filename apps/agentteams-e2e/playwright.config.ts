import { defineConfig } from 'playwright/test';

import {
  CHROMIUM_EXECUTABLE,
  MOCK_ORIGIN,
  MOCK_PORT,
  WEB_ORIGIN,
  WEB_PORT,
} from './support/env';

export default defineConfig({
  testDir: './tests',
  globalSetup: './support/global-setup.ts',
  outputDir: './test-results',
  // 所有用例共用同一个模拟后端，必须串行。
  fullyParallel: false,
  workers: 1,
  // 开发服务偶发「504 Outdated Optimize Dep」整页重载，重试一次。
  retries: 1,
  // 开发服务首次打开页面要现编译，超时放宽。
  timeout: 120_000,
  expect: { timeout: 20_000 },
  reporter: [['list']],
  use: {
    baseURL: WEB_ORIGIN,
    viewport: { width: 1440, height: 900 },
    locale: 'zh-CN',
    actionTimeout: 20_000,
    navigationTimeout: 90_000,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      use: {
        browserName: 'chromium',
        launchOptions: CHROMIUM_EXECUTABLE
          ? { executablePath: CHROMIUM_EXECUTABLE }
          : {},
      },
    },
  ],
  webServer: [
    {
      command: 'pnpm -C ../agentteams-mock start',
      env: { AT_MOCK_PORT: String(MOCK_PORT) },
      url: `${MOCK_ORIGIN}/__mock/routes`,
      reuseExistingServer: true,
      timeout: 120_000,
      stdout: 'ignore',
      stderr: 'pipe',
    },
    {
      command: `pnpm -C ../web-antdv-next exec vite --mode agentteams --port ${WEB_PORT} --strictPort`,
      env: { VITE_AT_MOCK_TARGET: MOCK_ORIGIN },
      url: `${WEB_ORIGIN}/agentteams/`,
      reuseExistingServer: true,
      timeout: 180_000,
      stdout: 'ignore',
      stderr: 'pipe',
    },
  ],
});
