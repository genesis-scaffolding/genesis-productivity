// A screenshot harness for the bulk bar.
//
// It is the harness of `tools/screenshot.mjs` with one addition: the
// bulk bar only appears when the selection is not empty, so the
// script selects the first row before it takes the picture. It writes
// two pictures per width: the bar with the selection, and the action
// surface the phone's bar opens.
//
//   node tools/screenshot-bulk.mjs [route...]
//
// The cookie is minted by the repo's own signing code.

import { openApp } from "./browser.mjs";
import { mkdirSync } from "node:fs";
import { join } from "node:path";

const routes = process.argv.slice(2);

const WIDTHS = [390, 768, 1024, 1280, 1440];
const PAGES = routes.length > 0 ? routes : ["/tasks"];
const outDir = process.env.GENESIS_DEV_SHOTS ?? ".dev/screens";

mkdirSync(outDir, { recursive: true });

for (const width of WIDTHS) {
  for (const route of PAGES) {
    const app = await openApp({ route, width, touch: width < 900 });
    const page = app.page;
    const slug = route === "/" ? "index" : route.replace(/^\//, "").replace(/\//g, "-");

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
    await app.close();
  }
}
console.log("done");
