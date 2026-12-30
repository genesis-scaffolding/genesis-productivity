import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { ListTable } from "./ListTable";

/**
 * The card threshold.
 *
 * A list whose columns are deliberately generous passes a lower
 * `cardMinWidth` than its scroll floor, so the table scrolls inside
 * its frame instead of swapping to cards. Without the decoupling,
 * `minWidth` alone decided both, and a wide column set never
 * rendered as a table in auto mode.
 */
describe("the card threshold", () => {
  it("stays a table above cardMinWidth even when narrower than the scroll floor", () => {
    // Not a phone: md and up.
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query === "(min-width: 48rem)",
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }));
    // The container is 900px: above the card threshold (768), below
    // the scroll floor of the columns below (1200).
    Element.prototype.getBoundingClientRect = () =>
      ({ width: 900, height: 0, x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, toJSON: () => ({}) }) as DOMRect;

    render(
      <ListTable<{ id: string }>
        columns={[
          { id: "a", header: "A", width: 600, render: (row) => row.id },
          { id: "b", header: "B", width: 600, render: (row) => row.id },
        ]}
        rows={[{ id: "r-1" }]}
        getRowId={(row) => row.id}
        page={1}
        pageSize={50}
        total={1}
        onPageChange={vi.fn()}
        cardMinWidth={768}
      />,
    );

    // The table is drawn, not the cards.
    expect(screen.getByRole("table")).toBeInTheDocument();
    expect(screen.queryByRole("list")).toBeNull();
  });
});