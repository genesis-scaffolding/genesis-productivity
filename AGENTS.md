# Development Rules

This project is a productivity system that manages tasks, projects, calendar, contacts, and journal entries. Data is exposed via CalDAV/CardDAV APIs and markdown files for agentic access and human interaction via a web UI. Uses uv, ruff, pyright, pytest, and make.

## Adapting This Template

When starting a new project from this template, update these files first:

1. **README.md** — replace template description with project-specific content.
2. **AGENTS.md (line 1)** — replace the first paragraph with a one-line description of this project.

The agent gathers the project name and description by asking the developer. Do not guess or infer.

## Conversational Style

Use plain language. Short sentences. No emojis, no fluff, no filler text. Plain ASCII only. No em-dashes. Be direct and concise.

Example:

```
# Good
Thanks. The plan looks right. I will start coding.

# Bad
Sounds great! Let me get started on that for you. I'll work through each
step carefully and keep you posted on progress.
```

## Tool Chain

Use `uv` for all Python commands. Never run system Python.

```
# Correct
uv run python script.py
uv run pytest
uv run ruff check .

# Wrong
python script.py
pytest
```

Use `uv add` and `uv remove` to manage dependencies. Do not edit `pyproject.toml` by hand.

Use `make` for dev commands. Run `make help` to see available targets.

## Workflow

```
ADR -> Plan -> Code
```

### When to Write an ADR

Write an ADR only for real architectural decisions. A decision needs an ADR if it:
- Changes module boundaries or import direction
- Introduces a new pattern or tool
- Makes a commitment that is hard to reverse

Trivial changes — a new field, a renamed function, a moved file — do not need an ADR.

### When to Write a Plan

Write a plan when the change touches multiple files or involves architecture. Trivial changes: just do it and test.

### Plan Approval Before Coding

1. Agent investigates the problem and proposes questions or alternatives.
2. Agent and developer discuss until developer is satisfied.
3. Agent writes the ADR and plan.
4. Developer reviews and approves.
5. Agent codes with full autonomy until done.
6. Agent runs lint, typecheck, and tests.
7. Agent turns control to developer for final review and commit.

## ADR Conventions

Location: `docs/adr/adr-NNN-kebab-case-title.md`

NNN is sequential, zero-padded, never reused.

Structure (Nygard format):

```
# NNN. Title

## Context
Forces at play. What is the problem? What constraints exist?

## Decision
We will [what we decided]. Full sentences.

## Status
Proposed / Accepted / Superseded by adr-NNN

## Consequences
What changes as a result? Positive, negative, neutral.
```

Do not edit existing ADRs. When an ADR is replaced, mark it `Superseded by adr-NNN` and keep the file.

Before making a decision, check existing ADRs. Do not conflict with accepted decisions without a new ADR.

## Plan Conventions

Location: `docs/plans/adr-NNN-kebab-case-title.md`

A plan is a step-by-step todo list. File-level, not implementation details.

```
# Plan for adr-NNN

## Steps

1. Create `src/myproject/new_module.py`
2. Add `Facade` class with `do_the_thing()` method
3. Update `docs/architecture.md`
...
```

## Testing Conventions

Test public contracts only. A contract is the behavior a module exposes to its callers.

Follow the regression model. When something breaks, add a test so it never breaks again. Do not preemptively test.

Do not test third-party libraries.

Keep the test suite small. If nobody can tell what a test is testing, it should not exist.

Fuzzing: add when a concrete need surfaces. Not preemptively.

### Running Tests

```bash
make test              # Unit tests only (~0.3s) - default for development
make test-integration  # Integration tests only (~56s)
make test-all          # All tests (~56s)
```

### Test Types

**Unit tests**: Fast (~0.3s), use mock backend, no external dependencies.

**Integration tests**: Slow (~56s), use real Radicale server, verify full stack.

Mark integration tests with `@pytest.mark.integration`. During active development, run `make test` to exclude slow tests.

### Writing New Tests

Write unit tests first using `MockCalDAVFacade` in `tests/test_caldav_unit.py`. Add integration tests only when testing real server behavior (iCal parsing, HTTP, file storage).

## Code Conventions

### Comments

Minimal. Code should explain itself. Only write comments for:
- Workarounds (with bug reference if known)
- Non-obvious "why" that cannot be inferred from code and types

### Imports

Top-level only. No inline imports.

```
# Correct
from pathlib import Path
from myproject.core import Facade

def foo():
    pass

# Wrong
def foo():
    from myproject.core import Facade
    pass
```

### Exceptions

Use built-in exceptions only. No custom exception classes.

### Error Handling

Crash loudly by default. Only silently use defaults if developer explicitly approves.

### Naming

Follow Python conventions: snake_case for functions and variables, PascalCase for classes. No abbreviations in public APIs.

## Module Boundaries

Keep modules cohesive and decoupled.

Import direction must be one-way. If A imports B, B must not import A.

Use a facade as the entry point to each module. Callers use the facade, not internal classes.

Use abstract base classes (ABC) for extension points and plugins.

Use Pydantic for data input.

## Dependencies

Developer approval is required before adding any new package.

## Web UI

The browser surface is a Vite + React SPA in `webui/`. The npm package
root is the repository root: `package.json`, `package-lock.json`,
`tsconfig.json`, `vite.config.ts`, `eslint.config.js` and
`components.json` sit next to the Python project.

The SPA never imports Python. Every datum it shows comes from the HTTP
API, and the API is the single implementation of the domain rules.

