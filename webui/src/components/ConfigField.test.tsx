import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { ConfigField as ConfigFieldDescriptor } from "@/api/types";

import { ConfigField } from "./ConfigField";

/**
 * One configuration field.
 *
 * The field renders a descriptor of the configuration document, so
 * the page grows a new field without a line of page code. The three
 * things it shows are the effective value, the stored value and the
 * layer the effective value came from.
 *
 * The field is a row inside a group (ADR-047): the label and the
 * values on one side, the control and the buttons on the other.
 *
 * The edit follows the patch convention (ADR-038): a save sends the
 * new value, a clear sends an explicit `null`, and a value the
 * validator rejects is refused by the API with a 422.
 */

const NTFY_URL: ConfigFieldDescriptor = {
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
  readonly: false,
};

/** A music field: the track the focus overlay loops (ADR-049). */
const FOCUS_MUSIC: ConfigFieldDescriptor = {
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
    { value: "/music/focus-flow.mp3", label: "Focus Flow" },
    { value: "/music/deep-rain.mp3", label: "Deep Rain" },
    { value: "/music/night-hum.mp3", label: "Night Hum" },
    { value: "", label: "None (silent)" },
  ],
};

/** A music field of a category: the track of that category (ADR-049). */
const FOCUS_CATEGORY_MUSIC: ConfigFieldDescriptor = {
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
    { value: "/music/focus-flow.mp3", label: "Focus Flow" },
    { value: "/music/deep-rain.mp3", label: "Deep Rain" },
    { value: "/music/night-hum.mp3", label: "Night Hum" },
    { value: "", label: "Use the default track" },
  ],
};

/** A background field: the default background of the focus overlay. */
const FOCUS_BACKGROUND: ConfigFieldDescriptor = {
  path: "focus.background_url",
  section: "focus",
  key: "background_url",
  label: "Background: Default",
  type: "background",
  value: "/backgrounds/default.gif",
  stored: "/backgrounds/default.gif",
  source: "yaml",
  env_var: "GENESIS__FOCUS__BACKGROUND_URL",
  clearable: true,
  readonly: false,
  options: [
    { value: "/backgrounds/default.gif", label: "Default" },
    { value: "/backgrounds/night.gif", label: "Night" },
  ],
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function wrapper({ children }: { children: ReactNode }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

function renderField(field: ConfigFieldDescriptor) {
  return render(<ConfigField field={field} />, { wrapper });
}

/** The body of the last PATCH the SPA sent. */
function lastPatch(fetchMock: ReturnType<typeof vi.fn>): unknown {
  const call = fetchMock.mock.calls.at(-1);
  const init = call?.[1] as RequestInit | undefined;
  return JSON.parse(String(init?.body));
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("the configuration field", () => {
  it("shows the effective value, the stored value and the layer", () => {
    renderField(NTFY_URL);

    // The value is shown twice: once as the effective value, once as
    // the stored value. Both are the same here.
    expect(screen.getAllByText("http://p3:8092")).toHaveLength(2);
    expect(screen.getByText("Effective value")).toBeInTheDocument();
    expect(screen.getByText("Stored value")).toBeInTheDocument();
    expect(screen.getByText("configs.yaml")).toBeInTheDocument();
    expect(screen.getByText("ntfy.url")).toBeInTheDocument();
  });

  it("sends the edited value", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ fields: [NTFY_URL] }));
    vi.stubGlobal("fetch", fetchMock);

    renderField(NTFY_URL);

    const input = screen.getByLabelText("ntfy server URL");
    await user.clear(input);
    await user.type(input, "http://p3:8093");
    await user.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(fetchMock.mock.calls[0]?.[0]).toBe("/api/v1/user-config");
    expect(lastPatch(fetchMock)).toEqual({ ntfy: { url: "http://p3:8093" } });
  });

  it("clears the value with an explicit null", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ fields: [NTFY_URL] }));
    vi.stubGlobal("fetch", fetchMock);

    renderField(NTFY_URL);

    await user.click(screen.getByRole("button", { name: "Clear" }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(lastPatch(fetchMock)).toEqual({ ntfy: { url: null } });
  });

  it("shows the message the API refuses a value with", async () => {
    const user = userEvent.setup();
    const fetchMock = vi
      .fn()
      .mockResolvedValue(jsonResponse({ detail: "Server URL must start with http:// or https://." }, 422));
    vi.stubGlobal("fetch", fetchMock);

    renderField(NTFY_URL);

    const input = screen.getByLabelText("ntfy server URL");
    await user.clear(input);
    await user.type(input, "not-a-url");
    await user.click(screen.getByRole("button", { name: "Save" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Server URL must start with http:// or https://.",
    );
  });

  it("offers no editor on a read-only field", () => {
    renderField({ ...NTFY_URL, readonly: true });

    expect(screen.queryByRole("button", { name: "Save" })).not.toBeInTheDocument();
    expect(screen.queryByLabelText("ntfy server URL")).not.toBeInTheDocument();
  });

  it("does not offer a clear on a field that cannot be cleared", () => {
    renderField({
      ...NTFY_URL,
      path: "onboarding.completed",
      section: "onboarding",
      key: "completed",
      label: "Onboarding completed",
      type: "boolean",
      value: false,
      stored: false,
      source: "yaml",
      env_var: null,
      clearable: false,
    });

    expect(screen.getByRole("button", { name: "Clear" })).toBeDisabled();
  });
});

/**
 * The background picker.
 *
 * A field of type `background` renders the app's own images as a
 * picker instead of a text input (ADR-045), and the URL of a custom
 * image is only asked for when the user is in custom mode.
 */
