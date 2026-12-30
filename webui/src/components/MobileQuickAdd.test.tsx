import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { queryKeys } from "@/api/keys";
import type { ActiveSession } from "@/api/types";
import { ToastProvider } from "@/providers/toast-provider";

import { MobileQuickAdd } from "./MobileQuickAdd";

/**
 * The phone's quick add tray.
 *
 * The capture button opens a column of pills above itself, and the
 * button turns into an `x`. The pills are the actions of the brief:
 * add a task, work, short break, long break, workout, play, sleep.
 *
 * The tray has two modes, and the running session decides which: the
 * start pills while nothing runs, and one red-ish stop pill while a
 * session runs.
 */

/** The location, so the test can read the URL. */
function LocationProbe() {
  const location = useLocation();
  return <span data-testid="location">{`${location.pathname}${location.search}`}</span>;
}

function jsonResponse(body: unknown, status = 201): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

/** The API the tray talks to. The calls are what the test reads. */
interface ApiStub {
  /** Every call the tray made, in order. */
  calls: Array<{ url: string; method: string; body: unknown }>;
  /** What the running-session poll answers with, from now on. */
  setActive: (sessions: ActiveSession[]) => void;
}

/**
 * The API the tray talks to: the active poll and the actions.
 *
 * The tray talks to the API twice now: it polls the running sessions
 * and it acts. The stub routes on the URL, so the poll and the action
 * can answer differently.
 */
function stubApi(
  active: ActiveSession[] = [],
  status = 201,
  detail = "The session was refused.",
  fields: unknown[] = [],
): ApiStub {
  const calls: Array<{ url: string; method: string; body: unknown }> = [];
  let sessions = active;
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push({
      url,
      method: init?.method ?? "GET",
      body: init?.body ? JSON.parse(String(init.body)) : undefined,
    });
    // The poll: the running sessions, newest first.
    if (url.endsWith("/productivity/time_log/active")) {
      return jsonResponse({ sessions, count: sessions.length });
    }
    // The configuration document: the lengths of the sessions.
    if (url.startsWith("/api/v1/user-config")) {
      return jsonResponse({ fields });
    }
    if (status >= 400) return jsonResponse({ detail }, status);
    return jsonResponse({ uid: "l-1", label: "Short break" }, status);
  });
  vi.stubGlobal("fetch", fetchMock);
  return {
    calls,
    setActive: (next) => {
      sessions = next;
    },
  };
}

/** A duration field of the configuration document. */
function durationField(path: string, value: number) {
  return {
    path,
    section: "focus",
    key: path.replace("focus.", ""),
    label: "Pomodoro",
    type: "integer",
    value,
    stored: value,
    source: "yaml",
    env_var: null,
    clearable: true,
    readonly: false,
  };
}

/** The quick action list of the configuration document. */
function quickActionsField(stored: string) {
  return {
    path: "quick_actions.items",
    section: "quick_actions",
    key: "items",
    label: "Quick action items",
    type: "string",
    value: stored,
    stored,
    source: "yaml",
    env_var: null,
    clearable: true,
    readonly: false,
  };
}

