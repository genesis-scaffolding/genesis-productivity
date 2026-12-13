# The web UI development workflow

How to run the dev instance, drive the browser, and what "done" means.

## 1. The dev instance

```bash
make dev-up          # start it
make dev-info        # its URL, its ports, its logs
make dev-reset       # put the data back to the fixture
make dev-down        # stop it
```

The SPA is served by vite's dev server, which proxies `/api` and
`/health` to the API, so the browser sees one origin and the session
cookie works as it does in production. The instance binds `0.0.0.0`, so
the URL `make dev-info` prints is reachable from the LAN.

Its XDG directories are inside `.dev/home` and its Radicale has its own
port. The data is fake, so the instance can be thrown away and rebuilt
at will.

**Turn it off when you are done.** `make dev-down` stops the API and the
SPA and waits for the ports to be released. A dev instance left running
holds its ports and its process alive for the next person who starts
one.

### The data

`docs/dev-fixture.json` is the fixture, committed. `make dev-reset`
wipes the instance and seeds it again from the fixture, so the data is
the same on every machine and after every reset.

The fixture's dates are relative (`"today"`, `"-3d"`, `"+7d"`), so the
instance always has the cases that matter: a task due today, one
overdue, one with no date at all, one with a very long title, one in a
project whose name is long.

**Reset the data when you have written to it.** An agent that has
edited, completed or deleted tasks is looking at its own mess, and a
bug that was there before the reset is gone after it.

### The credential

The dev user is `dev_user` with the password `dev_password`. Both are
in the fixture, in the clear.

**No secret is committed.** The session secret is generated into the dev
instance's own data directory, and the cookie is minted by the repo's
own signing code:

```bash
make dev-cookie
```

### Never point at a live instance

The dev instance holds the fixture's data and nothing else. It never
reads or writes a real instance, and no copy of the live data is ever
made: the machine an agent runs on may not have a live instance on it.

---

## 2. The browser

The browser is Playwright, a dev dependency of this repository. The
library and the browser binary are separate installs:

```bash
make webui-install   # npm ci, the library
make webui-browser   # npx playwright install chromium, the binary
```

The gate needs neither, so neither is in `make check`.

### Looking at the app: `playwright-cli`

When the session's toolchain includes `playwright-cli`, it is the
primary way to look at and drive the running app.

```
playwright-cli open http://<host>:5173/        # a named session
playwright-cli snapshot                        # the accessibility tree
playwright-cli screenshot                      # the picture
playwright-cli click <ref>                     # an element from the snapshot
```

**Log in from the login form with `dev_user` / `dev_password`** (the
credential in section 1). The form is what the user sees, and it
mints the real session cookie: no cookie injection, no origin
acrobatics, no probe that fights the authentication.

The loop: snapshot to find the element, act on it, snapshot to read
the outcome, screenshot when the look itself is the question. Use
both: the tree says what the page says, the picture says how it
looks.

### The screenshot harness

```bash
make webui-shot ROUTE=/tasks WIDTHS=390,1440
```

The pictures land in `.dev/screens/`, named `<width>-<route>.png`. The
harness drives the real app in a real browser with the dev user's
cookie, and reports the console errors and the failed requests, and a
sideways scroll if the content column has one.

A page that reported problems is not a clean page, even if it looked
right.

### The probes

```bash
make webui-probe
```

These are the checks a unit test cannot make: that a header's label is
not cut off, that the frame never scrolls, that the pinned columns stay
put, that the selection checkbox fits its cell. They run the same
browser against the same dev instance.

A probe can only check what it was told to check. One of them once
reported "the page does not scroll sideways" while measuring the
document, which the shell had locked, so the check could not fail. Open
the picture.

### Writing your own

Do not write a throwaway script to check the UI. A script written to
answer one question is a second program that now has to be debugged:
the locators, the authentication, the origins and the app's own state
all have to line up, and the time spent fixing the probe is time not
spent fixing the app. The snapshot and the screenshot already answer
most questions; reach for a script only when the question is one
neither can express, and when you do, it is a candidate for a
committed probe, not a one-off.

`tools/browser.mjs` is the shared harness for the scripts that are
committed to this repository: the probes above and the screenshot
harness. Import it and the dev instance, the dev cookie, a fresh
context and the console errors come with it:

```js
import { openApp, reportProblems } from "./browser.mjs";

const app = await openApp({ route: "/tasks", width: 390, touch: true });
await app.page.screenshot({ path: "/tmp/shot.png" });
reportProblems(app.problems, "the task list");
await app.close();
```

Use a fresh context every run. The column choice, the sidebar state, the
theme and the filters all live in `localStorage`, and a stale one makes
the picture wrong.

---

## 3. The loop

```bash
make dev-up
make webui-shot ROUTE=/tasks WIDTHS=390,1440     # the baseline
#   ... look at the pictures ...
#   ... change the code ...
make webui-shot ROUTE=/tasks WIDTHS=390,1440     # the result
#   ... look at the pictures ...
make check
make dev-down
```

There is no build step in the loop. The dev server serves the source,
so the thing on screen is the thing you just wrote.

The widths to look at are the ones in `docs/webui-mobile-first.md`: 390,
768, 1024, 1280, 1440. The app is mobile first, so 390 is the width
that matters most and the one to check first.

---

## 4. What "done" means

1. **You looked at a picture of the changed thing**, at the widths it
   changes at, and the picture is right.
2. **You drove the behaviour**, if the change is an interaction. A
   picture cannot tell you that tapping a card selects it, that the sort
   flips, that the dialog scrolls. Drive it and check the outcome.
3. **`make check` passes**: the type check, the lint, the Python tests
   and the SPA's unit tests.
4. **The probes pass**, if you touched the table or the shell.
5. **The user can see it.** `make dev-info` prints the URL. The instance
   is on the LAN, so the user can open it on a phone.
6. **The dev instance is stopped.** `make dev-down`.

---

## 5. The rules

These are the ones that are not negotiable. They are in `AGENTS.md`
too, because that is the file an agent reads first.

1. **Start the dev instance before you touch the frontend.** Not after.
2. **Never point at a live instance.** The dev instance holds the
   fixture's data and nothing else.
3. **Look at the screenshot.** A tool's "PASS" is not a look. With
   `playwright-cli` available, the snapshot and the screenshot are the
   look; a bespoke probe script is not.
4. **Drive the interaction.** Assert the outcome, do not infer it from a
   picture.
5. **Reset the data** when you have written to it.
6. **`make check` before you say it is done.**
7. **`make dev-down` when you are done.** Leave no dev instance running.

---

## What is in this repository

| Path | What it is |
|---|---|
| `docs/dev-fixture.json` | The dev instance's data. Committed, relative dates, edge cases. |
| `scripts/dev_seed.py` | Materialises the fixture into a dev home. Refuses to write outside one. |
| `scripts/dev_server.sh` | Starts and stops the dev instance. |
| `tools/browser.mjs` | The shared browser harness: the dev cookie, a fresh context, the console errors. |
| `tools/screenshot.mjs` | The screenshot harness. |
| `tools/frame-probe.mjs` | The frame never scrolls. |
| `tools/table-probe.mjs` | The headers fit, the pinned columns stay, the checkbox fits. |
| `tools/scroll-probe.mjs` | The phone's address bar does not take the header with it. |
| `tools/screenshot-bulk.mjs` | The bulk bar, with a selection and its action surface. |
| `tools/task-panel-probe.mjs` | The add task panel: it opens over the page, saves, closes, gives the focus back, and links to the page. |
| `docs/webui-mobile-first.md` | The layout rules and the manual checklist. |
