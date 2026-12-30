import { X } from "lucide-react";
import { Link } from "react-router-dom";

import { PendingMarker } from "@/components/OfflineBanner";
import { StatusBadge } from "@/components/StatusBadge";
import { TABLE_DESIGN_WIDTH, type Column, type EditorProps } from "@/components/table/DataTable";
import type { ProjectOut, TaskOut, TaskStatus, TaskUpdateBody } from "@/api/types";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { parseDateTimeInput, parseDayInput, toDayInput, toLocalInput } from "@/lib/datetime";
import { PriorityMark } from "@/components/PriorityMark";
import { priorityBand, priorityLabel } from "@/lib/priority";
import {
  assignedLabel,
  dueLabel,
  formatDayLabel,
  formatDayTime,
  formatMinutes,
} from "@/lib/format";
import { splitProjectName } from "@/lib/project";
import { stateFromBacklogTag } from "@/lib/backlogState";
import { cn } from "@/lib/utils";
import { TASK_STATUSES, statusLabel, statusTone } from "@/lib/status";

/** The options of the task column set. */
export interface TaskColumnOptions {
  /** Every project, for the project column and its editor. */
  projects: ProjectOut[];
  /** The columns whose cells are editable. Absent means every column. */
  editableColumns?: string[];
  /** The project column is shown. */
  showProject: boolean;
  /** Write one task. */
  onPatch: (uid: string, body: TaskUpdateBody) => void;
  /**
   * Where the task's own page is.
   *
   * The card's heading is a real anchor, so it can be middle-clicked
   * and copied (ADR-037 section 6.5 A). Absent means the card's
   * heading is not a link.
   */
  openHref?: (task: TaskOut) => string;
  /**
   * Whether a task uid has a queued write waiting to sync
   * (ADR-060 D3). The title cell shows the pending marker for
   * those rows, distinct from the optimistic state. Absent
   * means no row is pending.
   */
  isPending?: (task: TaskOut) => boolean;
  /**
   * The checkbox of the row is the complete control.
   *
   * The tick sets the task's status: checked is `completed`, and an
   * untick restores the status the task had before. Absent means the
   * row has no complete checkbox: a list that only selects.
   */
  onComplete?: (task: TaskOut, complete: boolean) => void;
}

/** The name of a project, or a placeholder. */
export function projectLabel(projects: ProjectOut[], projectId: string | null): string {
  if (!projectId) return "(none)";
  const project = projects.find((candidate) => candidate.uid === projectId);
  return project ? project.name : "(missing)";
}

/**
 * The prefix of a project name, and the rest of the name.
 *
 * A project name carries a bracket prefix as part of the name
 * ("[backlog-se] Genesis Agent Web"). The prefix is a tag: it is
 * short and it is the part the reader scans for, so it is rendered on
 * its own and it never shrinks. The rest of the name is the text, and
 * the text truncates.
 *
 * A name without a prefix has no tag, and it renders as it always
 * did.
 */
/** The summary of the recurrence of a task. */
/**
 * The frequency of a repeating task: "Monthly".
 *
 * The whole rule - the frequency, how many copies are ahead and the
 * role - is too long for a table cell and is not what a reader
 * scans for. The cell says the frequency and the title carries the
 * rule.
 */
export function recurrenceFrequency(task: TaskOut): string {
  const recurrence = task.recurrence;
  if (!recurrence) return "";
  return recurrence.frequency.charAt(0).toUpperCase() + recurrence.frequency.slice(1);
}

export function recurrenceLabel(task: TaskOut): string {
  const recurrence = task.recurrence;
  if (!recurrence) return "";
  const frequency = recurrence.frequency.charAt(0).toUpperCase() + recurrence.frequency.slice(1);
  return `${frequency}, ${recurrence.materialized_future_count} ahead · ${recurrence.role}`;
}

/** The marker of "no project". A select item cannot carry an empty value. */
const NO_PROJECT = "none";

