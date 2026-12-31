import { useMutation, useQueryClient } from "@tanstack/react-query";

import { apiFetch, apiSend, NetworkError } from "./client";
import { getOutboxEngine, queueWrite } from "./outbox-queue";
import { outboxStore } from "@/lib/outbox-store";
import { newClientUid } from "@/lib/uid";
import { queryKeys } from "./keys";
import { clearEndedSessions } from "@/lib/ended-sessions";
import { clearPersistedCache } from "@/lib/persistence";
import { patchTaskInCache, taskAfterPatch } from "./queries";
import type {
  ActivityEvent,
  ActivityEventCreateBody,
  BackupRestoreOut,
  BackupValidateOut,
  CategoryInferBody,
  CategoryInferOut,
  CollectionPage,
  ContactCreateBody,
  ContactOut,
  ContactUpdateBody,
  FocusSessionLodgeBody,
  FocusSessionStartBody,
  FocusSessionStopBody,
  JournalCreateBody,
  JournalEntryOut,
  JournalUpdateBody,
  ProfileRestoreOut,
  ProfileTarget,
  ProfileWriteOut,
  ProjectBatchUpdateOut,
  ProjectCreateBody,
  ProjectOut,
  ProjectUpdateBody,
  SessionLoginBody,
  SessionUser,
  TaskBatchDeleteOut,
  TaskBatchUpdateOut,
  TaskCreateBody,
  TaskOut,
  TaskUpdateBody,
  TimeLogEntryOut,
  TimeLogEntryUpdateBody,
  UserConfigDocument,
  UserConfigPatch,
} from "./types";

/**
 * The answer of a write that went to the outbox instead of the
 * server (ADR-060 D6).
 *
 * A queued write is not a saved write: the task or the session
 * does not exist server-side yet, and the row appears only when
 * the replay lands and invalidates. The result is its own type,
 * not a `TaskOut` or a `TimeLogEntryOut` in disguise: the
 * `onSuccess` handlers and the callers branch on it, and a fake
 * entity written into the detail cache would poison it (the
 * patch's result has no `uid`, so it would land under
 * `detail(undefined)`). `uid` is present when the write carries
 * a client-generated one (a create, a start).
 */
export interface QueuedWrite {
  queued: true;
  itemId: string;
  uid?: string;
}

/** Whether a mutation result is a queued write, not a saved one. */
export function isQueuedWrite(result: unknown): result is QueuedWrite {
  return (
    typeof result === "object" &&
    result !== null &&
    (result as { queued?: unknown }).queued === true
  );
}

/**
 * Sign in.
 *
 * The password is posted once and the response sets the session
 * cookie. The cookie is HttpOnly: the JavaScript never reads it and
 * never stores it, so there is no token in `localStorage`.
 */
export function useLogin() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (body: SessionLoginBody) =>
      apiFetch<SessionUser>("/auth/session/login", {
        method: "POST",
        body: JSON.stringify(body),
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.session.all });
    },
  });
}

/**
 * Sign out.
 *
 * The route expires the cookie; the caches are dropped so nothing of
 * the previous session stays on screen.
 */
export function useLogout() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: () => apiSend<void>("/auth/session/logout", "POST"),
    onSuccess: () => {
      queryClient.clear();
      // The persisted store goes with it (ADR-060 D2): a second
      // sign-in on the same device starts from an empty cache.
      // The outbox is not cleared: a queued write belongs to the
      // user's work, and throwing it away at sign-out would lose
      // it silently.
      void clearPersistedCache();
      // The ledger of the sessions the client ended (ADR-061)
      // goes with it: it is per browser, and a second sign-in
      // starts from an empty ledger.
      clearEndedSessions();
    },
  });
}

/**
 * Patch the user's configuration.
 *
 * The response is the whole document after the patch, so the cache is
 * replaced with it instead of being invalidated and re-fetched.
 *
 * The game layer's status is invalidated too: the patch can turn the
 * layer off, and the nav entry follows the layer.
 */
export function usePatchUserConfig() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (patch: UserConfigPatch) =>
      apiSend<UserConfigDocument>("/user-config", "PATCH", patch),
    onSuccess: (document) => {
      queryClient.setQueryData(queryKeys.config.all, document);
      void queryClient.invalidateQueries({ queryKey: queryKeys.game.status });
    },
  });
}

