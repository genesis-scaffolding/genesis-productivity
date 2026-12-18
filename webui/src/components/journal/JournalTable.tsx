import { useMemo, type ReactNode } from "react";

import type { JournalEntryOut, ProjectOut } from "@/api/types";
import { ListTable } from "@/components/table/ListTable";
import { rowActionsColumn } from "@/components/table/row-actions";
import { markdownExcerpt } from "@/lib/markdown";
import type { SortSpec } from "@/lib/query-params";
import type { ViewChoice } from "@/lib/view-mode";
import { JournalFilterPanel } from "@/components/journal/JournalFilterPanel";
import { buildJournalColumns } from "./journal-columns";

export interface JournalTableProps {
  /** The rows of the current page. */
  rows: JournalEntryOut[];
  /** The projects, for the name of the project an entry belongs to. */
  projects: ProjectOut[];
  /** The rows are loading. */
  loading?: boolean;
  /**
   * The number of rows that match the filters.
   *
   * Undefined means the count is not known yet (ADR-046).
   */
  total: number | undefined;
  /** The page number (1-based). */
  page: number;
  /** The page size. */
  pageSize: number;
  /** The page change. */
  onPageChange: (page: number) => void;
  /** The server-driven sort. */
  sort: SortSpec[];
  /** The sort change. */
  onSortChange: (sort: SortSpec[]) => void;
  /**
   * The way the list is drawn.
   *
   * `auto` lets the room decide: a table when the table has the room
   * for its columns, cards when it does not.
   */
  view?: ViewChoice;
  /** The reader chooses the way the list is drawn. */
  onViewChange?: (choice: ViewChoice) => void;
  /** The column the rows are grouped by. */
  groupBy?: string | null;
  /** The group-by changes. */
  onGroupByChange?: (columnId: string | null) => void;
  /** The state of a list with no rows. */
  emptyState?: ReactNode;
  /** The list's caption, for the screen reader. */
  caption?: string;
  /** Where the entry's own page is. */
  openHref: (entry: JournalEntryOut) => string;
  /** The search. */
  search?: { value: string; onCommit: (value: string) => void; placeholder?: string };
  /** The type filter. */
  typeFilter?: { types: string[]; onTypesChange: (types: string[]) => void };
  /** The project filter. */
  projectFilter?: { project: string; onProjectChange: (project: string) => void };
}

/**
 * The journal table.
 *
 * It knows the journal columns and the entry's own page. It knows
 * nothing about the page it is on: it takes rows, the sort and the
 * page as props.
 */
export function JournalTable({
  rows,
  projects,
  loading = false,
  total,
  page,
  pageSize,
  onPageChange,
  sort,
  onSortChange,
  view = "auto",
  onViewChange,
  groupBy,
  onGroupByChange,
  emptyState,
  caption,
  openHref,
  search,
  typeFilter,
  projectFilter,
}: JournalTableProps) {
  const columns = useMemo(() => {
    const journalColumns = buildJournalColumns({ projects, openHref });
    return [
      ...journalColumns,
      rowActionsColumn<JournalEntryOut>({
        label: (entry) => entry.title ?? "Untitled entry",
        actions: (entry) => [
          {
            label: "Open",
            href: openHref(entry),
          },
        ],
      }),
    ];
  }, [projects, openHref]);

  return (
    <ListTable<JournalEntryOut>
      columns={columns}
      rows={rows}
      getRowId={(entry) => entry.uid}
      // The selection's label is the entry's title: "Select
      // j-3fbhal" tells nobody which entry.
      getRowLabel={(entry) => entry.title ?? "Untitled entry"}
      // The card carries the entry's excerpt: it is what makes the
      // card a card.
      cardDescription={(entry) => markdownExcerpt(entry.content)}
      page={page}
      pageSize={pageSize}
      total={total}
      onPageChange={onPageChange}
      loading={loading}
      caption={caption}
      emptyState={emptyState ?? "No journal entries to show."}
      controls={{
        search: search
          ? { id: "journal-search", value: search.value, onCommit: search.onCommit, placeholder: search.placeholder }
          : undefined,
        filters:
          typeFilter && projectFilter
            ? {
                count: typeFilter.types.length + (projectFilter.project === "" ? 0 : 1),
                content: (
                  <JournalFilterPanel
                    types={typeFilter.types}
                    onTypesChange={typeFilter.onTypesChange}
                    project={projectFilter.project}
                    onProjectChange={projectFilter.onProjectChange}
                    projects={projects}
                  />
                ),
                onClear: () => {
                  typeFilter.onTypesChange([]);
                  projectFilter.onProjectChange("");
                },
              }
            : undefined,
        sort: { levels: sort, onChange: onSortChange },
        viewing: {
          view: { choice: view, onChange: onViewChange },
          group: onGroupByChange ? { value: groupBy ?? null, onChange: onGroupByChange } : undefined,
        },
      }}
    />
  );
}
