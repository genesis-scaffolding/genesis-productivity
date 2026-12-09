#!/usr/bin/env bash
# The dev instance: the API and the SPA, on the dev ports, with the
# fixture's data.
#
# The dev instance holds fake data only. It never reads or writes a
# real one: its XDG directories are inside .dev/home, and its Radicale
# has its own port. That is what makes it safe to bind to 0.0.0.0 and
# hand the URL to a human on the LAN.
#
# Usage:
#   scripts/dev_server.sh start     # start it (in the background)
#   scripts/dev_server.sh stop      # stop it
#   scripts/dev_server.sh status    # is it up, and where
#   scripts/dev_server.sh logs      # tail the logs
#
# The environment comes from the Makefile, which is where the ports
# and the paths live.

set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DEV_HOME="${DEV_HOME:-$REPO_ROOT/.dev/home}"
RUN_DIR="$REPO_ROOT/.dev/run"
LOG_DIR="$REPO_ROOT/.dev/logs"
API_PORT="${DEV_API_PORT:-8767}"
VITE_PORT="${DEV_VITE_PORT:-5173}"
DAV_PORT="${DEV_DAV_PORT:-5237}"
HOST="${DEV_HOST:-0.0.0.0}"

mkdir -p "$RUN_DIR" "$LOG_DIR"

dev_env() {
  cat <<EOF
export XDG_DATA_HOME=$DEV_HOME/share
export XDG_STATE_HOME=$DEV_HOME/state
export XDG_CONFIG_HOME=$DEV_HOME/config
export GENESIS__DAV__PORT=$DAV_PORT
export GENESIS__DAV__HOST=127.0.0.1
export API_PORT=$API_PORT
export VITE_PORT=$VITE_PORT
EOF
}

port_busy() {
  local port="$1"
  ss -ltn 2>/dev/null | awk '{print $4}' | grep -qE "[:.]${port}\$"
}

# Wait for a port to be released. A killed server takes a moment to
# let go of its socket, and a start that follows a stop must not lose
# the race with it.
wait_for_port_free() {
  local port="$1"
  local waited=0
  while port_busy "$port"; do
    sleep 0.5
    waited=$((waited + 1))
    if [[ $waited -gt 40 ]]; then
      return 1
    fi
  done
}

start() {
  if [[ -f "$RUN_DIR/api.pid" ]] && kill -0 "$(cat "$RUN_DIR/api.pid")" 2>/dev/null; then
    echo "the dev instance is already running"
    status
    return 0
  fi

  if port_busy "$VITE_PORT"; then
    echo "port $VITE_PORT is busy. Another dev instance is up, or something else is."
    echo "Stop it, or use: make dev-up VITE_PORT=5200"
    return 1
  fi
  if port_busy "$API_PORT"; then
    echo "port $API_PORT is busy. The live API is on 8765; 8767 is the dev one."
    echo "Use: make dev-up API_PORT=8768"
    return 1
  fi

  echo "starting the dev instance"
  # The API: FastAPI with reload, so a Python change is live without
  # a restart. It binds 127.0.0.1: the browser only ever talks to
  # the vite port, which proxies the API.
  (
    cd "$REPO_ROOT"
    # shellcheck disable=SC1090
    source <(dev_env)
    # setsid: the server leads its own process group, so stopping it
    # stops its children too. uvicorn --reload spawns a child, and
    # npx spawns node: killing the wrapper alone leaves the port held.
    # --reload-dir src: the watcher must not watch the whole checkout.
    # The build writes into .dev/, node_modules/ and .venv/, and a
    # restart on every one of those writes is a restart that races the
    # old process for the port: the new one loses the bind and the API
    # is gone.
    setsid nohup uv run uvicorn genesis.api.app:app \
      --host 127.0.0.1 --port "$API_PORT" --reload --reload-dir src \
      > "$LOG_DIR/api.log" 2>&1 &
    echo $! > "$RUN_DIR/api.pid"
  )

  # The SPA: vite's dev server. It proxies /api and /health to the
  # API, so the browser sees one origin and the cookie works exactly
  # as it does in production.
  (
    cd "$REPO_ROOT"
    # shellcheck disable=SC1090
    source <(dev_env)
    setsid nohup npx vite --host "$HOST" --port "$VITE_PORT" \
      > "$LOG_DIR/vite.log" 2>&1 &
    echo $! > "$RUN_DIR/vite.pid"
  )

  # Wait for the SPA to answer.
  local waited=0
  until curl -fsS -o /dev/null "http://127.0.0.1:$VITE_PORT/" 2>/dev/null; do
    sleep 1
    waited=$((waited + 1))
    if [[ $waited -gt 60 ]]; then
      echo "the dev instance did not come up. See $LOG_DIR/vite.log"
      return 1
    fi
  done

  status
}

stop() {
  for name in api vite; do
    local pidfile="$RUN_DIR/$name.pid"
    if [[ -f "$pidfile" ]]; then
      local pid
      pid="$(cat "$pidfile")"
      # The whole group: the wrapper spawns the server, and killing
      # the wrapper alone leaves the port held.
      kill -- "-$pid" 2>/dev/null || kill "$pid" 2>/dev/null || true
      rm -f "$pidfile"
      echo "stopped $name (pid $pid)"
    fi
  done
  # The Radicale the facade started. Its command line carries the dev
  # home's config path, so the live instance's is never touched.
  local marker="$DEV_HOME/share/genesis/radicale/config"
  if command -v pgrep >/dev/null 2>&1; then
    local pids
    pids="$(pgrep -f "$marker" || true)"
    if [[ -n "$pids" ]]; then
      # shellcheck disable=SC2086
      kill $pids 2>/dev/null || true
      echo "stopped the dev Radicale ($pids)"
    fi
  fi

  # The ports are released before the stop returns, so a start that
  # follows it does not lose the race.
  wait_for_port_free "$API_PORT" || echo "warning: port $API_PORT is still held"
  wait_for_port_free "$VITE_PORT" || echo "warning: port $VITE_PORT is still held"
}

status() {
  # The address a human on the LAN reaches the instance at. The
  # hostname is the node's name; it resolves on the LAN.
  local host_name
  host_name="$(hostname 2>/dev/null || echo localhost)"
  local url="http://${host_name}:$VITE_PORT/"
  echo
  echo "  the dev instance"
  echo "    URL:        $url"
  echo "    local:      http://127.0.0.1:$VITE_PORT/"
  echo "    the API:    http://127.0.0.1:$API_PORT/  (proxied by the SPA)"
  echo "    the data:   $DEV_HOME"
  echo "    the logs:   $LOG_DIR"
  echo "    the cookie: make dev-cookie"
}

logs() {
  tail -f "$LOG_DIR"/*.log
}

case "${1:-start}" in
  start) start ;;
  stop) stop ;;
  status) status ;;
  logs) logs ;;
  *)
    echo "usage: $0 {start|stop|status|logs}" >&2
    exit 2
    ;;
esac
