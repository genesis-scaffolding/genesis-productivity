import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";

import { DataTable } from "./DataTable";
import { rowActionsColumn } from "./row-actions";

/**
 * The row menu.
 *
 * Every list has one: the task list, the project list, and the ones
 * that come after them. The menu is in the corner of the row, and it
 * goes quiet while a selection is in progress.
 */

interface Row {
  uid: string;
  title: string;
}

const ROWS: Row[] = [
  { uid: "r-1", title: "One" },
  { uid: "r-2", title: "Two" },
];

function renderTable(onSelect = vi.fn()) {
  const columns = [
    {
      id: "title",
      header: "Title",
      render: (row: Row) => row.title,
    },
    rowActionsColumn<Row>({
      label: (row) => row.title,
      actions: (row) => [
        { label: "Open", href: `/rows/${row.uid}` },
        { label: "Delete", onSelect: () => onSelect(row), danger: true, separatorBefore: true },
      ],
    }),
  ];

  return render(
    <MemoryRouter>
      <DataTable<Row>
        columns={columns}
        rows={ROWS}
        view="table"
        getRowId={(row) => row.uid}
        getRowLabel={(row) => row.title}
        sort={[]}
        onSortChange={() => undefined}
        page={1}
        pageSize={50}
        total={ROWS.length}
        onPageChange={() => undefined}
      />
    </MemoryRouter>,
  );
}

describe("the row menu", () => {
  it("names the row by its own name", () => {
    renderTable();

    expect(screen.getByRole("button", { name: "The actions of One" })).toBeInTheDocument();
  });

  it("offers the actions of the row", async () => {
    const user = userEvent.setup();
    renderTable();

    await user.click(screen.getByRole("button", { name: "The actions of One" }));

    expect(await screen.findByRole("menuitem", { name: "Open" })).toHaveAttribute(
      "href",
      "/rows/r-1",
    );
    expect(screen.getByRole("menuitem", { name: "Delete" })).toBeInTheDocument();
  });

  it("runs the action of the row", async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    renderTable(onSelect);

    await user.click(screen.getByRole("button", { name: "The actions of Two" }));
    await user.click(await screen.findByRole("menuitem", { name: "Delete" }));

    expect(onSelect).toHaveBeenCalledWith(ROWS[1]);
  });

  it("stays in the corner of the row, so it does not scroll out of reach", () => {
    renderTable();

    const table = screen.getByRole("table");
    const headers = within(table).getAllByRole("columnheader");
    const last = headers[headers.length - 1];

    expect(last).toHaveTextContent("");
  });
});
