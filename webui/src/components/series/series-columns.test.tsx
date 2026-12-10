import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";

import type { RecurrenceSeriesSummaryOut } from "@/api/types";
import { DataTable } from "@/components/table/DataTable";
import { buildSeriesColumns } from "./series-columns";

/**
 * The series columns.
 *
 * A series is a title, a rhythm, an anchor and a status. The rhythm
 * groups the series, and the anchor is the other group.
 */

const SERIES: RecurrenceSeriesSummaryOut[] = [
  {
    uid: "r-1",
    title: "Water the plants",
    project_id: null,
    frequency: "weekly",
    interval: 1,
    anchor: "assigned_date",
    start_date: "2026-12-09",
    end_date: null,
    materialized_future_count: 4,
    active: true,
    stop_reason: null,
    status: "Active",
    current_task_uid: "t-1",
    current_occurrence_date: "2026-12-09",
    next_occurrence_date: "2026-12-16",
    open_occurrence_count: 5,
    history_count: 0,
    created: null,
    modified: null,
  },
  {
    uid: "r-2",
    title: "The monthly review",
    project_id: null,
    frequency: "monthly",
    interval: 2,
    anchor: "hard_deadline",
    start_date: "2026-12-07",
    end_date: null,
    materialized_future_count: 3,
    active: false,
    stop_reason: "cancelled",
    status: "Cancelled",
    current_task_uid: null,
    current_occurrence_date: null,
    next_occurrence_date: null,
    open_occurrence_count: 4,
    history_count: 0,
    created: null,
    modified: null,
  },
];

function renderSeries(view: "table" | "cards" = "table") {
  return render(
    <MemoryRouter>
      <DataTable<RecurrenceSeriesSummaryOut>
        columns={buildSeriesColumns({ projects: [], taskHref: (uid) => `/tasks/${uid}` })}
        rows={SERIES}
        view={view}
        getRowId={(series) => series.uid}
        getRowLabel={(series) => series.title}
        sort={[]}
        onSortChange={() => undefined}
        page={1}
        pageSize={50}
        total={SERIES.length}
        onPageChange={() => undefined}
      />
    </MemoryRouter>,
  );
}

describe("the series columns", () => {
  it("says how often the series repeats", () => {
    renderSeries();

    const table = screen.getByRole("table");
    expect(within(table).getByText("Weekly")).toBeInTheDocument();
    // A series that repeats every two months is not a monthly
    // series, so the cell says what it does.
    expect(within(table).getByText("Every 2 months")).toBeInTheDocument();
  });

  it("groups the series by their repeats", () => {
    const columns = buildSeriesColumns({ projects: [] });
    const repeats = columns.find((column) => column.id === "repeats");

    expect(repeats?.group?.value(SERIES[0] as RecurrenceSeriesSummaryOut)).toBe("Weekly");
    // The groups come in the order the frequencies are written in.
    expect(repeats?.group?.order).toEqual(["Daily", "Weekly", "Monthly", "Yearly"]);
  });

  it("groups the series by their anchor", () => {
    const columns = buildSeriesColumns({ projects: [] });
    const anchor = columns.find((column) => column.id === "anchor");

    expect(anchor?.group?.value(SERIES[0] as RecurrenceSeriesSummaryOut)).toBe("assigned_date");
    expect(anchor?.group?.label(SERIES[0] as RecurrenceSeriesSummaryOut)).toBe("Assigned date");
    expect(anchor?.group?.order).toEqual(["assigned_date", "hard_deadline", "scheduled_start"]);
  });

  it("links the current occurrence to its task", () => {
    renderSeries();

    const table = screen.getByRole("table");
    expect(within(table).getByRole("link", { name: "t-1" })).toHaveAttribute("href", "/tasks/t-1");
  });

  it("shows the rhythm, the anchor and the status on the card, as pills", () => {
    renderSeries("cards");

    const card = screen.getByRole("heading", { name: /Water the plants/ }).closest(
      "[role='listitem']",
    ) as HTMLElement;

    expect(within(card).getByText("Weekly")).toBeInTheDocument();
    expect(within(card).getByText("Assigned date")).toBeInTheDocument();
    expect(within(card).getByText("Active")).toBeInTheDocument();
    // A card that says "REPEATS Weekly" is a form.
    expect(within(card).queryByText("Repeats")).toBeNull();
  });

  it("leaves the project off the card when the series has no project", () => {
    renderSeries("cards");

    const card = screen.getByRole("heading", { name: /Water the plants/ }).closest(
      "[role='listitem']",
    ) as HTMLElement;

    // A field that has nothing to say is not a field.
    expect(within(card).queryByText("Project")).toBeNull();
  });
});
