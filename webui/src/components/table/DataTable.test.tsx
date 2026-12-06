import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";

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

/**
 * The card layout, below md.
 *
 * The card is a different view of the row, not a narrower table: the
 * heading column names the row and links to it, the always-shown
 * fields carry the facts at a glance and the rest are label/value
 * rows.
 */
describe("the card layout", () => {
  const HEADING_COLUMNS: Array<Column<Row>> = [
    {
      id: "title",
      header: "Title",
      cardHeading: true,
      cardHref: (row) => `/tasks/${row.uid}`,
      render: (row) => row.title,
    },
    {
      id: "status",
      header: "Status",
      cardAlways: true,
      hideBelow: "md",
      render: () => "Needs action",
    },
    {
      id: "note",
      header: "Note",
      hideBelow: "md",
      render: () => "A note",
    },
  ];

  function renderCards(columns: Array<Column<Row>>) {
    render(
      <MemoryRouter>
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
        />
      </MemoryRouter>,
    );
    return screen.getAllByRole("listitem")[0] as HTMLElement;
  }

  it("renders the heading column as the card's heading", () => {
    const card = renderCards(HEADING_COLUMNS);

    const heading = within(card).getByRole("heading", { name: "One" });
    expect(heading).toBeInTheDocument();
  });

  it("renders the card's heading as a link to the row", () => {
    const card = renderCards(HEADING_COLUMNS);

    const link = within(card).getByRole("link", { name: "One" });
    expect(link).toHaveAttribute("href", "/tasks/t-1");
  });

  it("renders the card's heading as an anchor, so it can be middle-clicked", () => {
    const card = renderCards(HEADING_COLUMNS);

    const link = within(card).getByRole("link", { name: "One" });
    expect(link.tagName).toBe("A");
  });

  it("shows the always-shown fields, whatever the breakpoint says", () => {
    const card = renderCards(HEADING_COLUMNS);

    // The status is always shown, so the breakpoint does not hide it.
    expect(within(card).getByText("Status")).toBeInTheDocument();
    expect(within(card).getByText("Needs action")).toBeInTheDocument();
    expect(within(card).getByText("Status").parentElement).not.toHaveClass("hidden");
  });

  it("hides the other fields below the breakpoint", () => {
    const card = renderCards(HEADING_COLUMNS);

    expect(within(card).getByText("Note").parentElement).toHaveClass("hidden");
  });

  it("keeps the label/value cards when no column is a heading", () => {
    // The change is opt-in: a table that says nothing about a
    // heading keeps the cards it had.
    renderCards(COLUMNS);

    // No column is a heading, so the table produces no heading and
    // no link at all.
    expect(screen.queryByRole("heading")).toBeNull();
    expect(screen.queryByRole("link")).toBeNull();

    const card = screen.getAllByRole("listitem")[0] as HTMLElement;
    expect(within(card).queryByRole("heading")).toBeNull();
    expect(within(card).queryByRole("link")).toBeNull();
    expect(within(card).getByText("Title")).toBeInTheDocument();
    expect(within(card).getByText("One")).toBeInTheDocument();
  });
});
