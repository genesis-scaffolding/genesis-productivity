import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { ViewModeButton } from "./ViewModeButton";

describe("the view button", () => {
  it("offers the cards when the list is a table", () => {
    render(<ViewModeButton mode="table" onChange={vi.fn()} />);

    const button = screen.getByRole("button", { name: /card view/i });
    expect(button).toHaveTextContent("Card view");
  });

  it("offers the table when the list is cards", () => {
    render(<ViewModeButton mode="cards" onChange={vi.fn()} />);

    const button = screen.getByRole("button", { name: /table view/i });
    expect(button).toHaveTextContent("Table view");
  });

  it("writes the view it offers", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<ViewModeButton mode="table" onChange={onChange} />);

    await user.click(screen.getByRole("button", { name: /card view/i }));
    expect(onChange).toHaveBeenCalledWith("cards");
  });

  it("is for the screens with the room for it", () => {
    render(<ViewModeButton mode="table" onChange={vi.fn()} />);

    // On a phone the list is always the cards, so the button has
    // nothing to offer there.
    const button = screen.getByRole("button", { name: /card view/i });
    expect(button).toHaveClass("hidden");
    expect(button).toHaveClass("md:inline-flex");
  });
});