describe("the background field", () => {
  it("renders the built-in backgrounds as choices", async () => {
    const user = userEvent.setup();
    renderField(FOCUS_BACKGROUND);

    const trigger = screen.getByLabelText("Background: Default, built-in background");
    expect(trigger).toBeInTheDocument();

    await user.click(trigger);
    expect(screen.getByRole("option", { name: "Default" })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "Night" })).toBeInTheDocument();
  });

  it("sends the chosen background", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ fields: [FOCUS_BACKGROUND] }));
    vi.stubGlobal("fetch", fetchMock);

    renderField(FOCUS_BACKGROUND);

    await user.click(screen.getByLabelText("Background: Default, built-in background"));
    await user.click(screen.getByRole("option", { name: "Night" }));
    await user.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(lastPatch(fetchMock)).toEqual({ focus: { background_url: "/backgrounds/night.gif" } });
  });

  it("asks for the URL only in custom mode", () => {
    renderField(FOCUS_BACKGROUND);

    expect(screen.queryByLabelText("Background: Default, custom URL")).not.toBeInTheDocument();
  });

  it("shows the same words in a tile", () => {
    render(
      <ConfigField field={FOCUS_BACKGROUND} variant="tile" />,
      { wrapper },
    );

    expect(screen.getByText("Background: Default")).toBeInTheDocument();
    expect(screen.getByText("Effective value")).toBeInTheDocument();
    expect(screen.getByText("Stored value")).toBeInTheDocument();
    expect(screen.getByText("Layer")).toBeInTheDocument();
    expect(screen.getByText("Path")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Clear" })).toBeInTheDocument();
  });

  it("sends a custom URL", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ fields: [FOCUS_BACKGROUND] }));
    vi.stubGlobal("fetch", fetchMock);

    renderField(FOCUS_BACKGROUND);

    await user.click(screen.getByLabelText("Background: Default, built-in background"));
    await user.click(screen.getByRole("option", { name: "Custom URL" }));

    const input = screen.getByLabelText("Background: Default, custom URL");
    await user.type(input, "https://example.com/wall.gif");
    await user.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(lastPatch(fetchMock)).toEqual({ focus: { background_url: "https://example.com/wall.gif" } });
  });

  it("shows the gradient for an unset background", () => {
    renderField({ ...FOCUS_BACKGROUND, value: "", stored: null });

    expect(screen.getByText("the gradient")).toBeInTheDocument();
  });

  it("clears the value with an explicit null", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ fields: [FOCUS_BACKGROUND] }));
    vi.stubGlobal("fetch", fetchMock);

    renderField(FOCUS_BACKGROUND);

    await user.click(screen.getByRole("button", { name: "Clear" }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(lastPatch(fetchMock)).toEqual({ focus: { background_url: null } });
  });
});

/**
 * The music field.
 *
 * A field of type `music` renders the app's own tracks as a picker
 * instead of a text input (ADR-049). The picker offers the unset
 * choice too, and the field's own options name it: the silence for
 * the default track, the default track for a category's own.
 */
describe("the music field", () => {
  it("renders the tracks as choices", async () => {
    const user = userEvent.setup();
    renderField(FOCUS_MUSIC);

    const trigger = screen.getByLabelText("Music: Default, track");
    expect(trigger).toBeInTheDocument();

    await user.click(trigger);
    expect(screen.getByRole("option", { name: "Focus Flow" })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "Deep Rain" })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "Night Hum" })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "None (silent)" })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "Custom URL" })).toBeInTheDocument();
  });

  it("names the unset choice of a category's own track", async () => {
    const user = userEvent.setup();
    renderField(FOCUS_CATEGORY_MUSIC);

    await user.click(screen.getByLabelText("Music: Work, track"));
    expect(screen.getByRole("option", { name: "Use the default track" })).toBeInTheDocument();
  });

  it("sends the chosen track", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ fields: [FOCUS_MUSIC] }));
    vi.stubGlobal("fetch", fetchMock);

    renderField(FOCUS_MUSIC);

    await user.click(screen.getByLabelText("Music: Default, track"));
    await user.click(screen.getByRole("option", { name: "Deep Rain" }));
    await user.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(lastPatch(fetchMock)).toEqual({ focus: { music_track: "/music/deep-rain.mp3" } });
  });

  it("sends a track of the account's own", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ fields: [FOCUS_MUSIC] }));
    vi.stubGlobal("fetch", fetchMock);

    renderField(FOCUS_MUSIC);

    await user.click(screen.getByLabelText("Music: Default, track"));
    await user.click(screen.getByRole("option", { name: "Custom URL" }));

    const input = screen.getByLabelText("Music: Default, custom URL");
    await user.type(input, "https://example.com/track.mp3");
    await user.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(lastPatch(fetchMock)).toEqual({ focus: { music_track: "https://example.com/track.mp3" } });
  });

  it("asks for the URL only in custom mode", () => {
    renderField(FOCUS_MUSIC);

    expect(screen.queryByLabelText("Music: Default, custom URL")).not.toBeInTheDocument();
  });

  it("shows the silence for an unset track", () => {
    renderField({ ...FOCUS_MUSIC, value: "", stored: null });

    expect(screen.getByText("silent")).toBeInTheDocument();
  });

  it("clears the value with an explicit null", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ fields: [FOCUS_MUSIC] }));
    vi.stubGlobal("fetch", fetchMock);

    renderField(FOCUS_MUSIC);

    await user.click(screen.getByRole("button", { name: "Clear" }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(lastPatch(fetchMock)).toEqual({ focus: { music_track: null } });
  });
});
