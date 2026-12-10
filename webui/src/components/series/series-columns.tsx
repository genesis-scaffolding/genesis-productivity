import { Link } from "react-router-dom";

import type { ProjectOut, RecurrenceSeriesSummaryOut } from "@/api/types";
import type { Column } from "@/components/table/DataTable";
import { formatDayLabel } from "@/lib/format";
import { splitProjectName } from "@/lib/project";
import {
  SERIES_ANCHORS,
  SERIES_FREQUENCIES,
  seriesAnchorLabel,
  seriesRepeatsLabel,
  seriesStatusLabel,
} from "@/lib/series";
import { cn } from "@/lib/utils";

/**
 * The widths of the series columns, in pixels.
 *
 * They are the widths their content needs, the way the task and the
 * project columns' widths are. The title is the flexible column: it
 * takes the width the other columns leave, and it has a floor, so
 * the table scrolls sideways inside its own frame rather than the
 * page scrolling.
 */
const TITLE_MIN_WIDTH = 140;
const REPEATS_WIDTH = 104;
const ANCHOR_WIDTH = 116;
const PROJECT_WIDTH = 110;
const DATE_WIDTH = 96;
const COUNT_WIDTH = 80;
const CURRENT_WIDTH = 104;
const STATUS_WIDTH = 84;

/**
 * The name of a project, or a placeholder.
 */
function projectName(projects: ProjectOut[], projectId: string | null): string {
  if (!projectId) return "(none)";
  const project = projects.find((candidate) => candidate.uid === projectId);
  return project ? project.name : "(missing)";
}

export interface SeriesColumnOptions {
  /** The projects, for the name of the project a series belongs to. */
  projects: ProjectOut[];
  /**
   * Where the current occurrence's task is.
   *
   * Absent means the current occurrence is not a link.
   */
  taskHref?: (taskUid: string) => string;
}

/**
 * The series column set.
 *
 * The series table owns the meaning of a series: which columns there
 * are, how a cell reads and what the rows are grouped by. The generic
 * table owns the mechanics of the table itself.
 */
export function buildSeriesColumns(options: SeriesColumnOptions): Array<Column<RecurrenceSeriesSummaryOut>> {
  const { projects, taskHref } = options;

  return [
    {
      id: "title",
      header: "Title",
      sortKey: "title",
      flexible: true,
      minWidth: TITLE_MIN_WIDTH,
      // The title stays at the left edge: a reader who scrolls to see
      // a date still sees the series the date belongs to.
      sticky: "left",
      // The card's heading: the title names the series.
      cardHeading: true,
      render: (series) => <span className="min-w-0 truncate font-medium text-ink">{series.title}</span>,
      // The card has the whole width for the title, so it wraps
      // there instead of being cut off.
      cardRender: (series) => (
        <span className="min-w-0 break-words font-medium whitespace-normal text-ink">{series.title}</span>
      ),
    },
    {
      id: "repeats",
      header: "Repeats",
      sortKey: "frequency",
      width: REPEATS_WIDTH,
      // The repeats group the rows: the weekly series, the monthly
      // ones. The groups come in the order the frequencies are
      // written in, and a series that repeats every two weeks is a
      // group of its own, after the ones that are listed.
      group: {
        value: (series) => seriesRepeatsLabel(series.frequency, series.interval),
        label: (series) => seriesRepeatsLabel(series.frequency, series.interval),
        order: SERIES_FREQUENCIES.map((frequency) => seriesRepeatsLabel(frequency, 1)),
      },
      // The repeats are always shown on the card: how often a thing
      // happens is one of the facts a person scans a list for.
      cardAlways: true,
      render: (series) => seriesRepeatsLabel(series.frequency, series.interval),
    },
    {
      id: "anchor",
      header: "Anchor",
      sortKey: "anchor",
      width: ANCHOR_WIDTH,
      // The anchor groups the rows: the series that hang on the
      // assigned date, the ones that hang on the deadline.
      group: {
        value: (series) => series.anchor,
        label: (series) => seriesAnchorLabel(series.anchor),
        order: [...SERIES_ANCHORS],
      },
      // The anchor is always shown on the card: what a series hangs
      // on decides when it runs.
      cardAlways: true,
      render: (series) => seriesAnchorLabel(series.anchor),
    },
    {
      id: "project",
      header: "Project",
      sortKey: "project_id",
      width: PROJECT_WIDTH,
      render: (series) => {
        const label = projectName(projects, series.project_id);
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
      // The card says nothing about a project the series does not
      // belong to: the pill would say "(none)", which is a fact about
      // the absence of a fact.
      cardRender: (series) => {
        if (!series.project_id) return null;
        const label = projectName(projects, series.project_id);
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
      id: "start",
      header: "Start",
      sortKey: "start_date",
      width: DATE_WIDTH,
      // The start is not on the card: the card carries the next
      // occurrence, which is the date the reader works by.
      cardHidden: true,
      render: (series) => formatDayLabel(series.start_date),
    },
    {
      id: "end",
      header: "End",
      sortKey: "end_date",
      width: DATE_WIDTH,
      // The end is not on the card.
      cardHidden: true,
      render: (series) => (series.end_date ? formatDayLabel(series.end_date) : "No end"),
    },
    {
      id: "ahead",
      header: "Ahead",
      sortKey: "materialized_future_count",
      width: COUNT_WIDTH,
      // The count is the number of future occurrences that already
      // exist as tasks. It is a number for the table, not a fact for a
      // card.
      cardHidden: true,
      render: (series) => String(series.materialized_future_count),
    },
    {
      id: "next",
      header: "Next",
      sortKey: "next_occurrence_date",
      width: DATE_WIDTH,
      // The next occurrence is always shown on the card: when the
      // thing happens next is one of the facts a person scans a list
      // for.
      cardAlways: true,
      render: (series) => formatDayLabel(series.next_occurrence_date),
    },
    {
      id: "current",
      header: "Current",
      width: CURRENT_WIDTH,
      // The current occurrence is the task that is the series right
      // now. It is a task, so it is a link to the task.
      cardHidden: true,
      render: (series) => {
        if (!series.current_task_uid) return <span className="text-ink-muted">—</span>;
        const uid = series.current_task_uid;
        if (!taskHref) return <span className="font-mono text-label text-ink-muted">{uid}</span>;
        return (
          <Link
            to={taskHref(uid)}
            className="text-brand no-underline hover:underline"
            title={uid}
          >
            {uid}
          </Link>
        );
      },
    },
    {
      id: "status",
      header: "Status",
      sortKey: "status",
      width: STATUS_WIDTH,
      // The status is always shown on the card: whether the series
      // still runs is the first thing a reader wants to know.
      cardAlways: true,
      render: (series) => {
        const label = seriesStatusLabel(series.status);
        return (
          <span
            className={cn(
              series.status.toLowerCase() === "active" && "text-success",
              series.status.toLowerCase() === "cancelled" && "text-danger",
              series.status.toLowerCase() === "finished" && "text-ink-muted",
            )}
          >
            {label}
          </span>
        );
      },
    },
  ];
}