/**
 * The tags of a task, split into the backlog state and the rest.
 *
 * A backlog project's task carries its phase as a `state:` tag. The
 * column renders that chip first, distinct from the free-form tags,
 * so a backlog view is informative and a normal view still shows the
 * tags (the reviewer's lean). A task with no state tag has all its
 * tags as free-form.
 *
 * The state chip shows the whole tag, `state:planned`, and not the
 * bare state: the task's own page shows the whole tag too, and one
 * tag has to read the same in both places.
 */
function splitTags(task: TaskOut): { state: string | null; free: string[] } {
  const state = task.tags.find((tag) => stateFromBacklogTag(tag) !== null) ?? null;
  const free = task.tags.filter((tag) => stateFromBacklogTag(tag) === null);
  return { state, free };
}

/**
 * The chips of a task's tags, state first.
 *
 * The state chip carries the brand tint so the phase reads as the
 * phase; the free-form chips are the app's quiet chip. A task with no
 * tags renders nothing, so the cell is empty rather than a dash.
 */
function TagChips({ task, wrap = false }: { task: TaskOut; wrap?: boolean }) {
  const { state, free } = splitTags(task);
  if (!state && free.length === 0) return null;
  return (
    <span className={cn("flex min-w-0 items-center gap-1", wrap ? "flex-wrap" : "overflow-hidden")}>
      {state ? (
        <span className="shrink-0 rounded-[var(--radius-sm)] bg-brand/10 px-1 text-label whitespace-nowrap text-brand">
          {state}
        </span>
      ) : null}
      {free.map((tag) => (
        <span
          key={tag}
          className={cn(
            "shrink-0 rounded-[var(--radius-sm)] bg-panel-muted px-1 text-label whitespace-nowrap text-ink-muted",
            wrap ? "" : "max-w-24 truncate",
          )}
        >
          {tag}
        </span>
      ))}
    </span>
  );
}

/**
 * The widths of the task columns, in pixels.
 *
 * They are absolute. A share
 * squeezes a column when the table is narrow, and squeezing is what
 * produced the stray "..." on the headers: a column one pixel
 * narrower than its header has the header painted as an ellipsis at
 * the cell's edge.
 *
 * **Each number is the width its column needs, and the number it
 * needs is written next to it.** A column needs the width of its
 * header - the label, the sort chevron, the gap and the cell's
 * padding - and a little more, so a header that is renamed does not
 * immediately need a wider column; or the width of its content, when
 * the content is the wider of the two. The headers are measured in
 * the browser at the app's own font size; `tools/table-probe.mjs`
 * checks that no header is cut off, and that is the guard against
 * these numbers drifting.
 *
 * The title is the one flexible column: it takes the width the other
 * columns leave, because a task title is the one thing in a row a
 * reader has to read, and a truncated title makes the row hard to
 * tell from its neighbours. It has a floor, so the table is never
 * narrower than the columns need: past that the table scrolls
 * sideways inside its own frame, and the page never does. ADR-039
 * decides where a scrollbar is allowed to be.
 *
 * The fixed widths are generous on purpose. When the content needs
 * more room than the container has, the table scrolls inside its
 * frame instead of squeezing the content into ellipses; the
 * table-to-card swap is a separate threshold (see `cardMinWidth` in
 * TaskTable), so the scroll engages before the cards ever appear.
 */