/**
 * Overwrite one markdown document: the profile or the life story.
 *
 * The write takes a snapshot of the previous content, so the history
 * is a real history and the restore has something to restore.
 */
export function useWriteProfile() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ target, content, note }: { target: ProfileTarget; content: string; note?: string }) =>
      apiSend<ProfileWriteOut>(`/profile/${encodeURIComponent(target)}`, "PUT", {
        content,
        note: note ?? null,
      }),
    onSuccess: (_result, variables) => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.profile.content(variables.target) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.profile.history(variables.target) });
    },
  });
}

/**
 * Restore one markdown document from a snapshot.
 *
 * The restore is destructive: the current content is snapshotted
 * first, so the restore itself is reversible.
 */
export function useRestoreProfile() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ target, version, note }: { target: ProfileTarget; version: string; note?: string }) =>
      apiSend<ProfileRestoreOut>(`/profile/${encodeURIComponent(target)}/restore`, "POST", {
        version,
        note: note ?? null,
      }),
    onSuccess: (_result, variables) => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.profile.content(variables.target) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.profile.history(variables.target) });
    },
  });
}

/**
 * Validate an uploaded backup archive.
 *
 * The validation changes nothing: it says whether the archive is
 * usable and what it holds, so the user can decide before the
 * restore overwrites anything.
 */
export function useValidateBackup() {
  return useMutation({
    mutationFn: (file: File) => {
      const body = new FormData();
      body.append("file", file);
      return apiFetch<BackupValidateOut>("/backup/validate", { method: "POST", body });
    },
  });
}

/**
 * Restore the account's data from an uploaded backup archive.
 *
 * The restore is destructive: it overwrites the account's data. The
 * API takes a safety snapshot first, so a bad restore is
 * recoverable.
 */
export function useRestoreBackup() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (file: File) => {
      const body = new FormData();
      body.append("file", file);
      return apiFetch<BackupRestoreOut>("/backup/restore", { method: "POST", body });
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.tasks.all });
      void queryClient.invalidateQueries({ queryKey: queryKeys.projects.all });
      void queryClient.invalidateQueries({ queryKey: queryKeys.journals.all });
      void queryClient.invalidateQueries({ queryKey: queryKeys.contacts.all });
      void queryClient.invalidateQueries({ queryKey: queryKeys.timeLog.all });
      void queryClient.invalidateQueries({ queryKey: queryKeys.events.all });
    },
  });
}

/**
 * Create a task.
 *
 * The lists are invalidated, not patched: the new task may land on
 * any page of the sorted list. The detail is written from the
 * answer, so it is not refetched.
 *
 * The event list is invalidated too, when the task is an
 * appointment: a task with a scheduled start keeps a shadow VEVENT,
 * and the calendar's day cards are fed by the event list. Without
 * this the new appointment does not land in the box it was created
 * from. A task without a scheduled start leaves the event list
 * alone.
 */
export function useCreateTask() {
  const queryClient = useQueryClient();

  // `networkMode: "always"` is the offline capability: the
  // default `online` would pause the mutation before
  // `mutationFn` ever runs, and the queue branch below would
  // never see the failure. With `always` the fetch throws and
  // the write is queued.
  return useMutation({
    networkMode: "always",
    mutationFn: async (body: TaskCreateBody) => {
      try {
        return await apiSend<TaskOut>("/productivity/tasks", "POST", body);
      } catch (error) {
        // A network failure queues the create and the mutation
        // resolves (ADR-060 D6, plan 4.6). The create carries a
        // client-generated UID, so the replay is get-or-create
        // and never duplicates the task. Offline creates are
        // plain tasks only: no recurrence (the form disables it).
        if (!(error instanceof NetworkError)) throw error;
        const uid = newClientUid("t");
        const item = await queueWrite({
          kind: "create_task",
          payload: { ...body, uid },
          client_uid: uid,
          depends_on: [],
          created_at: Date.now(),
          id: `q-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e9).toString(36)}`,
        });
        getOutboxEngine()?.scheduleDrain();
        const queued: QueuedWrite = { queued: true, itemId: item.id, uid };
        return queued;
      }
    },
    onSuccess: (task, body) => {
      // A queued create has no server answer: the task does not
      // exist yet, so nothing enters the cache and nothing is
      // invalidated. The row appears on the replay, which
      // invalidates the lists itself.
      if (isQueuedWrite(task)) return;
      // The detail of the new task is the answer itself, so it
      // enters the cache instead of being refetched. The lists are
      // invalidated: the new task may land on any page of a sorted
      // list. The tag vocabulary follows a new tag.
      queryClient.setQueryData(queryKeys.tasks.detail(task.uid), task);
      void queryClient.invalidateQueries({ queryKey: queryKeys.tasks.listPrefix });
      if (body.tags !== undefined) {
        void queryClient.invalidateQueries({ queryKey: queryKeys.tasks.tags });
      }
      // A task with a scheduled start is an appointment: the event
      // list follows it, and only it.
      if (body.scheduled_start !== undefined && body.scheduled_start !== null) {
        void queryClient.invalidateQueries({ queryKey: queryKeys.events.all });
      }
    },
  });
}

