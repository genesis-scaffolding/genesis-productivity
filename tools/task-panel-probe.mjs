// The add task panel, driven in a real browser.
//
// The panel is an interaction, and a picture cannot tell you what an
// interaction did. This probe drives the real app in a real browser
// and asserts the outcomes:
//
//   1. the desktop button opens the panel and does not navigate,
//   2. the title field has the focus,
//   3. the panel's own submit creates exactly one task and closes,
//   4. escape closes the panel and creates nothing,
//   5. a click on the overlay closes the panel,
//   6. "Open the full page" goes to the page, with the parameters,
//   7. the frame did not move while the panel was open (ADR-039),
//   8. the phone's capture button still navigates to the page,
//   9. the project's panel carries the project,
//  10. the focus goes back to the button when the panel closes,
//  11. the content column keeps its place when the panel closes,
//  12. a failed save says so, and the toast is on top of the panel,
//  13. a modified click opens the page in a new tab, not the panel,
//  14. the run is clean: no console errors and no failed requests.
//
//   node tools/task-panel-probe.mjs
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
function checkClean(app, where, expected = []) {
  const problems = app.problems.filter(
    (problem) => !expected.some((text) => problem.includes(text)),
  );
  const reported = reportProblems(problems, where);
  check(!reported, `the run was clean: ${where}`, problems.slice(0, 3).join(" | "));
}

/** The panel, if it is on the screen. */
function panel(page) {
  return page.locator("[data-task-panel]");
}

/** Open the panel from the page's add task button. */
async function openPanel(page) {
  await page.getByRole("link", { name: "Add task" }).first().click();
  await page.waitForTimeout(400);
}

/**
 * Open the panel without moving the page.
 *
 * A real click scrolls the button into view first, and the button is
 * in the page header at the top of the content column: a real click
 * takes the reader's place away before the panel even opens. A
 * scripted click does not scroll.
 */
async function openPanelWithoutScrolling(page) {
  await page.evaluate(() => {
    const link = Array.from(document.querySelectorAll("a")).find(
      (element) => (element.textContent ?? "").trim() === "Add task",
    );
    if (!link) throw new Error("the add task button is missing");
    link.click();
  });
  await page.waitForTimeout(400);
}

/**
 * The element that has the focus.
 *
 * The text is what identifies it: the button says "Add task".
 */
function activeElement(page) {
  return page.evaluate(() => {
    const element = document.activeElement;
    if (!element) return null;
    return {
      tag: element.tagName,
      text: (element.textContent ?? "").trim(),
      href: element.getAttribute("href"),
    };
  });
}

/** Wait for the focus to land on the add task button. */
async function waitForButtonFocus(page) {
  try {
    await page.waitForFunction(
      () => (document.activeElement?.textContent ?? "").trim() === "Add task",
      undefined,
      { timeout: 3000 },
    );
    return true;
  } catch {
    return false;
  }
}

/**
 * The content column's scroll.
 *
 * The column is the scroller in this app (the frame never scrolls),
 * so its scrollTop is the reader's place on the page.
 */
function contentScroll(page) {
  return page.evaluate(() => document.querySelector("main")?.scrollTop ?? 0);
}

/** Put the content column at a place, so the place can be checked. */
async function scrollContent(page, top) {
  await page.evaluate((value) => {
    const main = document.querySelector("main");
    if (main) main.scrollTop = value;
  }, top);
  await page.waitForTimeout(150);
}

/** The titles of the tasks the API has. */
async function taskTitles(page) {
  return page.evaluate(async () => {
    const response = await fetch("/api/v1/productivity/tasks?limit=200");
    const body = await response.json();
    return body.items.map((task) => task.title);
  });
}

/** The first project the API has. */
async function firstProject(page) {
  return page.evaluate(async () => {
    const response = await fetch("/api/v1/productivity/projects?limit=1");
    const body = await response.json();
    return body.items[0] ?? null;
  });
}

// ---------------------------------------------------------------------------
// The desktop.
// ---------------------------------------------------------------------------

