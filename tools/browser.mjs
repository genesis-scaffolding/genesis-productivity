// The browser harness for the dev instance.
//
// Every tool in this directory drives the same thing: the dev
// instance, with the dev user's cookie, in a fresh browser context.
//
// The rules the harness holds to, because a screenshot that lies is
// worse than no screenshot:
//
//   - a FRESH context every run. The column choice, the sidebar
//     state, the theme and the filters live in localStorage, and a
//     stale one makes the picture wrong;
//   - the console errors and the failed requests are reported. A
//     silent page error costs more than any layout bug;
//   - the cookie comes from the environment, minted by the repo's own
//     signing code (`make dev-cookie`). Nothing here knows a
//     password;
//   - the API's answers can be held back (`slowApiMs`), so the
//     loading state of a screen can be looked at. A loading state
//     that lasts a frame is a state nobody ever sees.
//
// Usage:
//
//   import { openApp } from "./browser.mjs";
//   const app = await openApp({ route: "/tasks", width: 1440 });
//   await app.page.screenshot({ path: "/tmp/shot.png" });
//   await app.close();

import { chromium } from "playwright";

/** The dev instance's default address. The Makefile prints it. */
export const DEV_BASE_URL = process.env.GENESIS_DEV_URL ?? "http://127.0.0.1:5173";

/** The widths the app is looked at. The mobile-first doc names them. */
export const DEV_WIDTHS = [390, 768, 1024, 1280, 1440];

/**
 * The cookie the harness authenticates with.
 *
 * It is minted by `make dev-cookie`, which runs the repo's own
 * signing code against the dev instance's data directory. There is no
 * secret in this file and no password.
 */
export function devCookie() {
  const cookie = process.env.GENESIS_DEV_COOKIE;
  if (!cookie) {
    throw new Error(
      "GENESIS_DEV_COOKIE is not set. Run `make dev-cookie` and put its output in it.",
    );
  }
  return cookie;
}

/**
 * Open the app.
 *
 * Returns the page, the context and a `problems` array: the console
 * errors and the failed requests the page produced. A caller that
 * wants to assert "the page is clean" checks `problems`.
 *
 * `slowApiMs` holds the API's answers back by that many
 * milliseconds. The page then draws its loading state and the
 * answers land later, which is the only way to look at a loading
 * state at all: without it the state lasts a frame and the picture
 * is always of the loaded page.
 */
export async function openApp({
  route = "/",
  width = 1440,
  height = 900,
  baseUrl = DEV_BASE_URL,
  touch = false,
  mobile = touch,
  theme = null,
  cookie = devCookie(),
  slowApiMs = 0,
} = {}) {
  const browser = await chromium.launch({ args: ["--no-sandbox"] });
  const context = await browser.newContext({
    viewport: { width, height },
    isMobile: mobile,
    hasTouch: touch,
    deviceScaleFactor: touch ? 2 : 1,
  });

  const host = new URL(baseUrl).hostname;
  await context.addCookies([
    {
      name: "genesis_session",
      value: cookie,
      domain: host,
      path: "/",
      secure: false,
      httpOnly: true,
    },
  ]);

  if (slowApiMs > 0) {
    // The delay is on the API's answers, not on the page: the SPA
    // renders its first frame straight away and the data lands
    // later. Every `/api` request waits its turn before it is
    // passed on.
    await context.route("**/api/**", async (route) => {
      await new Promise((resolve) => setTimeout(resolve, slowApiMs));
      await route.continue();
    });
  }

  const problems = [];
  const page = await context.newPage();
  page.on("console", (message) => {
    if (message.type() === "error") problems.push(`console: ${message.text()}`);
  });
  page.on("pageerror", (error) => problems.push(`page: ${error.message}`));
  page.on("requestfailed", (request) => {
    problems.push(`request: ${request.method()} ${request.url()}`);
  });
  page.on("response", (response) => {
    if (response.status() >= 400) {
      problems.push(`http ${response.status()}: ${response.url()}`);
    }
  });

  if (slowApiMs > 0) {
    // The picture is of the loading state, so the page must not wait
    // for the data. It waits for the app to draw its first frame,
    // and the answers are still on their way when the caller takes
    // the picture.
    await page.goto(baseUrl + route, { waitUntil: "domcontentloaded" });
    await page.waitForSelector("#root > *", { timeout: 15000 });
    await page.waitForTimeout(400);
  } else {
    await page.goto(baseUrl + route, { waitUntil: "networkidle" });
    // The SPA renders after its first paint; give it a beat to settle.
    await page.waitForTimeout(600);
  }
  if (theme) {
    await page.evaluate((value) => {
      document.documentElement.classList.toggle("dark", value === "dark");
    }, theme);
    await page.waitForTimeout(200);
  }

  return {
    page,
    context,
    browser,
    problems,
    async close() {
      await browser.close();
    },
  };
}

/**
 * Report the problems a run found.
 *
 * A run with problems is not a clean run: the page had an error in it
 * even if it looked right.
 */
export function reportProblems(problems, where) {
  if (problems.length === 0) return false;
  console.log(`  ${where}: ${problems.length} problem(s)`);
  for (const problem of [...new Set(problems)].slice(0, 10)) {
    console.log(`    ${problem}`);
  }
  return true;
}
