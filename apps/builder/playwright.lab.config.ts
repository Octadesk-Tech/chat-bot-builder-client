import { devices, PlaywrightTestConfig } from '@playwright/test'
import path from 'path'

/**
 * Board lab suite: drives the real editor page against a synthetic typebot,
 * with the network stubbed in-app (see lab/index.ts). No backend, no login.
 *
 *   yarn test:lab                      # starts `next dev` with the lab flag
 *   BOARD_LAB_URL=http://host:port yarn test:lab   # reuse a running server
 *   BOARD_LAB_URL=http://localhost:8098 yarn test:lab:perf   # frame times
 */
const port = Number(process.env.BOARD_LAB_PORT ?? 8099)
const baseURL = process.env.BOARD_LAB_URL ?? `http://localhost:${port}`
const viewport = { width: 1400, height: 1000 }

const config: PlaywrightTestConfig = {
  testDir: path.join(__dirname, 'playwright/lab'),
  outputDir: path.join(__dirname, 'playwright/lab-results/'),
  timeout: 60 * 1000,
  expect: { timeout: 10 * 1000 },
  retries: 0,
  // One worker: frame-time measurements need the machine to itself.
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL,
    viewport,
    locale: 'pt-BR',
    // Without this an action on a missing element waits for the whole test.
    actionTimeout: 15 * 1000,
    trace: 'retain-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      testIgnore: /perf\.spec\.ts/,
      use: { ...devices['Desktop Chrome'], viewport },
    },
    // Frame-time measurements: opt-in (`yarn test:lab:perf`), and only
    // meaningful against a production build (`yarn build:lab && yarn start:lab`).
    ...(process.env.BOARD_LAB_PERF
      ? [
          {
            name: 'perf',
            testMatch: /perf\.spec\.ts/,
            // No trace here: recording one snapshots the DOM around every
            // action, which costs main-thread time in proportion to the
            // number of nodes on the page. With it on, the same pan with
            // full-detail blocks measured 38 fps instead of 59.
            use: { ...devices['Desktop Chrome'], viewport, trace: 'off' as const },
          },
        ]
      : []),
  ],
  webServer: process.env.BOARD_LAB_URL
    ? undefined
    : {
        command: `yarn next dev -p ${port}`,
        env: { NEXT_PUBLIC_BOARD_LAB: 'enabled' },
        url: `${baseURL}/typebots/lab-2/edit`,
        reuseExistingServer: true,
        timeout: 5 * 60 * 1000,
      },
}

export default config