The Streamlit surface in `src/genesis/ui/` is the legacy surface. It
is **frozen and deprecated**: nothing is to be added to it. Any change
to the Streamlit code is a mechanical compatibility fix that the port
requires, never an improvement. It still runs and it still has its
dependency, because the deployment that serves it lives in another
repository; retiring it is a later, separate decision.

The toolchain:

```
make webui-install   # npm ci, from the committed lockfile
make webui-typecheck # tsc --noEmit
make webui-lint      # eslint
make webui-test      # vitest
make webui-build     # vite build into webui/dist
make test-webui      # the SPA gate
make check           # the Python gate and the SPA gate
make dev             # FastAPI with reload plus the Vite dev server
make prod            # build the SPA and serve it from FastAPI
```

The two gates are separate on purpose: a machine without Node is not
blocked by the Python gate.

### Working on the web UI

**`docs/webui-dev-workflow.md` is the procedure. Read it before
touching the frontend.** The short version:

```
make dev-up           # the dev instance: the API and the SPA, with fake data
make dev-info         # its URL, its ports, its logs
make dev-reset        # put its data back to the fixture
make dev-down         # stop the instance when you are done
make webui-browser    # install the browser Playwright drives (once a machine)
make webui-shot ROUTE=/tasks WIDTHS=390,1440   # pictures into .dev/screens/
make webui-probe      # the browser checks a unit test cannot make
```

The rules, which are not negotiable:

- **Start the dev instance before you touch the frontend**, and take a
  picture of the page before you change anything. Seeing it broken
  first is how you know it was already broken.
- **The dev instance holds fake data only.** Its data comes from the
  committed fixture `docs/dev-fixture.json`. It never reads or writes
  a real instance, and no copy of the live data is ever made. The
  machine an agent runs on may not even have a live instance on it.
- **Never point at the live instance.** The dev instance is at
  `http://<host>:5173/`; the live one is the deployed URL.
- **Look at the screenshot.** A tool reporting "PASS" is not a look.
  The probes are a net under the pictures, not a replacement for them.
- **Drive the interaction when the change is an interaction.** A
  picture cannot tell you that tapping a card selects it. Assert the
  outcome.
- **Reset the data** when you have written to it.
- **The user can see the change.** The dev instance is on the LAN; give
  the user its URL.
- **Stop the dev instance when you are done.** `make dev-down`. Leave no
  dev instance running.

The browser is Playwright, a dev dependency of this repository. The
browser **binary** is a separate one-off install (`make webui-browser`):
the gate needs neither, so neither is in `make check`.

**When `playwright-cli` is available, look at the app with it.** Open
the dev URL, log in from the form with the dev credential
(`dev_user` / `dev_password`), and read the page two ways: its
accessibility snapshot says what the page says, its screenshot says
how it looks. Click through interactions by the snapshot's refs. Do
not write a throwaway script to check what a picture can show: a
probe you now have to debug is slower than a screenshot. The
committed probes and the `make webui-shot` harness are the net under
the pictures, not the way to look.

The conventions live in `docs/webui-frontend-conventions.md` (where
code and state belong), `docs/webui-shadcn.md` (the vendored primitive
layer), `docs/webui-mobile-first.md` (the layout rules and the manual
checklist), `docs/webui-dev-workflow.md` (the development loop) and
`docs/webui-migration.md` (porting a Streamlit page).
Read them before writing a page.

The rules:

- A page is a file in `webui/src/routes/`, registered in
  `webui/src/router.tsx` and in the nav registry `webui/src/nav.ts`.
- API data goes through TanStack Query in `webui/src/api/queries.ts`.
  Linkable state (filters, the active tab, the page) goes in the URL
  query string. Everything else is local state, a provider or a pure
  helper in `webui/src/lib/`.
- `webui/src/components/ui/` is vendored shadcn source. Do not
  hand-edit it and do not put application logic in it.
- The import direction is one-way, downwards.
  `webui/src/boundaries.test.ts` is the test.
- The API owns its path prefixes (`/api/v1/*`) and the health probe
  (`/health`); the SPA owns every other path.
  `webui/src/api-paths.test.ts` is the test.
- FastAPI serves the built SPA from `webui/dist` and every response it
  serves carries a strict Content-Security-Policy. There is no inline
  script in the bundle: `script-src 'self'` has no `unsafe-inline`.
- A new npm dependency needs the developer's approval, and it is
  added with an exact version.

## Docs

Agent proposes updates to architecture docs. Developer confirms.

New architectural decisions: write a new ADR. Do not edit existing ADRs.

## Git Workflow

Work on a branch off main.

```
feature/<kebab-name>   # new work
fix/<kebab-name>        # bugfixes
```

Never commit directly to main.

Commit message: one line, concise. No body.

```
# Correct
feat(core): add Facade.configs property

# Wrong
feat(core): added the configs property to the Facade class, which
returns the resolved configuration object from the loader.
```

Developer signs off before commit.

## Parallel Agent Rules

Multiple agents may work on different files in the same worktree simultaneously.

### Committing

- Only commit files you changed in this session.
- Never use `git add -A` or `git add .`. Stage specific files only.
- Run `git status` before committing. Verify you are staging only your files.
- Track which files you created, modified, or deleted.

### Forbidden

- `git reset --hard` — destroys uncommitted changes
- `git checkout .` — destroys uncommitted changes
- `git clean -fd` — deletes untracked files
- `git stash` — stashes all changes including other agents' work
- `git add -A` / `git add .` — stages other agents' uncommitted work
- `git commit --no-verify` — never allowed

### If Rebase Conflicts Occur

Resolve conflicts in your files only. If conflict is in a file you did not modify, abort and ask the developer. Never force push.

### Conflict With These Rules

If developer instructions conflict with rules here, ask for confirmation before overriding.
