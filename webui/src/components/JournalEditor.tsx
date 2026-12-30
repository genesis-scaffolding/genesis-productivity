import { useState, type FormEvent } from "react";

import { ApiError } from "@/api/client";
import { useCreateJournal, useUpdateJournal } from "@/api/mutations";
import { useTaskList } from "@/api/queries";
import type { JournalEntryOut } from "@/api/types";
import { MarkdownEditor } from "@/components/MarkdownEditor";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { formatDate, todayIsoDate } from "@/lib/format";
import { JOURNAL_ENTRY_TYPES, journalTypeLabel, type JournalEntryType } from "@/lib/journal";

export interface JournalEditorProps {
  /** The entry to edit. Without one the editor creates an entry. */
  entry?: JournalEntryOut;
  /** The type of a new entry. */
  defaultType?: JournalEntryType;
  /** The date of a new entry (`YYYY-MM-DD`). */
  defaultDate?: string;
  /** The task a new entry links to. */
  defaultTaskId?: string | null;
  /** Called with the saved entry. */
  onSaved?: (entry: JournalEntryOut) => void;
  /** Called when the user cancels. */
  onCancel?: () => void;
}

/** The marker of "no task". */
const NO_TASK = "none";

/**
 * The journal create and edit form.
 *
 * One form, two callers: the list page opens it in a dialog to create
 * an entry, and the entry page shows it to edit one.
 *
 * The form owns its draft: the title, the type, the task link and the
 * markdown are local state of this component (the markdown itself is
 * owned by the shared `MarkdownEditor`). Nothing is written to the URL
 * and nothing is written to the query cache, so a draft is gone when
 * the form is gone.
 *
 * The type and the date are creation-time only: the API's patch route
 * does not accept them, so they are read-only once the entry exists.
 */
export function JournalEditor({
  entry,
  defaultType = "daily",
  defaultDate,
  defaultTaskId = null,
  onSaved,
  onCancel,
}: JournalEditorProps) {
  const createJournal = useCreateJournal();
  const updateJournal = useUpdateJournal();

  const [title, setTitle] = useState(entry?.title ?? "");
  const [type, setType] = useState<JournalEntryType>(defaultType);
  const [taskId, setTaskId] = useState(entry?.task_id ?? defaultTaskId ?? NO_TASK);
  const [content, setContent] = useState(entry?.content ?? "");
  const [error, setError] = useState<string | null>(null);

  const date = entry?.date ?? defaultDate ?? todayIsoDate();

  const tasksQuery = useTaskList({
    limit: 500,
    offset: 0,
    sort: [{ field: "title", direction: "asc" }],
  });

  const busy = createJournal.isPending || updateJournal.isPending;

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    const body = {
      title: title.trim() === "" ? null : title.trim(),
      content,
      task_id: taskId === NO_TASK ? null : taskId,
    };

    if (entry) {
      updateJournal.mutate(
        { uid: entry.uid, body },
        {
          onSuccess: (saved) => onSaved?.(saved),
          onError: (cause) => setError(cause instanceof ApiError ? cause.message : "The save failed."),
        },
      );
      return;
    }

    createJournal.mutate(
      {
        type,
        date,
        title: body.title,
        content: body.content,
        task_id: body.task_id,
      },
      {
        onSuccess: (saved) => onSaved?.(saved),
        onError: (cause) => setError(cause instanceof ApiError ? cause.message : "The save failed."),
      },
    );
  }

  return (
    <form className="space-y-4" onSubmit={handleSubmit}>
      <Field>
        <FieldLabel htmlFor="journal-title">Title</FieldLabel>
        <Input
          id="journal-title"
          value={title}
          placeholder="What is this entry about?"
          onChange={(event) => setTitle(event.target.value)}
        />
      </Field>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field>
          {entry ? (
            <p className="text-body leading-none font-medium">Type</p>
          ) : (
            <FieldLabel htmlFor="journal-type">Type</FieldLabel>
          )}
          {entry ? (
            <FieldDescription className="text-body text-ink-muted">
              {journalTypeLabel(entry.type)}
              <span className="block text-label">The type is set when the entry is created.</span>
            </FieldDescription>
          ) : (
            <Select value={type} onValueChange={(value) => setType(value as JournalEntryType)}>
              <SelectTrigger id="journal-type">
                <SelectValue placeholder="The type of the entry" />
              </SelectTrigger>
              <SelectContent>
                {JOURNAL_ENTRY_TYPES.map((value) => (
                  <SelectItem key={value} value={value}>
                    {journalTypeLabel(value)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </Field>

        <Field>
          <FieldLabel htmlFor="journal-task">Task</FieldLabel>
          <Select value={taskId ?? NO_TASK} onValueChange={setTaskId}>
            <SelectTrigger id="journal-task">
              <SelectValue placeholder="No task" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={NO_TASK}>No task</SelectItem>
              {(tasksQuery.data?.items ?? []).map((task) => (
                <SelectItem key={task.uid} value={task.uid}>
                  {task.title}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
      </div>

      <Field>
        <FieldLabel htmlFor="journal-content">Content</FieldLabel>
        <MarkdownEditor
          id="journal-content"
          label="The markdown of the entry"
          initialValue={entry?.content ?? ""}
          onChange={setContent}
          placeholder="What's on your mind?"
        />
      </Field>

      <p className="text-label text-ink-muted">Date: {formatDate(date)}. It is set when the entry is created.</p>

      {error ? <p className="text-body text-danger">{error}</p> : null}

      <div className="flex items-center justify-end gap-2">
        {onCancel ? (
          <Button type="button" variant="outline" onClick={onCancel}>
            Cancel
          </Button>
        ) : null}
        <Button type="submit" disabled={busy}>
          {entry ? "Save" : "Create"}
        </Button>
      </div>
    </form>
  );
}
