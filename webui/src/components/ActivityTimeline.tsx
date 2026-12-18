import { useState } from "react";
import { Send } from "lucide-react";

import { ApiError } from "@/api/client";
import { useAppendProjectEvent, useAppendTaskEvent } from "@/api/mutations";
import { useProjectEvents, useTaskEvents } from "@/api/queries";
import type { ActivityEvent, ActivityEventKind } from "@/api/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useToast } from "@/providers/toast-provider";
import { formatDateTime } from "@/lib/format";

/**
 * The activity timeline of a task or a project (ADR-048).
 *
 * The log is append-only: the events are rendered newest first, with
 * a kind badge, the text and the time, and a one-line box appends a
 * progress record. The lifecycle kinds (created, status_changed) are
 * recorded by the system; the box only appends progress notes.
 */

/** The words the kind badge says. */
const KIND_LABELS: Record<ActivityEventKind, string> = {
  created: "Created",
  status_changed: "Status changed",
  progress: "Progress",
  note: "Note",
};

export interface ActivityTimelineProps {
  /** The task whose activity log is shown. */
  taskId?: string;
  /** The project whose activity log is shown. */
  projectId?: string;
}

/**
 * The activity timeline of one entity.
 *
 * Exactly one of `taskId` / `projectId` is set; the two logs are
 * separate resources, so the component never mixes them.
 */
export function ActivityTimeline({ taskId, projectId }: ActivityTimelineProps) {
  const uid = taskId ?? projectId;
  const eventsQuery = useTaskEvents(taskId);
  const projectEventsQuery = useProjectEvents(projectId);
  const query = taskId ? eventsQuery : projectEventsQuery;
  const appendTask = useAppendTaskEvent();
  const appendProject = useAppendProjectEvent();
  const toast = useToast();

  const [text, setText] = useState("");

  const events: ActivityEvent[] = query.data?.items ?? [];

  function append() {
    const trimmed = text.trim();
    if (!trimmed || !uid) return;
    const body = { text: trimmed, kind: "progress" as const };
    const onError = (error: unknown) => {
      toast.push(error instanceof ApiError ? error.message : "The record could not be appended.", "danger");
    };
    if (taskId) {
      appendTask.mutate({ uid: taskId, body }, { onError });
    } else {
      appendProject.mutate({ uid: projectId ?? "", body }, { onError });
    }
    setText("");
  }

  return (
    <div className="space-y-3">
      <form
        className="flex items-center gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          append();
        }}
      >
        <Input
          value={text}
          onChange={(event) => setText(event.target.value)}
          placeholder="Record a progress note…"
          aria-label="Record a progress note"
          className="flex-1"
        />
        <Button
          type="submit"
          variant="outline"
          size="default"
          className="shrink-0"
          disabled={!text.trim() || appendTask.isPending || appendProject.isPending}
        >
          <Send aria-hidden="true" className="size-4" />
          Record
        </Button>
      </form>

      {query.isPending ? (
        <p className="text-body text-ink-muted">Loading the activity…</p>
      ) : events.length === 0 ? (
        <p className="text-body text-ink-muted">No activity recorded yet.</p>
      ) : (
        <ul
          className="grid divide-y divide-line"
          style={{ gridTemplateColumns: "max-content 1fr", alignItems: "start" }}
        >
          {events.map((event) => (
            <li key={event.uid} className="contents">
              <span className="mt-0.5 w-fit shrink-0 rounded-[var(--radius-sm)] bg-panel-muted px-1.5 py-0.5 text-label whitespace-nowrap text-ink-muted">
                {KIND_LABELS[event.kind]}
              </span>
              <div className="min-w-0 py-2 first:pt-0 last:pb-0">
                <p className="text-body break-words whitespace-normal text-ink">{event.text}</p>
                <p className="text-label text-ink-muted">{formatDateTime(event.occurred_at)}</p>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
