.PHONY: help install install-dev lint format format-check test typecheck run-ui api api-dev serve webui-install webui-build webui-dev webui-typecheck webui-lint webui-test test-webui check dev prod clean

# -----------------------------------------------------------------------------
# Meta
# -----------------------------------------------------------------------------

help:
	@grep -E '^[a-zA-Z_-]+:.*?## .*$$' $(MAKEFILE_LIST) | \
		sed 's/##/  /' | \
		while read -r cmd desc; do \
			printf "%-15s %s\n" "$$cmd" "$$desc"; \
		done

# -----------------------------------------------------------------------------
# Install
# -----------------------------------------------------------------------------

install:  ## Install dependencies
	uv sync

install-dev:  ## Install dependencies including dev tools
	uv sync

# -----------------------------------------------------------------------------
# Code quality
# -----------------------------------------------------------------------------

lint:  ## Auto-fix and check lint issues
	uv run ruff check src/ tests/ --fix

format:  ## Format code with ruff
	uv run ruff format src/ tests/

format-check:  ## Check the formatting with ruff
	uv run ruff format --check src/ tests/

typecheck:  ## Run pyright type checker
	uv run pyright src/ tests/

# -----------------------------------------------------------------------------
# Test
# -----------------------------------------------------------------------------

test:  ## Run unit tests (fast, no Radicale)
	uv run pytest -v -m "not integration"

test-all:  ## Run all tests including integration
	uv run pytest -v

test-integration:  ## Run integration tests only
	uv run pytest -v -m integration

# -----------------------------------------------------------------------------
# Run
# -----------------------------------------------------------------------------

ui:  ## Start the Streamlit UI for the default user
	uv run streamlit run src/genesis/ui/asgi_app.py --server.address $${GENESIS_UI_HOST:-0.0.0.0} --server.port $${GENESIS_UI_PORT:-3000} --server.headless true

run-ui: ui  ## Deprecated alias for `make ui`

api:  ## Start the FastAPI server for the default user (GENESIS_API_PORT, default 8765)
	uv run genesis-api

api-dev:  ## Start the FastAPI server with autoreload (API_HOST, API_PORT)
	uv run uvicorn genesis.api.app:app --host $(API_HOST) --port $(API_PORT) --reload

# Run UI and API together. Uses Make's parallel-job mechanism
# (``-j 2``) so GNU Make itself handles signal propagation: when
# Ctrl+C arrives at the parent make, it forwards SIGTERM/SIGINT to
# every child process it spawned and waits for them to exit. This
# is the same pattern genesis-scaffolding/Makefile uses for its
# ``dev`` target and avoids any custom trap logic in the recipe.
serve:  ## Start UI and API together (Ctrl+C to stop both)
	@echo "Starting UI on $${GENESIS_UI_PORT:-3000} and API on $${GENESIS_API_PORT:-8765} (Ctrl+C to stop both)..."
	@$(MAKE) -j 2 ui api

# -----------------------------------------------------------------------------
# Web UI (Vite + React)
# -----------------------------------------------------------------------------
#
# The SPA lives in webui/ and the npm package root is the repository
# root. The dev server proxies the API's own paths to FastAPI, so the
# browser sees one origin in development and in production.

VITE_PORT ?= 5173
API_HOST  ?= 127.0.0.1
API_PORT  ?= 8765

webui-install:  ## Install the web UI dependencies (npm ci)
	npm ci

webui-build:  ## Build the SPA into webui/dist
	npm run build

webui-dev:  ## Start the Vite dev server (VITE_PORT)
	npm run dev

webui-typecheck:  ## Type check the SPA (tsc --noEmit)
	npm run typecheck

webui-lint:  ## Lint the SPA (eslint)
	npm run lint

webui-test:  ## Run the SPA unit tests (vitest)
	npm run test

# The SPA gate. Separate from the Python gate so a machine without Node
# is not blocked by it.
test-webui:  ## Run the SPA gate (install, typecheck, build, lint, test)
	npm ci
	npm run typecheck
	npm run build
	@test -f webui/dist/index.html || (echo "webui/dist/index.html is missing" && exit 1)
	npm run lint
	npm run test

check:  ## Run the Python gate and the SPA gate
	@$(MAKE) test
	@$(MAKE) typecheck
	@$(MAKE) lint
	@$(MAKE) format-check
	@$(MAKE) test-webui

# DEV: FastAPI with reload plus the Vite dev server. Run `make
# webui-install` once before the first `make dev`.
dev:  ## Start the API with reload and the Vite dev server together
	@echo "API on http://$(API_HOST):$(API_PORT)/, SPA on http://localhost:$(VITE_PORT)/"
	@$(MAKE) -j 2 api-dev webui-dev

# PROD: the SPA is built into webui/dist and FastAPI serves it at `/`.
prod:  ## Build the SPA and serve it from FastAPI
	@$(MAKE) webui-build
	uv run uvicorn genesis.api.app:app --host $(API_HOST) --port $(API_PORT)

# -----------------------------------------------------------------------------
# The dev instance
# -----------------------------------------------------------------------------
#
# The dev instance is what an agent (or a human) looks at while the
# web UI is being worked on. It holds FAKE data only: the fixture in
# docs/dev-fixture.json is committed, and `make dev-reset` puts the
# instance back to it. It never reads or writes a real instance, which
# is what makes it safe to bind to 0.0.0.0 and hand the URL to
# someone on the LAN.
#
# The SPA is served by vite's dev server, which proxies /api and
# /health to the API, so the browser sees one origin and the cookie
# works exactly as it does in production. There is no build step in
# the loop, so there is no stale bundle to be fooled by.
#
# See docs/webui-dev-workflow.md for the whole procedure.