// Status: the badge is 88px ("Needs action" is the widest label),
// the cell's padding 16px, the header 77px. 128 leaves headroom over
// the 104px of badge + padding for the editor's SelectTrigger.
const STATUS_WIDTH = 128;
// Priority: the header needs 85px; the band word and its dot
// ("Medium") need 76px. 104 is headroom over the header floor.
const PRIORITY_WIDTH = 104;
// Project: the header needs 87px. Content: the prefix chip
// ("[genesis]", ~62px, never shrinks) + gap + the name ("Genesis
// Productivity", 131px, measured in the browser) + 16px padding.
// The longest project name in the dev fixture.
const PROJECT_WIDTH = 308;
// Deadline: the header needs 92px; the year form of the date
// ("Dec 14, 2026") needs ~95px + 16px padding.
const DEADLINE_WIDTH = 124;
// Assigned: the header needs 94px; the year form of the date
// ("Dec 14, 2026") needs ~95px + 16px padding.
const ASSIGNED_WIDTH = 124;
// Scheduled: the header needs 106px. The widest realistic form is
// year + time + duration ("Dec 14, 2026, 9:00 AM · 2h", ~190px)
// + 16px padding.
const SCHEDULED_WIDTH = 216;
// Recurrence: the header needs 99px; the cell shows only the
// frequency word ("Monthly"), so the header dominates. 112 is
// headroom over the header floor.
const RECURRENCE_WIDTH = 112;
// Tags: the header needs 60px. Content: the longest state chip
// ("state:plan-approved", ~128px) + gap + one free-form chip at its
// max-w-24 cap (96px) + 16px padding. The free-form chips cap
// themselves by design; the column holds the two chips side by
// side.
const TAGS_WIDTH = 248;

/**
 * The width of the actions column.
 *
 * It carries the row's button, so it is as wide as the button and
 * the cell's padding and a little more.
 */
export const ACTIONS_WIDTH = 46;

/**
 * The least the title column is worth.
 *
 * The title is the flexible column: it takes the width the other
 * columns leave. It has a floor: the least the title is worth
 * before the table scrolls sideways instead of squeezing it.
 */
export const TITLE_MIN_WIDTH = 350;

/**
 * The least container width that keeps the task table a table in
 * auto mode.
 *
 * The `md` breakpoint (768px): cards only on phones. Above it the
 * table stays a table and scrolls inside its frame instead of
 * swapping to cards, however wide the columns make it. The phone
 * rule in useViewMode still forces cards below `md` whatever the
 * choice. This is deliberately decoupled from the scroll floor
 * (`tableMinWidth`): widening a column must not silently re-introduce
 * the swap-before-scroll behaviour.
 */
export const TASK_CARD_MIN_WIDTH = 768;

/**
 * The width of the table the widths are designed for.
 *
 * It is the widest table the app renders: the content column is
 * capped at 1280px and the gutters take 32px on each side.
 */
export const TASK_TABLE_DESIGN_WIDTH = TABLE_DESIGN_WIDTH;

/**
 * The width the actions cell needs: the button and the cell's
 * padding.
 */
export const ACTIONS_CELL_MIN_WIDTH = 44;

