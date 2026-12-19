import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";

import type { JournalEntryOut, ProjectOut } from "@/api/types";
import { DataTable } from "@/components/table/DataTable";
import { buildJournalColumns } from "./journal-columns";

/**
 * The journal columns.
 *
 * An entry is a title, a type, a date, a project and an excerpt. The
 * type groups the entries, and the excerpt is a paragraph: it wraps.
 */

const PROJECTS: ProjectOut[] = [
  {
    uid: "p-1",
    name: "[genesis] Genesis Productivity",
    description: null,
    status: "in-progress",
    start_date: null,
    deadline: null,
    created: null,
    modified: null,
    tags: [],
    backlog: null,
  },
];

const ENTRIES: JournalEntryOut[] = [
  {
    uid: "j-1",
    type: "daily",
    date: "2026-12-09",
    reference_date: "2026-12-09",
    title: "The daily note",
    content: "What happened today, in a few lines.",
    project_id: "p-1",
    task_id: null,
    created: null,
    modified: null,
  },
  {
    uid: "j-2",
    type: "weekly",
    date: "2026-12-06",
    reference_date: "2026-12-06",
    title: "The weekly note",
    content: "The week what went well what did not.",
    project_id: null,
    task_id: null,
    created: null,
    modified: null,
  },
];

function renderEntries(view: "table" | "cards" = "table") {
  return render(
    <MemoryRouter>
      <DataTable<JournalEntryOut>
        columns={buildJournalColumns({
          projects: PROJECTS,
          openHref: (entry) => `/journal/${entry.uid}`,
        })}
        rows={ENTRIES}
        view={view}
        getRowId={(entry) => entry.uid}
        sort={[]}
        onSortChange={() => undefined}
        page={1}
        pageSize={50}
        total={ENTRIES.length}
        onPageChange={() => undefined}
      />
    </MemoryRouter>,
  );
}

describe("the journal columns", () => {
  it("links the title to the entry", () => {
    renderEntries();

    const table = screen.getByRole("table");
    expect(within(table).getByRole("link", { name: "The daily note" })).toHaveAttribute(
      "href",
      "/journal/j-1",
    );
  });

  it("groups the entries by their type", () => {
    const columns = buildJournalColumns({ projects: PROJECTS });
    const type = columns.find((column) => column.id === "type");

    expect(type?.group?.value(ENTRIES[0] as JournalEntryOut)).toBe("daily");
    expect(type?.group?.label(ENTRIES[0] as JournalEntryOut)).toBe("Daily");
    // The groups come in the order the types are written in.
    expect(type?.group?.order?.[0]).toBe("daily");
    expect(type?.group?.order).toContain("yearly");
  });

  it("groups the entries by their project, and the ones with none say so", () => {
    const columns = buildJournalColumns({ projects: PROJECTS });
    const project = columns.find((column) => column.id === "project");

    expect(project?.group?.value(ENTRIES[0] as JournalEntryOut)).toBe("p-1");
    expect(project?.group?.label(ENTRIES[0] as JournalEntryOut)).toBe("[genesis] Genesis Productivity");
    expect(project?.group?.value(ENTRIES[1] as JournalEntryOut)).toBe("");
    expect(project?.group?.label(ENTRIES[1] as JournalEntryOut)).toBe("No project");
  });

  it("wraps the excerpt, so it is read and not scanned", () => {
    const columns = buildJournalColumns({ projects: PROJECTS });
    const excerpt = columns.find((column) => column.id === "excerpt");

    expect(excerpt?.wrap).toBe(true);
  });

  it("shows the type and the date on the card, as pills", () => {
    renderEntries("cards");

    const card = screen.getByRole("heading", { name: /The daily note/ }).closest(
      "[role='listitem']",
    ) as HTMLElement;

    expect(within(card).getByText("Daily")).toBeInTheDocument();
    expect(within(card).getByText("Dec 9")).toBeInTheDocument();
    // A card that says "TYPE Daily" is a form.
    expect(within(card).queryByText("Type")).toBeNull();
  });

  it("leaves the excerpt off the card: the card carries it as its description", () => {
    renderEntries("cards");

    const card = screen.getByRole("heading", { name: /The daily note/ }).closest(
      "[role='listitem']",
    ) as HTMLElement;

    expect(within(card).queryByText("Excerpt")).toBeNull();
  });
});
