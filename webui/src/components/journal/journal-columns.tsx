import { Link } from "react-router-dom";

import type { JournalEntryOut, ProjectOut } from "@/api/types";
import { Badge } from "@/components/ui/badge";
import type { Column } from "@/components/table/DataTable";
import { formatDayLabel } from "@/lib/format";
import { JOURNAL_ENTRY_TYPES, journalTypeLabel } from "@/lib/journal";
import { markdownExcerpt } from "@/lib/markdown";
import { splitProjectName } from "@/lib/project";

/**
 * The widths of the journal columns, in pixels.
 *
 * They are the widths their content needs, the way the task and the
 * project columns' widths are. The excerpt is the flexible column:
 * it holds a paragraph, so it takes the width the other columns
 * leave and wraps into it.
 */
const TITLE_WIDTH = 260;
const TYPE_WIDTH = 104;
const DATE_WIDTH = 100;
const PROJECT_WIDTH = 140;
const EXCERPT_MIN_WIDTH = 320;

/**
 * The name of a project, or a placeholder.
 */
function projectName(projects: ProjectOut[], projectId: string | null): string {
  if (!projectId) return "(none)";
  const project = projects.find((candidate) => candidate.uid === projectId);
  return project ? project.name : "(missing)";
}

export interface JournalColumnOptions {
  /** The projects, for the name of the project an entry belongs to. */
  projects: ProjectOut[];
  /**
   * Where the entry's own page is.
   *
   * Absent means the title is not a link.
   */
  openHref?: (entry: JournalEntryOut) => string;
}

/**
 * The journal column set.
 *
 * The journal table owns the meaning of an entry: which columns
 * there are, how a cell reads and what the rows are grouped by. The
 * generic table owns the mechanics of the table itself.
 */
export function buildJournalColumns(options: JournalColumnOptions): Array<Column<JournalEntryOut>> {
  const { projects, openHref } = options;

  return [
    {
      id: "title",
      header: "Title",
      sortKey: "title",
      width: TITLE_WIDTH,
      // The title stays at the left edge: a reader who scrolls to see
      // a date still sees the entry the date belongs to.
      sticky: "left",
      // The card's heading: the title names the entry, so it is the
      // heading of the card and the link to the entry.
      cardHeading: true,
      cardHref: openHref ? (entry) => openHref(entry) : undefined,
      render: (entry) => {
        const title = entry.title ?? "Untitled entry";
        if (!openHref) return <span className="min-w-0 truncate font-medium text-ink">{title}</span>;
        return (
          <Link
            to={openHref(entry)}
            className="min-w-0 truncate font-medium text-ink no-underline hover:text-brand"
          >
            {title}
          </Link>
        );
      },
      // The card has the whole width for the title, so it wraps
      // there instead of being cut off.
      cardRender: (entry) => (
        <span className="min-w-0 break-words font-medium whitespace-normal text-ink">
          {entry.title ?? "Untitled entry"}
        </span>
      ),
    },
    {
      id: "type",
      header: "Type",
      sortKey: "type",
      width: TYPE_WIDTH,
      // The type groups the rows: the daily entries, the weekly ones,
      // the notes about one project. The groups come in the order the
      // types are written in.
      group: {
        value: (entry) => entry.type ?? "",
        label: (entry) => journalTypeLabel(entry.type),
        order: [...JOURNAL_ENTRY_TYPES],
      },
      // The type is always shown on the card: it is what the entry
      // is.
      cardAlways: true,
      render: (entry) => <Badge variant="secondary">{journalTypeLabel(entry.type)}</Badge>,
    },
    {
      id: "date",
      header: "Date",
      sortKey: "date",
      width: DATE_WIDTH,
      // The date is always shown on the card: when the entry was
      // written is one of the facts a person scans a list for.
      cardAlways: true,
      render: (entry) => formatDayLabel(entry.date),
    },
    {
      id: "project",
      header: "Project",
      sortKey: "project_id",
      width: PROJECT_WIDTH,
      // The project groups the rows: the entries about one project.
      // The projects have no order of their own, so their groups come
      // in the order they first appear.
      group: {
        value: (entry) => entry.project_id ?? "",
        // The group of the entries with no project says so in words.
        label: (entry) =>
          entry.project_id ? projectName(projects, entry.project_id) : "No project",
      },
      // The project is always shown on the card: where a thing lives
      // is one of the facts a person scans a list for.
      cardAlways: true,
      render: (entry) => {
        const label = projectName(projects, entry.project_id);
        const { prefix, label: name } = splitProjectName(label);
        return (
          <span className="flex min-w-0 items-center gap-1" title={label}>
            {prefix ? (
              <span className="shrink-0 rounded-[var(--radius-sm)] bg-panel-muted px-1 text-label whitespace-nowrap text-ink-muted">
                {prefix}
              </span>
            ) : null}
            <span className="min-w-0 truncate">{name}</span>
          </span>
        );
      },
      // The card says nothing about a project the entry does not
      // belong to: the pill would say "(none)", which is a fact about
      // the absence of a fact.
      cardRender: (entry) => {
        if (!entry.project_id) return null;
        const label = projectName(projects, entry.project_id);
        const { prefix, label: name } = splitProjectName(label);
        return (
          <span className="flex min-w-0 flex-wrap items-center gap-1" title={label}>
            {prefix ? (
              <span className="shrink-0 rounded-[var(--radius-sm)] bg-panel-muted px-1 text-label whitespace-nowrap text-ink-muted">
                {prefix}
              </span>
            ) : null}
            <span className="min-w-0 break-words whitespace-normal">{name}</span>
          </span>
        );
      },
    },
    {
      id: "excerpt",
      header: "Excerpt",
      // The excerpt is the flexible column: it takes the width the
      // other columns leave, and it has a floor, so the table
      // scrolls sideways inside its own frame rather than the page
      // scrolling.
      flexible: true,
      minWidth: EXCERPT_MIN_WIDTH,
      // The excerpt is a paragraph: it wraps, so it is read rather
      // than scanned.
      wrap: true,
      // The excerpt is the card's description: the card carries it
      // under the entry's identity.
      cardHidden: true,
      render: (entry) => (
        <span className="text-ink-muted">{markdownExcerpt(entry.content)}</span>
      ),
    },
  ];
}
