import type { FocusSession, TimeLogCategory, TimeLogMode } from "@/lib/focus";
import type { ScorecardLevel } from "@/lib/scorecard";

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
export type ConfigFieldType = "string" | "integer" | "boolean" | "background" | "music";

/**
 * One choice of a field.
 *
 * A field of type `background` carries the app's own images as its
 * choices, and a field of type `music` the app's own tracks
 * (ADR-049); every other field carries none.
 */
export interface ConfigOption {
  value: string;
  label: string;
}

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
  /** The field is the application's own state: it is shown, not edited. */
  readonly: boolean;
  /** One line of help for the field, rendered under it. */
  help?: string;
  /** The choices of a `background` or `music` field. Empty for every other field. */
  options?: ConfigOption[];
}

/** The user's configuration document. `GET /api/v1/user-config`. */
export interface UserConfigDocument {
  fields: ConfigField[];
}

/** A patch of the user's configuration. `PATCH /api/v1/user-config`. */
export type UserConfigPatch = Record<string, Record<string, unknown>>;

/**
 * Whether the game layer is on. `GET /api/v1/game/status`.
 *
 * The SPA asks before it shows the Character entry in the nav.
 */
export interface GameStatusOut {
  enabled: boolean;
}

/** The progress of one stat. `GET /api/v1/game/character`. */
export interface StatProgressOut {
  stat_id: string;
  name: string;
  xp: number;
  level: number;
  label: string;
  /** Null at the top level: there is no next level. */
  xp_to_next: number | null;
}

/** One XP event. */
export interface XpEventOut {
  uid: string;
  stat_id: string;
  delta: number;
  kind: "gain" | "loss";
  source_task_id: string | null;
  source_session_id: string | null;
  reason: string;
  occurred_at: string;
  idempotency_key: string;
}

/** The character state. `GET /api/v1/game/character`. */
export interface CharacterStateOut {
  progress: StatProgressOut[];
  recent_events: XpEventOut[];
}

/** One point of the XP curve. `GET /api/v1/game/curve`. */
export interface XpCurvePointOut {
  level: number;
  cumulative_xp: number;
}

/** The XP curve table. `GET /api/v1/game/curve`. */
export interface XpCurveOut {
  items: XpCurvePointOut[];
}

/** The two markdown targets of the profile store. */
export type ProfileTarget = "profile" | "life_story";

/** One markdown document. `GET /api/v1/profile/{target}`. */
export interface ProfileContentOut {
  target: ProfileTarget;
  path: string;
  content: string;
}

/** The outcome of a write. `PUT /api/v1/profile/{target}`. */
export interface ProfileWriteOut {
  target: ProfileTarget;
  path: string;
  bytes_written: number;
  replacements: number;
  /** The snapshot taken after the write, or null when it was skipped. */
  snapshot: string | null;
}

/** One snapshot of the history. */
export interface ProfileSnapshotOut {
  ts: string;
  filename: string;
  sha: string | null;
  size: number;
  command: string | null;
  note: string | null;
}

/** The history of a target. `GET /api/v1/profile/{target}/history`. */
export interface ProfileHistoryOut {
  target: ProfileTarget;
  rows: ProfileSnapshotOut[];
  total: number;
}

/** The outcome of a restore. `POST /api/v1/profile/{target}/restore`. */
export interface ProfileRestoreOut {
  target: ProfileTarget;
  applied_filename: string;
  applied_size: number;
  pre_restore_snapshot: string | null;
}

/** The per-collection counts of a backup archive's manifest. */
export interface BackupManifestCounts {
  projects: number;
  tasks: number;
  events: number;
  time_log: number;
  journal: number;
  profile: number;
  contacts: number;
  recurrences: number;
}

/** The manifest at the root of a backup archive. */
export interface BackupManifest {
  schema_version: number;
  generator: string;
  username: string;
  created_at: string;
  counts: BackupManifestCounts;
}

/** The report of a validation. `POST /api/v1/backup/validate`. */
export interface BackupValidateOut {
  /** True when the archive is usable. */
  ok: boolean;
  /** The findings. An empty list means the archive is clean. */
  issues: string[];
  /** The sections the archive carries. */
  present_sections: string[];
  manifest: BackupManifest | null;
}

/** The outcome of a restore. `POST /api/v1/backup/restore`. */
export interface BackupRestoreOut {
  projects: number;
  tasks: number;
  events: number;
  time_log: number;
  journal: number;
  contacts: number;
  /** Where the pre-restore snapshot was saved, when one was taken. */
  safety_backup: string | null;
}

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
  /**
   * The free-form tags of the task (ADR-048).
   *
   * The system owns no vocabulary: a tag is a string the writers
   * chose. The backlog-state select of the SPA reads and writes the
   * state tag of the containing project, and nothing else does.
   */
  tags: string[];
}

