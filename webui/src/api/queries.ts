import { useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { useQueries, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";

import { deadlineDayToUtc } from "@/lib/datetime";
import {
  getEndedSessionsSnapshot,
  subscribeEndedSessions,
  visibleSessions,
  type EndedSession,
} from "@/lib/ended-sessions";
import { buildCollectionQuery, type SortSpec } from "@/lib/query-params";

import { apiFetch, apiFetchUnversioned } from "./client";
import { queryKeys } from "./keys";
import type {
  ActiveSessions,
  ActivityEventListOut,
  CharacterStateOut,
  CollectionPage,
  ContactOut,
  EventOut,
  GameStatusOut,
  HealthResponse,
  JournalEntryOut,
  JournalPeriodOut,
  ProfileContentOut,
  ProfileHistoryOut,
  ProfileTarget,
  ProjectOut,
  ProjectSummaryOut,
  RecurrenceSeriesOut,
  RecurrenceSeriesSummaryOut,
  SessionUser,
  StatisticsOut,
  StatisticsPeriod,
  TagCountOut,
  TaskOut,
  TaskStatus,
  TaskUpdateBody,
  UserConfigDocument,
  XpCurveOut,
} from "./types";

export type { HealthResponse } from "./types";

/**
 * Liveness of the productivity API.
 *
 * The probe is unversioned on purpose (ADR-037 section 3a), so the SPA
 * can call it before it knows which API version the backend speaks, and
 * the vite dev proxy forwards it unchanged.
 */
export function useHealth(enabled = true) {
  return useQuery({
    queryKey: queryKeys.health,
    queryFn: () => apiFetchUnversioned<HealthResponse>("/health"),
    refetchInterval: 30_000,
    enabled,
    staleTime: 10_000,
  });
}

/**
 * The signed-in user.
 *
 * The session is server state: the credential is an HttpOnly cookie
 * the JavaScript never sees, so the only way to ask "who am I?" is the
 * API. A 401 means there is no session.
 */
export function useSession() {
  return useQuery({
    queryKey: queryKeys.session.current,
    queryFn: () => apiFetch<SessionUser>("/auth/me"),
    retry: false,
    staleTime: 30_000,
  });
}

/**
 * The user's configuration document.
 *
 * One document with one descriptor per field: the effective value, the
 * stored value and the layer it came from.
 */
export function useUserConfig() {
  return useQuery({
    queryKey: queryKeys.config.all,
    queryFn: () => apiFetch<UserConfigDocument>("/user-config"),
    retry: false,
    staleTime: 30_000,
  });
}

/**
 * Whether the game layer is on.
 *
 * The SPA hides the Character entry in the nav while the layer is
 * off, so the nav reads this query. The layer is a deliberate user
 * choice, so the answer changes when the user changes it: the
 * settings page invalidates the key after a patch.
 */
export function useGameStatus() {
  return useQuery({
    queryKey: queryKeys.game.status,
    queryFn: () => apiFetch<GameStatusOut>("/game/status"),
    staleTime: 30_000,
  });
}

/**
 * The character state: the stat progress and the recent XP events.
 */
export function useCharacter() {
  return useQuery({
    queryKey: queryKeys.game.character,
    queryFn: () => apiFetch<CharacterStateOut>("/game/character"),
    staleTime: 30_000,
  });
}

/**
 * The XP curve: the cumulative XP of every level.
 *
 * The curve is what turns a stat's XP into a band: the share of the
 * current level the stat has filled.
 */
export function useGameCurve() {
  return useQuery({
    queryKey: queryKeys.game.curve,
    queryFn: () => apiFetch<XpCurveOut>("/game/curve"),
    staleTime: 300_000,
  });
}

/**
 * One markdown document: the profile or the life story.
 *
 * A missing document is a 404: the page shows its
 * empty state and the user starts writing.
 */
export function useProfile(target: ProfileTarget) {
  return useQuery({
    queryKey: queryKeys.profile.content(target),
    queryFn: () => apiFetch<ProfileContentOut>(`/profile/${encodeURIComponent(target)}`),
    retry: false,
    staleTime: 30_000,
  });
}

/** The snapshots of one markdown document, newest first. */
export function useProfileHistory(target: ProfileTarget) {
  return useQuery({
    queryKey: queryKeys.profile.history(target),
    queryFn: () => apiFetch<ProfileHistoryOut>(`/profile/${encodeURIComponent(target)}/history`),
    staleTime: 30_000,
  });
}

/**
 * Several tasks, by their uids.
 *
 * The selection of the task table survives a page change and a filter
 * change by design, so the selected tasks are not always the tasks on
 * the page. The bulk bar has to name the ones it cannot see, and it
 * reads them here.
 *
 * The uid is the query key, so a task that is already in the cache is
 * not fetched again. There is no batch read endpoint: the backend
 * list has no `uids` filter, so an off-page selection is one
 * request per uncached uid. That is the accepted shape until the
 * backend grows a batch read (t-mlt50o F8).
 */
export function useTasksByIds(uids: string[]) {
  return useQueries({
    queries: uids.map((uid) => ({
      queryKey: queryKeys.tasks.detail(uid),
      queryFn: () => apiFetch<TaskOut>(`/productivity/tasks/${encodeURIComponent(uid)}`),
      staleTime: 30_000,
    })),
  });
}

/**
 * Several projects, by their uids.
 *
 * The selection of the project table survives a page change and a
 * filter change by design, so the selected projects are not always
 * the projects on the page. The bulk bar has to name the ones it
 * cannot see, and it reads them here.
 *
 * The uid is the query key, so a project that is already in the
 * cache is not fetched again. One request per uncached uid, for
 * the same reason as the tasks above: no batch read endpoint
 * exists yet (t-mlt50o F8).
 */
export function useProjectsByIds(uids: string[]) {
  return useQueries({
    queries: uids.map((uid) => ({
      queryKey: queryKeys.projects.detail(uid),
      queryFn: () => apiFetch<ProjectOut>(`/productivity/projects/${encodeURIComponent(uid)}`),
      staleTime: 30_000,
    })),
  });
}

/**
 * The statuses a task can be restored to.
 *
 * Completing a task remembers the status it had, so an untick puts
 * the task back the way it was: `needs-action` or `in-progress`.
 * `canceled` is not a status a task is restored to: it is a final
 * state, and a canceled task does not come back from an untick.
 */
export type TaskOpenStatus = Extract<TaskStatus, "needs-action" | "in-progress">;

/**
 * The task after a patch: the patch's fields applied to the task the
 * cache holds, the way the server applies them.
 *
 * This is the client's mirror of the server's update
 * (`apply_task_update`), so the optimistic write can show what the
 * server will answer with. The rules it follows:
 *
 * - The patch's fields overwrite the task's; a field the patch does
 *   not send keeps the task's value; an explicit `null` clears it.
 * - `hard_deadline_date` is a day, stored as the end of the day, the
 *   way the API snaps it (`src/genesis/core/deadlines.py`).
 * - The status is the one that owns `completed_at`: a move into
 *   completed stamps it, when it is not set yet, and a move out
 *   clears it. A patch that does not touch the status leaves the
 *   time alone.
 * - `modified` is the patch's: the task was just changed, and the
 *   server will answer with its own stamp, which the refetch brings.
 */
export function taskAfterPatch(task: TaskOut, body: TaskUpdateBody): TaskOut {
  const now = new Date().toISOString();
  const next: TaskOut = { ...task };

  if (body.title !== undefined && body.title !== null) next.title = body.title;
  if (body.description !== undefined) next.description = body.description;
  if (body.assigned_date !== undefined) next.assigned_date = body.assigned_date;
  if (body.scheduled_start !== undefined) next.scheduled_start = body.scheduled_start;
  if (body.duration_minutes !== undefined) next.duration_minutes = body.duration_minutes;
  if (body.priority !== undefined) next.priority = body.priority;
  if (body.project_id !== undefined) next.project_id = body.project_id;
  if (body.hard_deadline_date !== undefined) next.hard_deadline = deadlineDayToUtc(body.hard_deadline_date);
  if (body.tags !== undefined) next.tags = [...body.tags];
  if (body.status !== undefined && body.status !== null) {
    if (body.status === "completed" && task.completed_at === null) next.completed_at = now;
    if (body.status !== "completed" && task.completed_at !== null) next.completed_at = null;
    next.status = body.status;
  }

  next.modified = now;
  return next;
}

/**
 * One task, written into every cache that holds it.
 *
 * The optimistic write of a task's patch: every list query that
 * carries the task, and the task's own detail, learn about it in one
 * call, and the rows re-render in the same frame, without a refetch.
 * A list that does not carry the task is left alone, and every other
 * task in the lists is left as it is.
 */
export function patchTaskInCache(client: QueryClient, uid: string, patched: TaskOut): void {
  for (const [key, data] of client.getQueriesData<CollectionPage<TaskOut>>({
    queryKey: queryKeys.tasks.all,
  })) {
    if (!Array.isArray(data?.items)) continue;
    if (!data.items.some((task) => task.uid === uid)) continue;
    client.setQueryData(key, {
      ...data,
      items: data.items.map((task) => (task.uid === uid ? patched : task)),
    });
  }
  const detail = client.getQueryData<TaskOut>(queryKeys.tasks.detail(uid));
  if (detail) {
    client.setQueryData(queryKeys.tasks.detail(uid), patched);
  }
}

/** The options of a list hook: `enabled` gates the fetch. */
export interface ListHookOptions {
  enabled?: boolean;
}

/** The query of the task list: the filters, the sort and the page. */
export interface TaskListQuery {
  /** The page size. */
  limit: number;
  /** The number of rows to skip. */
  offset: number;
  /** The sort levels, in order. */
  sort: SortSpec[];
  /** The statuses. An empty list means every status. */
  status?: string[];
  /** The project uid. */
  project_id?: string;
  /** Whether the task is linked to a project. */
  has_project?: boolean;
  /** Whether the task is an occurrence of a recurrence series. */
  has_series?: boolean;
  /**
   * The tags. An empty list means every tag.
   *
   * The filter is a multi-select and travels as a repeated `tag`
   * parameter; the API keeps the tasks that carry one of them.
   */
  tag?: string[];
  /** The free-text filter. */
  q?: string;
  /** The deadline window (`YYYY-MM-DD` days). */
  from?: string;
  /** The deadline window (`YYYY-MM-DD` days). */
  to?: string;
  /** The end of the assignment window (`YYYY-MM-DD` day). */
  assigned_date_end?: string;
  /** The start of the assigned window (a calendar day). */
  assigned_date_start?: string;
  /** The start of the scheduled window (an ISO timestamp). */
  scheduled_start_start?: string;
  /** The end of the scheduled window (an ISO timestamp). */
  scheduled_start_end?: string;
  /** The start of the completed window (an ISO timestamp). */
  completed_at_start?: string;
  /** The end of the completed window (an ISO timestamp). */
  completed_at_end?: string;
}

/**
 * The task list.
 *
 * The list is server-driven: the filters, the sort and the page are
 * applied by the API, never in the browser (ADR-038, convention Q).
 */
export function useTaskList(query: TaskListQuery, options?: ListHookOptions) {
  const params = buildCollectionQuery({
    limit: query.limit,
    offset: query.offset,
    sort: query.sort,
    q: query.q,
    filters: {
      status: query.status,
      project_id: query.project_id,
      has_project: query.has_project,
      has_series: query.has_series,
      tag: query.tag,
    },
    ranges: {
      hard_deadline: {
        start: query.from ? `${query.from}T00:00:00Z` : undefined,
        end: query.to ? `${query.to}T23:59:59Z` : undefined,
      },
      assigned_date: {
        start: query.assigned_date_start,
        end: query.assigned_date_end,
      },
      scheduled_start: {
        start: query.scheduled_start_start,
        end: query.scheduled_start_end,
      },
      completed_at: {
        start: query.completed_at_start,
        end: query.completed_at_end,
      },
    },
  });

  return useQuery({
    queryKey: queryKeys.tasks.list(params.toString()),
    queryFn: () => apiFetch<CollectionPage<TaskOut>>(`/productivity/tasks?${params.toString()}`),
    enabled: options?.enabled ?? true,
    staleTime: 15_000,
  });
}

/**
 * The tags in play (ADR-051).
 *
 * The vocabulary of the tags the reader's tasks carry, with the
 * number of tasks that carry each one. It is the whole user's
 * vocabulary: it does not shrink with the filter of the task list, so
 * the reader does not lose a tag because the list narrowed.
 *
 * The vocabulary changes with the tasks, not with the second, so the
 * answer is cached for a minute.
 */
export function useTaskTags() {
  return useQuery({
    queryKey: queryKeys.tasks.tags,
    queryFn: () => apiFetch<CollectionPage<TagCountOut>>("/productivity/tags?limit=500"),
    staleTime: 60_000,
  });
}

/** One task, by its uid. */
export function useTask(uid: string | undefined) {
  return useQuery({
    queryKey: queryKeys.tasks.detail(uid ?? ""),
    queryFn: () => apiFetch<TaskOut>(`/productivity/tasks/${encodeURIComponent(uid ?? "")}`),
    enabled: Boolean(uid),
    staleTime: 30_000,
  });
}

/**
 * The activity events of one task (ADR-048).
 *
 * The log changes when the task's status changes (the write records
 * a `status_changed` event) and when a record is appended. Every
 * other write on the task leaves it alone, so the query is not
 * invalidated by it.
 */
export function useTaskEvents(uid: string | undefined) {
  return useQuery({
    queryKey: queryKeys.activity.task(uid ?? ""),
    queryFn: () =>
      apiFetch<ActivityEventListOut>(`/productivity/tasks/${encodeURIComponent(uid ?? "")}/events`),
    enabled: Boolean(uid),
    staleTime: 30_000,
  });
}

/**
 * The activity events of one project (ADR-048).
 *
 * The log changes when the project's status changes (the write
 * records a `status_changed` event) and when a record is appended.
 * Every other write on the project leaves it alone.
 */
export function useProjectEvents(uid: string | undefined) {
  return useQuery({
    queryKey: queryKeys.activity.project(uid ?? ""),
    queryFn: () =>
      apiFetch<ActivityEventListOut>(`/productivity/projects/${encodeURIComponent(uid ?? "")}/events`),
    enabled: Boolean(uid),
    staleTime: 30_000,
  });
}

/** Every project. The project column and the project filter need them. */
export function useProjects(options?: ListHookOptions) {
  return useQuery({
    queryKey: queryKeys.projects.list({ limit: 500 }),
    queryFn: () => apiFetch<CollectionPage<ProjectOut>>("/productivity/projects?limit=500"),
    enabled: options?.enabled ?? true,
    staleTime: 30_000,
  });
}

/** The query of the project list: the filters, the sort and the page. */
export interface ProjectListQuery {
  /** The page size. */
  limit: number;
  /** The number of rows to skip. */
  offset: number;
  /** The sort levels, in order. */
  sort: SortSpec[];
  /** The statuses. An empty list means every status. */
  status?: string[];
  /** The free-text filter. */
  q?: string;
}

/**
 * The project list.
 *
 * Server-driven, like every other list (ADR-038, convention Q).
 */
export function useProjectList(query: ProjectListQuery) {
  const params = buildCollectionQuery({
    limit: query.limit,
    offset: query.offset,
    sort: query.sort,
    q: query.q,
    filters: {
      status: query.status,
    },
  });

  return useQuery({
    queryKey: queryKeys.projects.list(params.toString()),
    queryFn: () => apiFetch<CollectionPage<ProjectOut>>(`/productivity/projects?${params.toString()}`),
    staleTime: 30_000,
  });
}

/**
 * One project, with its task counts and its progress.
 *
 * The summary is a derived resource: the API answers it in one
 * request, so the page does not have to count the tasks itself.
 */
export function useProjectSummary(uid: string | undefined) {
  return useQuery({
    queryKey: queryKeys.projects.summary(uid ?? ""),
    queryFn: () =>
      apiFetch<ProjectSummaryOut>(`/productivity/projects/${encodeURIComponent(uid ?? "")}/summary`),
    enabled: Boolean(uid),
    staleTime: 30_000,
  });
}

/**
 * The journal entry that owns a period.
 *
 * The entry is `null` when the period has no entry yet.
 */
export function useJournalPeriod(type: string, date?: string, options?: { enabled?: boolean }) {
  const day = date ?? "";
  return useQuery({
    queryKey: queryKeys.journals.period(type, day),
    queryFn: () => {
      // No date means "the server's today". The period rule (the
      // Monday of the week, the first of the month, January 1) is
      // the API's: the browser asks, the API answers.
      const query = date ? `?type=${encodeURIComponent(type)}&date=${encodeURIComponent(date)}` : `?type=${encodeURIComponent(type)}`;
      return apiFetch<JournalPeriodOut>(`/productivity/journals/period${query}`);
    },
    enabled: options?.enabled ?? true,
    staleTime: 30_000,
  });
}

/** The query of the journal list: the type filter, the text filter and the page. */
export interface JournalListQuery {
  /** The page size. */
  limit: number;
  /** The number of rows to skip. */
  offset: number;
  /** The sort levels, in order. */
  sort: SortSpec[];
  /** The entry types. An empty list means every type. */
  type?: string[];
  /** The project uid. */
  project_id?: string;
  /** The free-text filter. */
  q?: string;
}

/**
 * The journal entries.
 *
 * Server-driven, like every other list (ADR-038, convention Q). The
 * type filter is a multi-select and travels as a repeated `type`
 * parameter.
 */
export function useJournalList(query: JournalListQuery) {
  const params = buildCollectionQuery({
    limit: query.limit,
    offset: query.offset,
    sort: query.sort,
    q: query.q,
    filters: {
      type: query.type,
      project_id: query.project_id,
    },
  });

  return useQuery({
    queryKey: queryKeys.journals.list(params.toString()),
    queryFn: () => apiFetch<CollectionPage<JournalEntryOut>>(`/productivity/journals?${params.toString()}`),
    staleTime: 30_000,
  });
}

/** One journal entry, by its uid. */
export function useJournal(uid: string | undefined) {
  return useQuery({
    queryKey: queryKeys.journals.detail(uid ?? ""),
    queryFn: () => apiFetch<JournalEntryOut>(`/productivity/journals/${encodeURIComponent(uid ?? "")}`),
    enabled: Boolean(uid),
    staleTime: 30_000,
  });
}

/** The journal entries linked to one task. */
export function useJournalsForTask(taskId: string | undefined) {
  return useQuery({
    queryKey: queryKeys.journals.list({ task_id: taskId }),
    queryFn: () =>
      apiFetch<CollectionPage<JournalEntryOut>>(
        `/productivity/journals?task_id=${encodeURIComponent(taskId ?? "")}&limit=50`,
      ),
    enabled: Boolean(taskId),
    staleTime: 30_000,
  });
}

/** The query of the series list: the status filter, the text filter and the page. */
export interface SeriesListQuery {
  /** The page size. */
  limit: number;
  /** The number of rows to skip. */
  offset: number;
  /** The sort levels, in order. */
  sort: SortSpec[];
  /** The statuses. An empty list means every status. */
  status?: string[];
  /** The free-text filter. */
  q?: string;
}

/**
 * The recurrence series.
 *
 * Server-driven, like every other list (ADR-038, convention Q). The
 * status filter is a multi-select and travels as a repeated `status`
 * parameter.
 */
export function useRecurrenceSeriesList(query: SeriesListQuery) {
  const params = buildCollectionQuery({
    limit: query.limit,
    offset: query.offset,
    sort: query.sort,
    q: query.q,
    filters: {
      status: query.status,
    },
  });

  return useQuery({
    queryKey: queryKeys.series.list(params.toString()),
    queryFn: () => apiFetch<CollectionPage<RecurrenceSeriesSummaryOut>>(`/productivity/recurrences?${params.toString()}`),
    staleTime: 30_000,
  });
}

/** One recurrence series, by its uid. */
export function useRecurrenceSeries(uid: string | undefined) {
  return useQuery({
    queryKey: queryKeys.series.detail(uid ?? ""),
    queryFn: () => apiFetch<RecurrenceSeriesOut>(`/productivity/recurrences/${encodeURIComponent(uid ?? "")}`),
    enabled: Boolean(uid),
    staleTime: 30_000,
  });
}

/**
 * The running focus session.
 *
 * The clock's query. The running session is server state: an entry of
 * the time log whose status is not `completed`. The poll is what
 * carries the *identity* of the session (which one is running, and
 * when it started); the seconds are ticked locally, so the clock does
 * not ask the API once a second.
 *
 * Five seconds is the poll interval. It is a compromise: the clock's
 * own accuracy is one second (the local tick), and the poll only has
 * to catch the state changes. A session started from the CLI shows up
 * here within one interval.
 *
 * The query is mounted in the shell, so it runs on every route. A
 * provider would hold a second copy of the server state with its own
 * staleness rule.
 */
export function useRunningSession() {
  return useQuery({
    queryKey: queryKeys.timeLog.active,
    queryFn: () => apiFetch<ActiveSessions>("/productivity/time_log/active"),
    refetchInterval: 5_000,
    staleTime: 2_000,
  });
}

/**
 * The running sessions as the client sees them (ADR-061).
 *
 * The server's list minus the ledger's `pending` entries: a
 * session the client ended at its due leaves the running list at
 * once, before the stop has landed and before the next poll. A
 * `failed` entry is visible again, and `count` follows the
 * filtered list, so the pill's "+N" badge counts the sessions the
 * client sees running.
 *
 * The persisted `time-log.active` cache is not written: it is the
 * server's answer, and the overlay is applied on read. When
 * nothing is hidden, the raw `data` is returned unchanged, so
 * its identity is stable for the memoized readers.
 *
 * `useRunningSession` stays raw: the statistics refresh watches
 * the server's truth, and the ender reconciles against the raw
 * poll, never the effective list.
 */
export function useActiveSessions() {
  const raw = useRunningSession();
  // The ledger subscription is inlined here: the api layer may
  // import only api and lib (boundaries.test.ts), so the hook
  // lives in the query that reads it, over the leaf store.
  const ended: ReadonlyMap<string, EndedSession> = useSyncExternalStore(
    subscribeEndedSessions,
    getEndedSessionsSnapshot,
  );
  const data = useMemo(() => {
    if (!raw.data) return raw.data;
    const sessions = visibleSessions(raw.data.sessions, ended);
    if (sessions.length === raw.data.sessions.length) return raw.data;
    return { ...raw.data, sessions, count: sessions.length };
  }, [raw.data, ended]);
  return { ...raw, data };
}

/** The anchors of a statistics request: the week or the month. */
export interface StatisticsWindowQuery {
  period: StatisticsPeriod;
  /** The week anchor (a `YYYY-MM-DD` day), only for `this-week`. */
  week?: string | null;
  /** The month anchor (`YYYY-MM`), only for `this-month`. */
  month?: string | null;
  /**
   * How many recent sessions the answer carries (the API's
   * `recent_limit`, capped at 200). The month tab asks for the whole
   * month; the other tabs leave it unset and take the API's default.
   */
  recentLimit?: number;
}

/** The statistics rollup of one period, anchored to one window. */
export function useStatistics(query: StatisticsWindowQuery) {
  const { period, week, month, recentLimit } = query;
  return useQuery({
    queryKey: queryKeys.statistics.window(period, week ?? null, month ?? null, recentLimit ?? null),
    queryFn: () => {
      const params = new URLSearchParams({ period });
      if (week) params.set("week", week);
      if (month) params.set("month", month);
      if (recentLimit) params.set("recent_limit", String(recentLimit));
      return apiFetch<StatisticsOut>(`/productivity/statistics?${params.toString()}`);
    },
    staleTime: 30_000,
  });
}

/**
 * Refresh the statistics when a focus session ends.
 *
 * The statistics count the completed sessions, so a session that ends
 * changes them. The browser does not always make that write itself:
 * the countdown reaching its due time is stopped by the server's
 * scheduler, and a session stopped from the CLI or from another
 * device is stopped there too. In those cases the browser hears about
 * it only through the running-session poll.
 *
 * So the poll is the signal: a session that was in the running list
 * and is not in it any more has ended. The statistics are invalidated
 * once, at that moment, and not on every tick: the rollup is two
 * CalDAV reports and two rolls, so polling it would be wasteful.
 *
 * The hook adds an observer to the poll the shell already runs, so it
 * adds no request.
 */
export function useRefreshStatisticsOnSessionEnd(): void {
  const running = useRunningSession();
  const queryClient = useQueryClient();
  const uids = useMemo(
    () => (running.data?.sessions ?? []).map((session) => session.uid),
    [running.data],
  );
  const seen = useRef<Set<string> | null>(null);

  useEffect(() => {
    const current = new Set(uids);
    const before = seen.current;
    seen.current = current;
    // The first poll has no "before": the page just loaded and
    // nothing ended.
    if (!before) return;
    // A session that was running and is not running any more has
    // ended, and the statistics count the completed sessions.
    const ended = [...before].some((uid) => !current.has(uid));
    if (!ended) return;
    void queryClient.invalidateQueries({ queryKey: queryKeys.statistics.all });
  }, [uids, queryClient]);
}

/** The query of the event list: the window of the calendar. */
export interface EventListQuery {
  /** The page size. */
  limit: number;
  /** The number of rows to skip. */
  offset: number;
  /** The sort levels, in order. */
  sort: SortSpec[];
  /** The start of the window (an ISO timestamp). */
  start?: string;
  /** The end of the window (an ISO timestamp). */
  end?: string;
  /** The free-text filter. */
  q?: string;
}

/**
 * The calendar events of a window.
 *
 * The window is half-open: `[start, end)`. It is the calendar's own
 * window, so the two bounds travel as `start` and `end`.
 */
export function useEventList(query: EventListQuery) {
  const params = buildCollectionQuery({
    limit: query.limit,
    offset: query.offset,
    sort: query.sort,
    q: query.q,
    filters: {
      start: query.start,
      end: query.end,
    },
  });

  // The key names the whole window, like the other lists: two
  // windows with the same start but a different end, page or sort
  // must not share one cache entry.
  return useQuery({
    queryKey: queryKeys.events.week(params.toString()),
    queryFn: () => apiFetch<CollectionPage<EventOut>>(`/productivity/events?${params.toString()}`),
    staleTime: 15_000,
  });
}

/** The query of the contact list: the text filter and the page. */
export interface ContactListQuery {
  /** The page size. */
  limit: number;
  /** The number of rows to skip. */
  offset: number;
  /** The sort levels, in order. */
  sort: SortSpec[];
  /** The free-text filter. */
  q?: string;
}

/**
 * The contacts.
 *
 * Server-driven, like every other list (ADR-038, convention Q). The
 * free-text filter matches the name, the organization, the nickname
 * and the emails.
 */
export function useContactList(query: ContactListQuery) {
  const params = buildCollectionQuery({
    limit: query.limit,
    offset: query.offset,
    sort: query.sort,
    q: query.q,
  });

  return useQuery({
    queryKey: queryKeys.contacts.list(params.toString()),
    queryFn: () => apiFetch<CollectionPage<ContactOut>>(`/productivity/contacts?${params.toString()}`),
    staleTime: 30_000,
  });
}

/** One contact, by its uid. */
export function useContact(uid: string | undefined) {
  return useQuery({
    queryKey: queryKeys.contacts.detail(uid ?? ""),
    queryFn: () => apiFetch<ContactOut>(`/productivity/contacts/${encodeURIComponent(uid ?? "")}`),
    enabled: Boolean(uid),
    staleTime: 30_000,
  });
}
