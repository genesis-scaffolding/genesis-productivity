import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { FilterButton } from "./FilterButton";

/**
 * The filter button's popover.
 *
 * The panel of the filters is taller than the room a popover has on
 * a short screen, so the rows at the end of it were below the fold
 * and could not be reached at all: the "Clear all the filters"
 * button could not be pressed. The popover therefore gets a budget
 * (the height Radix says it has) and a scroll.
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

describe("the filter popover", () => {
  it("gives the panel a budget and a scroll", async () => {
    const user = userEvent.setup();
    stubDesktop();
    render(<FilterButton count={2} content={<p>the filters</p>} onClear={vi.fn()} />);

    await user.click(screen.getByRole("button", { name: /Filters \(2\)/ }));

    const popover = document.querySelector("[data-slot=popover-content]");
    expect(popover).not.toBeNull();
    expect(popover?.className).toContain("max-h-(--radix-popover-content-available-height)");
    expect(popover?.className).toContain("overflow-y-auto");
  });

  it("keeps the button that clears the filters in the panel", async () => {
    const user = userEvent.setup();
    stubDesktop();
    const onClear = vi.fn();
    render(<FilterButton count={2} content={<p>the filters</p>} onClear={onClear} />);

    await user.click(screen.getByRole("button", { name: /Filters \(2\)/ }));
    await user.click(screen.getByRole("button", { name: "Clear all the filters" }));

    expect(onClear).toHaveBeenCalled();
  });
});