/**
 * Patch one task.
 *
 * The body follows the patch convention: an absent key is not
 * patched, an explicit `null` clears the field.
 *
 * The patch is optimistic, the way the framework does it: on start
 * the cache is written with the task after the patch (every list that
 * carries the task and the detail, in one call), so the row reads as
 * changed in the same frame. The task the cache held is snapshotted,
 * and when the request is refused the snapshot is put back: the row
 * reverts, for every field the patch touched, not only the status.
 * When it answers, the task's detail and its lists are invalidated
 * and refetch, and the server's own record replaces the optimistic
 * one.
 *
 * The write and the revert are the mutation's, not the caller's: the
 * caller sends the patch, and the cache follows it on its own.
 *
 * The event list is invalidated only when the patch touches the
 * appointment: a task with a scheduled start keeps a shadow VEVENT,
 * and the calendar's day cards are fed by the event list. A patch
 * that moves that appointment to another day or clears it has to
 * move it in the list too; a patch that leaves `scheduled_start`
 * alone leaves the event list alone.
 */
export function useUpdateTask() {
  const queryClient = useQueryClient();

  // `networkMode: "always"` is the offline capability: the
  // default `online` would pause the mutation before
  // `mutationFn` ever runs, and the queue branch below would
  // never see the failure. With `always` the fetch throws and
  // the write is queued.
  return useMutation({
    networkMode: "always",
    mutationFn: async ({ uid, body }: { uid: string; body: TaskUpdateBody }) => {
      try {
        return await apiSend<TaskOut>(`/productivity/tasks/${encodeURIComponent(uid)}`, "PATCH", body);
      } catch (error) {
        // A network failure queues the patch and the mutation
        // resolves (ADR-060 D6, plan 4.6): the optimistic write
        // stands, and `onError` reverts only on a refusal. An
        // HTTP answer is not queueable.
        if (!(error instanceof NetworkError)) throw error;
        const item = await queueWrite({
          kind: "patch_task",
          payload: { uid, ...body },
          client_uid: null,
          depends_on: [],
          created_at: Date.now(),
          id: `q-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e9).toString(36)}`,
        });
        getOutboxEngine()?.scheduleDrain();
        const queued: QueuedWrite = { queued: true, itemId: item.id };
        return queued;
      }
    },
    onMutate: async ({ uid, body }) => {
      // The refetches of the task's lists and detail are dropped for
      // the frame of the patch: they would overwrite the optimistic
      // write before the request answers.
      await queryClient.cancelQueries({ queryKey: queryKeys.tasks.all });

      // The task the cache holds, from any list or the detail. This
      // is what the revert puts back, so a refused patch puts the
      // row the way it was, for every field it touched.
      let previous: TaskOut | undefined;
      for (const [, data] of queryClient.getQueriesData<CollectionPage<TaskOut>>({
        queryKey: queryKeys.tasks.all,
      })) {
        if (!Array.isArray(data?.items)) continue;
        const found = data.items.find((task) => task.uid === uid);
        if (found) {
          previous = found;
          break;
        }
      }
      previous ??= queryClient.getQueryData<TaskOut>(queryKeys.tasks.detail(uid));

      if (previous) {
        patchTaskInCache(queryClient, uid, taskAfterPatch(previous, body));
      }

      return { previous };
    },
    onError: (_error, variables, context) => {
      // The request was refused: put the task back the way the cache
      // held it. The optimistic write is gone, for every field.
      if (context?.previous) {
        patchTaskInCache(queryClient, variables.uid, context.previous);
      }
    },
    onSuccess: (task) => {
      // A queued patch has no server answer: the optimistic write
      // stands, and nothing is written or invalidated. The replay
      // invalidates when the write lands. Writing the queued
      // result into the detail cache would poison it: the result
      // has no `uid`.
      if (isQueuedWrite(task)) return;
      // The answer is the task after the patch, so the detail is
      // written with it instead of being refetched. The lists are
      // invalidated: the patch may have moved the row between
      // pages, and only the lists can say so.
      queryClient.setQueryData(queryKeys.tasks.detail(task.uid), task);
      void queryClient.invalidateQueries({ queryKey: queryKeys.tasks.listPrefix });
    },
    onSettled: (data, error, variables) => {
      // A queued patch is not a refusal: the optimistic write
      // stands until the replay lands, so the settled handler
      // skips its invalidations too.
      if (isQueuedWrite(data)) return;
      // A refused patch is already reverted in `onError`; the lists
      // refetch then confirms it. A success settles on the answer
      // above, so only a refusal refetches the lists here.
      if (error) {
        void queryClient.invalidateQueries({ queryKey: queryKeys.tasks.listPrefix });
      }
      // The event list follows only a patch that touches the
      // appointment: a patch without `scheduled_start` leaves the
      // shadow VEVENT exactly where it was.
      if (variables.body.scheduled_start !== undefined) {
        void queryClient.invalidateQueries({ queryKey: queryKeys.events.all });
      }
      // A status change records an activity event, so the task's log
      // follows the write. The other patches leave the log alone.
      if (variables.body.status !== undefined) {
        void queryClient.invalidateQueries({ queryKey: queryKeys.activity.task(variables.uid) });
      }
      // The tag vocabulary follows a patch that changes the tags.
      if (variables.body.tags !== undefined) {
        void queryClient.invalidateQueries({ queryKey: queryKeys.tasks.tags });
      }
    },
  });
}