{
  console.log("1440 /tasks  the desktop panel");
  const app = await openApp({ route: "/tasks", width: 1440 });
  const page = app.page;

  const before = await taskTitles(page);
  const urlBefore = page.url();

  // The reader's place on the page. The content column is the
  // scroller, and the panel must leave it where it was.
  await scrollContent(page, 300);
  const scrollBefore = await contentScroll(page);
  check(scrollBefore === 300, "the content column is scrolled", `the column is at ${scrollBefore}`);

  // 1. The button opens the panel and does not navigate.
  //
  // The click is scripted, so the page does not move: the button is
  // in the page header at the top of the content column, and a real
  // click would scroll it into view and take the reader's place
  // away before the panel even opened.
  await openPanelWithoutScrolling(page);
  check(
    page.url() === urlBefore,
    "the URL did not change when the panel opened",
    `${urlBefore} -> ${page.url()}`,
  );
  check(
    (await panel(page).count()) === 1 && (await panel(page).isVisible()),
    "the panel is on the screen",
    "no [data-task-panel] element",
  );
  check(
    (await page.getByRole("dialog").count()) === 1,
    "the panel is a dialog",
    "no role=dialog element",
  );

  // The picture of the panel over the list.
  await shot(page, "1440-tasks-panel");

  // The panel at the phone's width: the window is resized while the
  // panel is open, so the panel must go full width and stay usable.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(400);
  const narrow = await page.evaluate(() => {
    const element = document.querySelector("[data-task-panel]");
    if (!element) return null;
    const box = element.getBoundingClientRect();
    return { width: Math.round(box.width), left: Math.round(box.left) };
  });
  check(
    narrow !== null && narrow.width === 390 && narrow.left === 0,
    "the panel goes full width when the window is resized",
    `the panel is ${narrow?.width} wide at ${narrow?.left}`,
  );
  await shot(page, "0390-tasks-panel");
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.waitForTimeout(400);

  // 2. The title field has the focus.
  const focused = await page.evaluate(() => document.activeElement?.id ?? "");
  check(focused === "task-form-title", "the title field has the focus", `focus is on "${focused}"`);

  // The scroll did not move while the panel was open.
  const scrollWhileOpen = await contentScroll(page);
  check(
    scrollWhileOpen === scrollBefore,
    "the content column did not scroll while the panel was open",
    `${scrollBefore} before, ${scrollWhileOpen} while open`,
  );

  // 7. The frame did not move while the panel was open.
  const frame = await page.evaluate(() => {
    const doc = document.scrollingElement ?? document.documentElement;
    const main = document.querySelector("main");
    return {
      docScrollTop: doc.scrollTop,
      docScrollLeft: doc.scrollLeft,
      mainScrollLeft: main?.scrollLeft ?? 0,
      mainScrollWidth: main?.scrollWidth ?? 0,
      mainClientWidth: main?.clientWidth ?? 0,
    };
  });
  check(
    frame.docScrollTop === 0 && frame.docScrollLeft === 0,
    "the document did not scroll while the panel was open",
    `top=${frame.docScrollTop} left=${frame.docScrollLeft}`,
  );
  check(
    frame.mainScrollLeft === 0 && frame.mainScrollWidth <= frame.mainClientWidth + 1,
    "the content column did not scroll sideways",
    `left=${frame.mainScrollLeft} ${frame.mainScrollWidth}/${frame.mainClientWidth}`,
  );

  // 3. The panel's own submit creates one task and closes the panel.
  const title = `The panel made this ${Date.now()}`;
  await page.getByLabel("Title").fill(title);
  await page.getByRole("button", { name: "Add task" }).last().click();
  await page.waitForTimeout(900);
  check(
    (await panel(page).count()) === 0,
    "the panel closed after the submit",
    "the panel is still on the screen",
  );
  const toast = await page.getByRole("status").first().textContent().catch(() => "");
  check(
    (toast ?? "").includes("Created:"),
    "the toast says the task was created",
    `the toast says "${toast}"`,
  );
  const after = await taskTitles(page);
  const created = after.filter((entry) => entry === title);
  check(
    created.length === 1,
    "exactly one task was created",
    `${created.length} tasks carry the title`,
  );
  check(
    after.length === before.length + 1,
    "the list grew by one task",
    `${before.length} tasks before, ${after.length} after`,
  );

  // The focus went back to the button, and the reader's place did
  // not move with it.
  const focusedAfterSave = await waitForButtonFocus(page);
  check(
    focusedAfterSave,
    "the focus went back to the button after the save",
    `the focus is on ${JSON.stringify(await activeElement(page))}`,
  );
  const scrollAfterSave = await contentScroll(page);
  check(
    scrollAfterSave === scrollBefore,
    "the content column kept its place after the save",
    `${scrollBefore} before, ${scrollAfterSave} after the save`,
  );

  // 4. Escape closes the panel and creates nothing.
  await scrollContent(page, 300);
  const scrollBeforeEscape = await contentScroll(page);
  const beforeEscape = await taskTitles(page);
  await openPanelWithoutScrolling(page);
  await page.getByLabel("Title").fill(`The escape made this ${Date.now()}`);
  await page.keyboard.press("Escape");
  await page.waitForTimeout(400);
  check(
    (await panel(page).count()) === 0,
    "escape closed the panel",
    "the panel is still on the screen",
  );
  const afterEscape = await taskTitles(page);
  check(
    afterEscape.length === beforeEscape.length,
    "escape created nothing",
    `${beforeEscape.length} tasks before, ${afterEscape.length} after`,
  );

  // 10. The focus went back to the button that opened the panel.
  const focusedAfterEscape = await waitForButtonFocus(page);
  check(
    focusedAfterEscape,
    "the focus went back to the button after escape",
    `the focus is on ${JSON.stringify(await activeElement(page))}`,
  );
  const scrollAfterEscape = await contentScroll(page);
  check(
    scrollAfterEscape === scrollBeforeEscape,
    "the content column kept its place after escape",
    `${scrollBeforeEscape} before, ${scrollAfterEscape} after escape`,
  );

  // 5. A click on the overlay closes the panel.
  await scrollContent(page, 300);
  const scrollBeforeClick = await contentScroll(page);
  await openPanelWithoutScrolling(page);
  await page.mouse.click(200, 400);
  await page.waitForTimeout(400);
  check(
    (await panel(page).count()) === 0,
    "a click outside the panel closed it",
    "the panel is still on the screen",
  );
  const focusedAfterClick = await waitForButtonFocus(page);
  check(
    focusedAfterClick,
    "the focus went back to the button after the click outside",
    `the focus is on ${JSON.stringify(await activeElement(page))}`,
  );
  const scrollAfterClick = await contentScroll(page);
  check(
    scrollAfterClick === scrollBeforeClick,
    "the content column kept its place after the click outside",
    `${scrollBeforeClick} before, ${scrollAfterClick} after the click`,
  );

  // 6. "Open the full page" goes to the page, with the parameters.
  await openPanel(page);
  const pageHref = await page.getByRole("link", { name: "Open the full page" }).getAttribute("href");
  check(
    (pageHref ?? "").startsWith("/tasks/new?"),
    "the panel's link points at the page",
    `the link is "${pageHref}"`,
  );
  check(
    (pageHref ?? "").includes("returnTo="),
    "the panel's link carries the returnTo",
    `the link is "${pageHref}"`,
  );
  await page.getByRole("link", { name: "Open the full page" }).click();
  await page.waitForTimeout(700);
  await shot(page, "1440-tasks-full-page");
  check(
    new URL(page.url()).pathname === "/tasks/new",
    "the link went to the page",
    `the URL is ${page.url()}`,
  );
  check(
    new URL(page.url()).searchParams.get("returnTo")?.startsWith("/tasks") ?? false,
    "the page carries the returnTo",
    `the URL is ${page.url()}`,
  );

  // 12. A modified click opens the page in a new tab, not the panel.
  await page.goto(`${new URL(page.url()).origin}/tasks`, { waitUntil: "networkidle" });
  await page.waitForTimeout(400);
  const opened = app.context.waitForEvent("page");
  await page
    .getByRole("link", { name: "Add task" })
    .first()
    .click({ modifiers: ["ControlOrMeta"] });
  const tab = await opened;
  await tab.waitForLoadState("domcontentloaded");
  check(
    new URL(tab.url()).pathname === "/tasks/new",
    "a modified click opened the page in a new tab",
    `the new tab is at ${tab.url()}`,
  );
  check(
    (await panel(page).count()) === 0,
    "a modified click did not open the panel",
    "the panel is on the screen",
  );
  await tab.close();

  checkClean(app, "the desktop panel");
  await app.close();
}