/** The session types of the configuration document. */
function sessionTypesField(stored: string) {
  return {
    path: "session_types.items",
    section: "session_types",
    key: "items",
    label: "Session types",
    type: "string",
    value: stored,
    stored,
    source: "yaml",
    env_var: null,
    clearable: true,
    readonly: false,
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

/** A running session, as the poll delivers it. */
function session(overrides: Partial<ActiveSession> = {}): ActiveSession {
  return {
    uid: "s-1",
    label: "Short break",
    start: "2026-12-25T10:00:00Z",
    due: "2026-12-25T10:05:00Z",
    mode: "countdown",
    category: "break",
    task_id: null,
    task_title: null,
    last_milestone_minutes: 0,
    status: "in-progress",
    description: null,
    ...overrides,
  };
}

function renderTray(
  options: {
    entry?: string;
    active?: ActiveSession[];
    status?: number;
    detail?: string;
    fields?: unknown[];
  } = {},
) {
  const {
    entry = "/tasks",
    active = [],
    status = 201,
    detail = "The session was refused.",
    fields = [],
  } = options;
  const api = stubApi(active, status, detail, fields);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[entry]}>
        <ToastProvider>
          <MobileQuickAdd />
          <LocationProbe />
        </ToastProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return { ...api, client };
}

/** The tray itself, the group of the pills. */
function tray(): HTMLElement {
  const element = document.getElementById("quick-add-tray");
  if (!element) throw new Error("the tray is not in the document");
  return element;
}

/** The pills, in the order the DOM holds them. */
function pills() {
  return within(tray()).getAllByRole("button");
}

/** Wait until the running-session poll has landed. */
async function waitForPoll(client: QueryClient) {
  await waitFor(() => {
    expect(client.getQueryData(queryKeys.timeLog.active)).toBeDefined();
  });
}

describe("the quick add tray", () => {
  it("is closed on arrival", () => {
    renderTray();

    expect(screen.getByRole("button", { name: "Add a task" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add a task" })).toHaveAttribute(
      "aria-expanded",
      "false",
    );
    // The closed tray is out of the tab order and out of the
    // accessibility tree.
    expect(tray()).toHaveAttribute("inert");
    expect(screen.queryByRole("button", { name: "Sleep" })).toBeNull();
  });

  it("opens the seven pills above the button", async () => {
    const user = userEvent.setup();
    const { client } = renderTray();
    await waitForPoll(client);

    await user.click(screen.getByRole("button", { name: "Add a task" }));

    const trigger = screen.getByRole("button", { name: "Close the quick add menu" });
    expect(trigger).toHaveAttribute("aria-expanded", "true");
    // The pills are the ones the brief names, in its order.
    expect(pills().map((pill) => pill.textContent)).toEqual([
      "Add a task",
      "Start work",
      "Start short break",
      "Start long break",
      "Start workout",
      "Start play",
      "Start sleep",
    ]);
  });

  it("closes when the button is pressed again", async () => {
    const user = userEvent.setup();
    const { client } = renderTray();
    await waitForPoll(client);

    await user.click(screen.getByRole("button", { name: "Add a task" }));
    await user.click(screen.getByRole("button", { name: "Close the quick add menu" }));

    expect(screen.getByRole("button", { name: "Add a task" })).toHaveAttribute(
      "aria-expanded",
      "false",
    );
    expect(screen.queryByRole("button", { name: "Sleep" })).toBeNull();
  });

  it("closes on Escape and gives the focus back to the button", async () => {
    const user = userEvent.setup();
    const { client } = renderTray();
    await waitForPoll(client);

    const trigger = screen.getByRole("button", { name: "Add a task" });
    await user.click(trigger);
    await user.keyboard("{Escape}");

    expect(screen.getByRole("button", { name: "Add a task" })).toHaveAttribute(
      "aria-expanded",
      "false",
    );
    await waitFor(() => {
      expect(document.activeElement).toBe(trigger);
    });
  });

  it("opens the task form, with the way back", async () => {
    const user = userEvent.setup();
    const { client } = renderTray({ entry: "/tasks?status=open" });
    await waitForPoll(client);

    await user.click(screen.getByRole("button", { name: "Add a task" }));
    await user.click(screen.getByRole("button", { name: "Add a task" }));

    expect(screen.getByTestId("location")).toHaveTextContent(
      "/tasks/new?returnTo=%2Ftasks%3Fstatus%3Dopen",
    );
  });

  it("starts the work session as a pomodoro countdown", async () => {
    const user = userEvent.setup();
    const { calls, client } = renderTray();
    await waitForPoll(client);

    await user.click(screen.getByRole("button", { name: "Add a task" }));
    await user.click(screen.getByRole("button", { name: "Start work" }));

    await waitFor(() => {
      const started = calls.find((call) => call.url.endsWith("/productivity/time_log"));
      expect(started?.body).toEqual({
        label: "Work",
        mode: "countdown",
        duration_minutes: 25,
        category: "work",
      });
    });
    expect(screen.getByText("Work started.")).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByTestId("location")).toHaveTextContent("/focus?fullscreen=1");
    });
  });

  it("starts a short break and lands in the overlay", async () => {
    const user = userEvent.setup();
    const { calls, client } = renderTray();
    await waitForPoll(client);

    await user.click(screen.getByRole("button", { name: "Add a task" }));
    await user.click(screen.getByRole("button", { name: "Start short break" }));

    await waitFor(() => {
      const started = calls.find((call) => call.url.endsWith("/productivity/time_log"));
      expect(started?.body).toEqual({
        label: "Short break",
        mode: "countdown",
        duration_minutes: 5,
        category: "break",
      });
    });
    expect(screen.getByText("Short break started.")).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByTestId("location")).toHaveTextContent("/focus?fullscreen=1");
    });
  });

  it("starts a sleep session as a count-up without a length", async () => {
    const user = userEvent.setup();
    const { calls, client } = renderTray();
    await waitForPoll(client);

    await user.click(screen.getByRole("button", { name: "Add a task" }));
    await user.click(screen.getByRole("button", { name: "Start sleep" }));

    await waitFor(() => {
      const started = calls.find((call) => call.url.endsWith("/productivity/time_log"));
      expect(started?.body).toEqual({
        label: "Sleep",
        mode: "countup",
        duration_minutes: null,
        category: "sleep",
      });
    });
    await waitFor(() => {
      expect(screen.getByTestId("location")).toHaveTextContent("/focus?fullscreen=1");
    });
  });

  it("stays on the page when the server refuses the session", async () => {
    const user = userEvent.setup();
    const { client } = renderTray({ status: 400 });
    await waitForPoll(client);

    await user.click(screen.getByRole("button", { name: "Add a task" }));
    await user.click(screen.getByRole("button", { name: "Start short break" }));

    await waitFor(() => {
      expect(screen.getByText("The session was refused.")).toBeInTheDocument();
    });
    // No navigation: the reader is still where they were.
    expect(screen.getByTestId("location")).toHaveTextContent("/tasks");
  });
});

