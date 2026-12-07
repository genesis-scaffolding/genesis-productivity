import { X } from "lucide-react";

import { TABLE_DESIGN_WIDTH, type Column, type EditorProps } from "@/components/table/DataTable";import { StatusBadge } from "@/components/StatusBadge";
import type { ProjectOut, TaskOut, TaskStatus, TaskUpdateBody } from "@/api/types";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { parseDateTimeInput, parseDayInput, toDayInput, toLocalInput } from "@/lib/datetime";
import { formatDateTime, formatDay, formatMinutes } from "@/lib/format";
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
   * It is a URL, not a callback: the card's heading is a real
   * anchor, so it can be middle-clicked and copied (ADR-037
   * section 6.5 A). Absent means the card's heading is not a link.
   */
  openHref?: (task: TaskOut) => string;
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
export function splitProjectName(name: string): { prefix: string; label: string } {
  const match = /^\[([^\]]+)\]\s*(.*)$/.exec(name);
  if (!match) return { prefix: "", label: name };
  return { prefix: match[1] ?? "", label: match[2] ?? "" };
}

/** The summary of the recurrence of a task. */
export function recurrenceLabel(task: TaskOut): string {
  const recurrence = task.recurrence;
  if (!recurrence) return "";
  const frequency = recurrence.frequency.charAt(0).toUpperCase() + recurrence.frequency.slice(1);
  return `${frequency}, ${recurrence.materialized_future_count} ahead · ${recurrence.role}`;
}

/** The marker of "no project". A select item cannot carry an empty value. */
const NO_PROJECT = "none";

/**
 * The weights of the task columns.
 *
 * They are shares of the table's width, not percentages: the generic
 * table normalises the weights of the columns it was given, so the
 * visible columns always fill the table, whatever the user has
 * switched on and off.
 *
 * A weight is the width the column needs, in pixels, divided by four.
 * The four is the design width's divisor: at the design width the
 * table has 1176px left after the selection column, and 1176 / 4 is
 * 294, the sum of the weights.
 *
 * The narrow columns are sized to their header: the header of a
 * column plus the cell's padding is the width the column needs, so
 * the header always fits and the content never spills into the next
 * column. The title takes what is left: a task title is the one
 * column a reader has to read, and a truncated title makes the row
 * hard to tell apart from its neighbours.
 */
const TITLE_WEIGHT = 77;
const STATUS_WEIGHT = 26;
const PRIORITY_WEIGHT = 23;
const PROJECT_WEIGHT = 50;
const DEADLINE_WEIGHT = 24;
const ASSIGNED_WEIGHT = 24;
const SCHEDULED_WEIGHT = 28;
const RECURRENCE_WEIGHT = 30;

/**
 * The weight of the actions column.
 *
 * It carries the row's button, so it is wide enough for the button
 * and the cell's padding. It is deliberately small: the column holds
 * one icon, and the room is worth more to the title.
 */
export const ACTIONS_WEIGHT = 12;

/**
 * The width of the table the weights are designed for.
 *
 * The weights are shares, so the columns are this wide at this table
 * width and scale with the table above it.
 */
export const TASK_TABLE_DESIGN_WIDTH = TABLE_DESIGN_WIDTH;

/**
 * The width of every task column at the design width, in pixels.
 *
 * They are the widths the columns need: the header of a column, plus
 * the cell's padding. The title takes what the other columns leave.
 */