// ---------------------------------------------------------------------------
// The phone.
// ---------------------------------------------------------------------------

{
  console.log(" 390 /tasks  the phone's path");
  const app = await openApp({ route: "/tasks", width: 390, touch: true });
  const page = app.page;

  const urlBefore = page.url();
  await page.getByRole("button", { name: "Add a task" }).click();
  await page.waitForTimeout(700);
  const url = new URL(page.url());
  check(
    url.pathname === "/tasks/new",
    "the capture button goes to the page",
    `the URL is ${page.url()}`,
  );
  check(
    (url.searchParams.get("returnTo") ?? "").startsWith("/tasks"),
    "the page carries the returnTo",
    `the URL is ${page.url()}`,
  );
  check(
    urlBefore !== page.url(),
    "the phone navigated",
    "the URL did not change",
  );

  checkClean(app, "the phone's path");
  await app.close();
}

// ---------------------------------------------------------------------------
// The failed save.
// ---------------------------------------------------------------------------

{
  console.log("1440 /tasks  the failed save");
  const app = await openApp({ route: "/tasks", width: 1440 });
  const page = app.page;

  // The API refuses the create. The panel stays open, and the reader
  // must be told: the toast is the only word they get.
  await page.route("**/api/v1/productivity/tasks", async (route) => {
    if (route.request().method() === "POST") {
      await route.fulfill({
        status: 500,
        contentType: "application/json",
        body: JSON.stringify({ detail: "The task was not saved." }),
      });
      return;
    }
    await route.continue();
  });

  await openPanel(page);
  await page.getByLabel("Title").fill(`The failed save ${Date.now()}`);
  await page.getByRole("button", { name: "Add task" }).last().click();
  await page.waitForTimeout(900);

  check(
    (await panel(page).count()) === 1,
    "the panel stayed open after the failed save",
    "the panel closed",
  );

  // The toast is marked `aria-hidden` while a modal is open, so the
  // role selector cannot see it. The CSS selector can.
  const error = page.locator('[role="status"]').filter({ hasText: "The task was not saved." });
  check(
    (await error.count()) === 1 && (await error.isVisible()),
    "the toast says the task was not saved",
    `the toasts are ${JSON.stringify(await page.locator('[role="status"]').allTextContents())}`,
  );

  // The panel says it too, where the reader is looking, and in a
  // place a screen reader announces.
  const alert = page.getByRole("alert");
  check(
    (await alert.count()) === 1 &&
      (await alert.textContent())?.includes("The task was not saved.") === true,
    "the panel says the task was not saved",
    `the alerts are ${JSON.stringify(await page.getByRole("alert").allTextContents())}`,
  );

  // The toast must be on top of the panel: the panel's own footer is
  // under the toast, and the toast is what the reader has to read.
  const onTop = await page.evaluate(() => {
    const toast = document.querySelector('[role="status"]');
    if (!toast) return { found: false };
    const box = toast.getBoundingClientRect();
    const x = box.left + box.width / 2;
    const y = box.top + box.height / 2;
    const element = document.elementFromPoint(x, y);
    return {
      found: true,
      x: Math.round(x),
      y: Math.round(y),
      tag: element?.tagName ?? null,
      inToast: element ? toast.contains(element) : false,
      text: (element?.textContent ?? "").trim().slice(0, 40),
    };
  });
  check(
    onTop.found && onTop.inToast,
    "the toast is on top of the panel",
    JSON.stringify(onTop),
  );
  await shot(page, "1440-tasks-panel-error");

  // The refused create is the only 500 in this run, and the run
  // asked for it. The browser logs it as a console error as well.
  checkClean(app, "the failed save", ["http 500", "Failed to load resource"]);
  await app.close();
}