/**
 * The tray takes the lengths from the configuration.
 *
 * The tray is the phone's copy of the focus page's menu, so it
 * begins a session of the length the account configured.
 */
describe("the tray takes the lengths from the configuration", () => {
  it("starts the work session of the configured length", async () => {
    const user = userEvent.setup();
    const { calls, client } = renderTray({
      fields: [durationField("focus.pomodoro_minutes", 40)],
    });
    await waitForPoll(client);
    // The document has landed: the length is the configured one.
    await waitFor(() => {
      expect(client.getQueryData(queryKeys.config.all)).toBeDefined();
    });

    await user.click(screen.getByRole("button", { name: "Add a task" }));
    await user.click(screen.getByRole("button", { name: "Start work" }));

    await waitFor(() => {
      const started = calls.find((call) => call.url.endsWith("/productivity/time_log"));
      expect(started?.body).toEqual({
        label: "Work",
        mode: "countdown",
        duration_minutes: 40,
        category: "work",
      });
    });
  });

  it("starts the built-in length when the document says nothing", async () => {
    const user = userEvent.setup();
    const { calls, client } = renderTray();
    await waitForPoll(client);

    await user.click(screen.getByRole("button", { name: "Add a task" }));
    await user.click(screen.getByRole("button", { name: "Start work" }));

    await waitFor(() => {
      const started = calls.find((call) => call.url.endsWith("/productivity/time_log"));
      expect(started?.body).toEqual({
        label: "Work",
        mode: "countdown",
        duration_minutes: 25,
        category: "work",
      });
    });
  });
});

/**
 * The tray takes the list of pills from the configuration.
 *
 * The list is the account's own (ADR-055). The app's own list is
 * the fallback, so an account that has said nothing sees the tray
 * it has always seen.
 */
