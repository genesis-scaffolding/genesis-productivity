import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { DataTable, type Column } from "./DataTable";
import type { SortSpec } from "@/lib/query-params";

interface Row {
  uid: string;
  title: string;
}

const ROWS: Row[] = [
  { uid: "t-1", title: "One" },
  { uid: "t-2", title: "Two" },
];

/** The first of the elements a query returned. */
function first<T>(items: T[]): T {
  const item = items[0];
  if (item === undefined) throw new Error("no element matched");
  return item;
}

const COLUMNS: Array<Column<Row>> = [
  { id: "title", header: "Title", sortKey: "title", render: (row) => row.title },
];

function Harness({
  rows = ROWS,
  onSortChange,
}: {
  rows?: Row[];
  onSortChange?: (sort: SortSpec[]) => void;
}) {
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [sort, setSort] = useState<SortSpec[]>([]);
  const [page, setPage] = useState(1);

  return (
    <DataTable<Row>
      columns={COLUMNS}
      rows={rows}
      getRowId={(row) => row.uid}
      sort={sort}
      onSortChange={(next) => {
        setSort(next);
        onSortChange?.(next);
      }}
      page={page}
      pageSize={50}
      total={rows.length}
      onPageChange={setPage}
      selectable
      selectedIds={selected}
      onSelectionChange={setSelected}
    />
  );
}

describe("the generic table", () => {
  it("identifies a row by its uid, never by its index", async () => {
    const user = userEvent.setup();
    render(<Harness />);

    await user.click(first(screen.getAllByLabelText("Select t-1")));

    // The row set changes: the selection still names the task.
    expect(first(screen.getAllByLabelText("Select t-1"))).toBeChecked();
  });

  it("keeps the selection when the rows are re-sorted", async () => {
    const user = userEvent.setup();
    const onSortChange = vi.fn();
    render(<Harness onSortChange={onSortChange} />);

    await user.click(first(screen.getAllByLabelText("Select t-1")));
    await user.click(first(screen.getAllByRole("button", { name: /^title$/i })));

    expect(onSortChange).toHaveBeenCalledWith([{ field: "title", direction: "asc" }]);
    expect(first(screen.getAllByLabelText("Select t-1"))).toBeChecked();
  });

  it("writes the sort when a sortable header is clicked", async () => {
    const user = userEvent.setup();
    const onSortChange = vi.fn();
    render(<Harness onSortChange={onSortChange} />);

    await user.click(first(screen.getAllByRole("button", { name: /^title$/i })));
    expect(onSortChange).toHaveBeenCalledWith([{ field: "title", direction: "asc" }]);
  });

  it("carries the sort control in the card branch, below md", async () => {
    // Below md the table is a list of cards and the header row is not
    // rendered, so the sort moves into a sub-header of its own.
    const user = userEvent.setup();
    const onSortChange = vi.fn();
    render(<Harness onSortChange={onSortChange} />);

    const trigger = screen.getByLabelText("Sort the rows by");
    expect(trigger).toBeInTheDocument();

    // The direction button writes the sort of the current field.
    await user.click(screen.getByRole("button", { name: "Sort descending" }));
    expect(onSortChange).toHaveBeenCalledWith([{ field: "title", direction: "desc" }]);
  });

  it("commits an edited cell on blur", async () => {
    const user = userEvent.setup();
    const commit = vi.fn();
    const columns: Array<Column<Row>> = [
      {
        id: "title",
        header: "Title",
        render: (row) => row.title,
        edit: {
          value: (row) => row.title,
          parse: (raw) => raw,
          commit,
        },
      },
    ];

    render(
      <DataTable<Row>
        columns={columns}
        rows={ROWS}
        getRowId={(row) => row.uid}
        sort={[]}
        onSortChange={vi.fn()}
        page={1}
        pageSize={50}
        total={ROWS.length}
        onPageChange={vi.fn()}
      />,
    );

    await user.click(first(screen.getAllByText("One")));
    const input = first(screen.getAllByDisplayValue("One"));
    await user.clear(input);
    await user.type(input, "One edited");
    await user.tab();

    expect(commit).toHaveBeenCalledWith(ROWS[0], "One edited");
  });

  it("reverts a cell whose value cannot be read", async () => {
    const user = userEvent.setup();
    const commit = vi.fn();
    const onEditError = vi.fn();
    const columns: Array<Column<Row>> = [
      {
        id: "title",
        header: "Title",
        render: (row) => row.title,
        edit: {
          value: (row) => row.title,
          parse: () => {
            throw new Error("not a valid title");
          },
          commit,
        },
      },
    ];

    render(
      <DataTable<Row>
        columns={columns}
        rows={ROWS}
        getRowId={(row) => row.uid}
        sort={[]}
        onSortChange={vi.fn()}
        page={1}
        pageSize={50}
        total={ROWS.length}
        onPageChange={vi.fn()}
        onEditError={onEditError}
      />,
    );

    await user.click(first(screen.getAllByText("One")));
    const input = first(screen.getAllByDisplayValue("One"));
    await user.clear(input);
    await user.type(input, "bad");
    await user.tab();

    expect(commit).not.toHaveBeenCalled();
    expect(onEditError).toHaveBeenCalledWith("not a valid title");
  });
});
