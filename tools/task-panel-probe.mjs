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
//  14. the run is clean: no console errors and no failed requests,
//  15. the calendar's day button opens the panel with the day assigned,
//  16. the calendar's appointment button opens the panel with the day
//      scheduled at 09:00,
//  17. the calendar's buttons are on the screen on the phone, and they
//      go to the page with the day carried,
//  18. the new appointment lands in the day's Appointments box, without
//      a reload,
//  19. the rescheduled appointment is in the new day's Appointments box,
//      and gone from the old one,
//  20. the deleted appointment is gone from the day's Appointments box.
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
 * The page's own add task button, the one that carries a context.
 *
 * The top bar always carries a global "Add task" link, so a probe
 * that wants the project's own button, or the calendar's day button,
 * has to name the button it means. The context is in the href.
 */
function contextualAddLink(page, parameter) {
  return page.locator(`a[href^="/tasks/new?${parameter}="]`);
}

/**
 * Is the title in the day's Appointments box?
 *
 * The box is named by its own attribute, so the check says which box
 * it means. The wait is the point: the box has to fill itself while
 * the page stands still, without a reload.
 */
async function waitForAppointment(page, day, title) {
  const box = page.locator(`[data-day="${day}"] [data-box="appointments"]`);
  const deadline = Date.now() + 6000;
  while (Date.now() < deadline) {
    const text = await box.textContent().catch(() => "");
    if ((text ?? "").includes(title)) return true;
    await page.waitForTimeout(200);
  }
  return false;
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
// The calendar's event list.
// ---------------------------------------------------------------------------

/**
 * The window the event list stays fresh for.
 *
 * It is the app's own staleTime (the calendar reads the event list
 * with a five second window). A round trip longer than that refetches
 * the list whatever the code does, so a check that took longer would
 * prove nothing.
 */
const EVENT_WINDOW_MS = 5000;

/**
 * The event list the calendar asked for.
 *
 * The event list is a cache of its own, and the calendar's day cards
 * are fed by it. So a check has to know when the last answer came:
 * that is the moment the cached list starts to go stale.
 */
function watchEventList(page) {
  const seen = { count: 0, last: 0 };
  page.on("response", (response) => {
    if (!response.url().includes("/api/v1/productivity/events")) return;
    seen.count += 1;
    seen.last = Date.now();
  });
  return seen;
}

/** The task the API has with this title. */
async function taskByTitle(page, title) {
  return page.evaluate(async (text) => {
    const response = await fetch("/api/v1/productivity/tasks?limit=200");
    const body = await response.json();
    return body.items.find((task) => task.title === text) ?? null;
  }, title);
}

/**
 * The Monday of the week an instant is on.
 *
 * The calendar's week is the browser's week, so the arithmetic is
 * done in the browser, where the timezone is the app's timezone.
 */
async function weekOfInstant(page, instant) {
  return page.evaluate((value) => {
    const iso = (date) =>
      `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
    const date = new Date(value);
    const monday = new Date(date.getFullYear(), date.getMonth(), date.getDate());
    const weekday = monday.getDay();
    monday.setDate(monday.getDate() + (weekday === 0 ? -6 : 1 - weekday));
    return iso(monday);
  }, instant);
}

/** The days the calendar has on the screen. */
async function daysOnScreen(page) {
  return page.evaluate(() =>
    Array.from(document.querySelectorAll("[data-day]")).map((section) =>
      section.getAttribute("data-day"),
    ),
  );
}

/** The day whose Appointments box carries the title. */
async function dayOfAppointment(page, title) {
  return page.evaluate((text) => {
    for (const section of Array.from(document.querySelectorAll("[data-day]"))) {
      const box = section.querySelector('[data-box="appointments"]');
      if (box && (box.textContent ?? "").includes(text)) {
        return section.getAttribute("data-day");
      }
    }
    return null;
  }, title);
}

/**
 * Is the title in the Appointments box of the day?
 *
 * Null when the box is not on the screen: the calendar is still on
 * its way there, and a box that is not there says nothing about the
 * appointment.
 */
async function appointmentInBox(page, day, title) {
  return page.evaluate(
    ({ wanted, text }) => {
      const box = document.querySelector(`[data-day="${wanted}"] [data-box="appointments"]`);
      if (!box) return null;
      return (box.textContent ?? "").includes(text);
    },
    { wanted: day, text: title },
  );
}

/**
 * Wait for the title to be, or to stop being, in the day's box.
 *
 * The box has to be on the screen first: the calendar draws its day
 * cards when the event list answers, and a box that is not there yet
 * carries nothing.
 */
async function waitForAppointmentIn(page, day, title, want) {
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline) {
    const there = await appointmentInBox(page, day, title);
    if (there !== null && there === want) return true;
    await page.waitForTimeout(150);
  }
  const there = await appointmentInBox(page, day, title);
  return there !== null && there === want;
}

/**
 * The app was not reloaded on the way back.
 *
 * The marker lives on the window, so a reload takes it away. The
 * caches live in the app, so a reloaded app has none of them: the
 * check would pass without the fix, and prove nothing.
 */
async function markApp(page) {
  await page.evaluate(() => {
    window.__probeMarker = "kept";
  });
}

async function appWasNotReloaded(page) {
  return page.evaluate(() => window.__probeMarker === "kept");
}

/**
 * The way back to the calendar.
 *
 * The browser's way back, until the calendar is on the screen. The
 * save replaced the edit page's entry with the task's own, so the
 * first way back lands on the task again.
 */
async function goBackToCalendar(page) {
  for (let step = 0; step < 4; step += 1) {
    try {
      await page.goBack();
    } catch {
      return false;
    }
    await page.waitForTimeout(250);
    if (new URL(page.url()).pathname === "/calendar") return true;
  }
  return false;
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

    // The project's own add task button, the one in the task section.
    // The top bar's global button is a different button.
    await contextualAddLink(page, "project").first().click();
    await page.waitForTimeout(400);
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

// ---------------------------------------------------------------------------
// The calendar's buttons.
// ---------------------------------------------------------------------------

{
  console.log("1440 /calendar  the calendar's buttons");
  const app = await openApp({ route: "/calendar", width: 1440 });
  const page = app.page;

  // The day's own add task button: the one that carries the day.
  const taskLink = contextualAddLink(page, "assigned").first();
  const taskHref = (await taskLink.getAttribute("href")) ?? "";
  const assigned = new URL(taskHref, "http://x").searchParams.get("assigned") ?? "";
  check(
    /^\d{4}-\d{2}-\d{2}$/.test(assigned),
    "the day's add task button carries the day",
    `the link is "${taskHref}"`,
  );
  const taskReturnTo = new URL(taskHref, "http://x").searchParams.get("returnTo") ?? "";
  check(
    taskReturnTo.startsWith("/calendar"),
    "the day's add task button carries the way back",
    `the returnTo is "${taskReturnTo}"`,
  );

  // The panel opens with the day in the Assigned field, and the
  // Scheduled field is empty: the task is assigned to the day, it is
  // not an appointment.
  await taskLink.click();
  await page.waitForTimeout(400);
  check(
    (await panel(page).count()) === 1,
    "the panel opened over the calendar",
    "no [data-task-panel] element",
  );
  const assignedValue = await page.getByLabel("Assigned").evaluate((element) => element.value);
  check(
    assignedValue === assigned,
    "the panel's Assigned field holds the day",
    `the field holds "${assignedValue}", the day is "${assigned}"`,
  );
  const scheduledValue = await page.getByLabel("Scheduled").evaluate((element) => element.value);
  check(
    scheduledValue === "",
    "the panel's Scheduled field is empty",
    `the field holds "${scheduledValue}"`,
  );
  await shot(page, "1440-calendar-panel");
  await page.keyboard.press("Escape");
  await page.waitForTimeout(400);

  // The day's appointment button: the same day, at the default hour.
  const appointmentLink = contextualAddLink(page, "scheduled").first();
  const appointmentHref = (await appointmentLink.getAttribute("href")) ?? "";
  const scheduled = new URL(appointmentHref, "http://x").searchParams.get("scheduled") ?? "";
  check(
    scheduled.endsWith("T09:00"),
    "the day's add appointment button carries the day at 09:00",
    `the link is "${appointmentHref}"`,
  );

  await appointmentLink.click();
  await page.waitForTimeout(400);
  const scheduledMoment = await page.getByLabel("Scheduled").evaluate((element) => element.value);
  check(
    scheduledMoment === scheduled,
    "the panel's Scheduled field holds the moment",
    `the field holds "${scheduledMoment}", the moment is "${scheduled}"`,
  );
  const assignedEmpty = await page.getByLabel("Assigned").evaluate((element) => element.value);
  check(
    assignedEmpty === "",
    "the panel's Assigned field is empty",
    `the field holds "${assignedEmpty}"`,
  );
  await shot(page, "1440-calendar-appointment-panel");
  await page.keyboard.press("Escape");
  await page.waitForTimeout(400);

  checkClean(app, "the calendar's buttons");
  await app.close();
}

// ---------------------------------------------------------------------------
// The calendar's buttons on the phone.
// ---------------------------------------------------------------------------

{
  console.log(" 390 /calendar  the calendar's buttons on the phone");
  const app = await openApp({ route: "/calendar", width: 390, touch: true });
  const page = app.page;

  // The buttons carry the day they were pressed on, so they are on
  // the screen at every width.
  const taskLink = contextualAddLink(page, "assigned").first();
  check(await taskLink.isVisible(), "the day's add task button is on the screen", "the button is hidden");
  const taskHref = (await taskLink.getAttribute("href")) ?? "";
  const assigned = new URL(taskHref, "http://x").searchParams.get("assigned") ?? "";

  await taskLink.click();
  await page.waitForTimeout(700);
  const url = new URL(page.url());
  check(url.pathname === "/tasks/new", "the button goes to the page", `the URL is ${page.url()}`);
  check(
    url.searchParams.get("assigned") === assigned,
    "the page carries the day",
    `the URL is ${page.url()}`,
  );
  const value = await page.getByLabel("Assigned").evaluate((element) => element.value);
  check(value === assigned, "the page's Assigned field holds the day", `the field holds "${value}"`);
  await shot(page, "0390-calendar-new-task");

  checkClean(app, "the calendar's buttons on the phone");
  await app.close();
}

// ---------------------------------------------------------------------------
// The appointment lands in the box it was created from.
// ---------------------------------------------------------------------------

{
  console.log("1440 /calendar  the new appointment lands in the day's box");
  const app = await openApp({ route: "/calendar", width: 1440 });
  const page = app.page;

  // The first day's appointment button. The day it carries is the
  // day the appointment belongs to.
  const link = contextualAddLink(page, "scheduled").first();
  const href = (await link.getAttribute("href")) ?? "";
  const day = (new URL(href, "http://x").searchParams.get("scheduled") ?? "").slice(0, 10);

  await link.click();
  await page.waitForTimeout(400);
  check(
    (await panel(page).count()) === 1,
    "the panel opened over the calendar",
    "no [data-task-panel] element",
  );

  const title = `The appointment made this ${Date.now()}`;
  await page.getByLabel("Title").fill(title);
  await page.getByRole("button", { name: "Add task" }).last().click();
  await page.waitForTimeout(900);

  // The appointment is in the day's Appointments box, and the page
  // was never reloaded: the create invalidated the event list, so
  // the box the reader pressed the button in shows the new
  // appointment.
  const shown = await waitForAppointment(page, day, title);
  check(
    shown,
    "the new appointment is in the day's Appointments box",
    "the box does not carry the title",
  );
  await shot(page, "1440-calendar-appointment-created");

  checkClean(app, "the new appointment lands in the day's box");
  await app.close();
}

// ---------------------------------------------------------------------------
// The rescheduled appointment moves between the days.
// ---------------------------------------------------------------------------

{
  console.log("1440 /calendar  the rescheduled appointment moves between the days");
  const app = await openApp({ route: "/calendar", width: 1440 });
  const page = app.page;
  const events = watchEventList(page);

  // The fixture's scheduled task is an appointment: it keeps a shadow
  // VEVENT, and the calendar's day cards carry it.
  const task = await taskByTitle(page, "A task with a scheduled start");
  check(
    task !== null && Boolean(task.scheduled_start),
    "the dev instance has a scheduled task",
    "the API has no scheduled task titled \"A task with a scheduled start\"",
  );

  if (task) {
    const title = task.title;
    const monday = await weekOfInstant(page, task.scheduled_start);

    // The calendar, on the week the appointment is on.
    await page.goto(`${new URL(page.url()).origin}/calendar?week=${monday}`, {
      waitUntil: "networkidle",
    });
    await page.waitForTimeout(400);

    const days = await daysOnScreen(page);
    const oldDay = await dayOfAppointment(page, title);
    check(
      oldDay !== null,
      "the appointment is in the Appointments box of its day",
      "no day card carries the appointment",
    );
    const newDay = days.find((day) => day !== oldDay) ?? null;
    check(
      newDay !== null,
      "the week has another day to move the appointment to",
      `the days are ${days.join(", ")}`,
    );

    if (oldDay !== null && newDay !== null) {
      // The appointment links to its task, and the task's page holds
      // the form.
      await page
        .locator(`[data-day="${oldDay}"] [data-box="appointments"]`)
        .getByRole("link", { name: title })
        .click();
      await page.waitForURL((url) => /^\/tasks\/[^/]+$/.test(url.pathname));
      await page.getByRole("link", { name: "Edit" }).click();
      await page.waitForURL((url) => url.pathname.endsWith("/edit"));

      // The Scheduled field to another day of the same week.
      await page.getByLabel("Scheduled").fill(`${newDay}T09:30`);
      await page.getByRole("button", { name: "Save" }).click();
      await page.waitForURL((url) => /^\/tasks\/[^/]+$/.test(url.pathname));

      // Back to the calendar the way the reader came: the browser's
      // way back, so the app and its caches are still there.
      await markApp(page);
      const lastFetch = events.last;
      const back = await goBackToCalendar(page);
      const roundTrip = Date.now() - lastFetch;

      check(back, "the way back lands on the calendar", `the URL is ${page.url()}`);
      check(
        await appWasNotReloaded(page),
        "the app was not reloaded on the way back to the calendar",
        "the app was reloaded, so the check would prove nothing",
      );
      check(
        new URL(page.url()).searchParams.get("week") === monday,
        "the calendar is on the appointment's week",
        `the week is ${new URL(page.url()).searchParams.get("week")}, the appointment's is ${monday}`,
      );
      check(
        roundTrip < EVENT_WINDOW_MS,
        "the round trip is inside the event list's window",
        `the round trip took ${roundTrip}ms`,
      );
      console.log(`     time ${roundTrip}ms round trip, the event list is fresh for ${EVENT_WINDOW_MS}ms`);

      const moved = await waitForAppointmentIn(page, newDay, title, true);
      check(
        moved,
        "the appointment is in the new day's Appointments box",
        "the new day's box does not carry the title",
      );
      const left = await waitForAppointmentIn(page, oldDay, title, false);
      check(
        left,
        "the appointment is gone from the old day's Appointments box",
        "the old day's box still carries the title",
      );
      await shot(page, "1440-calendar-appointment-moved");
    }
  }

  checkClean(app, "the rescheduled appointment moves between the days");
  await app.close();
}