describe("the tray takes the list from the configuration", () => {
  it("offers the chosen actions", async () => {
    const user = userEvent.setup();
    const { client } = renderTray({
      fields: [quickActionsField("task,journal:misc")],
    });
    await waitForPoll(client);
    await waitFor(() => {
      expect(client.getQueryData(queryKeys.config.all)).toBeDefined();
    });

    await user.click(screen.getByRole("button", { name: "Add a task" }));

    expect(pills().map((pill) => pill.textContent)).toEqual([
      "Add a task",
      "New journal entry",
    ]);
  });

  it("migrates the bare ids of the old vocabulary", async () => {
    const user = userEvent.setup();
    const { client } = renderTray({
      fields: [quickActionsField("add-task,new-journal,work")],
    });
    await waitForPoll(client);
    await waitFor(() => {
      expect(client.getQueryData(queryKeys.config.all)).toBeDefined();
    });

    await user.click(screen.getByRole("button", { name: "Add a task" }));

    expect(pills().map((pill) => pill.textContent)).toEqual([
      "Add a task",
      "New journal entry",
      "Start work",
    ]);
  });

  it("opens the journal page's create dialog", async () => {
    const user = userEvent.setup();
    const { client } = renderTray({
      fields: [quickActionsField("journal:misc")],
    });
    await waitForPoll(client);
    await waitFor(() => {
      expect(client.getQueryData(queryKeys.config.all)).toBeDefined();
    });

    await user.click(screen.getByRole("button", { name: "Add a task" }));
    await user.click(screen.getByRole("button", { name: "New journal entry" }));

    await waitFor(() => {
      expect(screen.getByTestId("location")).toHaveTextContent("/journal?new=misc");
    });
  });

  it("opens the journal page's period parameter for the period kinds", async () => {
    const user = userEvent.setup();
    const { client } = renderTray({
      fields: [quickActionsField("journal:daily,journal:weekly")],
    });
    await waitForPoll(client);
    await waitFor(() => {
      expect(client.getQueryData(queryKeys.config.all)).toBeDefined();
    });

    await user.click(screen.getByRole("button", { name: "Add a task" }));
    expect(pills().map((pill) => pill.textContent)).toEqual([
      "Today's daily journal",
      "This week's journal",
    ]);

    await user.click(screen.getByRole("button", { name: "Today's daily journal" }));
    await waitFor(() => {
      expect(screen.getByTestId("location")).toHaveTextContent("/journal?period=daily");
    });
  });

  it("opens the new project dialog", async () => {
    const user = userEvent.setup();
    const { client } = renderTray({
      fields: [quickActionsField("project")],
    });
    await waitForPoll(client);
    await waitFor(() => {
      expect(client.getQueryData(queryKeys.config.all)).toBeDefined();
    });

    await user.click(screen.getByRole("button", { name: "Add a task" }));
    await user.click(screen.getByRole("button", { name: "New project" }));

    await waitFor(() => {
      expect(screen.getByTestId("location")).toHaveTextContent("/projects?new=1");
    });
  });

  it("opens the new contact dialog", async () => {
    const user = userEvent.setup();
    const { client } = renderTray({
      fields: [quickActionsField("contact")],
    });
    await waitForPoll(client);
    await waitFor(() => {
      expect(client.getQueryData(queryKeys.config.all)).toBeDefined();
    });

    await user.click(screen.getByRole("button", { name: "Add a task" }));
    await user.click(screen.getByRole("button", { name: "New contact" }));

    await waitFor(() => {
      expect(screen.getByTestId("location")).toHaveTextContent("/contacts?new=1");
    });
  });

  it("opens the focus page's start dialog", async () => {
    const user = userEvent.setup();
    const { client } = renderTray({
      fields: [quickActionsField("session-dialog")],
    });
    await waitForPoll(client);
    await waitFor(() => {
      expect(client.getQueryData(queryKeys.config.all)).toBeDefined();
    });

    await user.click(screen.getByRole("button", { name: "Add a task" }));
    await user.click(screen.getByRole("button", { name: "Start a session" }));

    await waitFor(() => {
      expect(screen.getByTestId("location")).toHaveTextContent("/focus?start=1");
    });
  });

  it("starts a session type of the account's own", async () => {
    const user = userEvent.setup();
    const { calls, client } = renderTray({
      fields: [
        quickActionsField("session:custom-reading-books"),
        sessionTypesField(
          JSON.stringify([
            {
              id: "custom-reading-books",
              label: "Reading books",
              mode: "countdown",
              duration_minutes: 30,
              category: "learning",
              icon: "book-open",
            },
          ]),
        ),
      ],
    });
    await waitForPoll(client);
    await waitFor(() => {
      expect(client.getQueryData(queryKeys.config.all)).toBeDefined();
    });

    await user.click(screen.getByRole("button", { name: "Add a task" }));
    await user.click(screen.getByRole("button", { name: "Start reading books" }));

    await waitFor(() => {
      const started = calls.find((call) => call.url.endsWith("/productivity/time_log"));
      expect(started?.body).toEqual({
        label: "Reading books",
        mode: "countdown",
        duration_minutes: 30,
        category: "learning",
      });
    });
    expect(screen.getByText("Reading books started.")).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByTestId("location")).toHaveTextContent("/focus?fullscreen=1");
    });
  });

  it("drops a reference to a session type that is gone", async () => {
    const user = userEvent.setup();
    const { client } = renderTray({
      fields: [quickActionsField("session:custom-gone,task")],
    });
    await waitForPoll(client);
    await waitFor(() => {
      expect(client.getQueryData(queryKeys.config.all)).toBeDefined();
    });

    await user.click(screen.getByRole("button", { name: "Add a task" }));

    expect(pills().map((pill) => pill.textContent)).toEqual(["Add a task"]);
  });

  it("cuts a list that is longer than the cap", async () => {
    const user = userEvent.setup();
    const { client } = renderTray({
      fields: [
        quickActionsField(
          "task,journal:misc,journal:daily,project,contact,session-dialog,session:work,session:play",
        ),
      ],
    });
    await waitForPoll(client);
    await waitFor(() => {
      expect(client.getQueryData(queryKeys.config.all)).toBeDefined();
    });

    await user.click(screen.getByRole("button", { name: "Add a task" }));

    expect(pills()).toHaveLength(7);
  });

  it("keeps the actions that do not start a session while one runs", async () => {
    const user = userEvent.setup();
    const { client } = renderTray({
      active: [session()],
      fields: [quickActionsField("task,journal:misc,session:work")],
    });
    await waitForPoll(client);
    await waitFor(() => {
      expect(client.getQueryData(queryKeys.config.all)).toBeDefined();
    });

    await user.click(screen.getByRole("button", { name: "Add a task" }));

    expect(pills().map((pill) => pill.textContent)).toEqual([
      "Add a task",
      "New journal entry",
      "Stop Short break",
    ]);
    // The action that starts a session is gone.
    expect(screen.queryByRole("button", { name: "Start work" })).toBeNull();
  });

  it("hides a session type of the account's own while a session runs", async () => {
    const user = userEvent.setup();
    const { client } = renderTray({
      active: [session()],
      fields: [
        quickActionsField("task,session:custom-reading-books"),
        sessionTypesField(
          JSON.stringify([
            {
              id: "custom-reading-books",
              label: "Reading books",
              mode: "countdown",
              duration_minutes: 30,
              category: "learning",
              icon: "book-open",
            },
          ]),
        ),
      ],
    });
    await waitForPoll(client);
    await waitFor(() => {
      expect(client.getQueryData(queryKeys.config.all)).toBeDefined();
    });

    await user.click(screen.getByRole("button", { name: "Add a task" }));

    expect(pills().map((pill) => pill.textContent)).toEqual([
      "Add a task",
      "Stop Short break",
    ]);
    expect(screen.queryByRole("button", { name: "Start reading books" })).toBeNull();
  });
});

