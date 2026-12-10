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
  view,
}: {
  rows?: Row[];
  onSortChange?: (sort: SortSpec[]) => void;
  view?: "table" | "cards";
}) {
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [sort, setSort] = useState<SortSpec[]>([]);
  const [page, setPage] = useState(1);

  return (
    <DataTable<Row>
      columns={COLUMNS}
      rows={rows}
      view={view}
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

  it("carries the sort control when the list is drawn as cards", async () => {
    // The cards have no header row, so the sort moves into a control
    // of its own.
    const user = userEvent.setup();
    const onSortChange = vi.fn();
    render(<Harness onSortChange={onSortChange} view="cards" />);

    const trigger = screen.getByLabelText("Sort the rows by");
    expect(trigger).toBeInTheDocument();

    // The direction button writes the sort of the current field.
    await user.click(screen.getByRole("button", { name: "Sort descending" }));
    expect(onSortChange).toHaveBeenCalledWith([{ field: "title", direction: "desc" }]);
  });

  it("carries no sort control when the list is drawn as a table", () => {
    // The table's header carries the sort, so a second control would
    // be two ways of doing the same thing.
    render(<Harness view="table" />);

    expect(screen.queryByLabelText("Sort the rows by")).toBeNull();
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
 * The widgets of a row, while a selection is in progress.
 *
 * A selection that is not empty turns the row's widgets off: the
 * title is not a link, the row's menu does not open and the editable
 * cells are not buttons. A tap that was meant for a task then lands
 * on the selection, and a mistap cannot open a task or start an
 * edit.
 */
describe("the rows while a selection is in progress", () => {
  const EDITABLE_COLUMNS: Array<Column<Row>> = [
    {
      id: "title",
      header: "Title",
      render: (row) => row.title,
      edit: {
        value: (row) => row.title,
        parse: (raw) => raw,
        commit: vi.fn(),
      },
    },
  ];

  const HEADING_COLUMNS: Array<Column<Row>> = [
    {
      id: "title",
      header: "Title",
      cardHeading: true,
      cardHref: (row) => `/tasks/${row.uid}`,
      render: (row) => row.title,
    },
  ];

  it("leaves the editable cell a button when no selection is in progress", async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter>
        <DataTable<Row>
          columns={EDITABLE_COLUMNS}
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

    // The cell is a button, so a click starts the edit.
    await user.click(first(screen.getAllByText("One")));
    expect(first(screen.getAllByDisplayValue("One"))).toBeInTheDocument();
  });

  it("makes the editable cell inert while a selection is in progress", async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter>
        <DataTable<Row>
          columns={EDITABLE_COLUMNS}
          rows={ROWS}
          getRowId={(row) => row.uid}
          sort={[]}
          onSortChange={vi.fn()}
          page={1}
          pageSize={50}
          total={ROWS.length}
          onPageChange={vi.fn()}
          selecting
        />
      </MemoryRouter>,
    );

    // The cell shows its value and is not a button: a tap does not
    // start an edit.
    const cell = first(screen.getAllByText("One"));
    expect(cell.tagName).not.toBe("BUTTON");
    await user.click(cell);
    expect(screen.queryByDisplayValue("One")).toBeNull();
  });

  it("leaves the card's heading a link when no selection is in progress", () => {
    render(
      <MemoryRouter>
        <DataTable<Row>
          columns={HEADING_COLUMNS}
          rows={ROWS}
          view="cards"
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

    const card = screen.getAllByRole("listitem")[0] as HTMLElement;
    expect(within(card).getByRole("link", { name: "One" })).toBeInTheDocument();
  });

  it("makes the card's heading inert while a selection is in progress", () => {
    render(
      <MemoryRouter>
        <DataTable<Row>
          columns={HEADING_COLUMNS}
          rows={ROWS}
          view="cards"
          getRowId={(row) => row.uid}
          sort={[]}
          onSortChange={vi.fn()}
          page={1}
          pageSize={50}
          total={ROWS.length}
          onPageChange={vi.fn()}
          selecting
        />
      </MemoryRouter>,
    );

    const card = screen.getAllByRole("listitem")[0] as HTMLElement;

    // The heading keeps its text and its place, and it is not a link.
    expect(within(card).getByRole("heading", { name: "One" })).toBeInTheDocument();
    expect(within(card).queryByRole("link")).toBeNull();
  });
});

/**
 * The column widths.
 *
 * The widths are pixel widths: a badge, a date and an icon have a
 * size, and a share squeezes them at a narrow table. The flexible
 * column takes what the fixed columns leave, and the table has a
 * minimum width so the flexible column never collapses to nothing.
 * The layout is fixed, so the content of a cell cannot move a
 * column.
 */
describe("the column widths", () => {
  const SIZED_COLUMNS: Array<Column<Row>> = [
    { id: "title", header: "Title", flexible: true, minWidth: 140, render: (row) => row.title },
    { id: "status", header: "Status", width: 125, render: () => "Needs action" },
    { id: "priority", header: "Priority", width: 86, render: () => "5" },
  ];

  function renderTable(columns: Array<Column<Row>>, selectable = false) {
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
        selectable={selectable}
      />,
    );
    return screen.getAllByRole("columnheader");
  }

  it("gives every sized column the width it asked for", () => {
    const heads = renderTable(SIZED_COLUMNS);

    expect(heads.map((head) => head.style.width)).toEqual(["", "125px", "86px"]);
  });

  it("leaves the flexible column to take what is left", () => {
    const heads = renderTable(SIZED_COLUMNS);

    expect(heads[0]?.style.width).toBe("");
  });

  it("uses the fixed layout when the columns have widths", () => {
    renderTable(SIZED_COLUMNS);

    // The content of a cell cannot move a column: the widths are the
    // same on every page.
    expect(screen.getByRole("table")).toHaveClass("table-fixed");
  });

  it("keeps the automatic layout when a column declares no width", () => {
    const heads = renderTable(COLUMNS);

    expect(screen.getByRole("table")).not.toHaveClass("table-fixed");
    expect(heads[0]?.style.width).toBe("");
  });

  it("gives the selection column a strip of its own", () => {
    const heads = renderTable(SIZED_COLUMNS, true);

    expect(heads[0]?.style.width).toBe("40px");
  });

  it("is never narrower than its columns and the least the title is worth", () => {
    renderTable(SIZED_COLUMNS, true);

    // 125 + 86 + the selection strip of 40, plus the title's floor.
    expect(screen.getByRole("table").style.minWidth).toBe("391px");
  });
});

/**
 * The header.
 *
 * The button of a sortable header fills its cell, so it can never
 * overflow it. A header that overflowed its cell was painted as a
 * stray "..." at the cell's edge, and the more columns the table had
 * the more of them there were.
 */
describe("the header", () => {
  const SORTABLE: Array<Column<Row>> = [
    { id: "title", header: "Title", sortKey: "title", width: 200, render: (row) => row.title },
    { id: "status", header: "Status", sortKey: "status", width: 125, render: () => "Needs action" },
  ];

  function renderTable() {
    render(
      <DataTable<Row>
        columns={SORTABLE}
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
    return screen.getAllByRole("columnheader");
  }

  it("fills the cell with the button of a sortable header", () => {
    const heads = renderTable();

    const button = heads[0]?.querySelector("button");
    expect(button?.className).toContain("w-full");
  });

  it("lets the label of the header truncate, and keeps the chevron", () => {
    const heads = renderTable();

    const label = heads[0]?.querySelector("span");
    expect(label?.className).toContain("truncate");
    expect(heads[0]?.querySelector("svg")).not.toBeNull();
  });
});

/**
 * The sticky columns.
 *
 * A table whose columns are as wide as they need to be is wider than
 * the space it has, and it scrolls sideways. The columns that carry
 * the row's identity and the row's actions stay at the edges, so a
 * reader who scrolls to see a date still sees the task it belongs to
 * and can still reach the row's menu.
 */
describe("the sticky columns", () => {
  const STICKY: Array<Column<Row>> = [
    { id: "title", header: "Title", flexible: true, minWidth: 140, sticky: "left", render: (row) => row.title },
    { id: "status", header: "Status", width: 125, render: () => "Needs action" },
    { id: "actions", header: "", width: 46, sticky: "right", render: () => null },
  ];

  function renderTable() {
    render(
      <DataTable<Row>
        columns={STICKY}
        rows={ROWS}
        getRowId={(row) => row.uid}
        sort={[]}
        onSortChange={vi.fn()}
        page={1}
        pageSize={50}
        total={ROWS.length}
        onPageChange={vi.fn()}
        selectable
      />,
    );
    return screen.getAllByRole("columnheader");
  }

  it("pins the left column after the selection strip", () => {
    const heads = renderTable();

    // The selection strip is 40px wide, so the title sits at 40.
    expect(heads[1]?.style.position).toBe("sticky");
    expect(heads[1]?.style.left).toBe("40px");
  });

  it("pins the selection strip at the left edge", () => {
    const heads = renderTable();

    expect(heads[0]?.style.position).toBe("sticky");
    expect(heads[0]?.style.left).toBe("0px");
  });

  it("pins the right column at the right edge", () => {
    const heads = renderTable();

    expect(heads[3]?.style.position).toBe("sticky");
    expect(heads[3]?.style.right).toBe("0px");
  });

  it("says that the table continues under a pinned column", () => {
    const heads = renderTable();

    // The shadow is what says so: the column under a pinned one is
    // hidden, and without the shadow there is nothing to say it.
    expect(heads[1]?.className).toContain("shadow-");
    expect(heads[3]?.className).toContain("shadow-");
  });

  it("gives a pinned cell an opaque background", () => {
    const heads = renderTable();

    // A half-transparent tint lets the column under it show
    // through, so the pinned cell is painted with the tint
    // composited over the canvas.
    expect(heads[1]?.className).toContain("bg-canvas");
    expect(heads[1]?.className).not.toContain("bg-muted/50");
  });
});

/**
 * The selection checkbox.
 *
 * The base layer makes every button 44 by 44 on a touch device, and
 * the table's selection column is 40px wide, so the cell clipped the
 * overflow and the box was drawn as a tall rectangle with its right
 * edge cut off. It showed on every touch device at the table's
 * breakpoint.
 */
describe("the selection checkbox", () => {
  function renderTable() {
    render(
      <DataTable<Row>
        columns={COLUMNS}
        rows={ROWS}
        getRowId={(row) => row.uid}
        sort={[]}
        onSortChange={vi.fn()}
        page={1}
        pageSize={50}
        total={ROWS.length}
        onPageChange={vi.fn()}
        selectable
      />,
    );
  }

  it("keeps its own size and is centred in the cell", () => {
    renderTable();

    const checkbox = screen.getAllByRole("checkbox")[0];
    expect(checkbox).toBeDefined();
    // The auto margins centre it. The cell cannot be made a flex
    // container to centre it: a table cell with a flex display is no
    // longer a cell, and the row's columns fall apart.
    expect(checkbox?.className).toContain("mx-auto");
    // The touch target is the cell, so the box keeps its own size.
    expect(checkbox?.className).not.toContain("min-h-4");
  });
});

/**
 * The name of a row.
 *
 * The identity is a uid, which tells nobody which task: "Select
 * t-rs8ub6" is not a label.
 */
describe("the selection's label", () => {
  function renderTable(getRowLabel?: (row: Row) => string) {
    render(
      <DataTable<Row>
        columns={COLUMNS}
        rows={ROWS}
        getRowId={(row) => row.uid}
        getRowLabel={getRowLabel}
        sort={[]}
        onSortChange={vi.fn()}
        page={1}
        pageSize={50}
        total={ROWS.length}
        onPageChange={vi.fn()}
        selectable
      />,
    );
  }

  it("names the row when the caller names it", () => {
    renderTable((row) => row.title);

    expect(screen.getAllByLabelText("Select One")[0]).toBeInTheDocument();
  });

  it("falls back to the identity when the caller does not name it", () => {
    renderTable();

    expect(screen.getAllByLabelText("Select t-1")[0]).toBeInTheDocument();
  });
});

/**
 * The cells clip.
 *
 * A fixed-layout table confines a cell's content to the column's
 * width, but the content is still painted beyond it, so it lands on
 * the neighbouring column. Every cell the table renders clips its
 * content.
 */
describe("the cell clipping", () => {
  it("clips the content of every header and every cell", () => {
    render(
      <DataTable<Row>
        columns={COLUMNS}
        rows={ROWS}
        getRowId={(row) => row.uid}
        sort={[]}
        onSortChange={vi.fn()}
        page={1}
        pageSize={50}
        total={ROWS.length}
        onPageChange={vi.fn()}
        selectable
      />,
    );

    for (const head of screen.getAllByRole("columnheader")) {
      expect(head).toHaveClass("overflow-hidden");
      expect(head).toHaveClass("text-ellipsis");
    }

    for (const cell of screen.getAllByRole("cell")) {
      expect(cell).toHaveClass("overflow-hidden");
      expect(cell).toHaveClass("text-ellipsis");
    }
  });

  it("wraps the content of a cell that holds a paragraph", () => {
    render(
      <DataTable<Row>
        columns={[
          ...COLUMNS,
          { id: "excerpt", header: "Excerpt", wrap: true, render: (row) => row.title },
        ]}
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

    // The excerpt is the second column of the row.
    const excerpt = screen.getAllByRole("cell")[1];
    expect(excerpt).toHaveClass("whitespace-normal");
    expect(excerpt).not.toHaveClass("text-ellipsis");
  });
});

/**
 * The layout branches.
 *
 * The list is drawn as a table or as cards. The way is a decision:
 * the owner of the list measures the room the list has and asks the
 * reader when the reader has a preference. Only one of the two is
 * drawn.
 */
describe("the layout branches", () => {
  it("draws the table when the list is a table, and no cards", () => {
    render(<Harness view="table" />);

    expect(screen.getByRole("table")).toBeInTheDocument();
    expect(screen.queryByRole("list")).toBeNull();
  });

  it("draws the cards when the list is cards, and no table", () => {
    render(<Harness view="cards" />);

    expect(screen.getByRole("list")).toBeInTheDocument();
    expect(screen.queryByRole("table")).toBeNull();
  });

  it("lays the cards out in a grid, one column on a phone and two from the tablet up", () => {
    render(<Harness view="cards" />);

    const cardBranch = screen.getByRole("list");
    expect(cardBranch).toHaveClass("grid");
    expect(cardBranch).toHaveClass("grid-cols-1");
    expect(cardBranch).toHaveClass("md:grid-cols-2");
  });

  it("takes the cards per row from the caller", () => {
    render(
      <MemoryRouter>
        <DataTable<Row>
          columns={COLUMNS}
          rows={ROWS}
          view="cards"
          cardsPerRow={3}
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

    const cardBranch = screen.getByRole("list");
    expect(cardBranch).toHaveClass("lg:grid-cols-3");
  });

  it("keeps the sort control outside the card grid", () => {
    render(<Harness view="cards" />);

    // The sort control is in the table's header: in a grid it would
    // take a cell of its own and the first card would start in the
    // second column.
    const cardBranch = screen.getByRole("list");
    expect(within(cardBranch).queryByLabelText("Sort the rows by")).toBeNull();
    expect(cardBranch.firstElementChild?.getAttribute("role")).toBe("listitem");
  });
});

/**
 * The card layout, below the table breakpoint.
 *
 * The heading column names the row and links to it, the always-shown
 * fields carry the facts at a glance and the rest are label/value
 * rows.
 */
/**
 * The grouping.
 *
 * The rows are grouped by a column that says it can group them. The
 * groups are of the rows the list has, so their counts are of this
 * page.
 */
describe("the grouping", () => {
  const GROUPABLE: Array<Column<Row>> = [
    {
      id: "title",
      header: "Title",
      cardHeading: true,
      render: (row) => row.title,
    },
    {
      id: "status",
      header: "Status",
      cardAlways: true,
      render: (row) => (row.title === "One" ? "Open" : "Done"),
      group: {
        value: (row) => (row.title === "One" ? "open" : "done"),
        label: (row) => (row.title === "One" ? "Open" : "Done"),
        order: ["open", "done"],
      },
    },
  ];

  function renderGrouped(groupBy: string | null, onGroupByChange?: (id: string | null) => void) {
    render(
      <MemoryRouter>
        <DataTable<Row>
          columns={GROUPABLE}
          rows={ROWS}
          view="cards"
          groupBy={groupBy}
          onGroupByChange={onGroupByChange}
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
  }

  it("draws the groups, with their counts", () => {
    renderGrouped("status");

    expect(screen.getByRole("heading", { name: "Open (1)" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Done (1)" })).toBeInTheDocument();
  });

  it("draws the rows without groups when there is no group", () => {
    renderGrouped(null);

    expect(screen.queryByRole("heading", { name: /Open/ })).toBeNull();
    expect(screen.getAllByRole("listitem").length).toBe(ROWS.length);
  });

  it("ignores a column that does not group", () => {
    renderGrouped("title");

    expect(screen.queryByRole("heading", { name: /Open/ })).toBeNull();
  });

  it("offers the columns that group, and none", () => {
    renderGrouped(null, vi.fn());

    const control = screen.getByLabelText("Group the rows by");
    expect(control).toBeInTheDocument();
  });

  it("draws no group control when the caller offers no choice", () => {
    // A list that does not offer the choice does not show the
    // control: a control nobody can use is a control nobody reads.
    renderGrouped(null);

    expect(screen.queryByLabelText("Group the rows by")).toBeNull();
  });

  it("draws no group control when no column groups", () => {
    render(
      <MemoryRouter>
        <DataTable<Row>
          columns={COLUMNS}
          rows={ROWS}
          view="cards"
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

    expect(screen.queryByLabelText("Group the rows by")).toBeNull();
  });
});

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
      render: () => "Needs action",
    },
    {
      id: "note",
      header: "Note",
      render: () => "A note",
    },
  ];

  function renderCards(columns: Array<Column<Row>>) {
    render(
      <MemoryRouter>
        <DataTable<Row>
          columns={columns}
          rows={ROWS}
          view="cards"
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

  it("uses the column's card render for the heading when it has one", () => {
    const columns: Array<Column<Row>> = [
      {
        id: "title",
        header: "Title",
        cardHeading: true,
        render: (row) => `table: ${row.title}`,
        cardRender: (row) => `card: ${row.title}`,
      },
    ];
    const card = renderCards(columns);

    // The card branch asks the column for its own render.
    expect(within(card).getByText("card: One")).toBeInTheDocument();
    expect(within(card).queryByText("table: One")).toBeNull();
  });

  it("falls back to the column's render when it has no card render", () => {
    const card = renderCards(HEADING_COLUMNS);

    expect(within(card).getByRole("heading", { name: "One" })).toBeInTheDocument();
  });

  it("uses the card render for the other fields too", () => {
    const columns: Array<Column<Row>> = [
      { id: "title", header: "Title", cardHeading: true, render: (row) => row.title },
      { id: "note", header: "Note", render: () => "table note", cardRender: () => "card note" },
    ];
    const card = renderCards(columns);

    expect(within(card).getByText("card note")).toBeInTheDocument();
    expect(within(card).queryByText("table note")).toBeNull();
  });

  it("leaves a field off the card when it has nothing to say", () => {
    // A field that has nothing to say is not a field: a card that
    // says "PROJECT" and then nothing is a card with a hole in it.
    const columns: Array<Column<Row>> = [
      { id: "title", header: "Title", cardHeading: true, render: (row) => row.title },
      { id: "project", header: "Project", render: () => "(none)", cardRender: () => null },
    ];
    const card = renderCards(columns);

    expect(within(card).queryByText("Project")).toBeNull();
    expect(within(card).queryByText("PROJECT")).toBeNull();
  });

  it("lets the card's heading wrap instead of running past the card", () => {
    const card = renderCards(HEADING_COLUMNS);

    // The heading and its link must be able to shrink, and the link
    // must not be a nowrap inline box: a title that cannot wrap used
    // to run past the card's edge and make the page scroll sideways.
    const heading = within(card).getByRole("heading", { name: "One" });
    expect(heading).toHaveClass("min-w-0");

    const link = within(card).getByRole("link", { name: "One" });
    expect(link).toHaveClass("min-w-0");
    expect(link).toHaveClass("max-w-full");
    expect(link.className).not.toContain("whitespace-nowrap");

    // The link is a flex box, so that a one-line title is centred in
    // a 44px touch target. The text is in a span, because an
    // anonymous flex item keeps its min-content width: a title with a
    // long word in it ran past the card's edge.
    const text = within(link).getByText("One");
    expect(text).toHaveClass("min-w-0");
    expect(text).toHaveClass("break-words");
  });

  it("shows the always-shown fields as pills", () => {
    const card = renderCards(HEADING_COLUMNS);

    // The status is always shown. It is a pill: the value carries
    // the meaning, and the label would turn the card back into a
    // form.
    expect(within(card).getByText("Needs action")).toBeInTheDocument();
    expect(within(card).queryByText("Status")).toBeNull();
    expect(within(card).getByText("Needs action").parentElement).not.toHaveClass("hidden");
  });

  it("shows the description under the heading", () => {
    render(
      <MemoryRouter>
        <DataTable<Row>
          columns={HEADING_COLUMNS}
          rows={ROWS}
          view="cards"
          getRowId={(row) => row.uid}
          cardDescription={() => "A description"}
          sort={[]}
          onSortChange={vi.fn()}
          page={1}
          pageSize={50}
          total={ROWS.length}
          onPageChange={vi.fn()}
        />
      </MemoryRouter>,
    );

    const card = screen.getAllByRole("listitem")[0] as HTMLElement;
    expect(within(card).getByText("A description")).toBeInTheDocument();
  });

  it("shows every other field, in a grid that answers to the card's width", () => {
    const card = renderCards(HEADING_COLUMNS);

    // The fields are a grid, and the card is the container: the
    // number of columns follows the card's width and not the
    // screen's.
    const grid = within(card).getByText("Note").closest(".grid");
    expect(grid).not.toBeNull();
    expect(grid).toHaveClass("@container/card");
    expect(grid).toHaveClass("grid-cols-1");
    expect(grid).toHaveClass("@md/card:grid-cols-2");
    expect(within(card).getByText("Note").parentElement).not.toHaveClass("hidden");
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