DEV_HOME ?= .dev/home
DEV_API_PORT ?= 8767
DEV_VITE_PORT ?= 5173
DEV_DAV_PORT ?= 5237

# The ports a dev instance uses are written down when it starts, so
# every later command in the same checkout finds it. A second dev
# instance (a worktree, say) has to be told its own ports once:
#
#   make dev-up DEV_VITE_PORT=5174 DEV_API_PORT=8768 DEV_DAV_PORT=5238
#
# and the file remembers them. The command line still wins, so a port
# can be changed for one command.
DEV_PORT_FILE = .dev/ports.env
-include $(DEV_PORT_FILE)
DEV_HOST ?= 0.0.0.0
DEV_SHOTS ?= .dev/screens
WIDTHS ?= 390,768,1024,1280,1440
# The delay on the API's answers, in milliseconds. Zero is the normal
# run; a number holds the answers back, so the picture is of the
# page's loading state.
SLOW_API_MS ?= 0

export DEV_HOME DEV_API_PORT DEV_VITE_PORT DEV_DAV_PORT DEV_HOST

dev-seed:  ## Seed the dev instance with the fixture (docs/dev-fixture.json)
	@uv run python scripts/dev_seed.py --home $(DEV_HOME)

dev-reset:  ## Put the dev instance back to the fixture
	@scripts/dev_server.sh stop
	@uv run python scripts/dev_seed.py --home $(DEV_HOME) --reset

dev-up:  ## Start the dev instance (the API and the SPA)
	@test -f $(DEV_HOME)/DEV-INSTANCE || $(MAKE) dev-seed
	@DEV_HOME=$(abspath $(DEV_HOME)) scripts/dev_server.sh start
	@mkdir -p .dev
	@printf 'DEV_API_PORT := %s\nDEV_VITE_PORT := %s\nDEV_DAV_PORT := %s\n' \
		"$(DEV_API_PORT)" "$(DEV_VITE_PORT)" "$(DEV_DAV_PORT)" > $(DEV_PORT_FILE)

dev-down:  ## Stop the dev instance
	@DEV_HOME=$(abspath $(DEV_HOME)) scripts/dev_server.sh stop

dev-info:  ## Print where the dev instance is and how to talk to it
	@DEV_HOME=$(abspath $(DEV_HOME)) scripts/dev_server.sh status

dev-cookie:  ## Print a session cookie for the dev user
	@XDG_DATA_HOME=$(abspath $(DEV_HOME))/share uv run python -c \
		"from genesis.session.cookie import sign_session; print(sign_session('dev_user'))"

webui-browser:  ## Install the browser Playwright drives (once per machine)
	@npx playwright install chromium

webui-shot:  ## Screenshot the dev instance (ROUTE=/tasks WIDTHS=390,1440)
	@mkdir -p $(DEV_SHOTS)
	@GENESIS_DEV_URL=http://127.0.0.1:$(DEV_VITE_PORT) \
	 GENESIS_DEV_SHOTS=$(DEV_SHOTS) \
	 GENESIS_DEV_WIDTHS="$(WIDTHS)" \
	 GENESIS_DEV_SLOW_API_MS="$(SLOW_API_MS)" \
	 GENESIS_DEV_COOKIE="$$($(MAKE) --no-print-directory dev-cookie)" \
	 node tools/screenshot.mjs $(ROUTE)

# The probes. They drive the dev instance in a real browser and assert
# what a unit test cannot see: that a header fits its cell, that the
# frame never scrolls, that the sticky columns stay put. They are a
# net under the screenshots, not a replacement for them.
PROBE_ENV = GENESIS_DEV_URL=http://127.0.0.1:$(DEV_VITE_PORT) \
	GENESIS_DEV_COOKIE="$$($(MAKE) --no-print-directory dev-cookie)"

webui-probe:  ## Run every browser probe against the dev instance
	@$(PROBE_ENV) node tools/frame-probe.mjs $(ROUTES)
	@$(PROBE_ENV) node tools/table-probe.mjs $(ROUTES)
	@$(PROBE_ENV) node tools/scroll-probe.mjs $(ROUTES)
	@$(MAKE) webui-filter-panel-probe
	@$(MAKE) webui-offline-probe

webui-filter-panel-probe:  ## Check that the task list's filter panel fits the screen
	@$(PROBE_ENV) node tools/filter-panel-probe.mjs

webui-offline-probe:  ## Check that an offline write queues and replays (ADR-060)
	@$(PROBE_ENV) GENESIS_DEV_SHOTS=$(DEV_SHOTS) node tools/offline-probe.mjs

webui-shot-bulk:  ## Screenshot the bulk bar (the selection and the action surface)
	@mkdir -p $(DEV_SHOTS)
	@$(PROBE_ENV) GENESIS_DEV_SHOTS=$(DEV_SHOTS) node tools/screenshot-bulk.mjs $(ROUTE)

# -----------------------------------------------------------------------------
# Utility
# -----------------------------------------------------------------------------

clean:  ## Remove cached files and venv
	uv clean
	rm -rf webui/dist
	find . -type d -name __pycache__ -exec rm -rf {} + 2>/dev/null || true
	find . -type f -name "*.pyc" -delete