/**
 * One tag in play, with the number of tasks that carry it.
 *
 * `GET /api/v1/productivity/tags` (ADR-051).
 */
export interface TagCountOut {
  tag: string;
  count: number;
}

/** The tags in play. `GET /api/v1/productivity/tags` (ADR-051). */
export type TagListOut = CollectionPage<TagCountOut>;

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
  /**
   * The free-form tags of the project (ADR-048).
   *
   * The legacy name prefix (`[genesis] ...`) stays a display
   * fallback for projects that were never migrated.
   */
  tags: string[];
  /**
   * The optional backlog designation of the project (ADR-048).
   *
   * `null` on an ordinary project. The object is passive: no
   * transition rules live here; the SPA only renders the states.
   */
  backlog: BacklogOut | null;
}

/** The optional backlog designation of a project (ADR-048). */
export interface BacklogOut {
  /** The free-form kind of backlog, e.g. `se`. */
  type: string;
  /** The allowed states (phases), free-form. */
  states: string[];
}

/**
 * One activity event of a task or a project (ADR-048).
 *
 * The log is append-only: there is no update and no delete. The
 * lifecycle kinds (`created`, `status_changed`) are recorded by the
 * system; `progress` and `note` are appended through the API.
 */
export interface ActivityEvent {
  uid: string;
  kind: ActivityEventKind;
  text: string;
  task_id: string | null;
  project_id: string | null;
  occurred_at: string;
  created: string | null;
}

/** The kinds of an activity event (ADR-048). */
export type ActivityEventKind = "created" | "status_changed" | "progress" | "note";

/** The kinds a caller may append. The lifecycle kinds are the system's. */
export type AppendableActivityEventKind = "progress" | "note";

/** The body of the activity event append endpoints. */
export interface ActivityEventCreateBody {
  text: string;
  kind?: AppendableActivityEventKind;
}

/** The collection envelope of one entity's activity events. */
export type ActivityEventListOut = CollectionPage<ActivityEvent>;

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
  /** The free-form tags of the project (ADR-048). */
  tags: string[];
  /** The optional backlog designation of the project (ADR-048). */
  backlog: BacklogOut | null;
}