function statusEditor({ value, onChange, onCommit, onCancel }: EditorProps) {
  return (
    <Select
      value={value}
      onValueChange={(next) => {
        onChange(next);
        onCommit(next);
      }}
      onOpenChange={(open) => {
        if (!open) onCancel();
      }}
    >
      {/* The trigger takes the focus when the cell starts its edit:
          the keyboard user is already in the editor. */}
      <SelectTrigger size="sm" className="w-full" autoFocus aria-label="The status of the task">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {TASK_STATUSES.map((status) => (
          <SelectItem key={status} value={status}>
            {statusLabel(status)}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function projectEditor(projects: ProjectOut[]) {
  return function Editor({ value, onChange, onCommit, onCancel }: EditorProps) {
    return (
      <Select
        value={value === "" ? NO_PROJECT : value}
        onValueChange={(next) => {
          const projectId = next === NO_PROJECT ? "" : next;
          onChange(projectId);
          onCommit(projectId);
        }}
        onOpenChange={(open) => {
          if (!open) onCancel();
        }}
      >
        {/* The trigger takes the focus when the cell starts its edit:
            the keyboard user is already in the editor. */}
        <SelectTrigger size="sm" className="w-full" autoFocus aria-label="The project of the task">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={NO_PROJECT}>(none)</SelectItem>
          {projects.map((project) => (
            <SelectItem key={project.uid} value={project.uid}>
              {project.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    );
  };
}

/** The options of a date editor. */
interface DateEditorOptions {
  /** The type of the input: a day, or a day and a time. */
  type: "date" | "datetime-local";
  /** The label of the input, for the screen reader. */
  label: string;
  /** The label of the Clear button, for the screen reader. */
  clearLabel: string;
}

/**
 * The editor of a date cell.
 *
 * The input is the browser's own: the native picker fires `change`
 * once a value is picked, and that is when the editor commits.
 * Escape abandons the draft.
 *
 * The Clear button writes the empty draft, which the column reads as
 * "no value" and sends as an explicit `null` (ADR-038's convention
 * P). It prevents the default mousedown, so the input does not blur
 * before the click lands on the button.
 */
function dateEditor({ type, label, clearLabel }: DateEditorOptions) {
  return function DateEditor({ value, onChange, onCommit, onCancel }: EditorProps) {
    return (
      <div className="flex items-center gap-1">
        <input
          type={type}
          aria-label={label}
          autoFocus
          className="min-w-0 flex-1 rounded-[var(--radius-sm)] border border-line bg-canvas px-2 py-1 text-body outline-none focus:border-brand"
          value={value}
          onChange={(event) => {
            const next = event.target.value;
            onChange(next);
            onCommit(next);
          }}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              event.preventDefault();
              onCancel();
            }
          }}
        />
        <button
          type="button"
          aria-label={clearLabel}
          className="inline-flex size-8 shrink-0 items-center justify-center rounded-[var(--radius-sm)] text-ink-muted hover:bg-panel-muted hover:text-ink"
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => {
            onChange("");
            onCommit("");
          }}
        >
          <X aria-hidden="true" className="size-4" />
        </button>
      </div>
    );
  };
}

/**
 * The task column set.
 *
 * The task table owns the meaning of a task: which columns there are,
 * how a cell reads and how a cell is edited. The generic table owns
 * the mechanics of the table itself.
 *
 * An edit is one `PATCH /productivity/tasks/{uid}` per changed row.
 * Clearing the project sends an explicit `null` (ADR-038's convention
 * P), never a `clear_*` flag.
 */
export function buildTaskColumns(options: TaskColumnOptions): Array<Column<TaskOut>> {
  const { projects, editableColumns, showProject, onPatch, openHref, onComplete, isPending } = options;
  const editable = (columnId: string) =>
    editableColumns === undefined || editableColumns.includes(columnId);

  // The completed visual: a done task is read as done, and a row of
  // done work is read as one body of done work. The title is struck
  // through, and the row's text is faded. The tone of a fact (a
  // status, an overdue deadline) is not faded: the tone is the state.
  const done = (task: TaskOut) => task.status === "completed";

  const columns: Array<Column<TaskOut>> = [
    {
      id: "title",
      header: "Title",
      sortKey: "title",
      flexible: true,
      minWidth: TITLE_MIN_WIDTH,
      // The table scrolls sideways when its columns need more room
      // than it has. The title stays at the left edge, so a reader
      // who scrolls to see a date still sees the task it belongs to.
      sticky: "left",
      // The card's heading: the title names the task, so it is the
      // heading of the card and the link to the task (plan 7.7).
      cardHeading: true,
      cardHref: openHref ? (task) => openHref(task) : undefined,
      // The title is the card's heading and the link to the task
      // (plan 7.7). The link carries no underline: the row already
      // reads as a title. The title is renamed on the task's own page.
      //
      // While a selection is in progress the title is not a link: a
      // tap on it selects the row instead of opening the task. The
      // text keeps its place, so the row does not move.
      render: (task, ctx) =>
        openHref && !ctx.selecting ? (
          <span className="flex min-w-0 items-center gap-2">
            <Link
              to={openHref(task)}
              className={cn(
                "min-w-0 flex-1 truncate font-medium text-ink no-underline hover:text-brand",
                done(task) && "text-ink-muted line-through",
              )}
              title={task.title}
            >
              {task.title}
            </Link>
            {isPending?.(task) ? <PendingMarker /> : null}
          </span>
        ) : (
          <span className="flex min-w-0 items-center gap-2">
            <span
              className={cn("min-w-0 flex-1 truncate font-medium text-ink", done(task) && "text-ink-muted line-through")}
              title={task.title}
            >
              {task.title}
            </span>
            {isPending?.(task) ? <PendingMarker /> : null}
          </span>
        ),
      // The card's heading wraps. On a phone the title has the whole
      // width, so it is not cut off.
      cardRender: (task) => (
        <span className="flex items-start gap-2">
          <span
            className={cn(
              "min-w-0 flex-1 break-words font-medium whitespace-normal text-ink",
              done(task) && "text-ink-muted line-through",
            )}
          >
            {task.title}
          </span>
          {isPending?.(task) ? <PendingMarker /> : null}
        </span>
      ),
    },
    {
      id: "status",
      header: "Status",
      sortKey: "status",
      width: STATUS_WIDTH,
      // The status groups the rows: the tasks that need action, the
      // tasks that are being worked on. The groups come in the order
      // the work moves.
      group: {
        value: (task) => task.status,
        label: (task) => statusLabel(task.status),
        order: [...TASK_STATUSES],
      },
      // The status is always shown on the card (plan 7.7).
      cardAlways: true,
      // The card says the status in the pill's own words: a badge
      // inside a pill is two chips where there should be one. The
      // tone stays, because the status is a state and the other
      // facts are not.
      cardRender: (task) => {
        const tone = statusTone(task.status);
        // The done task's pill stays the normal tone: the tone is the
        // state, and a faded tone says nothing. The row's fade comes
        // from the title and the cells.
        return (
          <span
            className={cn(
              tone === "brand" && "text-brand",
              tone === "success" && "text-success",
              tone === "danger" && "text-danger",
            )}
          >
            {statusLabel(task.status)}
          </span>
        );
      },
      render: (task) => (
        // The badge is wider than its text and it cannot be broken
        // over two lines. It shrinks to its cell and its label
        // truncates, so a narrow cell shortens the badge instead of
        // cutting it in half. At the design width the badge shows in
        // full: it is 88px wide and the cell is 128px wide.
        <StatusBadge tone={statusTone(task.status)} className="max-w-full">
          <span className="min-w-0 flex-1 truncate">{statusLabel(task.status)}</span>
        </StatusBadge>
      ),
      edit: editable("status")
        ? {
            value: (task) => task.status,
            parse: (raw) => {
              if (!TASK_STATUSES.includes(raw as TaskStatus)) {
                throw new Error(`Unknown status: ${raw}`);
              }
              return raw;
            },
            commit: (task, value) => onPatch(task.uid, { status: value as TaskStatus }),
            editor: statusEditor,
          }
        : undefined,
    },
    {
      id: "priority",
      header: "Priority",
      sortKey: "priority",
      align: "right",
      width: PRIORITY_WIDTH,
      // The priority groups the rows by their band: the urgent ones,
      // the ordinary ones, the low ones.
      group: {
        value: (task) => priorityBand(task.priority),
        label: (task) => priorityLabel(task.priority),
        order: ["high", "medium", "low"],
      },
      // The priority is always shown on the card: how urgent a thing
      // is is one of the two facts a person scans a list for.
      cardAlways: true,
      // The table says the band. A number between 1
      // and 9 is a ranking, and a ranking means nothing to read: the
      // column says High, Medium or Low, with a dot that carries the
      // colour. The number is the cell's title, and the inline editor
      // still takes it.
      render: (task) => <PriorityMark priority={task.priority} />,
      cardRender: (task) => <PriorityMark priority={task.priority} />,
      edit: editable("priority")
        ? {
            value: (task) => String(task.priority ?? 5),
            parse: (raw) => {
              const priority = Number(raw);
              if (!Number.isInteger(priority) || priority < 1 || priority > 9) {
                throw new Error("The priority is a whole number from 1 to 9.");
              }
              return priority;
            },
            commit: (task, value) => onPatch(task.uid, { priority: value as number }),
          }
        : undefined,
    },
  ];

  // The project column is built apart: it is pushed after the
  // deadline, because the deadline is the fact a person scans a list
  // for, and the project is the one that goes with it.
  const projectColumn: Column<TaskOut> | null = showProject
    ? ({
      id: "project",
      header: "Project",
      sortKey: "project_id",
      width: PROJECT_WIDTH,
      // The project groups the rows: the tasks of one project. The
      // projects have no order of their own, so their groups come in
      // the order they first appear.
      group: {
        value: (task) => task.project_id ?? "",
        // The group of the tasks with no project says so in words.
        // "(none)" is the cell's shorthand for a task that belongs to
        // no project, and it is a poor name for a group of work.
        label: (task) => (task.project_id ? projectLabel(projects, task.project_id) : "No project"),
      },
      // The project is always shown on the card: where a thing lives
      // is one of the facts a person scans a list for.
      cardAlways: true,
      render: (task) => {
        const label = projectLabel(projects, task.project_id);
        const { prefix, label: name } = splitProjectName(label);
        // The prefix is a tag and it never shrinks: a truncating cell
        // would otherwise cut the name off after the tag, and the
        // reader would never see the name of the project.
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
      // The card has the whole width for the project, so the name
      // wraps there instead of being cut off.
      cardRender: (task) => {
        // A task with no project has no project fact. The card says
        // nothing rather than "(none)".
        if (!task.project_id) return null;
        const label = projectLabel(projects, task.project_id);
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
      edit: editable("project")
        ? {
            value: (task) => task.project_id ?? "",
            parse: (raw) => (raw === "" ? null : raw),
            commit: (task, value) => onPatch(task.uid, { project_id: value as string | null }),
            editor: projectEditor(projects),
          }
        : undefined,
      })
    : null;

  columns.push(
    {
      id: "assigned",
      header: "Assigned",
      sortKey: "assigned_date",
      width: ASSIGNED_WIDTH,
      // The assigned date is always shown on the card: it is the day
      // the human works by. It is the intention he sets in advance,
      // and a card that says "Overdue" without saying when he meant
      // to do it is half the story.
      cardAlways: true,
      render: (task) => formatDayLabel(task.assigned_date),
      // The card says the assigned day in words, the way it says the
      // deadline: "For today", "For Fri", "For Dec 14". The word
      // matters: the card carries two dates, and "For" is the one
      // the human chose, "Due" is the one somebody else did.
      cardRender: (task) => {
        const label = assignedLabel(task.assigned_date);
        if (!label) return null;
        return <span>For {label}</span>;
      },
      // The assigned date is a day on the wire, so the editor's value
      // is the day itself.
      edit: editable("assigned")
        ? {
            value: (task) => task.assigned_date ?? "",
            parse: (raw) => parseDayInput(raw),
            commit: (task, value) => onPatch(task.uid, { assigned_date: value as string | null }),
            editor: dateEditor({
              type: "date",
              label: "The assigned date of the task",
              clearLabel: "Clear the assigned date of the task",
            }),
          }
        : undefined,
    },
    {
      id: "deadline",
      header: "Deadline",
      sortKey: "hard_deadline",
      width: DEADLINE_WIDTH,
      // The deadline is always shown on the card (plan 7.7).
      cardAlways: true,
      render: (task) => formatDayLabel(task.hard_deadline),
      // The card says the deadline in words: "Due today", "Due Fri",
      // "Overdue". A date is read as a date; a card is read as a
      // question, and the question is when.
      cardRender: (task) => {
        const due = dueLabel(task.hard_deadline);
        // A task with no deadline has no deadline fact: the pill
        // would say "No deadline", which is a fact about the absence
        // of a fact.
        if (!due) return null;
        return <span className={due.overdue ? "text-danger" : undefined}>{due.text}</span>;
      },
      // The deadline is a calendar day for the user. The editor
      // sends the day form, `hard_deadline_date`, so the API snaps it
      // the way the task form does. It never sends `hard_deadline`:
      // the API refuses a body that carries both.
      edit: editable("deadline")
        ? {
            value: (task) => toDayInput(task.hard_deadline),
            parse: (raw) => parseDayInput(raw),
            commit: (task, value) => onPatch(task.uid, { hard_deadline_date: value as string | null }),
            editor: dateEditor({
              type: "date",
              label: "The deadline of the task",
              clearLabel: "Clear the deadline of the task",
            }),
          }
        : undefined,
    },
    ...(projectColumn ? [projectColumn] : []),
    {
      id: "scheduled",
      header: "Scheduled",
      sortKey: "scheduled_start",
      width: SCHEDULED_WIDTH,
      // The scheduled start is not on the card. It is a calendar
      // appointment, and it is on the calendar page; the card says
      // when the task is needed, not when it was booked.
      cardHidden: true,
      render: (task) =>
        task.scheduled_start ? (
          <span className="block truncate">
            {formatDayTime(task.scheduled_start)}
            {task.duration_minutes ? (
              <span className="text-ink-muted"> · {formatMinutes(task.duration_minutes)}</span>
            ) : null}
          </span>
        ) : (
          "—"
        ),
      // The scheduled start is a datetime on the wire: the editor
      // reads the browser's local time and sends the UTC instant.
      edit: editable("scheduled")
        ? {
            value: (task) => toLocalInput(task.scheduled_start),
            parse: (raw) => parseDateTimeInput(raw),
            commit: (task, value) => onPatch(task.uid, { scheduled_start: value as string | null }),
            editor: dateEditor({
              type: "datetime-local",
              label: "The scheduled start of the task",
              clearLabel: "Clear the scheduled start of the task",
            }),
          }
        : undefined,
    },
    {
      id: "recurrence",
      header: "Recurrence",
      width: RECURRENCE_WIDTH,
      // The recurrence is not on the card: a repeating task is a
      // rule, and the rule is on the task's own page.
      cardHidden: true,
      render: (task) => {
        const label = recurrenceLabel(task);
        if (!label) return "—";
        return (
          <span className="block truncate" title={label}>
            {recurrenceFrequency(task)}
          </span>
        );
      },
    },
    {
      id: "tags",
      header: "Tags",
      // The column is sortable (ADR-051): the API sorts the rows by
      // the alphabetical tuple of their tags.
      sortKey: "tags",
      width: TAGS_WIDTH,
      // The tags are on the card: a task's tags (and its backlog
      // state) are facts a person scans a list for, the way the
      // project and the deadline are.
      cardAlways: true,
      render: (task) => <TagChips task={task} />,
      cardRender: (task) => <TagChips task={task} wrap />,
    },
  );

  // The complete control sits on the identity column: the title is
  // the thing the checkbox completes. It is the first column by
  // construction, so the table's strip, which reads the column, is
  // the title's.
  if (onComplete) {
    const identity = columns[0];
    if (identity) {
      columns[0] = {
        ...identity,
        complete: {
          checked: (task) => task.status === "completed",
          // A canceled task is a final state: it cannot be completed
          // into, and it does not come back from an untick.
          disabled: (task) => task.status === "canceled",
          onToggle: (task, complete) => onComplete(task, complete),
        },
      };
    }
  }

  return columns;
}