// ---------------------------------------------------------------------------
// The deleted appointment leaves the day's box.
// ---------------------------------------------------------------------------

{
  console.log("1440 /calendar  the deleted appointment leaves the day's box");
  const app = await openApp({ route: "/calendar", width: 1440 });
  const page = app.page;
  const events = watchEventList(page);

  // The day's own appointment button: the day it carries is the day
  // the appointment belongs to.
  const link = contextualAddLink(page, "scheduled").first();
  const href = (await link.getAttribute("href")) ?? "";
  const day = (new URL(href, "http://x").searchParams.get("scheduled") ?? "").slice(0, 10);

  await link.click();
  await page.waitForTimeout(400);
  check(
    (await panel(page).count()) === 1,
    "the panel opened over the calendar",
    "no [data-task-panel] element",
  );

  const title = `The appointment made this ${Date.now()}`;
  await page.getByLabel("Title").fill(title);
  await page.getByRole("button", { name: "Add task" }).last().click();
  await page.waitForTimeout(900);

  const shown = await waitForAppointment(page, day, title);
  check(
    shown,
    "the new appointment is in the day's Appointments box",
    "the box does not carry the title",
  );

  // The appointment links to its task, and the task's page holds the
  // delete.
  const taskLink = page
    .locator(`[data-day="${day}"] [data-box="appointments"]`)
    .getByRole("link", { name: title });
  const taskHref = (await taskLink.getAttribute("href")) ?? "";
  await taskLink.click();
  await page.waitForURL((url) => /^\/tasks\/[^/]+$/.test(url.pathname));

  await page.getByRole("button", { name: "Delete" }).first().click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Delete" }).click();
  await page.waitForURL((url) => url.pathname === "/tasks");

  // Back to the calendar, through the app's own navigation: the app
  // and its caches are still there.
  await markApp(page);
  const lastFetch = events.last;
  await page
    .getByRole("navigation", { name: "Main" })
    .getByRole("link", { name: "Calendar" })
    .first()
    .click();
  await page.waitForURL((url) => url.pathname === "/calendar");
  const roundTrip = Date.now() - lastFetch;

  check(
    await appWasNotReloaded(page),
    "the app was not reloaded on the way back to the calendar",
    "the app was reloaded, so the check would prove nothing",
  );
  check(
    roundTrip < EVENT_WINDOW_MS,
    "the round trip is inside the event list's window",
    `the round trip took ${roundTrip}ms`,
  );
  console.log(`     time ${roundTrip}ms round trip, the event list is fresh for ${EVENT_WINDOW_MS}ms`);

  const gone = await waitForAppointmentIn(page, day, title, false);
  check(
    gone,
    "the deleted appointment is gone from the day's Appointments box",
    "the box still carries the title",
  );
  await shot(page, "1440-calendar-appointment-deleted");

  // The app asks for the task it just deleted: the delete
  // invalidates the task list, and the detail of the task that is
  // gone answers 404. That is the app's own doing, and the check
  // above is about the calendar.
  checkClean(app, "the deleted appointment leaves the day's box", [
    `${new URL(page.url()).origin}/api/v1/productivity${taskHref}`,
    "Failed to load resource",
  ]);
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