/**
 * Delete one task.
 *
 * The event list is invalidated too. A task with a scheduled start is
 * an appointment: it keeps a shadow VEVENT, and the calendar's day
 * cards are fed by the event list. The delete takes that appointment
 * with it, so the event list has to follow.
 */
export function useDeleteTask() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (uid: string) => apiSend<void>(`/productivity/tasks/${encodeURIComponent(uid)}`, "DELETE"),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.tasks.listPrefix });
      // A deleted task takes its appointment with it, so the event
      // list follows, whatever the task held.
      void queryClient.invalidateQueries({ queryKey: queryKeys.events.all });
    },
  });
}

/**
 * Apply a batch of task updates in one request.
 *
 * The batch is not atomic: the server applies the items in order and
 * reports the refused one per item. The list is invalidated, because
 * the batch touches rows the caller may not be looking at.
 *
 * The event list is invalidated too. A task with a scheduled start is
 * an appointment: it keeps a shadow VEVENT, and the calendar's day
 * cards are fed by the event list. A batch item is a patch, so it can
 * move that appointment or clear it.
 */
export function useBatchUpdateTasks() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (body: { items: Array<TaskUpdateBody & { uid: string }> }) =>
      apiSend<TaskBatchUpdateOut>("/productivity/tasks/batch", "PATCH", body),
    onSuccess: (result, variables) => {
      // The answered tasks enter the detail cache from the answer;
      // the lists are invalidated, because the batch touches rows
      // the caller may not be looking at. No detail is refetched.
      for (const task of result.items) {
        queryClient.setQueryData(queryKeys.tasks.detail(task.uid), task);
      }
      void queryClient.invalidateQueries({ queryKey: queryKeys.tasks.listPrefix });
      // The event list follows only an item that touches an
      // appointment: a batch without any `scheduled_start` leaves
      // the shadow VEVENTs exactly where they were.
      if (variables.items.some((item) => item.scheduled_start !== undefined)) {
        void queryClient.invalidateQueries({ queryKey: queryKeys.events.all });
      }
      // A status change records an activity event, so the logs of the
      // tasks that changed status follow the write.
      for (const item of variables.items) {
        if (item.status !== undefined) {
          void queryClient.invalidateQueries({ queryKey: queryKeys.activity.task(item.uid) });
        }
      }
      if (variables.items.some((item) => item.tags !== undefined)) {
        void queryClient.invalidateQueries({ queryKey: queryKeys.tasks.tags });
      }
    },
  });
}

