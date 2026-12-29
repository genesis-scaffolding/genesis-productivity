import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ToastProvider } from "@/providers/toast-provider";
import { ThemeProvider } from "@/providers/theme-provider";

import { Settings } from "./settings";

/** The theme reads the system preference: the media query is stubbed. */
function stubMedia() {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    addListener: vi.fn(),
    removeListener: vi.fn(),
    dispatchEvent: vi.fn(),
  }));
}

/**
 * The settings page.
 *
 * The page is a set of category tabs, and a group of settings is a
 * card (ADR-047). The tab is URL state: a tab is linkable, and a tab
 * that is not in the registry falls back to the first one.
 */

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

const DOCUMENT = {
  fields: [
    {
      path: "ntfy.url",
      section: "ntfy",
      key: "url",
      label: "ntfy server URL",
      type: "string",
      value: "http://p3:8092",
      stored: "http://p3:8092",
      source: "yaml",
      env_var: "GENESIS__NTFY__URL",
      clearable: true,
    },
    {
      path: "game.enabled",
      section: "game",
      key: "enabled",
      label: "Game layer",
      type: "boolean",
      value: true,
      stored: null,
      source: "default",
      env_var: null,
      clearable: true,
      readonly: false,
    },
    {
      path: "focus.pomodoro_minutes",
      section: "focus",
      key: "pomodoro_minutes",
      label: "Pomodoro",
      type: "integer",
      value: 25,
      stored: null,
      source: "default",
      env_var: "GENESIS__FOCUS__POMODORO_MINUTES",
      clearable: true,
      readonly: false,
    },
    {
      path: "focus.short_break_minutes",
      section: "focus",
      key: "short_break_minutes",
      label: "Short break",
      type: "integer",
      value: 5,
      stored: null,
      source: "default",
      env_var: "GENESIS__FOCUS__SHORT_BREAK_MINUTES",
      clearable: true,
      readonly: false,
    },
    {
      path: "focus.long_break_minutes",
      section: "focus",
      key: "long_break_minutes",
      label: "Long break",
      type: "integer",
      value: 15,
      stored: null,
      source: "default",
      env_var: "GENESIS__FOCUS__LONG_BREAK_MINUTES",
      clearable: true,
      readonly: false,
    },
    {
      path: "focus.background_url",
      section: "focus",
      key: "background_url",
      label: "Background: Default",
      type: "background",
      value: "/backgrounds/default.gif",
      stored: "/backgrounds/default.gif",
      source: "default",
      env_var: null,
      clearable: true,
      readonly: false,
      options: [{ value: "/backgrounds/default.gif", label: "Default" }],
    },
    {
      path: "focus.music_track",
      section: "focus",
      key: "music_track",
      label: "Music: Default",
      type: "music",
      value: "/music/night-hum.mp3",
      stored: "/music/night-hum.mp3",
      source: "yaml",
      env_var: "GENESIS__FOCUS__MUSIC_TRACK",
      clearable: true,
      readonly: false,
      options: [
        { value: "/music/night-hum.mp3", label: "Night Hum" },
        { value: "", label: "None (silent)" },
      ],
    },
    {
      path: "focus.music_autoplay",
      section: "focus",
      key: "music_autoplay",
      label: "Music: Autoplay",
      type: "boolean",
      value: true,
      stored: null,
      source: "default",
      env_var: null,
      clearable: true,
      readonly: false,
    },
    {
      path: "focus.music_work",
      section: "focus",
      key: "music_work",
      label: "Music: Work",
      type: "music",
      value: "",
      stored: null,
      source: "default",
      env_var: null,
      clearable: true,
      readonly: false,
      options: [
        { value: "/music/night-hum.mp3", label: "Night Hum" },
        { value: "", label: "Use the default track" },
      ],
    },
    {
      path: "onboarding.completed",
      section: "onboarding",
      key: "completed",
      label: "Onboarding completed",
      type: "boolean",
      value: true,
      stored: true,
      source: "yaml",
      env_var: null,
      clearable: false,
      readonly: true,
    },
    {
      path: "brandnew.setting",
      section: "brandnew",
      key: "setting",
      label: "A setting of a new section",
      type: "string",
      value: "hello",
      stored: "hello",
      source: "yaml",
      env_var: null,
      clearable: true,
      readonly: false,
    },
    {
      path: "quick_actions.items",
      section: "quick_actions",
      key: "items",
      label: "Quick action items",
      type: "string",
      value: "add-task,work",
      stored: "add-task,work",
      source: "yaml",
      env_var: null,
      clearable: true,
      readonly: false,
    },
  ],
};

