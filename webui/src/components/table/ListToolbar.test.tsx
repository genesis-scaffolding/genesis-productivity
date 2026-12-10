import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ListToolbar } from "./ListToolbar";

/**
 * The toolbar of a list.
 *
 * The controls of a list live in one place: the search, the filters,
 * the sort and the viewing options. What a list shows is the list's
 * own decision, so every part of the toolbar is optional.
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

describe("the toolbar", () => {
  it("shows the controls the list offers, and nothing else", () => {
    stubDesktop();
    render(
      <ListToolbar
        search={{ id: "q", value: "", onCommit: vi.fn() }}
        filters={{ count: 2, content: <p>the filters</p> }}
        sort={{ fields: [{ field: "name", header: "Name" }], levels: [], onChange: vi.fn() }}
      />,
    );

    expect(screen.getByLabelText("Search")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Filters \(2\)/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Sort/ })).toBeInTheDocument();
  });

  it("shows no filter button when the list has no filters", () => {
    stubDesktop();
    render(<ListToolbar search={{ id: "q", value: "", onCommit: vi.fn() }} />);

    expect(screen.queryByRole("button", { name: /Filters/ })).toBeNull();
  });

  it("shows no sort button when the list has no sort control", () => {
    stubDesktop();
    render(
      <ListToolbar
        sort={{ fields: [{ field: "name", header: "Name" }], levels: [], onChange: vi.fn(), button: false }}
      />,
    );

    // The list still sorts by its headers: the button is the control
    // for a list whose headers are not in reach.
    expect(screen.queryByRole("button", { name: /Sort/ })).toBeNull();
  });

  it("says what the list is sorted by", () => {
    stubDesktop();
    render(
      <ListToolbar
        sort={{
          fields: [{ field: "name", header: "Name" }],
          levels: [{ field: "name", direction: "desc" }],
          onChange: vi.fn(),
        }}
      />,
    );

    expect(screen.getByRole("button", { name: /Name/ })).toBeInTheDocument();
  });

  it("names a sort field that is not a column", () => {
    stubDesktop();
    render(
      <ListToolbar
        sort={{
          fields: [{ field: "name", header: "Name" }],
          levels: [{ field: "next_occurrence_date", direction: "asc" }],
          onChange: vi.fn(),
        }}
      />,
    );

    expect(screen.getByRole("button", { name: /Next occurrence date/ })).toBeInTheDocument();
  });

  it("shows the search as a condition when a search is on", () => {
    stubDesktop();
    render(<ListToolbar search={{ id: "q", value: "rent", onCommit: vi.fn() }} />);

    expect(screen.getByText("Search: rent")).toBeInTheDocument();
  });

  it("removes the search when its chip is tapped", async () => {
    const user = userEvent.setup();
    stubDesktop();
    const onCommit = vi.fn();
    render(<ListToolbar search={{ id: "q", value: "rent", onCommit: onCommit }} />);

    await user.click(screen.getByRole("button", { name: "Remove the filter Search: rent" }));

    expect(onCommit).toHaveBeenCalledWith("");
  });

  it("shows the conditions the list gives it", () => {
    stubDesktop();
    render(
      <ListToolbar
        search={{ id: "q", value: "", onCommit: vi.fn() }}
        conditions={<span>In progress</span>}
      />,
    );

    expect(screen.getByText("In progress")).toBeInTheDocument();
  });

  it("draws no conditions row when there are no conditions", () => {
    stubDesktop();
    const { container } = render(<ListToolbar search={{ id: "q", value: "", onCommit: vi.fn() }} />);

    expect(container.querySelector("[data-conditions]")).toBeNull();
  });

  it("shows the viewing options of the list", () => {
    stubDesktop();
    render(
      <ListToolbar
        viewing={{
          mode: "table",
          view: { choice: "auto", onChange: vi.fn() },
          columns: [{ id: "title", header: "Title", visible: true, onToggle: vi.fn() }],
        }}
      />,
    );

    expect(screen.getByRole("button", { name: /Viewing options/ })).toBeInTheDocument();
  });

  it("draws no viewing options when the list offers none", () => {
    stubDesktop();
    render(<ListToolbar search={{ id: "q", value: "", onCommit: vi.fn() }} />);

    expect(screen.queryByRole("button", { name: /Viewing options/ })).toBeNull();
  });

  it("shows the phone's layout: the search on its own row", () => {
    // The phone has no matchMedia, so it is the phone layout.
    render(<ListToolbar search={{ id: "q", value: "", onCommit: vi.fn() }} />);

    expect(document.querySelector("[data-toolbar='phone']")).not.toBeNull();
    expect(document.querySelector("[data-toolbar='desktop']")).toBeNull();
  });

  it("draws no conditions row on the phone", () => {
    render(<ListToolbar search={{ id: "q", value: "rent", onCommit: vi.fn() }} />);

    // The phone's search field carries the search: the row of chips
    // would cost the reader a line of screen for nothing.
    expect(document.querySelector("[data-conditions]")).toBeNull();
  });
});