/**
 * Delete several tasks in one request.
 *
 * The route answers 204 when every task was deleted, and 200 with the
 * deleted uids and the per-item refusals when one was refused.
 *
 * The event list is invalidated too. A task with a scheduled start is
 * an appointment: it keeps a shadow VEVENT, and the calendar's day
 * cards are fed by the event list. A deleted task takes its
 * appointment with it.
 */
export function useBatchDeleteTasks() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (uids: string[]) =>
      apiSend<TaskBatchDeleteOut | undefined>("/productivity/tasks/batch", "DELETE", { uids }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.tasks.listPrefix });
      // A deleted task takes its appointment with it, so the event
      // list follows, whatever the tasks held.
      void queryClient.invalidateQueries({ queryKey: queryKeys.events.all });
    },
  });
}

/**
 * Apply a series edit.
 *
 * The event list is invalidated too. An occurrence of a series carries
 * the series' schedule, so the edit rewrites the appointment of every
 * open occurrence, and the calendar's day cards are fed by the event
 * list.
 */
export function useUpdateSeries() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ uid, body }: { uid: string; body: Record<string, unknown> }) =>
      apiSend<unknown>(`/productivity/recurrences/${encodeURIComponent(uid)}`, "PATCH", body),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.series.listPrefix });
      void queryClient.invalidateQueries({ queryKey: queryKeys.tasks.listPrefix });
      void queryClient.invalidateQueries({ queryKey: queryKeys.events.all });
    },
  });
}

/**
 * Cancel a recurrence series.
 *
 * The event list is invalidated too. The cancellation removes the
 * future occurrences, and with them their appointments, and the
 * calendar's day cards are fed by the event list.
 */
export function useCancelSeries() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (uid: string) =>
      apiSend<unknown>(`/productivity/recurrences/${encodeURIComponent(uid)}/cancel`, "POST"),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.series.listPrefix });
      void queryClient.invalidateQueries({ queryKey: queryKeys.tasks.listPrefix });
      void queryClient.invalidateQueries({ queryKey: queryKeys.events.all });
    },
  });
}

/** Delete one journal entry. */
export function useDeleteJournal() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (uid: string) => apiSend<void>(`/productivity/journals/${encodeURIComponent(uid)}`, "DELETE"),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.journals.listPrefix });
      void queryClient.invalidateQueries({ queryKey: queryKeys.journals.periodPrefix });
    },
  });
}

/**
 * Create one journal entry.
 *
 * The list is invalidated, not patched: the new entry may land on any
 * page of the sorted list. The period queries are invalidated too: a
 * new entry owns a period, so the "Today" row has to learn about it.
 */
export function useCreateJournal() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (body: JournalCreateBody) => apiSend<JournalEntryOut>("/productivity/journals", "POST", body),
    onSuccess: (entry) => {
      // The answer is the entry after the create, so its detail
      // enters the cache instead of being refetched.
      queryClient.setQueryData(queryKeys.journals.detail(entry.uid), entry);
      void queryClient.invalidateQueries({ queryKey: queryKeys.journals.listPrefix });
      void queryClient.invalidateQueries({ queryKey: queryKeys.journals.periodPrefix });
    },
  });
}

/**
 * Patch one journal entry.
 *
 * The body follows the patch convention: an absent key is not
 * patched, an explicit `null` clears the field. The detail and the
 * list are both invalidated.
 */
export function useUpdateJournal() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ uid, body }: { uid: string; body: JournalUpdateBody }) =>
      apiSend<JournalEntryOut>(`/productivity/journals/${encodeURIComponent(uid)}`, "PATCH", body),
    onSuccess: (entry) => {
      // The answer is the entry after the patch, so the detail is
      // written with it instead of being refetched. The lists are
      // invalidated: the patch may have moved the entry between
      // pages.
      queryClient.setQueryData(queryKeys.journals.detail(entry.uid), entry);
      void queryClient.invalidateQueries({ queryKey: queryKeys.journals.listPrefix });
    },
  });
}

/**
 * Create one project.
 *
 * The list is invalidated, not patched: the new project may land on
 * any page of the sorted list.
 */