describe("the quick add tray with a running session", () => {
  it("offers the stop pill instead of the start pills", async () => {
    const user = userEvent.setup();
    const { client } = renderTray({ active: [session()] });
    await waitForPoll(client);

    await user.click(screen.getByRole("button", { name: "Add a task" }));

    expect(pills().map((pill) => pill.textContent)).toEqual([
      "Add a task",
      "Stop Short break",
    ]);
    // None of the start pills is there.
    for (const name of ["Start work", "Start short break", "Start long break", "Start workout", "Start play", "Start sleep"]) {
      expect(screen.queryByRole("button", { name })).toBeNull();
    }
  });

  it("keeps the add task pill, and it still opens the task form", async () => {
    const user = userEvent.setup();
    const { client } = renderTray({ active: [session()], entry: "/tasks?status=open" });
    await waitForPoll(client);

    await user.click(screen.getByRole("button", { name: "Add a task" }));
    await user.click(screen.getByRole("button", { name: "Add a task" }));

    expect(screen.getByTestId("location")).toHaveTextContent(
      "/tasks/new?returnTo=%2Ftasks%3Fstatus%3Dopen",
    );
  });

  it("names the session it stops", async () => {
    const user = userEvent.setup();
    const { client } = renderTray({ active: [session({ label: "Sleep" })] });
    await waitForPoll(client);

    await user.click(screen.getByRole("button", { name: "Add a task" }));

    expect(
      screen.getByRole("button", { name: "Stop Sleep" }),
    ).toBeInTheDocument();
  });

  it("swaps the pills in place when the poll lands", async () => {
    const user = userEvent.setup();
    const { client, setActive } = renderTray();
    await waitForPoll(client);

    await user.click(screen.getByRole("button", { name: "Add a task" }));
    expect(pills().map((pill) => pill.textContent)).toEqual([
      "Add a task",
      "Start work",
      "Start short break",
      "Start long break",
      "Start workout",
      "Start play",
      "Start sleep",
    ]);

    // The poll delivers a running session.
    setActive([session()]);
    await client.invalidateQueries({ queryKey: queryKeys.timeLog.active });

    await waitFor(() => {
      expect(pills().map((pill) => pill.textContent)).toEqual([
        "Add a task",
        "Stop Short break",
      ]);
    });
    // The tray stayed open and the button did not move.
    expect(screen.getByRole("button", { name: "Close the quick add menu" })).toHaveAttribute(
      "aria-expanded",
      "true",
    );

    // And the other way round: the session ends, the start pills come
    // back.
    setActive([]);
    await client.invalidateQueries({ queryKey: queryKeys.timeLog.active });

    await waitFor(() => {
      expect(pills().map((pill) => pill.textContent)).toEqual([
        "Add a task",
        "Start work",
        "Start short break",
        "Start long break",
        "Start workout",
        "Start play",
        "Start sleep",
      ]);
    });
  });

  it("stops the running session", async () => {
    const user = userEvent.setup();
    const { calls, client } = renderTray({ active: [session()] });
    await waitForPoll(client);

    await user.click(screen.getByRole("button", { name: "Add a task" }));
    await user.click(screen.getByRole("button", { name: "Stop Short break" }));

    await waitFor(() => {
      const stopped = calls.find((call) => call.url.endsWith("/productivity/time_log/s-1/stop"));
      expect(stopped?.method).toBe("POST");
      expect(stopped?.body).toEqual({ category: "break" });
    });
    // No session was started.
    expect(calls.some((call) => call.url.endsWith("/productivity/time_log"))).toBe(false);
    // The toast says what was stopped, and the reader stays put.
    expect(screen.getByText("Stopped: Short break")).toBeInTheDocument();
    expect(screen.getByTestId("location")).toHaveTextContent("/tasks");
    // The tray closed, like every other pill.
    expect(screen.getByRole("button", { name: "Add a task" })).toHaveAttribute(
      "aria-expanded",
      "false",
    );
    expect(tray()).toHaveAttribute("inert");
  });

  it("stays on the page when the server refuses the stop", async () => {
    const user = userEvent.setup();
    const { client } = renderTray({ active: [session()], status: 400 });
    await waitForPoll(client);

    await user.click(screen.getByRole("button", { name: "Add a task" }));
    await user.click(screen.getByRole("button", { name: "Stop Short break" }));

    await waitFor(() => {
      expect(screen.getByText("The session was refused.")).toBeInTheDocument();
    });
    expect(screen.getByTestId("location")).toHaveTextContent("/tasks");
    expect(screen.getByRole("button", { name: "Add a task" })).toHaveAttribute(
      "aria-expanded",
      "false",
    );
  });

  it("stops the most recent session, and says how many others run", async () => {
    const user = userEvent.setup();
    const { calls, client } = renderTray({
      active: [
        session({ uid: "s-2", label: "Sleep", category: "sleep" }),
        session({ uid: "s-1", label: "Short break", category: "break" }),
      ],
    });
    await waitForPoll(client);

    await user.click(screen.getByRole("button", { name: "Add a task" }));

    // One stop pill, and it carries the count of the other sessions.
    const stopPills = screen.queryAllByRole("button", { name: /^Stop / });
    expect(stopPills).toHaveLength(1);
    expect(stopPills[0]?.textContent).toBe("Stop Sleep+1");

    await user.click(screen.getByRole("button", { name: "Stop Sleep" }));

    await waitFor(() => {
      const stopped = calls.find((call) => call.url.endsWith("/productivity/time_log/s-2/stop"));
      expect(stopped?.body).toEqual({ category: "sleep" });
    });
    expect(screen.getByText("Stopped: Sleep")).toBeInTheDocument();
  });
});
