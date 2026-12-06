/**
 * The wire types, mirrored from the API's OpenAPI schemas.
 *
 * They are mirrored by hand: the API's schemas live in
 * `src/genesis/api/schemas.py` and the two files have to move
 * together. There is no build step that generates them.
 */

export interface HealthResponse {
  status: string;
}

/** The signed-in user. `GET /api/v1/auth/me`. */
export interface SessionUser {
  username: string;
}

/** The body of `POST /api/v1/auth/session/login`. */
export interface SessionLoginBody {
  username: string;
  password: string;
}

/** The layer a configuration value was resolved from (ADR-035). */
export type ConfigSource = "environment" | "yaml" | "default";

/** The type of a configuration field. */
export type ConfigFieldType = "string" | "integer" | "boolean";

/**
 * One field of the user's configuration.
 *
 * `value` is the effective value, `stored` the value in the
 * configuration file (null when the file does not set it), and
 * `source` the layer the effective value came from.
 */
export interface ConfigField {
  path: string;
  section: string;
  key: string;
  label: string;
  type: ConfigFieldType;
  value: unknown;
  stored: unknown;
  source: ConfigSource;
  env_var: string | null;
  clearable: boolean;
}

/** The user's configuration document. `GET /api/v1/user-config`. */
export interface UserConfigDocument {
  fields: ConfigField[];
}

/** A patch of the user's configuration. `PATCH /api/v1/user-config`. */
export type UserConfigPatch = Record<string, Record<string, unknown>>;

/** The task statuses. `src/genesis/entities/task.py`. */
export type TaskStatus = "needs-action" | "in-progress" | "completed" | "canceled";

/** The project statuses. `src/genesis/entities/project.py`. */
export type ProjectStatus = "needs-action" | "in-progress" | "completed" | "canceled";

/** The collection envelope of ADR-038's convention Q. */
export interface CollectionPage<T> {
  items: T[];
  total: number;
  offset: number;
  limit: number;
}

/** The recurrence frequencies. `src/genesis/entities/recurrence.py`. */
export type RecurrenceFrequency = "daily" | "weekly" | "monthly" | "yearly";

/** The recurrence anchors. `src/genesis/entities/recurrence.py`. */
export type RecurrenceAnchor = "assigned_date" | "hard_deadline" | "scheduled_start";

/** The recurrence metadata of one task occurrence. */
export interface TaskRecurrence {
  series_uid: string;
  frequency: RecurrenceFrequency;
  interval: number;
  anchor: RecurrenceAnchor;
  start_date: string;
  end_date: string | null;
  occurrence_date: string | null;
  recurrence_index: number | null;
  materialized_future_count: number;
  active: boolean;
  role: string;
}

/** One task. `GET /api/v1/productivity/tasks/{uid}`. */
export interface TaskOut {
  uid: string;
  title: string;
  description: string | null;
  status: TaskStatus;
  assigned_date: string | null;
  hard_deadline: string | null;
  scheduled_start: string | null;
  duration_minutes: number | null;
  priority: number | null;
  project_id: string | null;
  completed_at: string | null;
  created: string | null;
  modified: string | null;
  recurrence: TaskRecurrence | null;
}

/** One project. `GET /api/v1/productivity/projects/{uid}`. */
export interface ProjectOut {
  uid: string;
  name: string;
  description: string | null;
  status: ProjectStatus;
  start_date: string | null;
  deadline: string | null;
  created: string | null;
  modified: string | null;
}

/**
 * One project, with its task counts and its progress.
 *
 * `GET /api/v1/productivity/projects/{uid}/summary`.
 */
export interface ProjectSummaryOut {
  uid: string;
  name: string;
  description: string | null;
  status: ProjectStatus;
  start_date: string | null;
  deadline: string | null;
  /** Every task of the project, whatever its status. */
  total_tasks: number;
  /** The tasks that are neither completed nor canceled. */
  open_tasks: number;
  completed_tasks: number;
  canceled_tasks: number;
  /** The share of the tasks that are completed, from 0.0 to 1.0. */
  progress: number;
}

/** The body of `POST /api/v1/productivity/projects`. */
export interface ProjectCreateBody {
  name: string;
  description?: string | null;
  status?: ProjectStatus;
  start_date?: string | null;
  deadline?: string | null;
}

/**
 * A project patch.
 *
 * The keys follow the patch convention (ADR-038): an absent key is not
 * patched, an explicit `null` clears the field and a value sets it.
 */
export interface ProjectUpdateBody {
  name?: string | null;
  description?: string | null;
  status?: ProjectStatus | null;
  start_date?: string | null;
  deadline?: string | null;
}

