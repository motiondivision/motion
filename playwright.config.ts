import { chromium, defineConfig, devices } from "@playwright/test"
import { existsSync } from "fs"
import { join } from "path"

/**
 * Read environment variables from file.
 * https://github.com/motdotla/dotenv
 */
// import dotenv from 'dotenv';
// import path from 'path';
// dotenv.config({ path: path.resolve(__dirname, '.env') });

/**
 * If the Chromium build pinned by this Playwright version isn't installed,
 * fall back to a preinstalled Chromium. Cloud containers ship one at
 * $PLAYWRIGHT_BROWSERS_PATH/chromium whose build can differ from the pinned
 * one. PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH, if set, takes precedence over
 * that path. The pinned build is always used when it's installed.
 */
const chromiumFallback =
    process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH ||
    (process.env.PLAYWRIGHT_BROWSERS_PATH &&
        join(process.env.PLAYWRIGHT_BROWSERS_PATH, "chromium"))

const chromiumLaunchOptions =
    !existsSync(chromium.executablePath()) &&
    chromiumFallback &&
    existsSync(chromiumFallback)
        ? { executablePath: chromiumFallback }
        : {}

// Start fresh Vite servers on dedicated ports so tests can't reuse stale
// package modules from a dev server running before the build.
function testServer(cwd: string, port: number) {
    return {
        cwd,
        command: `yarn dev --port ${port} --strictPort`,
        url: `http://localhost:${port}`,
        reuseExistingServer: false,
    }
}

const html = testServer("./dev/html", 18000)
const react = testServer("./dev/react-19", 19991)
const remix = testServer("./dev/remix", 19992)

/**
 * See https://playwright.dev/docs/test-configuration.
 */
export default defineConfig({
    testDir: "./tests",
    /* Run tests in files in parallel */
    fullyParallel: true,
    /* Fail the build on CI if you accidentally left test.only in the source code. */
    forbidOnly: !!process.env.CI,
    /* Retry on CI only */
    retries: process.env.CI ? 2 : 0,
    /* Opt out of parallel tests on CI. */
    workers: process.env.CI ? 1 : undefined,
    /* Reporter to use. See https://playwright.dev/docs/test-reporters */
    reporter: "html",
    /* Shared settings for all the projects below. See https://playwright.dev/docs/api/class-testoptions. */
    use: {
        /* Base URL to use in actions like `await page.goto('/')`. */
        baseURL: `${html.url}/playwright/`,

        /* Collect trace when retrying the failed test. See https://playwright.dev/docs/trace-viewer */
        trace: "on-first-retry",
    },

    /* Configure projects for major browsers */
    projects: [
        {
            name: "chromium",
            use: {
                ...devices["Desktop Chrome"],
                launchOptions: chromiumLaunchOptions,
            },
            testIgnore: /tests\/(react|remix)\//,
        },

        {
            name: "webkit",
            use: { ...devices["Desktop Safari"] },
            testIgnore: /tests\/(react|remix)\//,
        },

        /**
         * React 19 dev app. Used for React-only behaviour that needs a real
         * browser, e.g. view transitions, which Cypress' Electron can't run.
         */
        {
            name: "react-19",
            testMatch: /tests\/react\/.*\.spec\.ts/,
            use: {
                ...devices["Desktop Chrome"],
                launchOptions: chromiumLaunchOptions,
                baseURL: `${react.url}/`,
            },
        },

        /**
         * Remix 3 dev app, for motion/remix, including server rendering.
         */
        {
            name: "remix",
            testMatch: /tests\/remix\/.*\.spec\.ts/,
            use: {
                ...devices["Desktop Chrome"],
                launchOptions: chromiumLaunchOptions,
                baseURL: `${remix.url}/`,
            },
        },
    ],

    webServer: [html, react, remix],
})
