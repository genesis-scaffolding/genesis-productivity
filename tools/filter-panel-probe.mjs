// The filter panel of the task list, driven in a real browser.
//
// The panel is the filter surface of the task list, and it is
// taller than the room a popover has on a short screen. The rows at
// the end of it were below the fold and could not be reached at all:
// the "Clear all the filters" button could not be pressed. The
// popover therefore carries a budget and a scroll, and this probe
// says so in a real browser:
//
//   1. the popover opens,
//   2. the popover fits the screen: its bottom is not below the fold,
//   3. the presence filters ("With project", "No project") and the
//      recurrence filters ("In a series", "Not in a series") can be
//      reached and pressed,
//   4. the button that clears the filters can be pressed, and the
//      press lands: the list loses its filters,
//   5. the run is clean: no console errors and no failed requests.
//
//   node tools/filter-panel-probe.mjs
//
// It exits non-zero and names the check that failed.

import { mkdirSync } from "node:fs";
import { join } from "node:path";

import { openApp, reportProblems } from "./browser.mjs";

const failures = [];

/** Where the pictures go. The screenshot harness uses the same place. */
const outDir = process.env.GENESIS_DEV_SHOTS ?? ".dev/screens";
mkdirSync(outDir, { recursive: true });

/** Take a picture of the app as it is now. */
async function shot(page, name) {
  const file = join(outDir, `${name}.png`);
  await page.screenshot({ path: file, fullPage: false });
  console.log(`     pic  ${file}`);
}

/** One check. A failure is recorded and named. */
function check(ok, name, detail) {
  if (ok) {
    console.log(`     ok   ${name}`);
    return;
  }
  failures.push(`${name} (${detail})`);
  console.log(`     FAIL ${name}: ${detail}`);
}

/**
 * The run was clean.
 *
 * The harness collects the console errors and the failed requests.
 * A page that had an error in it is not a clean page, even if it
 * looked right.
 */
function checkClean(app, where) {
  const reported = reportProblems(app.problems, where);
  check(!reported, `the run was clean: ${where}`, app.problems.slice(0, 3).join(" | "));
}

/** The popover of the filter button. */
function popover(page) {
  return page.locator("[data-slot=popover-content]");
}

/** Open the filter panel of the task list. */
async function openPanel(page) {
  await page.getByRole("button", { name: /^Filters/ }).first().click();
  await page.waitForTimeout(400);
}

/**
 * The box of an element, in the page's own coordinates.
 *
 * The numbers say where the element is, and the viewport says how
 * much of it the reader can see.
 */
async function boxOf(page, locator) {
  return locator.evaluate((element) => {
    const box = element.getBoundingClientRect();
    return {
      top: Math.round(box.top),
      bottom: Math.round(box.bottom),
      height: Math.round(box.height),
    };
  });
}

/**
 * Can the reader reach the control?
 *
 * The control is scrolled into the view first: the popover scrolls,
 * and a control that is below the fold is reachable by scrolling,
 * not by being on the screen. The check is that after the scroll the
 * control is inside the viewport.
 */
async function reachable(page, name) {
  const control = page.getByRole("button", { name, exact: true });
  if ((await control.count()) === 0) return { found: false, visible: false };
  await control.scrollIntoViewIfNeeded();
  await page.waitForTimeout(150);
  const box = await boxOf(page, control);
  const viewport = page.viewportSize();
  const visible = box.top >= 0 && box.bottom <= (viewport?.height ?? 0) + 1;
  return { found: true, visible, box };
}

// ---------------------------------------------------------------------------
// The desktop, at the two widths where the panel does not fit.
// ---------------------------------------------------------------------------

for (const [width, height] of [
  [1440, 900],
  [1280, 720],
]) {
  console.log(`${String(width).padStart(4)} /tasks  the filter panel`);

  const app = await openApp({ route: "/tasks", width, height });
  const page = app.page;

  await openPanel(page);

  const panel = popover(page);
  check((await panel.count()) === 1, "the popover opened", "no [data-slot=popover-content]");

  // The popover fits the screen: its bottom is not below the fold.
  const popoverBox = await boxOf(page, panel);
  check(
    popoverBox.bottom <= height + 1 && popoverBox.top >= 0,
    "the popover fits the screen",
    `the popover is from ${popoverBox.top} to ${popoverBox.bottom}, the screen is ${height} tall`,
  );

  // The panel that does not fit scrolls inside the popover: the box
  // is a scroll container, so the rows at the end of it are one
  // scroll away.
  const scroll = await panel.evaluate((element) => ({
    scrollHeight: element.scrollHeight,
    clientHeight: element.clientHeight,
    overflowY: getComputedStyle(element).overflowY,
  }));
  check(
    scroll.scrollHeight <= scroll.clientHeight + 1 ||
      scroll.overflowY === "auto" ||
      scroll.overflowY === "scroll",
    "the panel that does not fit scrolls inside the popover",
    `the content is ${scroll.scrollHeight} tall, the box is ${scroll.clientHeight}, the overflow is ${scroll.overflowY}`,
  );

  // The new controls are on the screen, one scroll away.
  for (const name of ["With project", "No project", "In a series", "Not in a series"]) {
    const reach = await reachable(page, name);
    check(reach.found && reach.visible, `the "${name}" row can be reached`, JSON.stringify(reach));
  }

  // The picture of the open panel, at the top of it.
  await panel.evaluate((element) => {
    element.scrollTop = 0;
  });
  await page.waitForTimeout(150);
  await shot(page, `${width}-tasks-filters`);

  // The button at the end of the panel can be pressed, and the press
  // lands: the list loses its filters.
  const clear = page.getByRole("button", { name: "Clear all the filters" });
  await clear.scrollIntoViewIfNeeded();
  await page.waitForTimeout(150);
  const clearBox = await boxOf(page, clear);
  check(
    clearBox.top >= 0 && clearBox.bottom <= height + 1,
    "the button that clears the filters can be reached",
    `the button is from ${clearBox.top} to ${clearBox.bottom}, the screen is ${height} tall`,
  );

  // The picture of the open panel, at the end of it: the new rows
  // and the button that clears the filters.
  await shot(page, `${width}-tasks-filters-end`);

  await clear.click();
  await page.waitForTimeout(500);
  const url = new URL(page.url());
  check(
    url.searchParams.get("status") === "all",
    "the press on the clear button landed",
    `the URL is ${page.url()}`,
  );

  checkClean(app, "the filter panel");
  await app.close();
}

if (failures.length > 0) {
  console.error("");
  console.error(`FAIL: ${failures.length} check(s) failed:`);
  for (const failure of failures) console.error(`  - ${failure}`);
  process.exit(1);
}
console.log("");
console.log("PASS: the panel fits the screen, every filter is reachable, and the clear button lands.");
