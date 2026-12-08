// A scroll diagnostic and a test for the SPA.
//
// The phone case is not "the document scrolls because the content is
// long". It is: on a phone the LAYOUT viewport is taller than the
// VISIBLE area (the browser's URL bar takes the difference), so an app
// sized to the layout viewport overflows the screen and the document
// itself becomes scrollable by that difference. The header then slides
// out of view.
//
//   node tools/scroll-probe.mjs <baseUrl> <cookieValue> [route...]
//
// Headless Chromium has no small and large viewport: `100vh` and
// `100dvh` are the same number there, so the emulation cannot show
// `dvh` working. What it CAN show is the consequence the report
// describes: a document that is taller than the layout viewport
// scrolls, and the header goes with it.
//
// So the probe puts the document in the phone's state - taller than
// the layout viewport by the height of the browser's URL bar - and
// then checks the thing the report asks for: the frame never scrolls,
// only the content does.
//
//   1. the document does not scroll,
//   2. a finger on the header moves nothing,
//   3. the content column is the scroller, and its end is reachable,
//   4. the header is still at the top of the frame after all of it.
//
// The checks are assertions. The probe exits non-zero and names the
// check that failed.

import { chromium } from "/home/gentran/Documents/iegems-website/tools/slideforge/node_modules/playwright-chromium/index.mjs";

const [, , baseUrl, cookieValue, ...routes] = process.argv;

if (!baseUrl || !cookieValue) {
  console.error("usage: node scroll-probe.mjs <baseUrl> <cookie> [route...]");
  process.exit(2);
}

const PAGES = routes.length > 0 ? routes : ["/tasks"];
const WIDTHS = [390, 1440];
const host = new URL(baseUrl).hostname;

/**
 * The height of the browser's URL bar on a phone.
 *
 * The probe puts the document in the phone's state with it: the
 * document is this much taller than the layout viewport. That is what
 * a phone with its URL bar showing looks like to the document, and it
 * is what lets the header slide out of view.
 */
const URL_BAR_BAND = 100;

/**
 * The measurements the probe takes. It runs in the page.
 *
 * The frame is the shell's root, the content column is its scroller,
 * and the header is the top bar: the first header in the document is
 * the top bar, because the top bar comes before the content.
 */
function measure() {
  const doc = document.scrollingElement ?? document.documentElement;
  const frame = document.querySelector("#root > div");
  const content = document.querySelector("main");
  const header = document.querySelector("header");
  // The pages outside the shell scroll in their own box: the root of
  // the page, which is the first child of the mount point.
  const scroller = content ?? frame;
  const scrollerRect = scroller?.getBoundingClientRect() ?? null;
  const last = scroller?.lastElementChild ?? null;
  return {
    innerHeight: window.innerHeight,
    visualHeight: window.visualViewport?.height ?? null,
    docScrollHeight: doc.scrollHeight,
    docClientHeight: doc.clientHeight,
    docScrollTop: doc.scrollTop,
    scrollY: window.scrollY,
    frameHeight: frame?.getBoundingClientRect().height ?? null,
    frameOverflow: frame ? getComputedStyle(frame).overflow : null,
    headerTop: header?.getBoundingClientRect().top ?? null,
    scrollerName: scroller?.tagName.toLowerCase() ?? null,
    scrollerScrollHeight: scroller?.scrollHeight ?? null,
    scrollerClientHeight: scroller?.clientHeight ?? null,
    scrollerScrollTop: scroller?.scrollTop ?? null,
    scrollerBottom: scrollerRect?.bottom ?? null,
    lastContentBottom: last?.getBoundingClientRect().bottom ?? null,
    bandHeight: document.getElementById("probe-url-bar-band")?.getBoundingClientRect().height ?? 0,
  };
}

/**
 * A finger drag: a thumb on the screen, moved upwards.
 *
 * The touch events go through the browser's own input pipeline, so
 * the browser scrolls the way it scrolls for a finger.
 */
async function touchDrag(cdp, x, y, dy) {
  const points = [];
  for (let step = 0; step <= 10; step += 1) {
    points.push({ x, y: y + (dy * step) / 10 });
  }
  await cdp.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [{ x, y: points[0].y }],
  });
  for (const point of points.slice(1)) {
    await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [point] });
    await new Promise((resolve) => setTimeout(resolve, 16));
  }
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await new Promise((resolve) => setTimeout(resolve, 250));
}

