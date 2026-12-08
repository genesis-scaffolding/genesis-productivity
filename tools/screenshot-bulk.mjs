// A screenshot harness for the bulk bar.
//
// It is the harness of `tools/screenshot.mjs` with one addition: the
// bulk bar only appears when the selection is not empty, so the
// script selects the first row before it takes the picture. It writes
// two pictures per width: the bar with the selection, and the action
// surface the phone's bar opens.
//
//   node screenshot-bulk.mjs <baseUrl> <cookieValue> <outDir> [route...]
//
// The cookie is minted by the repo's own signing code.

import { chromium } from "/home/gentran/Documents/iegems-website/tools/slideforge/node_modules/playwright-chromium/index.mjs";
import { mkdirSync } from "node:fs";
import { join } from "node:path";

const [, , baseUrl, cookieValue, outDir, ...routes] = process.argv;

if (!baseUrl || !cookieValue || !outDir) {
  console.error("usage: node screenshot-bulk.mjs <baseUrl> <cookie> <outDir> [route...]");
  process.exit(2);
}

const WIDTHS = [390, 768, 1024, 1280, 1440];
const PAGES = routes.length > 0 ? routes : ["/tasks"];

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

    // The selection: the checkbox is the first thing of every row.
    // The card layout and the table layout are both in the DOM, so
    // only the visible one is clicked.
    const checkbox = page.locator('[aria-label^="Select "]:visible').first();
    if ((await checkbox.count()) > 0) {
      await checkbox.click();
      await page.waitForTimeout(400);
    }

    const bar = await page.evaluate(() => {
      const element = document.querySelector("[data-bulk-layout]");
      if (!element) return null;
      const styles = window.getComputedStyle(element);
      return {
        layout: element.getAttribute("data-bulk-layout"),
        width: Math.round(element.getBoundingClientRect().width),
        height: Math.round(element.getBoundingClientRect().height),
        overflowX: styles.overflowX,
      };
    });

    const barFile = join(outDir, `${String(width).padStart(4, "0")}-${slug}-bulk.png`);
    await page.screenshot({ path: barFile, fullPage: false });

    // The sideways-scroll check, measured at the same time.
    const overflow = await page.evaluate(() => ({
      docScroll: document.documentElement.scrollWidth,
      docClient: document.documentElement.clientWidth,
      bodyScroll: document.body.scrollWidth,
    }));
    const sideways = overflow.docScroll > overflow.docClient + 1;

    console.log(
      `${String(width).padStart(4)} ${route.padEnd(12)} ${barFile}` +
        `  bar: ${bar ? `${bar.layout} ${bar.width}x${bar.height} overflow-x:${bar.overflowX}` : "none"}` +
        (sideways
          ? `  <-- SIDEWAYS: scrollWidth ${overflow.docScroll} > clientWidth ${overflow.docClient}`
          : ""),
    );

    // The action surface: the phone's bar opens it, and so does the
    // desktop's.
    const actions = page.getByRole("button", { name: "Actions", exact: true });
    if ((await actions.count()) > 0) {
      await actions.first().click();
      await page.waitForTimeout(600);
      const surfaceFile = join(outDir, `${String(width).padStart(4, "0")}-${slug}-surface.png`);
      await page.screenshot({ path: surfaceFile, fullPage: false });

      const surface = await page.evaluate(() => {
        const sheet = document.querySelector("[data-slot='sheet-content']");
        const dialog = document.querySelector("[data-slot='dialog-content']");
        const element = sheet ?? dialog;
        if (!element) return null;
        const list = document.querySelector("[data-bulk-action-list]");
        const rows = list ? Array.from(list.querySelectorAll("button")) : [];
        return {
          placement: sheet ? "sheet" : "dialog",
          width: Math.round(element.getBoundingClientRect().width),
          height: Math.round(element.getBoundingClientRect().height),
          rows: rows.length,
          scroller: Boolean(list?.querySelector(".overflow-x-auto")),
        };
      });

      console.log(
        `     ${" ".repeat(4)} ${surfaceFile}` +
          `  surface: ${surface ? `${surface.placement} ${surface.width}x${surface.height} rows:${surface.rows} scroller:${surface.scroller}` : "none"}`,
      );
    }
  }
  await context.close();
}

await browser.close();
console.log("done");
