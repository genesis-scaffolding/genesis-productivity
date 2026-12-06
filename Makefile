.PHONY: help install install-dev lint format format-check test typecheck run-cli run-ui api api-dev serve webui-install webui-build webui-dev webui-typecheck webui-lint webui-test test-webui check dev prod clean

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

run-cli:  ## Run the CLI app
	uv run genesis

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
# Utility
# -----------------------------------------------------------------------------

clean:  ## Remove cached files and venv
	uv clean
	rm -rf webui/dist
	find . -type d -name __pycache__ -exec rm -rf {} + 2>/dev/null || true
	find . -type f -name "*.pyc" -delete
