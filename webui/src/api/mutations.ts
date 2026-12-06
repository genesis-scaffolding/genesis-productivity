import { useMutation, useQueryClient } from "@tanstack/react-query";

import { apiFetch, apiSend } from "./client";
import { queryKeys } from "./keys";
import type {
  BackupRestoreOut,
  BackupValidateOut,
  CategoryInferBody,
  CategoryInferOut,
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
 * The list is invalidated, not patched: the new task may land on any
 * page of the sorted list.
 */
export function useCreateTask() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (body: TaskCreateBody) => apiSend<TaskOut>("/productivity/tasks", "POST", body),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.tasks.all });
    },
  });
}

/**
 * Patch one task.
 *
 * The body follows the patch convention: an absent key is not
 * patched, an explicit `null` clears the field. The detail of the task
 * and the list are both invalidated.
 */
export function useUpdateTask() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ uid, body }: { uid: string; body: TaskUpdateBody }) =>
      apiSend<TaskOut>(`/productivity/tasks/${encodeURIComponent(uid)}`, "PATCH", body),
    onSuccess: (_task, variables) => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.tasks.detail(variables.uid) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.tasks.all });
    },
  });
}

/** Delete one task. */
export function useDeleteTask() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (uid: string) => apiSend<void>(`/productivity/tasks/${encodeURIComponent(uid)}`, "DELETE"),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.tasks.all });
    },
  });
}

/**
 * Apply a batch of task updates in one request.
 *
 * The batch is not atomic: the server applies the items in order and
 * reports the refused one per item. The list is invalidated, because
 * the batch touches rows the caller may not be looking at.
 */
export function useBatchUpdateTasks() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (body: { items: Array<TaskUpdateBody & { uid: string }> }) =>
      apiSend<TaskBatchUpdateOut>("/productivity/tasks/batch", "PATCH", body),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.tasks.all });
    },
  });
}

/**
 * Delete several tasks in one request.
 *
 * The route answers 204 when every task was deleted, and 200 with the
 * deleted uids and the per-item refusals when one was refused.
 */
export function useBatchDeleteTasks() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (uids: string[]) =>
      apiSend<TaskBatchDeleteOut | undefined>("/productivity/tasks/batch", "DELETE", { uids }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.tasks.all });
    },
  });
}

/** Apply a series edit. */
export function useUpdateSeries() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ uid, body }: { uid: string; body: Record<string, unknown> }) =>
      apiSend<unknown>(`/productivity/recurrences/${encodeURIComponent(uid)}`, "PATCH", body),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.series.all });
      void queryClient.invalidateQueries({ queryKey: queryKeys.tasks.all });
    },
  });
}

/** Cancel a recurrence series. */
export function useCancelSeries() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (uid: string) =>
      apiSend<unknown>(`/productivity/recurrences/${encodeURIComponent(uid)}/cancel`, "POST"),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.series.all });
      void queryClient.invalidateQueries({ queryKey: queryKeys.tasks.all });
    },
  });
}

/** Delete one journal entry. */
export function useDeleteJournal() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (uid: string) => apiSend<void>(`/productivity/journals/${encodeURIComponent(uid)}`, "DELETE"),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.journals.all });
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
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.journals.all });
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
    onSuccess: (_entry, variables) => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.journals.detail(variables.uid) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.journals.all });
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
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.projects.all });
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
    onSuccess: (project) => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.projects.detail(project.uid) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.projects.summary(project.uid) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.projects.all });
    },
  });
}

/** Delete one project. */
export function useDeleteProject() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (uid: string) => apiSend<void>(`/productivity/projects/${encodeURIComponent(uid)}`, "DELETE"),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.projects.all });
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

  return useMutation({
    mutationFn: (body: FocusSessionStartBody) =>
      apiSend<TimeLogEntryOut>("/productivity/time_log", "POST", body),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.timeLog.all });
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

  return useMutation({
    mutationFn: ({ uid, body }: { uid: string; body?: FocusSessionStopBody }) =>
      apiSend<TimeLogEntryOut>(`/productivity/time_log/${encodeURIComponent(uid)}/stop`, "POST", body ?? {}),
    onSuccess: () => {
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
 */
export function useInferCategory() {
  return useMutation({
    mutationFn: (body: CategoryInferBody) =>
      apiSend<CategoryInferOut>("/productivity/categories/infer", "POST", body),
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
    onSuccess: (_entry, variables) => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.timeLog.detail(variables.uid) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.timeLog.all });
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
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.contacts.all });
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
    onSuccess: (_contact, variables) => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.contacts.detail(variables.uid) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.contacts.all });
    },
  });
}

/** Delete one contact. */
export function useDeleteContact() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (uid: string) => apiSend<void>(`/productivity/contacts/${encodeURIComponent(uid)}`, "DELETE"),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.contacts.all });
    },
  });
}
