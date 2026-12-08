# The web UI development workflow

How to work on the SPA: the dev instance, the browser, and what
"done" means.

The short version:

1. **Start the dev instance before you touch anything.**
2. **Look at the page before you change it.** A picture of the thing
   before is how you know it was already broken.
3. **Change it, then look again.** A screenshot you have not opened is
   not evidence.
4. **Drive the behaviour if the change is an interaction.** A picture
   cannot tell you that tapping a card selects it.
5. **`make check` before you call it done.**

---

## 1. The dev instance

The dev instance is what an agent (or a human) looks at while the web
UI is being worked on. It holds **fake data only**, so it can be
thrown away and rebuilt at will, and so it is safe to hand its URL to
someone else.

```bash
make dev-up          # start it
make dev-info        # where it is, and how to talk to it
make dev-down        # stop it
make dev-reset       # put the data back to the fixture
```

`make dev-info` prints the URL. The SPA is served by vite's dev
server, which proxies `/api` and `/health` to the API, so **the browser
sees one origin** and the session cookie works exactly as it does in
production.

The instance binds `0.0.0.0`, so the URL it prints is reachable from
the LAN. That is safe because of one rule:

> **The dev instance never holds real data and never touches a real
> instance.**

Its XDG directories are inside `.dev/home`, and its Radicale has its
own port. There is no copy of the live data anywhere, and there must
never be one: the machine an agent runs on may not even have a live
instance on it.

### The data

`docs/dev-fixture.json` is the fixture, committed. `make dev-reset`
wipes the instance and seeds it again from the fixture, so the data is
the same on every machine and after every reset.

The fixture's dates are **relative** (`"today"`, `"-3d"`, `"+7d"`), so
the instance always has the cases that matter: a task due today, one
overdue, one with no date at all, one with a very long title, one in a
project whose name is long. A literal date would rot, and a fixture
that rots is a fixture nobody trusts.

**Reset the data when you have written to it.** An agent that has
edited, completed or deleted tasks is now looking at its own mess, and
a bug that was there before the reset is gone after it.

### The credential

The dev user is `dev_user` with the password `dev_password`. Both are
in the fixture, in the clear, on purpose: the instance holds fake data
and nothing else.

**No secret is committed.** The session secret is generated into the
dev instance's own data directory, and the cookie is minted by the
repo's own signing code:

```bash
make dev-cookie
```

That is the whole credential story. Nothing else needs to know a
password, and there is no secret in the repository that could leak
into production.

---

## 2. The browser

The browser is Playwright, a dev dependency of this repository. The
browser **binary** is a separate, one-off install:

```bash
make webui-browser   # npx playwright install chromium
```

`make webui-install` brings the library; `make webui-browser` brings
the browser. The gate does not need either, so neither is in
`make check`.

### The screenshot harness

```bash
make webui-shot ROUTE=/tasks WIDTHS=390,1440
```

The pictures land in `.dev/screens/`, named `<width>-<route>.png`. The
harness drives the real app in a real browser with the dev user's
cookie, and it reports two things while it is there: **the console
errors and the failed requests**, and **a sideways scroll** if the
content column has one.

A page that reported problems is not a clean page, even if it looked
right.

### The probes

```bash
make webui-probe
```

These are the checks a unit test cannot make: that a header's label is
not cut off, that the frame never scrolls, that the pinned columns
stay put, that the selection checkbox fits its cell. They run the
same browser against the same dev instance.

**They are a net under the screenshots, not a replacement for them.**
A probe can only check what it was told to check; one of them once
reported "the page does not scroll sideways" while measuring the
document, which the shell had locked, so the check could not fail.
Open the picture.

### Writing your own

`tools/browser.mjs` is the shared harness. Import it and you get the
dev instance, the dev cookie, a fresh context and the console errors
for free:

```js
import { openApp, reportProblems } from "./browser.mjs";

const app = await openApp({ route: "/tasks", width: 390, touch: true });
await app.page.screenshot({ path: "/tmp/shot.png" });
reportProblems(app.problems, "the task list");
await app.close();
```

A **fresh context every run** is not a detail. The column choice, the
sidebar state, the theme and the filters all live in `localStorage`,
and a stale one makes the picture wrong.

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
```

There is **no build step in the loop**. The dev server serves the
source, so there is no stale bundle to be fooled by: the thing on
screen is the thing you just wrote. (With a built bundle, an agent can
edit a file, screenshot the old bundle and report a false pass. That
happened.)

The widths to look at are the ones in `docs/webui-mobile-first.md`:
390, 768, 1024, 1280, 1440. The app is mobile first, so **390 is the
width that matters most** and the one to check first.

---

## 4. What "done" means

A change to the web UI is done when:

1. **You looked at a picture of the changed thing**, at the widths it
   changes at, and the picture is right.
2. **You drove the behaviour**, if the change is an interaction. A
   picture cannot tell you that tapping a card selects it, that the
   sort flips, that the dialog scrolls. Drive it and check the
   outcome.
3. **`make check` passes**: the type check, the lint, the Python tests
   and the SPA's unit tests.
4. **The probes pass**, if you touched the table or the shell.

And, if the change is visible:

5. **The user can see it.** `make dev-info` prints the URL. The
   instance is on the LAN; the user can open it on a phone and look at
   the change on the device it will live on.

---

## 5. A second instance: a worktree

A worktree is a checkout of the same repository, and it is a full
instance: its own data, its own ports, its own dependencies.

```bash
git worktree add -b feat/something ../worktrees/something/genesis-productivity
cd ../worktrees/something/genesis-productivity
npm ci          # the dependencies are the checkout's own
uv sync         # the python environment is the checkout's own
make dev-up DEV_VITE_PORT=5174 DEV_API_PORT=8768 DEV_DAV_PORT=5238
```

**Never copy `node_modules` or `.venv` from another checkout, and
never symlink them.** `npm ci` deletes `node_modules` before it
installs, so a symlink makes it delete the other checkout's
dependencies. A copied `.venv` carries the other checkout's editable
install, so the tests run against the other checkout's source: the
tests pass and they are testing the wrong code.

The ports are written down when the instance starts (`.dev/ports.env`),
so the later commands in the same checkout find them.

## 6. The rules

These are the ones that are not negotiable. They are in `AGENTS.md`
too, because that is the file an agent reads first.

1. **Start the dev instance before you touch the frontend.** Not after.
2. **Never point at the live instance.** The dev instance holds the
   fixture's data and nothing else.
3. **Look at the screenshot.** A tool's "PASS" is not a look.
4. **Drive the interaction.** Assert the outcome, do not infer it from
   a picture.
5. **Reset the data** when you have written to it.
6. **`make check` before you say it is done.**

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
| `docs/webui-mobile-first.md` | The design rules the SPA follows, and the checklist. |
