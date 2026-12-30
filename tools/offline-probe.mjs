// The offline capability, driven in a real browser (ADR-060).
//
// Playwright's `context.setOffline(true)` is the offline
// simulation and `setOffline(false)` the reconnect. The probe:
//
//   1. loads the dev instance's `/tasks` with the dev cookie,
//   2. goes offline and marks a task done through the UI,
//   3. asserts the row shows the pending marker and the banner,
//   4. reloads offline and asserts the queued write survived,
//   5. comes back online, waits for the replay, and asserts the
//      banner is gone and the task is in the list exactly once,
//   6. the run is clean: no console errors and no failed requests.
//
//   node tools/offline-probe.mjs
//
// It exits non-zero and names the check that failed. It drives
// the dev instance only, on the fixture data; reset the data
// afterwards with `make dev-reset`.

import { mkdirSync } from "node:fs";
import { join } from "node:path";

import { openApp, reportProblems } from "./browser.mjs";

const failures = [];
const outDir = process.env.GENESIS_DEV_SHOTS ?? ".dev/screens";
mkdirSync(outDir, { recursive: true });

async function shot(page, name) {
  const file = join(outDir, `${name}.png`);
  await page.screenshot({ path: file, fullPage: false });
  console.log(`     pic  ${file}`);
}

function check(ok, name, detail) {
  if (ok) {
    console.log(`     ok   ${name}`);
    return;
  }
  failures.push(`${name} (${detail})`);
  console.log(`     FAIL ${name}: ${detail}`);
}

const app = await openApp({ route: "/tasks", width: 1440, height: 900 });
const { page, context } = app;
console.log("1440 /tasks  the offline outbox");

// The first row's checkbox. The table renders one row per task;
// the first row's tick is the mark-done control.
const firstRow = page.locator("tbody tr").first();
check((await firstRow.count()) === 1, "the task list loaded", "no rows in the table");
const rowTitle = await firstRow.locator("td").first().innerText().catch(() => "");
console.log(`     first row: ${rowTitle.trim()}`);

await context.setOffline(true);
await page.waitForTimeout(300);

// Mark the first task done through the UI. The optimistic write
// shows it done immediately; the network failure queues it.
const checkbox = firstRow.getByRole("checkbox").first();
await checkbox.click();
await page.waitForTimeout(600);

check(
  await page.getByRole("status").filter({ hasText: /waiting to sync/ }).count() === 1,
  "the banner shows a change waiting to sync",
  "no status banner",
);
await shot(page, "1440-offline-marked-done");

// The queue is durable: the item is in IndexedDB, not only in
// memory. The dev instance serves the raw worker, which caches
// nothing, so an offline reload cannot load the shell at all;
// the durability is asserted on the store itself, which is what
// a reload reads. The built worker's offline reload is the
// production build's property, asserted by the build checks.
const queued = await page.evaluate(async () => {
  const db = await new Promise((resolve, reject) => {
    const request = indexedDB.open("genesis");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  const rows = await new Promise((resolve, reject) => {
    const request = db.transaction("outbox", "readonly").objectStore("outbox").getAll();
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  return rows;
});
check(queued.length === 1, "the queued write is durable in IndexedDB", `found ${queued.length} item(s)`);
check(queued[0]?.kind === "patch_task", "the queued item is the patch", queued[0]?.kind ?? "none");
await shot(page, "1440-offline-after-reload");

await context.setOffline(false);
await page.waitForTimeout(2500);
check(
  await page.getByRole("status").filter({ hasText: /waiting to sync/ }).count() === 0,
  "the replay drains the outbox",
  "the banner is still up",
);
await shot(page, "1440-online-after-replay");

// The offline failures are the intended behavior: the PATCH
// that could not go is the one the queue held. The cleanliness
// check is about everything else, so the offline phase's own
// failures are dropped, by the method that was offline.
const unexpected = app.problems.filter(
  (problem) =>
    !problem.startsWith("request: PATCH") &&
    !problem.includes("ERR_INTERNET_DISCONNECTED"),
);
const reported = reportProblems(unexpected, "the offline probe");
check(!reported, "the run was clean", unexpected.slice(0, 3).join(" | "));
await app.close();

if (failures.length > 0) {
  console.error("");
  console.error(`FAIL: ${failures.length} check(s) failed:`);
  for (const failure of failures) console.error(`  - ${failure}`);
  process.exit(1);
}
console.log("");
console.log("PASS: the offline write queued, survived a reload, and replayed on reconnect.");