export function useCreateProject() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (body: ProjectCreateBody) => apiSend<ProjectOut>("/productivity/projects", "POST", body),
    onSuccess: (project) => {
      // The answer is the project after the create, so its detail
      // enters the cache instead of being refetched. The lists are
      // invalidated: the new project may land on any page.
      queryClient.setQueryData(queryKeys.projects.detail(project.uid), project);
      void queryClient.invalidateQueries({ queryKey: queryKeys.projects.listPrefix });
    },
  });
}

/**
 * Patch one project.
 *
 * The body follows the patch convention: an absent key is not
 * patched, an explicit `null` clears the field. The summary of the
 * project and the list are both invalidated, because a renamed
 * project and a changed task count both change what is on screen.
 */
export function useUpdateProject() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ uid, body }: { uid: string; body: ProjectUpdateBody }) =>
      apiSend<ProjectOut>(`/productivity/projects/${encodeURIComponent(uid)}`, "PATCH", body),
    onSuccess: (project, variables) => {
      // The answer is the project after the patch, so the detail is
      // written with it instead of being refetched. The summary is
      // derived from the project and its tasks, so it refetches.
      // The lists are invalidated: the patch may have moved the
      // project between pages.
      queryClient.setQueryData(queryKeys.projects.detail(project.uid), project);
      void queryClient.invalidateQueries({ queryKey: queryKeys.projects.summary(project.uid) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.projects.listPrefix });
      // A project that goes to a terminal status takes its open
      // tasks with it (ADR-022), so the task lists are stale after
      // that write. The other statuses leave the tasks alone.
      if (variables.body.status === "completed" || variables.body.status === "canceled") {
        void queryClient.invalidateQueries({ queryKey: queryKeys.tasks.listPrefix });
      }
      // A status change records an activity event, so the project's
      // log follows the write. The other patches leave it alone.
      if (variables.body.status !== undefined) {
        void queryClient.invalidateQueries({ queryKey: queryKeys.activity.project(variables.uid) });
      }
    },
  });
}

/**
 * Apply a batch of project updates in one request.
 *
 * The batch is not atomic: the server applies the items in order and
 * reports the refused one per item. The list is invalidated, because
 * the batch touches rows the caller may not be looking at.
 *
 * The task list is invalidated too: a project that goes to
 * ``completed`` or ``canceled`` takes its open tasks with it
 * (ADR-022), so the task list is stale otherwise.
 */
export function useBatchUpdateProjects() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (body: { items: Array<ProjectUpdateBody & { uid: string }> }) =>
      apiSend<ProjectBatchUpdateOut>("/productivity/projects/batch", "PATCH", body),
    onSuccess: (result, variables) => {
      // The answered projects enter the detail cache from the
      // answer; the lists are invalidated, because the batch
      // touches rows the caller may not be looking at. No detail
      // is refetched.
      for (const project of result.items) {
        queryClient.setQueryData(queryKeys.projects.detail(project.uid), project);
      }
      void queryClient.invalidateQueries({ queryKey: queryKeys.projects.listPrefix });
      // The cascade moves the tasks of the projects that went to a
      // terminal status (ADR-022).
      void queryClient.invalidateQueries({ queryKey: queryKeys.tasks.listPrefix });
      // A status change records an activity event, so the logs of
      // the projects that changed status follow the write.
      for (const item of variables.items) {
        if (item.status !== undefined) {
          void queryClient.invalidateQueries({ queryKey: queryKeys.activity.project(item.uid) });
        }
      }
    },
  });
}

/**
 * Append one activity event to a task (ADR-048).
 *
 * The log is append-only, so this is the only write the event cache
 * ever sees: on success the task's event query is invalidated and
 * refetches, and nothing else changes.
 */
export function useAppendTaskEvent() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ uid, body }: { uid: string; body: ActivityEventCreateBody }) =>
      apiSend<ActivityEvent>(`/productivity/tasks/${encodeURIComponent(uid)}/events`, "POST", body),
    onSuccess: (_event, variables) => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.activity.task(variables.uid) });
    },
  });
}

/**
 * Append one activity event to a project (ADR-048).
 *
 * The project's event query is invalidated and refetches on success.
 */
export function useAppendProjectEvent() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ uid, body }: { uid: string; body: ActivityEventCreateBody }) =>
      apiSend<ActivityEvent>(`/productivity/projects/${encodeURIComponent(uid)}/events`, "POST", body),
    onSuccess: (_event, variables) => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.activity.project(variables.uid) });
    },
  });
}

