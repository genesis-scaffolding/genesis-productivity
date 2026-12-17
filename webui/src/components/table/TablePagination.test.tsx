import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { TablePagination } from "./TablePagination";

/**
 * The pager.
 *
 * The count of a list is not known until the API has answered, and
 * until then the pager draws a placeholder: "0 of 0" is a count the
 * browser invented (ADR-046).
 */
describe("the pager", () => {
  it("draws a placeholder and no count while the total is not known yet", () => {
    const view = render(
      <TablePagination
        page={1}
        pageSize={50}
        total={undefined}
        shown={0}
        onPageChange={() => undefined}
        onLoadMore={() => undefined}
      />,
    );

    // No false zero, and no page count.
    expect(screen.queryByText("0 of 0")).toBeNull();
    expect(screen.queryByText(/Page 1 of/)).toBeNull();

    // The placeholders are there: the count and the page count.
    expect(view.container.querySelectorAll("[data-placeholder='count']")).toHaveLength(2);

    // And the pager is off: there is no page to go to yet.
    expect(screen.getByRole("button", { name: "Previous" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Next" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Load more" })).toBeDisabled();
  });

  it("draws the count when the total is known", () => {
    const view = render(
      <TablePagination
        page={1}
        pageSize={50}
        total={120}
        shown={50}
        onPageChange={() => undefined}
        onLoadMore={() => undefined}
      />,
    );

    expect(screen.getByText("50 of 120")).toBeInTheDocument();
    expect(screen.getByText("Page 1 of 3")).toBeInTheDocument();
    expect(view.container.querySelector("[data-placeholder='count']")).toBeNull();
  });
});