/** The query string of the page, so the test can see the tab. */
function QueryString() {
  const location = useLocation();
  return <span data-testid="query">{location.search}</span>;
}

function renderSettings(entry = "/settings") {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  stubMedia();
  const calls: Array<{ url: string; method: string; body: unknown }> = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      calls.push({
        url,
        method: init?.method ?? "GET",
        body: init?.body ? JSON.parse(String(init.body)) : undefined,
      });
      if (url === "/api/v1/user-config" && init?.method === "PATCH") {
        return jsonResponse(DOCUMENT);
      }
      if (url === "/api/v1/user-config") return jsonResponse(DOCUMENT);
      return jsonResponse({});
    }),
  );

  render(
    <QueryClientProvider client={client}>
      <ThemeProvider>
        <ToastProvider>
          <MemoryRouter initialEntries={[entry]}>
            <Settings />
            <QueryString />
          </MemoryRouter>
        </ToastProvider>
      </ThemeProvider>
    </QueryClientProvider>,
  );
  return { calls };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("the settings page", () => {
  it("opens on the first tab, with the page's own groups", async () => {
    renderSettings();

    expect(await screen.findByText("Appearance")).toBeInTheDocument();
    expect(screen.getByText("Account")).toBeInTheDocument();
    expect(screen.getByText("Sign out")).toBeInTheDocument();
    // The game section is the General tab's own section.
    expect(screen.getByText("Game")).toBeInTheDocument();
    expect((await screen.findAllByText("Game layer")).length).toBeGreaterThan(0);
    // The ntfy field is on another tab.
    expect(screen.queryByText("ntfy server URL")).not.toBeInTheDocument();
  });

  it("puts a section no tab owns in the other settings", async () => {
    renderSettings();

    expect(await screen.findByText("Other settings")).toBeInTheDocument();
    expect(screen.getByText("A setting of a new section")).toBeInTheDocument();
  });

  it("shows the ntfy fields on the notifications tab", async () => {
    renderSettings("/settings?tab=notifications");

    expect(await screen.findByText("ntfy server URL")).toBeInTheDocument();
    expect(screen.getByText("ntfy server")).toBeInTheDocument();
    expect(screen.queryByText("Game layer")).not.toBeInTheDocument();
  });

  it("shows the backgrounds on the focus tab", async () => {
    renderSettings("/settings?tab=focus");

    expect(await screen.findByText("Default background")).toBeInTheDocument();
    expect(screen.getByText("Category backgrounds")).toBeInTheDocument();
    expect(screen.queryByText("ntfy server URL")).not.toBeInTheDocument();
  });

  /**
   * The music on the focus tab.
   *
   * The music lives where the other focus settings live: the focus
   * tab (ADR-049). The default track and the autoplay switch are
   * settings of their own, and a category's own track is a list of
   * choices, the way the category backgrounds are.
   */
  it("shows the music on the focus tab", async () => {
    renderSettings("/settings?tab=focus");

    expect(await screen.findByText("Music")).toBeInTheDocument();
    expect(screen.getByText("Music by category")).toBeInTheDocument();
    expect(await screen.findByText("Music: Default")).toBeInTheDocument();
    expect(screen.getByText("Music: Autoplay")).toBeInTheDocument();
    expect(screen.getByText("Music: Work")).toBeInTheDocument();
  });

  it("keeps the music out of the background groups", async () => {
    renderSettings("/settings?tab=focus");

    const title = await screen.findByText("Category backgrounds");
    const card = title.closest('[data-slot="card"]');
    // The category backgrounds group holds the backgrounds only.
    expect(card?.textContent).not.toContain("Music: Work");
  });

  /**
   * The session durations on the focus tab.
   *
   * The lengths of the work session and of the two breaks are
   * settings of their own, and they come first: the card is the
   * top-most one of the Focus tab.
   */
  it("shows the session durations first on the focus tab", async () => {
    renderSettings("/settings?tab=focus");

    expect(await screen.findByText("Session durations")).toBeInTheDocument();
    expect(await screen.findByLabelText("Pomodoro")).toBeInTheDocument();
    expect(screen.getByLabelText("Short break")).toBeInTheDocument();
    expect(screen.getByLabelText("Long break")).toBeInTheDocument();

    // The durations are the first card of the tab, and the session
    // types the second (ADR-056): the durations, the types, then
    // the focus's own groups.
    const titles = Array.from(
      document.querySelectorAll('[data-slot="card-title"]'),
    ).map((node) => node.textContent);
    expect(titles[0]).toBe("Session durations");
    expect(titles[1]).toBe("Session types");
  });

  it("keeps the durations out of the other focus groups", async () => {
    renderSettings("/settings?tab=focus");

    const title = await screen.findByText("Category backgrounds");
    const card = title.closest('[data-slot="card"]');
    // The background groups hold the backgrounds only.
    expect(card?.textContent).not.toContain("Pomodoro");
  });

  it("saves a duration into the focus section", async () => {
    const user = userEvent.setup();
    const { calls } = renderSettings("/settings?tab=focus");

    const field = await screen.findByLabelText("Pomodoro");
    await user.clear(field);
    await user.type(field, "40");
    const controls = field.closest("div.min-w-0.space-y-3");
    expect(controls).not.toBeNull();
    await user.click(within(controls as HTMLElement).getByRole("button", { name: "Save" }));

    await waitFor(() => {
      const patched = calls.find(
        (call) => call.method === "PATCH" && call.url === "/api/v1/user-config",
      );
      expect(patched?.body).toEqual({ focus: { pomodoro_minutes: 40 } });
    });
  });

  /**
   * The quick actions on their own tab.
   *
   * The tray's list is the account's own (ADR-055), so the tab owns
   * the section and the tab is not on any other tab. The tab shows
   * the menu as the tray shows it: the two cards, the chosen list
   * and the available actions.
   */
  it("shows the quick actions on the quick actions tab", async () => {
    renderSettings("/settings?tab=quick-actions");

    expect(await screen.findByText("In the quick menu")).toBeInTheDocument();
    expect(screen.getByText("Available actions")).toBeInTheDocument();
    // The other tabs' settings are not here.
    expect(screen.queryByText("ntfy server URL")).not.toBeInTheDocument();
  });

  it("keeps the quick actions off the other tabs", async () => {
    renderSettings("/settings?tab=general");

    expect(await screen.findByText("Appearance")).toBeInTheDocument();
    expect(screen.queryByText("In the quick menu")).not.toBeInTheDocument();
  });

  it("shows the setup state on the setup tab", async () => {
    renderSettings("/settings?tab=setup");

    expect(await screen.findByText("Setup state")).toBeInTheDocument();
    expect(screen.getAllByText("Run setup again").length).toBeGreaterThan(0);
    expect(await screen.findByText("Onboarding completed")).toBeInTheDocument();
  });

  it("shows the backup tools on the data tab", async () => {
    renderSettings("/settings?tab=data");

    expect(await screen.findByText("Download backup")).toBeInTheDocument();
    expect(screen.getByText("Restore from backup")).toBeInTheDocument();
    expect(screen.queryByText("ntfy server URL")).not.toBeInTheDocument();
  });

  it("falls back to the first tab when the tab is not in the registry", async () => {
    renderSettings("/settings?tab=nonsense");

    expect(await screen.findByText("Appearance")).toBeInTheDocument();
    expect(screen.queryByText("ntfy server URL")).not.toBeInTheDocument();
  });

  it("keeps the tab in the URL", async () => {
    const user = userEvent.setup();
    renderSettings();

    await user.click(await screen.findByRole("tab", { name: "Notifications" }));

    expect(screen.getByTestId("query")).toHaveTextContent("tab=notifications");
  });

  it("drops the parameter on the first tab", async () => {
    const user = userEvent.setup();
    renderSettings("/settings?tab=focus");

    await user.click(await screen.findByRole("tab", { name: "General" }));

    expect(screen.getByTestId("query").textContent).toBe("");
  });

  it("keeps the mobile tab strip horizontal-only and hides its scrollbar", async () => {
    renderSettings();

    const list = (await screen.findByRole("tablist")) as HTMLElement;
    const strip = list.parentElement as HTMLElement;

    expect(strip.className).toContain("overflow-x-auto");
    expect(strip.className).toContain("overflow-y-hidden");
    expect(strip.className).toContain("scrollbar-hidden");
  });
});