/** The body of `POST /api/v1/productivity/projects`. */
export interface ProjectCreateBody {
  name: string;
  description?: string | null;
  status?: ProjectStatus;
  start_date?: string | null;
  deadline?: string | null;
  /** The free-form tags of the project (ADR-048). */
  tags?: string[];
  /** The optional backlog designation of the project (ADR-048). */
  backlog?: BacklogOut | null;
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
  /** The free-form tags of the project. An empty list clears them. */
  tags?: string[];
  /** The optional backlog designation. An explicit `null` clears it. */
  backlog?: BacklogOut | null;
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

/** The outcome of a batch update. `PATCH /api/v1/productivity/projects/batch`. */
export interface ProjectBatchUpdateOut {
  items: ProjectOut[];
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
  /** The free-form tags of the task (ADR-048). */
  tags?: string[];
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
  /**
   * The free-form tags of the task, whole-list replace (ADR-048).
   *
   * An empty list clears the tags; `null` is not a clear, the way
   * every replaceable field behaves: send the list you want.
   */
  tags?: string[];
}

/**
 * The session categories and the session modes.
 *
 * They are the vocabulary of the focus domain, so they live in the
 * leaf layer (`lib/focus.ts`) and the pure helpers there use them
 * without depending on the API layer. The values are the API's wire
 * values (`src/genesis/category/enums.py` and
 * `src/genesis/entities/time_log.py`).
 */
export type { TimeLogCategory, TimeLogMode } from "@/lib/focus";

/** The time log statuses. `src/genesis/entities/time_log.py`. */
export type TimeLogStatus = "needs-action" | "in-progress" | "completed" | "canceled";

/** One time log entry. `GET /api/v1/productivity/time_log/{uid}`. */
export interface TimeLogEntryOut {
  uid: string;
  label: string;
  start: string;
  due: string | null;
  completed_at: string | null;
  status: TimeLogStatus;
  mode: TimeLogMode;
  task_id: string | null;
  category: TimeLogCategory;
  description: string | null;
  created: string | null;
  modified: string | null;
  last_milestone_minutes: number;
}

/**
 * One running focus session.
 *
 * `GET /api/v1/productivity/time_log/active`. The clock's payload:
 * the times it needs, the mode that says which way the clock runs,
 * and the aligned task's title.
 */
export interface ActiveSession extends FocusSession {
  status: TimeLogStatus;
  description: string | null;
}

/** The running focus sessions. `GET /api/v1/productivity/time_log/active`. */
export interface ActiveSessions {
  sessions: ActiveSession[];
  count: number;
}

/** The body of `POST /api/v1/productivity/time_log`. */
export interface FocusSessionStartBody {
  label: string;
  mode: TimeLogMode;
  duration_minutes?: number | null;
  category?: TimeLogCategory | null;
  task_id?: string | null;
  description?: string | null;
}

/** The body of `POST /api/v1/productivity/time_log/{uid}/stop`. */
export interface FocusSessionStopBody {
  completed_at?: string | null;
  category?: TimeLogCategory | null;
}

/** The body of `POST /api/v1/productivity/time_log/completed`. */
export interface FocusSessionLodgeBody {
  label: string;
  start: string;
  duration_minutes: number;
  category?: TimeLogCategory | null;
  task_id?: string | null;
  description?: string | null;
  /** Complete the aligned task as well. */
  complete_task?: boolean;
}

/**
 * A time log patch.
 *
 * The keys follow the patch convention (ADR-038): an absent key is not
 * patched, an explicit `null` clears the field and a value sets it.
 */
export interface TimeLogEntryUpdateBody {
  label?: string | null;
  start?: string | null;
  due?: string | null;
  completed_at?: string | null;
  status?: TimeLogStatus | null;
  mode?: TimeLogMode | null;
  task_id?: string | null;
  category?: TimeLogCategory | null;
  description?: string | null;
  last_milestone_minutes?: number | null;
}

/** The body of `POST /api/v1/productivity/categories/infer`. */
export interface CategoryInferBody {
  label: string;
  task_id?: string | null;
}

/** The answer of `POST /api/v1/productivity/categories/infer`. */
export interface CategoryInferOut {
  /** Null when the inference has no confident signal. */
  category: TimeLogCategory | null;
}

/**
  * The statistics periods. `GET /api/v1/productivity/statistics`.
 */
export type StatisticsPeriod = "today" | "this-week" | "this-month" | "last-30-days" | "all-time";


/** The KPI row of the statistics response. */
export interface StatisticsKpis {
  total_minutes: number;
  session_count: number;
  avg_minutes: number;
  tasks_touched: number;
  minutes_by_category: Record<string, number>;
}

/** One day of the daily activity chart. */
export interface DailyPoint {
  day: string;
  minutes: number;
  minutes_by_category: Record<string, number>;
}

/** One row of the by-task table. */
export interface ByTask {
  title: string;
  count: number;
  total_seconds: number;
  avg_seconds: number;
}

/** One row of the by-category table. */
export interface ByCategory {
  category: TimeLogCategory;
  total_seconds: number;
  count: number;
}

/** One row of the recent-sessions table. */
export interface RecentSession {
  uid: string;
  start: string;
  label: string;
  task_title: string;
  mode: TimeLogMode;
  duration_seconds: number;
  category: TimeLogCategory;
}

/** The statistics rollup. `GET /api/v1/productivity/statistics`. */
export interface StatisticsOut {
  period: StatisticsPeriod;
  kpis: StatisticsKpis;
  tasks_completed: number;
  tasks_created: number;
  cycle_time_median_minutes: number;
  cycle_time_p85_minutes: number;
  daily: DailyPoint[];
  by_task: ByTask[];
  by_category: ByCategory[];
  recent: RecentSession[];
  scorecard: Scorecard;
}

/** The current day's levelled readings. */
export interface ScorecardDay {
  work_minutes: number;
  work_level: ScorecardLevel;
  sleep_minutes: number;
  sleep_level: ScorecardLevel;
  break_ratio: number;
  break_ratio_level: ScorecardLevel;
  window_utilisation: number;
  window_utilisation_level: ScorecardLevel;
  off_window_minutes: number;
  off_window_level: ScorecardLevel;
  tasks_completed: number;
  tasks_completed_level: ScorecardLevel;
}

/** The current work week's readings (Mon-Fri). */
export interface ScorecardWeek {
  work_minutes: number;
  work_level: ScorecardLevel;
  work_minutes_per_work_day: number;
  active_days: number;
  active_days_level: ScorecardLevel;
  floor_days: number;
  floor_days_level: ScorecardLevel;
  gym_days: number;
  gym_days_level: ScorecardLevel;
  learning_days: number;
  learning_days_level: ScorecardLevel;
  late_start_days: number;
  avg_start_lag_minutes: number;
  tasks_completed: number;
  week_over_week_delta: number;
}

/** The unbounded / trailing lookback aggregates. */
export interface ScorecardRolling {
  streak: number;
  rolling_7_mean: number;
  rolling_30_mean: number;
  volatility_30d: number;
}

/** The effectiveness axis: cycle time over the window. */
export interface ScorecardCycle {
  completed: number;
  median_minutes: number;
  p85_minutes: number;
  level: ScorecardLevel;
}

/** One night, for the sleep chart. */
export interface ScorecardSleepNight {
  night: string;
  minutes: number;
}

/** One calendar day of a window, with each achievement levelled. */
export interface ScorecardWindowDay {
  day: string;
  work_minutes: number;
  work_level: ScorecardLevel;
  sleep_minutes: number;
  sleep_level: ScorecardLevel;
  workout_minutes: number;
  workout_level: ScorecardLevel;
  learning_minutes: number;
  learning_level: ScorecardLevel;
  family_minutes: number;
  tasks_completed: number;
  tasks_level: ScorecardLevel;
}

/** One point of the accumulation chart: the minutes per category. */
export interface ScorecardBucket {
  day: string;
  /** The hour of the day for a day window, null for a day bucket. */
  hour: number | null;
  minutes_by_category: Record<string, number>;
}

/** The readings of one window: a day, a week, a month, or a span. */
export interface ScorecardWindow {
  kind: "day" | "week" | "month" | "span";
  start: string;
  end: string;
  work_minutes: number;
  work_level: ScorecardLevel;
  work_minutes_per_work_day: number;
  active_days: number;
  active_days_level: ScorecardLevel;
  floor_days: number;
  floor_days_level: ScorecardLevel;
  gym_days: number;
  gym_days_level: ScorecardLevel;
  learning_days: number;
  learning_days_level: ScorecardLevel;
  late_start_days: number;
  median_start_lag_minutes: number;
  tasks_completed: number;
  tasks_completed_level: ScorecardLevel;
  family_minutes: number;
  family_level: ScorecardLevel;
  /** Per-work-day minutes against the previous window. */
  delta_minutes: number;
  /** Category composition over the window, in minutes. */
  minutes_by_category: Record<string, number>;
  work_minutes_total: number;
  non_work_minutes_total: number;
  work_to_life_ratio: number;
  cycle_time: ScorecardCycle;
  days: ScorecardWindowDay[];
  nights: ScorecardSleepNight[];
  buckets: ScorecardBucket[];
}

/**
 * The scorecard: the now part (today, the current work week, the
 * streak, the trailing seven nights) plus the window the page asked
 * for. The two parts are separate, so a figure is never read from
 * the wrong one.
 */
export interface Scorecard {
  as_of: string;
  day: ScorecardDay;
  current_week: ScorecardWeek;
  rolling: ScorecardRolling;
  /** The trailing seven nights, oldest first. */
  sleep_nights: ScorecardSleepNight[];
  window: ScorecardWindow;
}

/**
 * The calendar event statuses.
 *
 * They mirror `EventStatus` in `src/genesis/entities/event.py`.
 */
export type EventStatus = "tentative" | "confirmed" | "canceled";

/**
 * One calendar event.
 *
 * `GET /api/v1/productivity/events`. The `start` and the `end` are the
 * UTC instants; the browser renders them in its own timezone. A shadow
 * event (the calendar entry of a task with a `scheduled_start`) carries
 * the `task_id` of its task.
 */
export interface EventOut {
  uid: string;
  summary: string;
  start: string;
  end: string;
  location: string | null;
  description: string | null;
  status: EventStatus;
  task_id: string | null;
  created: string | null;
  modified: string | null;
}

/** One contact. `GET /api/v1/productivity/contacts/{uid}`. */
export interface ContactOut {
  uid: string;
  name: string;
  given_name: string | null;
  family_name: string | null;
  additional_names: string[];
  name_prefix: string | null;
  name_suffix: string | null;
  nickname: string | null;
  organization: string | null;
  title: string | null;
  emails: string[];
  phones: string[];
  urls: string[];
  addresses: string[];
  note: string | null;
  birthday: string | null;
  created: string | null;
  modified: string | null;
}

/** The body of `POST /api/v1/productivity/contacts`. */
export interface ContactCreateBody {
  name: string;
  given_name?: string | null;
  family_name?: string | null;
  additional_names?: string[];
  name_prefix?: string | null;
  name_suffix?: string | null;
  nickname?: string | null;
  organization?: string | null;
  title?: string | null;
  emails?: string[];
  phones?: string[];
  urls?: string[];
  addresses?: string[];
  note?: string | null;
  birthday?: string | null;
}

/**
 * A contact patch.
 *
 * The keys follow the patch convention (ADR-038): an absent key is not
 * patched, an explicit `null` clears the field and a value sets it.
 * The name cannot be cleared: it is the one field that cannot be empty.
 */
export interface ContactUpdateBody {
  name?: string | null;
  given_name?: string | null;
  family_name?: string | null;
  additional_names?: string[] | null;
  name_prefix?: string | null;
  name_suffix?: string | null;
  nickname?: string | null;
  organization?: string | null;
  title?: string | null;
  emails?: string[] | null;
  phones?: string[] | null;
  urls?: string[] | null;
  addresses?: string[] | null;
  note?: string | null;
  birthday?: string | null;
}