/** One journal entry. `GET /api/v1/productivity/journals/{uid}`. */
export interface JournalEntryOut {
  uid: string;
  type: string | null;
  date: string;
  reference_date: string | null;
  title: string | null;
  content: string;
  project_id: string | null;
  task_id: string | null;
  created: string | null;
  modified: string | null;
}

/** The body of `POST /api/v1/productivity/journals`. */
export interface JournalCreateBody {
  type: string;
  date: string;
  reference_date?: string | null;
  title?: string | null;
  content: string;
  project_id?: string | null;
  task_id?: string | null;
}

/**
 * A journal patch.
 *
 * The keys follow the patch convention (ADR-038): an absent key is not
 * patched, an explicit `null` clears the field and a value sets it.
 * The type and the date are creation-time only, so they are not part
 * of the patch.
 */
export interface JournalUpdateBody {
  title?: string | null;
  content?: string | null;
  project_id?: string | null;
  task_id?: string | null;
}

/**
 * The entry that owns a period.
 *
 * `GET /api/v1/productivity/journals/period`. The entry is `null`
 * when the period has no entry yet.
 */
export interface JournalPeriodOut {
  type: string;
  date: string;
  reference_date: string | null;
  entry: JournalEntryOut | null;
}

/** One row of the recurrence series table. */
export interface RecurrenceSeriesSummaryOut {
  uid: string;
  title: string;
  project_id: string | null;
  frequency: RecurrenceFrequency;
  interval: number;
  anchor: RecurrenceAnchor;
  start_date: string;
  end_date: string | null;
  materialized_future_count: number;
  active: boolean;
  stop_reason: string | null;
  status: string;
  current_task_uid: string | null;
  current_occurrence_date: string | null;
  next_occurrence_date: string | null;
  open_occurrence_count: number;
  history_count: number;
  created: string | null;
  modified: string | null;
}

/** The future-occurrence template of a series. */
export interface RecurrenceTemplateOut {
  title: string;
  description: string | null;
  project_id: string | null;
  priority: number | null;
  scheduled_duration: number | null;
  deadline_local_time: string | null;
  scheduled_local_time: string | null;
  assigned_offset_days: number | null;
  deadline_offset_days: number | null;
  scheduled_offset_days: number | null;
}

/** One materialized future occurrence of a series. */
export interface SeriesFutureOccurrenceOut {
  uid: string;
  index: number;
  occurrence_date: string | null;
}

/** The inspection state of one series. */
export interface RecurrenceSeriesOut {
  uid: string;
  frequency: RecurrenceFrequency;
  interval: number;
  anchor: RecurrenceAnchor;
  start_date: string;
  end_date: string | null;
  materialized_future_count: number;
  active: boolean;
  stop_reason: string | null;
  current_task_uid: string | null;
  next_occurrence_date: string | null;
  future_occurrences: SeriesFutureOccurrenceOut[];
  template: RecurrenceTemplateOut;
}

/** One refused item of a batch request. */
export interface BatchError {
  uid: string;
  detail: string;
}

/** The outcome of a batch update. `PATCH /api/v1/productivity/tasks/batch`. */
export interface TaskBatchUpdateOut {
  items: TaskOut[];
  errors: BatchError[];
}

/** The outcome of a batch delete. `DELETE /api/v1/productivity/tasks/batch`. */
export interface TaskBatchDeleteOut {
  items: string[];
  errors: BatchError[];
}

/** The preview of a recurrence rule. */
export interface RecurrencePreviewOut {
  next_occurrence_date: string;
  occurrence_dates: string[];
}

/** The body of `POST /api/v1/productivity/tasks`. */
export interface TaskCreateBody {
  title: string;
  description?: string | null;
  status?: TaskStatus;
  assigned_date?: string | null;
  hard_deadline_date?: string | null;
  scheduled_start?: string | null;
  duration_minutes?: number | null;
  priority?: number | null;
  project_id?: string | null;
  recurrence?: {
    frequency: RecurrenceFrequency;
    interval: number;
    anchor: RecurrenceAnchor;
    materialized_future_count?: number | null;
    end_date?: string | null;
  } | null;
}

/**
 * A task patch.
 *
 * The keys follow the patch convention (ADR-038): an absent key is not
 * patched, an explicit `null` clears the field and a value sets it.
 */
export interface TaskUpdateBody {
  title?: string | null;
  description?: string | null;
  status?: TaskStatus | null;
  assigned_date?: string | null;
  hard_deadline_date?: string | null;
  scheduled_start?: string | null;
  duration_minutes?: number | null;
  priority?: number | null;
  project_id?: string | null;
}