/** A wheel gesture: the mouse wheel or a trackpad. */
async function wheel(page, x, y, dy) {
  await page.mouse.move(x, y);
  await page.mouse.wheel(0, dy);
  await new Promise((resolve) => setTimeout(resolve, 250));
}

/**
 * The phone's state: the document is taller than the layout viewport.
 *
 * The band is the height of the browser's URL bar. The probe adds it
 * to the document, so the document can scroll by that much - which is
 * what a phone does when the URL bar is showing.
 */
async function addUrlBarBand(page, band) {
  await page.evaluate((height) => {
    const spacer = document.createElement("div");
    spacer.id = "probe-url-bar-band";
    spacer.setAttribute("aria-hidden", "true");
    spacer.style.height = `${height}px`;
    spacer.style.width = "1px";
    spacer.style.pointerEvents = "none";
    document.body.appendChild(spacer);
  }, band);
}

async function removeUrlBarBand(page) {
  await page.evaluate(() => {
    document.getElementById("probe-url-bar-band")?.remove();
  });
}

const browser = await chromium.launch({ args: ["--no-sandbox"] });
const failures = [];

for (const width of WIDTHS) {
  const context = await browser.newContext({
    viewport: { width, height: 844 },
    deviceScaleFactor: 1,
    hasTouch: true,
  });
  await context.addCookies([
    { name: "genesis_session", value: cookieValue, domain: host, path: "/", secure: false, httpOnly: true },
  ]);

  for (const route of PAGES) {
    const page = await context.newPage();
    await page.goto(baseUrl + route, { waitUntil: "networkidle" });
    await page.waitForTimeout(600);

    const cdp = await context.newCDPSession(page);
    // The layout viewport stays 844 tall, but the visible window sits
    // 100px down inside a 944-tall screen: the bottom 100px is the
    // phone's URL bar, so only 744px of the layout viewport is on
    // screen. This is exactly what a phone does.
    await cdp.send("Emulation.setDeviceMetricsOverride", {
      width,
      height: 844,
      deviceScaleFactor: 1,
      mobile: true,
      screenWidth: width,
      screenHeight: 944,
      positionX: 0,
      positionY: 100,
    });
    await page.waitForTimeout(300);

    /** The checks of this page. Each one names what it wants. */
    const checks = [];
    const check = (ok, name, detail) => {
      checks.push({ ok, name, detail });
      if (!ok) failures.push(`${width} ${route}: ${name} (${detail})`);
    };

    const before = await page.evaluate(measure);

    // 1. The document does not scroll.
    check(
      before.docScrollHeight <= before.docClientHeight + 1,
      "the document is not scrollable",
      `scrollHeight=${before.docScrollHeight} clientHeight=${before.docClientHeight}`,
    );

    // The phone's state.
    await addUrlBarBand(page, URL_BAR_BAND);
    await page.waitForTimeout(100);
    const withBand = await page.evaluate(measure);
    check(
      withBand.bandHeight === URL_BAR_BAND,
      "the probe put the phone's state in place",
      `the band is ${withBand.bandHeight} tall`,
    );
    check(
      withBand.docScrollHeight <= withBand.docClientHeight + 1,
      "the document is not scrollable, even with the band",
      `scrollHeight=${withBand.docScrollHeight} clientHeight=${withBand.docClientHeight}`,
    );

    // 2. A finger on the header moves nothing.
    if (before.headerTop !== null) {
      await touchDrag(cdp, Math.round(width / 2), 28, -200);
      const afterDrag = await page.evaluate(measure);
      check(
        afterDrag.scrollY === 0 && afterDrag.docScrollTop === 0,
        "the document did not scroll when the header was dragged",
        `scrollY=${afterDrag.scrollY} docScrollTop=${afterDrag.docScrollTop}`,
      );
      check(
        afterDrag.headerTop !== null && Math.abs(afterDrag.headerTop) <= 1,
        "the header did not move when the header was dragged",
        `headerTop=${afterDrag.headerTop}`,
      );

      // The wheel on the header, the desktop's version of the same
      // gesture.
      await wheel(page, Math.round(width / 2), 28, 300);
      const afterWheel = await page.evaluate(measure);
      check(
        afterWheel.scrollY === 0 && afterWheel.docScrollTop === 0,
        "the document did not scroll when the wheel was over the header",
        `scrollY=${afterWheel.scrollY} docScrollTop=${afterWheel.docScrollTop}`,
      );
      check(
        afterWheel.headerTop !== null && Math.abs(afterWheel.headerTop) <= 1,
        "the header did not move when the wheel was over the header",
        `headerTop=${afterWheel.headerTop}`,
      );
    }

    // 3. The content column is the scroller.
    const scroller = await page.evaluate(() => {
      const content = document.querySelector("main");
      const element = content ?? document.querySelector("#root > div");
      if (!element) return null;
      const overflowY = getComputedStyle(element).overflowY;
      const scrollHeight = element.scrollHeight;
      const clientHeight = element.clientHeight;
      element.scrollTop = element.scrollHeight;
      return {
        name: element.tagName.toLowerCase(),
        overflowY,
        scrollHeight,
        clientHeight,
        scrollTop: element.scrollTop,
        hasMore: scrollHeight > clientHeight,
      };
    });
    check(scroller !== null, "the page has a scroll container", "no scroll container found");
    if (scroller) {
      check(
        scroller.overflowY === "auto" || scroller.overflowY === "scroll",
        "the content scrolls in its own container",
        `overflow-y=${scroller.overflowY}`,
      );
      if (scroller.hasMore) {
        check(
          scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 1,
          "the content scrolled to its end",
          `scrollTop=${scroller.scrollTop} scrollHeight=${scroller.scrollHeight} clientHeight=${scroller.clientHeight}`,
        );
      }
    }
    await page.waitForTimeout(150);
    const afterScroll = await page.evaluate(measure);

    // The last content is on the screen.
    if (afterScroll.lastContentBottom !== null && afterScroll.scrollerBottom !== null) {
      check(
        afterScroll.lastContentBottom <= afterScroll.scrollerBottom + 2,
        "the last content is inside the frame",
        `lastContentBottom=${afterScroll.lastContentBottom} scrollerBottom=${afterScroll.scrollerBottom}`,
      );
    }

    // 4. The frame did not move, and the header is still at the top.
    check(
      afterScroll.scrollY === 0 && afterScroll.docScrollTop === 0,
      "the document did not scroll while the content scrolled",
      `scrollY=${afterScroll.scrollY} docScrollTop=${afterScroll.docScrollTop}`,
    );
    if (before.headerTop !== null) {
      check(
        afterScroll.headerTop !== null && Math.abs(afterScroll.headerTop) <= 1,
        "the header is still at the top of the frame",
        `headerTop=${afterScroll.headerTop}`,
      );
    }

    await removeUrlBarBand(page);

    const failed = checks.filter((entry) => !entry.ok);
    const label = `${String(width).padStart(4)} ${route.padEnd(8)}`;
    console.log(
      `${label} layoutH=${before.innerHeight} visibleH=${before.visualHeight} ` +
        `doc=fixed (scrollH=${before.docScrollHeight} clientH=${before.docClientHeight}) ` +
        `frameH=${before.frameHeight} frameOverflow=${before.frameOverflow} ` +
        `scroller=${before.scrollerName} scrollH=${before.scrollerScrollHeight} clientH=${before.scrollerClientHeight}`,
    );
    console.log(
      `     band=${URL_BAR_BAND} -> the document is ${withBand.docScrollHeight} tall, ` +
        `the layout viewport is ${withBand.docClientHeight}: ` +
        `${withBand.docScrollTop === 0 && afterScroll.docScrollTop === 0 ? "the document did not scroll" : "THE DOCUMENT SCROLLED"}`,
    );    console.log(
      `     the content scrolled to ${scroller?.scrollTop ?? 0} of ${scroller?.scrollHeight ?? 0}, ` +
        `the header is at ${afterScroll.headerTop ?? "n/a"}`,
    );
    if (failed.length === 0) {
      console.log("     PASS");
    } else {
      for (const entry of failed) {
        console.log(`     FAIL ${entry.name}: ${entry.detail}`);
      }
    }
    await page.close();
  }
  await context.close();
}

await browser.close();

if (failures.length > 0) {
  console.error("");
  console.error(`FAIL: ${failures.length} check(s) failed:`);
  for (const failure of failures) console.error(`  - ${failure}`);
  process.exit(1);
}
console.log("");
console.log("PASS: the frame never scrolls, only the content does.");
