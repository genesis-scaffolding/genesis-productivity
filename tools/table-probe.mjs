// A table probe for the SPA.
//
// It opens the real app in a real browser with a real session cookie
// and asks the table the questions a unit test cannot: does a header
// fit its cell, does the table scroll inside its own frame, and do
// the sticky columns stay put when it does.
//
//   node tools/table-probe.mjs <baseUrl> <cookieValue> [route...]
//
// It exits non-zero and names the check that failed, so it is a test
// and not a report.

import { chromium } from "/home/gentran/Documents/iegems-website/tools/slideforge/node_modules/playwright-chromium/index.mjs";

const [, , baseUrl, cookieValue, ...routes] = process.argv;

if (!baseUrl || !cookieValue) {
  console.error("usage: node table-probe.mjs <baseUrl> <cookie> [route...]");
  process.exit(2);
}

const PAGES = routes.length > 0 ? routes : ["/tasks"];
// The widths: one above the table breakpoint (1344px), so the table
// is really measured, and the ones below it, where the rows are
// cards.
const WIDTHS = [1920, 1440, 1280];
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
  // A touch device as well as a mouse: the base layer's touch target
  // rule only applies to a coarse pointer, and it used to blow the
  // table's selection checkbox up to 44 by 44 inside a 40px cell,
  // which the cell clipped into a rectangle.
  for (const touch of [false, true]) {
  const context = await browser.newContext({
    viewport: { width, height: 900 },
    isMobile: touch,
    hasTouch: touch,
  });
  await context.addCookies([
    { name: "genesis_session", value: cookieValue, domain: host, path: "/", secure: false, httpOnly: true },
  ]);

  for (const route of PAGES) {
    const page = await context.newPage();
    await page.goto(baseUrl + route, { waitUntil: "networkidle" });
    await page.waitForTimeout(900);

    const before = await page.evaluate(() => {
      const table = document.querySelector("table");
      if (!table) return { none: true };
      const wrap = table.parentElement;
      const heads = [...table.querySelectorAll("thead th")].map((head) => {
        // The label of the header: the span inside the sort button,
        // or the header's own span when it does not sort.
        const label = head.querySelector("button span") ?? head.querySelector("span");
        return {
          text: (head.textContent || "").trim().slice(0, 16),
          checkbox: !!head.querySelector('[role="checkbox"]'),
          // A label that does not fit its column is cut off, and the
          // cut is the "..." the human saw on the headers.
          cut: label ? label.scrollWidth > label.clientWidth + 1 : false,
          labelWidth: label ? label.scrollWidth : 0,
          room: label ? label.clientWidth : 0,
          overflow: head.scrollWidth > head.clientWidth + 1,
          position: getComputedStyle(head).position,
          left: getComputedStyle(head).left,
          right: getComputedStyle(head).right,
        };
      });
      const doc = document.scrollingElement;
      // The content column is the frame. The document is locked by
      // the shell, so measuring it says nothing: the column is what
      // would scroll sideways.
      const main = document.querySelector("main");
      return {
        heads,
        tableWidth: table.getBoundingClientRect().width,
        wrapWidth: wrap.clientWidth,
        wrapScrollWidth: wrap.scrollWidth,
        docScrollWidth: doc.scrollWidth,
        docClientWidth: doc.clientWidth,
        mainScrollWidth: main?.scrollWidth ?? 0,
        mainClientWidth: main?.clientWidth ?? 0,
      };
    });

    if (before.none || before.tableWidth === 0) {
      // Below the table breakpoint the rows are cards, so there is no
      // table to measure.
      console.log(`${String(width).padStart(4)} ${route.padEnd(8)} cards (no table)`);
      await page.close();
      continue;
    }

    console.log(
      `${String(width).padStart(4)} ${route.padEnd(8)} table=${before.tableWidth} frame=${before.wrapWidth} scroll=${before.wrapScrollWidth}`,
    );

    for (const head of before.heads) {
      check(
        !head.cut,
        `${head.text}: the header's label is cut off (${head.labelWidth} > ${head.room})`,
      );
      // The selection column's header holds a checkbox, whose hit
      // area is wider than the cell on purpose and is clipped by it.
      if (!head.checkbox) {
        check(!head.overflow, `${head.text}: the header does not fit its cell`);
      }
    }

    // The page itself never scrolls sideways: the table scrolls
    // inside its own frame. The content column is the frame - the
    // document is locked by the shell, so measuring it would say
    // nothing.
    check(
      before.mainScrollWidth <= before.mainClientWidth + 1,
      `the page scrolls sideways (the content column is ${before.mainScrollWidth} in ${before.mainClientWidth})`,
    );
    check(
      before.docScrollWidth <= before.docClientWidth + 1,
      `the document scrolls sideways (${before.docScrollWidth} > ${before.docClientWidth})`,
    );

    // The sticky columns stay put when the table scrolls.
    const sticky = before.heads.filter((head) => head.position === "sticky");
    if (before.wrapScrollWidth > before.wrapWidth && sticky.length > 0) {
      await page.evaluate(() => {
        const wrap = document.querySelector("table")?.parentElement;
        if (wrap) wrap.scrollLeft = wrap.scrollWidth;
      });
      await page.waitForTimeout(250);
      const after = await page.evaluate(() => {
        const table = document.querySelector("table");
        const wrap = table?.parentElement;
        const heads = [...(table?.querySelectorAll("thead th") ?? [])].map((head) => {
          const r = head.getBoundingClientRect();
          return { text: (head.textContent || "").trim().slice(0, 16), x: Math.round(r.x), position: getComputedStyle(head).position };
        });
        return { scrollLeft: wrap?.scrollLeft ?? 0, heads };
      });
      check(after.scrollLeft > 0, "the table did not scroll");
      for (const head of after.heads) {
        if (head.position !== "sticky") continue;
        check(head.x >= 0, `${head.text}: the sticky column left the frame (x=${head.x})`);
      }
    }

    // The selection checkbox fits its cell, on a touch device too.
    const checkboxes = await page.evaluate(() => {
      const out = [];
      for (const box of document.querySelectorAll('[role="checkbox"]')) {
        const cell = box.closest("td, th");
        if (!cell) continue;
        const r = box.getBoundingClientRect();
        const c = cell.getBoundingClientRect();
        out.push({ over: r.width > c.width + 0.5, w: Math.round(r.width), cell: Math.round(c.width) });
      }
      return out;
    });
    for (const box of checkboxes) {
      check(!box.over, `the selection checkbox (${box.w}px) is wider than its cell (${box.cell}px)`);
    }

    await page.close();
  }
  await context.close();
  }
}

await browser.close();

if (failures > 0) {
  console.log(`\nFAIL: ${failures} check(s) failed.`);
  process.exit(1);
}
console.log("\nPASS: every header fits its cell, the page never scrolls sideways, the sticky columns stay put.");
