import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";

import type { ProjectOut } from "@/api/types";
import { DataTable } from "@/components/table/DataTable";
import { buildProjectColumns, projectHref } from "./project-columns";

/** A plain day (``YYYY-MM-DD``) ``days`` days from today. */
function daysFromToday(days: number): string {
  const date = new Date();
  date.setDate(date.getDate() + days);
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

/**
 * The project columns.
 *
 * A project is a name, a status and a deadline. The name is the
 * card's heading and the link to the project, and the status groups
 * the projects.
 */

const PROJECTS: ProjectOut[] = [
  {
    uid: "p-1",
    name: "[genesis] Genesis Productivity",
    description: "The productivity system",
    status: "in-progress",
    start_date: "2026-11-01",
    // A deadline three days out, as the wire carries it: a plain day.
    // The card says it in words ("Due <weekday>"), and a fixed date
    // would drift out of that branch as the calendar moves, so the
    // fixture is relative and the assertion reads the label back.
    deadline: daysFromToday(3),
    created: null,
    modified: null,
    tags: [],
    backlog: null,
  },
  {
    uid: "p-2",
    name: "Reading",
    description: null,
    status: "needs-action",
    start_date: null,
    deadline: null,
    created: null,
    modified: null,
    tags: [],
    backlog: null,
  },
];

function renderProjects(view: "table" | "cards" = "table") {
  return render(
    <MemoryRouter>
      <DataTable<ProjectOut>
        columns={buildProjectColumns({ openHref: projectHref })}
        rows={PROJECTS}
        view={view}
        getRowId={(project) => project.uid}
        getRowLabel={(project) => project.name}
        cardDescription={(project) => project.description ?? ""}
        sort={[]}
        onSortChange={() => undefined}
        page={1}
        pageSize={50}
        total={PROJECTS.length}
        onPageChange={() => undefined}
      />
    </MemoryRouter>,
  );
}

describe("the project columns", () => {
  it("names the project by its own name", () => {
    renderProjects();

    const table = screen.getByRole("table");
    // The prefix is a tag: it is short and it is the part the reader
    // scans for.
    expect(within(table).getByText("genesis")).toBeInTheDocument();
    expect(within(table).getByRole("link", { name: "Genesis Productivity" })).toHaveAttribute(
      "href",
      "/projects/p-1",
    );
  });

  it("groups the projects by their status", () => {
    const columns = buildProjectColumns();
    const status = columns.find((column) => column.id === "status");

    expect(status?.group?.value(PROJECTS[0] as ProjectOut)).toBe("in-progress");
    expect(status?.group?.label(PROJECTS[0] as ProjectOut)).toBe("In progress");
    // The groups come in the order the work moves.
    expect(status?.group?.order).toEqual([
      "needs-action",
      "in-progress",
      "completed",
      "canceled",
    ]);
  });

  it("shows the status and the deadline on the card, as pills", () => {
    renderProjects("cards");

    const card = screen.getByRole("heading", { name: /Genesis Productivity/ }).closest(
      "[role='listitem']",
    ) as HTMLElement;

    expect(within(card).getByText("In progress")).toBeInTheDocument();
    // The deadline is said in words, not as a date: "Due <weekday>"
    // for a day a week away, "Due <date>" beyond that.
    expect(within(card).getByText(/^Due /)).toBeInTheDocument();
    // A card that says "STATUS In progress" is a form.
    expect(within(card).queryByText("Status")).toBeNull();
    expect(within(card).queryByText("Deadline")).toBeNull();
  });

  it("carries the description on the card", () => {
    renderProjects("cards");

    const card = screen.getByRole("heading", { name: /Genesis Productivity/ }).closest(
      "[role='listitem']",
    ) as HTMLElement;

    expect(within(card).getByText("The productivity system")).toBeInTheDocument();
  });

  it("leaves the start off the card: the card carries the deadline", () => {
    renderProjects("cards");

    const card = screen.getByRole("heading", { name: /Genesis Productivity/ }).closest(
      "[role='listitem']",
    ) as HTMLElement;

    expect(within(card).queryByText("Start")).toBeNull();
  });
});