export const TASK_COLUMN_WIDTHS: Record<string, number> = {
  title: 308,
  status: 104,
  priority: 92,
  project: 200,
  deadline: 96,
  assigned: 96,
  scheduled: 112,
  recurrence: 120,
  actions: 48,
};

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
          className="min-w-0 flex-1 rounded-[var(--radius-sm)] border border-line bg-canvas px-2 py-1 text-sm outline-none focus:border-brand"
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
  const { projects, editableColumns, showProject, onPatch, openHref } = options;
  const editable = (columnId: string) =>
    editableColumns === undefined || editableColumns.includes(columnId);

  const columns: Array<Column<TaskOut>> = [
    {
      id: "title",
      header: "Title",
      sortKey: "title",
      width: TITLE_WEIGHT,
      // The card's heading: the title names the task, so it is the
      // heading of the card and the link to the task (plan 7.7).
      cardHeading: true,
      cardHref: openHref ? (task) => openHref(task) : undefined,
      render: (task) => (
        <span className="block truncate font-medium text-ink" title={task.title}>
          {task.title}
        </span>
      ),
      // The card's heading wraps instead of truncating. A card is a
      // different view of the row: on a phone the title has the whole
      // width, so there is no reason to cut it off, and a truncated
      // title used to run past the card's edge and make the page
      // scroll sideways.
      cardRender: (task) => (
        <span className="block break-words font-medium whitespace-normal text-ink">
          {task.title}
        </span>
      ),
      edit: editable("title")
        ? {
            value: (task) => task.title,
            parse: (raw) => {
              const title = raw.trim();
              if (!title) throw new Error("The title cannot be empty.");
              return title;
            },
            commit: (task, value) => onPatch(task.uid, { title: value as string }),
          }
        : undefined,
    },
    {
      id: "status",
      header: "Status",
      sortKey: "status",
      width: STATUS_WEIGHT,
      // The status is always shown on the card (plan 7.7).
      cardAlways: true,
      render: (task) => (
        // The badge is wider than its text and it cannot be broken
        // over two lines. It shrinks to its cell and its label
        // truncates, so a narrow cell shortens the badge instead of
        // cutting it in half. At the design width the badge shows in
        // full: it is 88px wide and the cell is 104px wide.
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
      width: PRIORITY_WEIGHT,
      render: (task) => String(task.priority ?? 5),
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

  if (showProject) {
    columns.push({
      id: "project",
      header: "Project",
      sortKey: "project_id",
      width: PROJECT_WEIGHT,
      render: (task) => {
        const label = projectLabel(projects, task.project_id);
        const { prefix, label: name } = splitProjectName(label);
        // The prefix is a tag and it never shrinks: a truncating cell
        // would otherwise cut the name off after the tag, and the
        // reader would never see the name of the project.
        return (
          <span className="flex min-w-0 items-center gap-1" title={label}>
            {prefix ? (
              <span className="shrink-0 rounded-[var(--radius-sm)] bg-panel-muted px-1 text-xs whitespace-nowrap text-ink-muted">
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
        const label = projectLabel(projects, task.project_id);
        const { prefix, label: name } = splitProjectName(label);
        return (
          <span className="flex min-w-0 flex-wrap items-center gap-1" title={label}>
            {prefix ? (
              <span className="shrink-0 rounded-[var(--radius-sm)] bg-panel-muted px-1 text-xs whitespace-nowrap text-ink-muted">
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
    });
  }

  columns.push(
    {
      id: "deadline",
      header: "Deadline",
      sortKey: "hard_deadline",
      width: DEADLINE_WEIGHT,
      // The deadline is always shown on the card (plan 7.7).
      cardAlways: true,
      render: (task) => formatDay(task.hard_deadline),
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
    {
      id: "assigned",
      header: "Assigned",
      sortKey: "assigned_date",
      width: ASSIGNED_WEIGHT,
      render: (task) => task.assigned_date ?? "—",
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
      id: "scheduled",
      header: "Scheduled",
      sortKey: "scheduled_start",
      width: SCHEDULED_WEIGHT,
      render: (task) =>
        task.scheduled_start ? (
          <span className="block truncate">
            {formatDateTime(task.scheduled_start)}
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
      width: RECURRENCE_WEIGHT,
      render: (task) => {
        const label = recurrenceLabel(task);
        if (!label) return "—";
        return (
          <span className="block truncate" title={label}>
            {label}
          </span>
        );
      },
    },
  );

  return columns;
}
