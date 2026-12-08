// The scroll rules, checked in a real browser.
//
// ADR-039: the frame never scrolls in either direction, the content
// column scrolls vertically and never sideways, and a wide element
// inside the column scrolls sideways in its own area.
//
//   node tools/frame-probe.mjs <baseUrl> <cookieValue> [route...]
//
// It exits non-zero and names the check that failed.

import { chromium } from "/home/gentran/Documents/iegems-website/tools/slideforge/node_modules/playwright-chromium/index.mjs";

const [, , baseUrl, cookieValue, ...routes] = process.argv;

if (!baseUrl || !cookieValue) {
  console.error("usage: node frame-probe.mjs <baseUrl> <cookie> [route...]");
  process.exit(2);
}

const PAGES = routes.length > 0 ? routes : ["/tasks"];
const WIDTHS = [390, 768, 1024, 1440, 1920];
const host = new URL(baseUrl).hostname;

const browser = await chromium.launch({ args: ["--no-sandbox"] });
let failures = 0;

function check(ok, message) {
  if (!ok) {
    failures += 1;
    console.log(`     FAIL ${message}`);
  }
}

for (const width of WIDTHS) {
  const context = await browser.newContext({ viewport: { width, height: 844 }, deviceScaleFactor: 1 });
  await context.addCookies([
    { name: "genesis_session", value: cookieValue, domain: host, path: "/", secure: false, httpOnly: true },
  ]);

  for (const route of PAGES) {
    const page = await context.newPage();
    await page.goto(baseUrl + route, { waitUntil: "networkidle" });
    await page.waitForTimeout(800);

    const before = await page.evaluate(() => {
      const doc = document.scrollingElement ?? document.documentElement;
      const main = document.querySelector("main");
      const frame = document.querySelector("#root")?.firstElementChild;
      return {
        docScrollTop: doc.scrollTop,
        docScrollLeft: doc.scrollLeft,
        docScrollWidth: doc.scrollWidth,
        docClientWidth: doc.clientWidth,
        docScrollHeight: doc.scrollHeight,
        docClientHeight: doc.clientHeight,
        mainScrollLeft: main?.scrollLeft ?? 0,
        mainScrollWidth: main?.scrollWidth ?? 0,
        mainClientWidth: main?.clientWidth ?? 0,
        frameOverflow: frame ? getComputedStyle(frame).overflow : null,
        frameHeight: frame ? Math.round(frame.getBoundingClientRect().height) : 0,
        innerHeight: window.innerHeight,
      };
    });

    // Drag the frame: the header, which is not a scroller. The frame
    // must not move.
    const dragged = await page.evaluate(async () => {
      const doc = document.scrollingElement ?? document.documentElement;
      const main = document.querySelector("main");
      const header = document.querySelector("header");
      const headerTop = header?.getBoundingClientRect().top ?? null;
      window.scrollBy(0, 400);
      main?.scrollBy(400, 0);
      await new Promise((r) => setTimeout(r, 200));
      return {
        docScrollTop: doc.scrollTop,
        docScrollLeft: doc.scrollLeft,
        mainScrollLeft: main?.scrollLeft ?? 0,
        headerTop: header?.getBoundingClientRect().top ?? null,
        headerTopBefore: headerTop,
      };
    });

    console.log(`${String(width).padStart(4)} ${route.padEnd(8)} frame=${before.frameOverflow} h=${before.frameHeight}/${before.innerHeight}`);

    // 1. The frame never scrolls, in either direction.
    check(
      dragged.docScrollTop === 0 && dragged.docScrollLeft === 0,
      `the document scrolled (top=${dragged.docScrollTop} left=${dragged.docScrollLeft})`,
    );
    check(
      before.docScrollWidth <= before.docClientWidth + 1,
      `the document is wider than the window (${before.docScrollWidth} > ${before.docClientWidth})`,
    );
    check(
      before.docScrollHeight <= before.docClientHeight + 1,
      `the document is taller than the window (${before.docScrollHeight} > ${before.docClientHeight})`,
    );
    check(
      before.frameOverflow === "hidden",
      `the frame does not hide its overflow (${before.frameOverflow})`,
    );

    // 2. The content column never scrolls sideways.
    check(
      dragged.mainScrollLeft === 0,
      `the content column scrolled sideways (${dragged.mainScrollLeft})`,
    );
    check(
      before.mainScrollWidth <= before.mainClientWidth + 1,
      `the content column is wider than its frame (${before.mainScrollWidth} > ${before.mainClientWidth})`,
    );

    // 3. The header did not move.
    check(
      dragged.headerTop === dragged.headerTopBefore,
      `the header moved (${dragged.headerTopBefore} -> ${dragged.headerTop})`,
    );

    await page.close();
  }
  await context.close();
}

await browser.close();

if (failures > 0) {
  console.log(`\nFAIL: ${failures} check(s) failed.`);
  process.exit(1);
}
console.log("\nPASS: the frame never scrolls, the content column never scrolls sideways, the header never moves.");
