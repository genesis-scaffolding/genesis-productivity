// A screenshot harness for the SPA.
//
// It opens the dev instance in a real browser with the dev user's
// cookie, at the widths the mobile-first checklist names, and writes a
// PNG of each page.
//
// The point is to LOOK at the result. Geometry says a number; a
// picture says whether the thing is usable.
//
//   make webui-shot ROUTE=/tasks WIDTHS=390,1440
//   node tools/screenshot.mjs [route...]
//
// The cookie comes from GENESIS_DEV_COOKIE, which `make dev-cookie`
// mints with the repo's own signing code. Nothing here knows a
// password.

import { mkdirSync } from "node:fs";
import { join } from "node:path";

import { DEV_WIDTHS, openApp, reportProblems } from "./browser.mjs";

const DEV_WIDTHS_DEFAULT = DEV_WIDTHS;
const PAGES_DEFAULT = [
  "/",
  "/tasks",
  "/projects",
  "/journal",
  "/focus",
  "/calendar",
  "/contacts",
  "/settings",
];

const outDir = process.env.GENESIS_DEV_SHOTS ?? ".dev/screens";
const routes = process.argv.slice(2).length ? process.argv.slice(2) : PAGES_DEFAULT;
const widths = (process.env.GENESIS_DEV_WIDTHS ?? DEV_WIDTHS_DEFAULT.join(","))
  .split(",")
  .map((value) => Number(value.trim()))
  .filter(Boolean);

/**
 * The theme of the pictures.
 *
 * "dark" puts the app in its dark theme. The pictures are named
 * after it, so a dark run does not overwrite a light one.
 */
const theme = process.env.GENESIS_DEV_THEME ?? null;

/**
 * The delay on the API's answers, in milliseconds.
 *
 * Zero is the normal run: the picture is of the page as it is.
 * A number holds the API's answers back, so the picture is of the
 * page's loading state. The two kinds of picture are named apart, so
 * a loading picture never overwrites a loaded one.
 */
const slowApiMs = Number(process.env.GENESIS_DEV_SLOW_API_MS ?? 0) || 0;

mkdirSync(outDir, { recursive: true });

let problems = 0;

for (const width of widths) {
  for (const route of routes) {
    const app = await openApp({ route, width, touch: width < 900, theme, slowApiMs });
    const slug = route === "/" ? "index" : route.replace(/^\//, "").replace(/\//g, "-");
    const suffix = theme === "dark" ? "-dark" : "";
    const loading = slowApiMs > 0 ? "-loading" : "";
    const file = join(outDir, `${String(width).padStart(4, "0")}-${slug}${suffix}${loading}.png`);

    try {
      await app.page.screenshot({ path: file, fullPage: false });
    } catch {
      // A page that never goes idle is still worth a picture.
    }

    // The sideways-scroll check, measured at the same time.
    const overflow = await app.page.evaluate(() => {
      const main = document.querySelector("main");
      const doc = document.scrollingElement ?? document.documentElement;
      return {
        docScroll: doc.scrollWidth,
        docClient: doc.clientWidth,
        mainScroll: main?.scrollWidth ?? 0,
        mainClient: main?.clientWidth ?? 0,
      };
    });
    const sideways = overflow.mainScroll > overflow.mainClient + 1;
    console.log(
      `${String(width).padStart(4)} ${route.padEnd(12)} ${file}` +
        (sideways
          ? `  <-- SIDEWAYS: the content column is ${overflow.mainScroll} in ${overflow.mainClient}`
          : ""),
    );
    if (reportProblems(app.problems, `${width} ${route}`)) problems += 1;

    await app.close();
  }
}

console.log(`done. ${problems} page(s) reported problems.`);
console.log(`the pictures are in ${outDir}`);
