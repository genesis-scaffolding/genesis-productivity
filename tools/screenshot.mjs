// A screenshot harness for the SPA.
//
// It opens the real app with a real session cookie, at the widths the
// mobile-first checklist names, and writes a PNG of each page. The
// point is to LOOK at the result: geometry says a number, a picture
// says whether the thing is usable.
//
//   node shoot.mjs <baseUrl> <cookieValue> <outDir> [route...]
//
// The cookie is minted by the repo's own signing code (see the header
// of the make script that calls this).

import { chromium } from "/home/gentran/Documents/iegems-website/tools/slideforge/node_modules/playwright-chromium/index.mjs";
import { mkdirSync } from "node:fs";
import { join } from "node:path";

const [, , baseUrl, cookieValue, outDir, ...routes] = process.argv;

if (!baseUrl || !cookieValue || !outDir) {
  console.error("usage: node shoot.mjs <baseUrl> <cookie> <outDir> [route...]");
  process.exit(2);
}

const WIDTHS = [390, 768, 1024, 1280, 1440];
const PAGES = routes.length > 0 ? routes : ["/", "/tasks", "/projects", "/journal", "/focus", "/calendar", "/contacts", "/settings"];

const host = new URL(baseUrl).hostname;
mkdirSync(outDir, { recursive: true });

const browser = await chromium.launch({ args: ["--no-sandbox"] });

for (const width of WIDTHS) {
  const context = await browser.newContext({
    viewport: { width, height: 900 },
    deviceScaleFactor: 1,
  });
  await context.addCookies([
    {
      name: "genesis_session",
      value: cookieValue,
      domain: host,
      path: "/",
      httpOnly: true,
      sameSite: "Lax",
    },
  ]);
  const page = await context.newPage();

  for (const route of PAGES) {
    const slug = route === "/" ? "index" : route.replace(/^\//, "").replace(/\//g, "-");
    try {
      await page.goto(`${baseUrl}${route}`, { waitUntil: "networkidle", timeout: 30000 });
    } catch {
      // A page that never goes idle is still worth a picture.
    }
    await page.waitForTimeout(700);
    const file = join(outDir, `${String(width).padStart(4, "0")}-${slug}.png`);
    await page.screenshot({ path: file, fullPage: false });

    // The sideways-scroll check, measured at the same time.
    const overflow = await page.evaluate(() => ({
      docScroll: document.documentElement.scrollWidth,
      docClient: document.documentElement.clientWidth,
      bodyScroll: document.body.scrollWidth,
    }));
    const sideways = overflow.docScroll > overflow.docClient + 1;
    console.log(
      `${String(width).padStart(4)} ${route.padEnd(12)} ${file}` +
        (sideways
          ? `  <-- SIDEWAYS: scrollWidth ${overflow.docScroll} > clientWidth ${overflow.docClient}`
          : ""),
    );
  }
  await context.close();
}

await browser.close();
console.log("done");