/** Delete one project. */
export function useDeleteProject() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (uid: string) => apiSend<void>(`/productivity/projects/${encodeURIComponent(uid)}`, "DELETE"),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.projects.listPrefix });
    },
  });
}

/**
 * Start a focus session.
 *
 * The session is server state from the moment it is created, so the
 * clock sees it on its next poll. The active query is invalidated
 * right away: the user should not wait five seconds to see the
 * session they just started.
 */
export function useStartFocusSession() {
  const queryClient = useQueryClient();

  // `networkMode: "always"` is the offline capability: the
  // default `online` would pause the mutation before
  // `mutationFn` ever runs, and the queue branch below would
  // never see the failure. With `always` the fetch throws and
  // the write is queued.
  return useMutation({
    networkMode: "always",
    mutationFn: async (body: FocusSessionStartBody) => {
      try {
        return await apiSend<TimeLogEntryOut>("/productivity/time_log", "POST", body);
      } catch (error) {
        // A network failure queues the start and the mutation
        // resolves (ADR-060 D6, plan 4.6). The start carries a
        // client-generated UID and the real start time, so the
        // replay is get-or-create and records the intended
        // start, not the reconnect time. A session aligned to
        // an offline-created task depends on that create.
        if (!(error instanceof NetworkError)) throw error;
        const uid = newClientUid("l");
        const depends_on: string[] = [];
        if (body.task_id) {
          const pending = await outboxStore.list();
          const create = pending.find(
            (item) => item.kind === "create_task" && item.client_uid === body.task_id,
          );
          if (create) depends_on.push(create.id);
        }
        const item = await queueWrite({
          kind: "start_session",
          payload: { ...body, uid, start: new Date().toISOString(), replay: true },
          client_uid: uid,
          depends_on,
          created_at: Date.now(),
          id: `q-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e9).toString(36)}`,
        });
        getOutboxEngine()?.scheduleDrain();
        const queued: QueuedWrite = { queued: true, itemId: item.id, uid };
        return queued;
      }
    },
    onSuccess: (entry, variables) => {
      // A queued start is not a session yet: the clock's poll
      // would not find it, so the invalidations wait for the
      // replay, which invalidates when the start lands.
      if (isQueuedWrite(entry)) return;
      void queryClient.invalidateQueries({ queryKey: queryKeys.timeLog.all });
      // The session flips its task to IN_PROGRESS, and that write
      // records an activity event, so the task's log follows it.
      if (variables.task_id) {
        void queryClient.invalidateQueries({ queryKey: queryKeys.activity.task(variables.task_id) });
      }
    },
  });
}

/**
 * Stop a running focus session.
 *
 * The stop records the session: it becomes a completed entry, and the
 * statistics rollup counts it.
 */
export function useStopFocusSession() {
  const queryClient = useQueryClient();

  // `networkMode: "always"` is the offline capability: the
  // default `online` would pause the mutation before
  // `mutationFn` ever runs, and the queue branch below would
  // never see the failure. With `always` the fetch throws and
  // the write is queued.
  return useMutation({
    networkMode: "always",
    mutationFn: async ({ uid, body }: { uid: string; body?: FocusSessionStopBody }) => {
      try {
        return await apiSend<TimeLogEntryOut>(
          `/productivity/time_log/${encodeURIComponent(uid)}/stop`,
          "POST",
          body ?? {},
        );
      } catch (error) {
        // A network failure queues the stop and the mutation
        // resolves (ADR-060 D6, plan 4.6). An HTTP answer, such
        // as 409 "Session already completed", is not queueable:
        // the server answered, and the answer is the outcome.
        if (!(error instanceof NetworkError)) throw error;
        // The stop carries the real stop moment, stamped at
        // queue time: replayed later, the server would
        // otherwise stamp the reconnect time, and a session
        // stopped early would record the full target instead.
        // A caller-supplied completed_at is kept verbatim.
        const item = await queueWrite({
          kind: "stop_session",
          payload: {
            uid,
            ...(body ?? {}),
            completed_at: body?.completed_at ?? new Date().toISOString(),
          },
          client_uid: null,
          depends_on: [],
          created_at: Date.now(),
          id: `q-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e9).toString(36)}`,
        });
        getOutboxEngine()?.scheduleDrain();
        const queued: QueuedWrite = { queued: true, itemId: item.id };
        return queued;
      }
    },
    onSuccess: (result) => {
      // A queued stop is not recorded yet: the statistics and the
      // session list wait for the replay, which invalidates when
      // the stop lands.
      if (isQueuedWrite(result)) return;
      void queryClient.invalidateQueries({ queryKey: queryKeys.timeLog.all });
      void queryClient.invalidateQueries({ queryKey: queryKeys.statistics.all });
    },
  });
}

