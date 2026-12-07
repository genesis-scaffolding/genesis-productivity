import type { Column, EditorProps } from "@/components/table/DataTable";
import { StatusBadge } from "@/components/StatusBadge";
import type { ProjectOut, TaskOut, TaskStatus, TaskUpdateBody } from "@/api/types";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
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
 * The status and the dates carry enough to hold their own text, and
 * the title, the project and the recurrence truncate: a long value
 * never moves a column.
 */
const TITLE_WEIGHT = 26;
const STATUS_WEIGHT = 16;
const PRIORITY_WEIGHT = 6;
const PROJECT_WEIGHT = 12;
const DEADLINE_WEIGHT = 13;
const ASSIGNED_WEIGHT = 13;
const SCHEDULED_WEIGHT = 14;
const RECURRENCE_WEIGHT = 8;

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
        <StatusBadge tone={statusTone(task.status)}>{statusLabel(task.status)}</StatusBadge>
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
        return (
          <span className="block truncate" title={label}>
            {label}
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
    },
    {
      id: "assigned",
      header: "Assigned",
      sortKey: "assigned_date",
      width: ASSIGNED_WEIGHT,
      render: (task) => task.assigned_date ?? "—",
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
