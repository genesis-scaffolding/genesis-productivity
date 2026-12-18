import { Link } from "react-router-dom";

import type { ProjectOut } from "@/api/types";
import { StatusBadge } from "@/components/StatusBadge";
import type { Column } from "@/components/table/DataTable";
import { dueLabel, formatDayLabel } from "@/lib/format";
import { projectPills, splitProjectName } from "@/lib/project";
import { PROJECT_STATUSES, statusLabel, statusTone } from "@/lib/status";
import { cn } from "@/lib/utils";

/**
 * The widths of the project columns, in pixels.
 *
 * They are the widths their content needs, the way the task
 * columns' widths are: a status badge, a date and a name. The name
 * is the flexible column: it takes the width the other columns
 * leave, and it has a floor, so the table scrolls sideways inside its
 * own frame rather than the page scrolling.
 */
const NAME_MIN_WIDTH = 180;
const STATUS_WIDTH = 112;
const START_WIDTH = 100;
const DEADLINE_WIDTH = 94;

export interface ProjectColumnOptions {
  /**
   * Where the project's own page is.
   *
   * Absent means the name is not a link.
   */
  openHref?: (project: ProjectOut) => string;
}

/**
 * The project's own page.
 */
export function projectHref(project: ProjectOut): string {
  return `/projects/${encodeURIComponent(project.uid)}`;
}

/**
 * The project column set.
 *
 * The project table owns the meaning of a project: which columns
 * there are, how a cell reads and what the rows are grouped by. The
 * generic table owns the mechanics of the table itself.
 */
export function buildProjectColumns(options: ProjectColumnOptions = {}): Array<Column<ProjectOut>> {
  const { openHref } = options;

  return [
    {
      id: "name",
      header: "Name",
      sortKey: "name",
      flexible: true,
      minWidth: NAME_MIN_WIDTH,
      // The name stays at the left edge: a reader who scrolls to see
      // a date still sees the project the date belongs to.
      sticky: "left",
      // The card's heading: the name names the project, so it is the
      // heading of the card and the link to the project.
      cardHeading: true,
      cardHref: openHref ? (project) => openHref(project) : undefined,
      render: (project) => {
        const { label } = splitProjectName(project.name);
        const pills = projectPills(project);
        return (
          <span className="flex min-w-0 items-center gap-1" title={project.name}>
            {pills.map((pill) => (
              <span
                key={pill}
                className="shrink-0 rounded-[var(--radius-sm)] bg-panel-muted px-1 text-label whitespace-nowrap text-ink-muted"
              >
                {pill}
              </span>
            ))}
            {openHref ? (
              <Link
                to={openHref(project)}
                className="min-w-0 truncate font-medium text-ink no-underline hover:text-brand"
              >
                {label}
              </Link>
            ) : (
              <span className="min-w-0 truncate font-medium text-ink">{label}</span>
            )}
          </span>
        );
      },
      // The card has the whole width for the name, so it wraps there
      // instead of being cut off.
      cardRender: (project) => {
        const { label } = splitProjectName(project.name);
        const pills = projectPills(project);
        return (
          <span className="flex min-w-0 flex-wrap items-center gap-1">
            {pills.map((pill) => (
              <span
                key={pill}
                className="shrink-0 rounded-[var(--radius-sm)] bg-panel-muted px-1 text-label whitespace-nowrap text-ink-muted"
              >
                {pill}
              </span>
            ))}
            <span className="min-w-0 break-words font-medium whitespace-normal text-ink">{label}</span>
          </span>
        );
      },
    },
    {
      id: "status",
      header: "Status",
      sortKey: "status",
      width: STATUS_WIDTH,
      // The status groups the rows: the projects that need action,
      // the projects being worked on. The groups come in the order
      // the work moves.
      group: {
        value: (project) => project.status,
        label: (project) => statusLabel(project.status),
        order: [...PROJECT_STATUSES],
      },
      // The status is always shown on the card: it is the state the
      // project is in.
      cardAlways: true,
      // The card says the status in the pill's own words: a badge
      // inside a pill is two chips where there should be one. The
      // tone stays, because the status is a state and the other
      // facts are not.
      cardRender: (project) => {
        const tone = statusTone(project.status);
        return (
          <span
            className={cn(
              tone === "brand" && "text-brand",
              tone === "success" && "text-success",
              tone === "danger" && "text-danger",
            )}
          >
            {statusLabel(project.status)}
          </span>
        );
      },
      render: (project) => (
        <StatusBadge tone={statusTone(project.status)} className="max-w-full">
          <span className="min-w-0 flex-1 truncate">{statusLabel(project.status)}</span>
        </StatusBadge>
      ),
    },
    {
      id: "start",
      header: "Start",
      sortKey: "start_date",
      width: START_WIDTH,
      // The start is not on the card: the card carries the deadline,
      // which is the date the reader works by.
      cardHidden: true,
      render: (project) => formatDayLabel(project.start_date),
    },
    {
      id: "deadline",
      header: "Deadline",
      sortKey: "deadline",
      width: DEADLINE_WIDTH,
      // The deadline is always shown on the card.
      cardAlways: true,
      render: (project) => formatDayLabel(project.deadline),
      // The card says the deadline in words: "Due today", "Due Fri",
      // "Overdue". A date is read as a date; a card is read as a
      // question, and the question is when.
      cardRender: (project) => {
        const due = dueLabel(project.deadline);
        // A project with no deadline has no deadline fact: the pill
        // would say "No deadline", which is a fact about the absence
        // of a fact.
        if (!due) return null;
        return <span className={due.overdue ? "text-danger" : undefined}>{due.text}</span>;
      },
    },
  ];
}
