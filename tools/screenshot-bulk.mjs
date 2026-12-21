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

/** The problems the run found. The run fails when there is one. */
const problems = [];

mkdirSync(outDir, { recursive: true });

for (const width of WIDTHS) {
  for (const route of PAGES) {
    const app = await openApp({ route, width, touch: width < 900 });
    const page = app.page;
    const slug = route === "/" ? "index" : route.replace(/^\//, "").replace(/\//g, "-");

    // The selection.
    //
    // The way in differs by list. A list that only selects (the
    // journal, the contacts) keeps the row's select checkbox, and the
    // phone selects by tapping the card. A task list has no select
    // checkbox: its row checkbox is the complete control, and the
    // selection goes through the row menu's Select item, so that is
    // what a finger would do.
    //
    // A card list draws its selection checkbox invisible and
    // pointer-transparent, so a click on it cannot land. Only a box
    // that takes the pointer is a way in; the others are skipped and
    // the row menu's Select item is used instead.
    const selectBoxes = page.locator('[aria-label^="Select "]');
    const selectBoxCount = await selectBoxes.count();
    let selectBox = null;
    for (let index = 0; index < selectBoxCount; index += 1) {
      const candidate = selectBoxes.nth(index);
      const takesPointer = await candidate.evaluate((element) => {
        const styles = window.getComputedStyle(element);
        return styles.pointerEvents !== "none" && styles.visibility !== "hidden";
      });
      if (takesPointer) {
        selectBox = candidate;
        break;
      }
    }
    const rowActions = page.locator('[aria-label^="The actions of "]:visible').first();
    const description = page.locator("[role='listitem']:visible p").first();
    const card = page.locator("[role='listitem']:visible").first();
    if (selectBox !== null) {
      await selectBox.click();
    } else if ((await rowActions.count()) > 0) {
      await rowActions.click();
      await page.getByRole("menuitem", { name: "Select" }).click();
    } else if ((await description.count()) > 0) {
      // The description is text on the card, so a tap on it is a tap
      // on the card: the card is the touch surface.
      await description.click();
    } else if ((await card.count()) > 0) {
      await card.click({ position: { x: 12, y: 12 } });
    }
    await page.waitForTimeout(400);

    const bar = await page.evaluate(() => {
      const element = document.querySelector("[data-bulk-layout]");
      if (!element) return null;
      const styles = window.getComputedStyle(element);
      const box = element.getBoundingClientRect();
      // The phone's navigation bar and the bulk bar are both fixed
      // to the bottom of the phone. Two bars in the same place is one
      // bar on top of the other, so while the bulk bar is up the
      // navigation is gone.
      const nav = document.querySelector("[aria-label='Main navigation']");
      const navBox = nav ? nav.getBoundingClientRect() : null;
      const overlapping =
        navBox !== null &&
        navBox.bottom > box.top &&
        navBox.top < box.bottom &&
        navBox.width > 0;
      return {
        layout: element.getAttribute("data-bulk-layout"),
        width: Math.round(box.width),
        height: Math.round(box.height),
        overflowX: styles.overflowX,
        nav: nav ? Math.round(navBox.height) : 0,
        overlapping,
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
        (bar && bar.nav > 0 ? `  nav: ${bar.nav}` : "  nav: gone") +
        (bar && bar.overlapping ? "  <-- OVERLAP: the navigation is on top of the bar" : "") +
        (sideways
          ? `  <-- SIDEWAYS: scrollWidth ${overflow.docScroll} > clientWidth ${overflow.docClient}`
          : ""),
    );

    if (bar && bar.overlapping) {
      problems.push(`${width} ${route}: the navigation bar overlaps the bulk bar`);
    }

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
        // The surface is a form: the fields of the actions and the
        // Apply that sends them.
        const form = document.querySelector("[data-bulk-form]");
        const fields = form ? Array.from(form.querySelectorAll("[data-bulk-field]")) : [];
        const submit = form ? form.querySelector("button[type='submit']") : null;
        const remove = form
          ? Array.from(form.querySelectorAll("button")).find((button) =>
              (button.textContent ?? "").trim().startsWith("Delete"),
            )
          : null;
        return {
          placement: sheet ? "sheet" : "dialog",
          width: Math.round(element.getBoundingClientRect().width),
          height: Math.round(element.getBoundingClientRect().height),
          fields: fields.map((field) => field.getAttribute("data-bulk-field")),
          apply: submit ? (submit.textContent ?? "").trim() : null,
          remove: remove ? (remove.textContent ?? "").trim() : null,
          scroller: Boolean(element.querySelector(".overflow-x-auto")),
        };
      });

      console.log(
        `     ${" ".repeat(4)} ${surfaceFile}` +
          `  surface: ${
            surface
              ? `${surface.placement} ${surface.width}x${surface.height} fields:${surface.fields.length}` +
                ` apply:${surface.apply ?? "none"} delete:${surface.remove ?? "none"} scroller:${surface.scroller}`
              : "none"
          }`,
      );
    }
    await app.close();
  }
}
if (problems.length > 0) {
  console.error(`FAIL: ${problems.length} problem(s)`);
  for (const problem of problems) console.error(`  ${problem}`);
  process.exitCode = 1;
} else {
  console.log("PASS: the bulk bar and the navigation bar never share the bottom.");
}
console.log("done");