/**
 * Discard a running focus session.
 *
 * The discard deletes the entry without recording it: the time is
 * not counted anywhere.
 */
export function useDiscardFocusSession() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (uid: string) =>
      apiSend<void>(`/productivity/time_log/${encodeURIComponent(uid)}`, "DELETE"),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.timeLog.all });
      void queryClient.invalidateQueries({ queryKey: queryKeys.statistics.all });
    },
  });
}

/**
 * Lodge a session that already happened.
 *
 * The retrospective log: the session is recorded as finished.
 */
export function useLodgeFocusSession() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (body: FocusSessionLodgeBody) =>
      apiSend<TimeLogEntryOut>("/productivity/time_log/completed", "POST", body),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.timeLog.all });
      void queryClient.invalidateQueries({ queryKey: queryKeys.statistics.all });
    },
  });
}

/**
 * The category a session would be saved as.
 *
 * The inference is the API's: the browser asks, the API answers.
 * The caller passes an `AbortSignal` so a newer label supersedes
 * the request still in flight: the stale-answer guard on the
 * display is the second line, the abort is the first.
 */
export function useInferCategory() {
  return useMutation({
    mutationFn: ({ body, signal }: { body: CategoryInferBody; signal?: AbortSignal }) =>
      apiFetch<CategoryInferOut>("/productivity/categories/infer", {
        method: "POST",
        body: JSON.stringify(body),
        signal,
      }),
  });
}

/**
 * Edit a logged session.
 *
 * The body follows the patch convention: an absent key is not
 * patched, an explicit `null` clears the field.
 */
export function useUpdateTimeLogEntry() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ uid, body }: { uid: string; body: TimeLogEntryUpdateBody }) =>
      apiSend<TimeLogEntryOut>(`/productivity/time_log/${encodeURIComponent(uid)}`, "PATCH", body),
    onSuccess: (entry) => {
      // The answer is the entry after the patch, so the detail is
      // written with it instead of being refetched. The lists are
      // invalidated: the patch may have moved the entry between
      // pages.
      queryClient.setQueryData(queryKeys.timeLog.detail(entry.uid), entry);
      void queryClient.invalidateQueries({ queryKey: queryKeys.timeLog.listPrefix });
      void queryClient.invalidateQueries({ queryKey: queryKeys.statistics.all });
    },
  });
}

/**
 * Create one contact.
 *
 * The list is invalidated, not patched: the new contact may land on
 * any page of the sorted list.
 */
export function useCreateContact() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (body: ContactCreateBody) => apiSend<ContactOut>("/productivity/contacts", "POST", body),
    onSuccess: (contact) => {
      // The answer is the contact after the create, so its detail
      // enters the cache instead of being refetched. The lists are
      // invalidated: the new contact may land on any page.
      queryClient.setQueryData(queryKeys.contacts.detail(contact.uid), contact);
      void queryClient.invalidateQueries({ queryKey: queryKeys.contacts.listPrefix });
    },
  });
}

/**
 * Patch one contact.
 *
 * The body follows the patch convention: an absent key is not
 * patched, an explicit `null` clears the field and a value sets it.
 * The detail of the contact and the list are both invalidated.
 */
export function useUpdateContact() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ uid, body }: { uid: string; body: ContactUpdateBody }) =>
      apiSend<ContactOut>(`/productivity/contacts/${encodeURIComponent(uid)}`, "PATCH", body),
    onSuccess: (contact) => {
      // The answer is the contact after the patch, so the detail is
      // written with it instead of being refetched. The lists are
      // invalidated: the patch may have moved the contact between
      // pages.
      queryClient.setQueryData(queryKeys.contacts.detail(contact.uid), contact);
      void queryClient.invalidateQueries({ queryKey: queryKeys.contacts.listPrefix });
    },
  });
}

/** Delete one contact. */
export function useDeleteContact() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (uid: string) => apiSend<void>(`/productivity/contacts/${encodeURIComponent(uid)}`, "DELETE"),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.contacts.listPrefix });
    },
  });
}
