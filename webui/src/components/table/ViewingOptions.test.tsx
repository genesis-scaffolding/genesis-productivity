import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ViewingOptions } from "./ViewingOptions";

/**
 * The viewing options of a list.
 *
 * How the list is drawn, how its rows are grouped and which columns
 * it has are one question. Each of them appears where it applies: the
 * group with the cards, the columns with the table, and the view mode
 * only where the reader can act on it.
 */

/** The viewport is the desktop one: the media query matches. */
function stubDesktop() {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query.includes("48rem"),
    media: query,
    onchange: null,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    addListener: vi.fn(),
    removeListener: vi.fn(),
    dispatchEvent: vi.fn(),
  }));
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("the viewing options", () => {
  it("offers the way the list is drawn", () => {
    stubDesktop();
    render(<ViewingOptions mode="table" view={{ choice: "auto", onChange: vi.fn() }} />);

    expect(screen.getByRole("button", { name: /Viewing options/ })).toBeInTheDocument();
  });

  it("offers no view mode on the phone", async () => {
    // The phone's list is the cards whatever the reader chose, so a
    // view mode would be a choice the reader cannot act on.
    const user = userEvent.setup();
    render(
      <ViewingOptions
        mode="cards"
        view={{ choice: "auto", onChange: vi.fn() }}
        group={{ value: null, onChange: vi.fn(), fields: [{ id: "status", header: "Status" }] }}
      />,
    );

    await user.click(screen.getByRole("button", { name: /Viewing options/ }));

    expect(screen.queryByText("Draw the list as")).toBeNull();
    // The group is still there: it is a choice of the cards.
    expect(screen.getByRole("button", { name: "Status" })).toBeInTheDocument();
  });

  it("writes the view the reader picks", async () => {
    const user = userEvent.setup();
    stubDesktop();
    const onChange = vi.fn();
    render(<ViewingOptions mode="table" view={{ choice: "auto", onChange: onChange }} />);

    await user.click(screen.getByRole("button", { name: /Viewing options/ }));
    await user.click(screen.getByRole("radio", { name: "Cards" }));

    expect(onChange).toHaveBeenCalledWith("cards");
  });

  it("offers the group when the list is drawn as cards", async () => {
    const user = userEvent.setup();
    stubDesktop();
    render(
      <ViewingOptions
        mode="cards"
        group={{
          value: "status",
          onChange: vi.fn(),
          fields: [{ id: "status", header: "Status" }],
        }}
      />,
    );

    await user.click(screen.getByRole("button", { name: /Viewing options/ }));

    expect(screen.getByRole("button", { name: "Status" })).toBeInTheDocument();
  });

  it("offers no group when the list is drawn as a table", async () => {
    const user = userEvent.setup();
    stubDesktop();
    render(
      <ViewingOptions
        mode="table"
        view={{ choice: "auto", onChange: vi.fn() }}
        group={{
          value: "status",
          onChange: vi.fn(),
          fields: [{ id: "status", header: "Status" }],
        }}
      />,
    );

    await user.click(screen.getByRole("button", { name: /Viewing options/ }));

    expect(screen.queryByRole("button", { name: "Status" })).toBeNull();
  });

  it("writes the group the reader picks", async () => {
    const user = userEvent.setup();
    stubDesktop();
    const onChange = vi.fn();
    render(
      <ViewingOptions
        mode="cards"
        group={{
          value: null,
          onChange: onChange,
          fields: [{ id: "status", header: "Status" }],
        }}
      />,
    );

    await user.click(screen.getByRole("button", { name: /Viewing options/ }));
    await user.click(screen.getByRole("button", { name: "Status" }));

    expect(onChange).toHaveBeenCalledWith("status");
  });

  it("offers the columns when the list is drawn as a table", async () => {
    const user = userEvent.setup();
    stubDesktop();
    render(
      <ViewingOptions
        mode="table"
        columns={[{ id: "title", header: "Title", visible: true, onToggle: vi.fn() }]}
      />,
    );

    await user.click(screen.getByRole("button", { name: /Viewing options/ }));

    expect(screen.getByRole("switch", { name: "The Title column" })).toBeInTheDocument();
  });

  it("offers no columns when the list is drawn as cards", async () => {
    const user = userEvent.setup();
    stubDesktop();
    render(
      <ViewingOptions
        mode="cards"
        view={{ choice: "auto", onChange: vi.fn() }}
        columns={[{ id: "title", header: "Title", visible: true, onToggle: vi.fn() }]}
      />,
    );

    await user.click(screen.getByRole("button", { name: /Viewing options/ }));

    expect(screen.queryByRole("switch", { name: "The Title column" })).toBeNull();
  });

  it("shows a column that is on, and takes it off when it is tapped", async () => {
    const user = userEvent.setup();
    stubDesktop();
    const onToggle = vi.fn();
    render(
      <ViewingOptions
        mode="table"
        columns={[{ id: "title", header: "Title", visible: true, onToggle: onToggle }]}
      />,
    );

    await user.click(screen.getByRole("button", { name: /Viewing options/ }));
    const toggle = screen.getByRole("switch", { name: "The Title column" });
    expect(toggle).toHaveAttribute("aria-checked", "true");

    await user.click(toggle);
    expect(onToggle).toHaveBeenCalledWith(false);
  });

  it("draws nothing when the list offers nothing", () => {
    stubDesktop();
    const { container } = render(<ViewingOptions mode="table" />);

    expect(container.firstChild).toBeNull();
  });
});