// ---------------------------------------------------------------------------
// The project.
// ---------------------------------------------------------------------------

{
  console.log("1440 /projects  the project's panel");
  const app = await openApp({ route: "/projects", width: 1440 });
  const page = app.page;

  const project = await firstProject(page);
  if (!project) {
    check(false, "the dev instance has a project", "the API returned no project");
  } else {
    await page.goto(`${new URL(page.url()).origin}/projects/${project.uid}`, {
      waitUntil: "networkidle",
    });
    await page.waitForTimeout(600);
    await shot(page, "1440-project-detail");
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(400);
    await shot(page, "0390-project-detail");
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.waitForTimeout(400);

    await openPanel(page);
    check(
      (await panel(page).count()) === 1,
      "the panel opened over the project",
      "no [data-task-panel] element",
    );
    await shot(page, "1440-project-detail-panel");

    const selected = await page
      .getByLabel("Project")
      .evaluate((element) => element.value);
    check(
      selected === project.uid,
      "the project's panel has the project picked",
      `the select holds "${selected}", the project is "${project.uid}"`,
    );

    const pageHref = await page.getByRole("link", { name: "Open the full page" }).getAttribute("href");
    check(
      (pageHref ?? "").includes(`project=${project.uid}`),
      "the link carries the project",
      `the link is "${pageHref}"`,
    );
    const returnTo = new URL(pageHref ?? "", "http://x").searchParams.get("returnTo") ?? "";
    check(
      returnTo.startsWith(`/projects/${project.uid}`),
      "the link carries the returnTo",
      `the returnTo is "${returnTo}"`,
    );
  }

  checkClean(app, "the project's panel");
  await app.close();
}

if (failures.length > 0) {
  console.error("");
  console.error(`FAIL: ${failures.length} check(s) failed:`);
  for (const failure of failures) console.error(`  - ${failure}`);
  process.exit(1);
}
console.log("");
console.log("PASS: the panel opens, saves, closes and links to the page; the phone still navigates.");
