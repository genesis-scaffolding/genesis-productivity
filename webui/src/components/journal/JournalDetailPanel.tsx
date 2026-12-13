import { useState } from "react";
import { Pencil, Trash2 } from "lucide-react";

import { ApiError } from "@/api/client";
import { useDeleteJournal } from "@/api/mutations";
import { useProjects, useTask } from "@/api/queries";
import type { JournalEntryOut } from "@/api/types";
import { Breadcrumbs } from "@/components/Breadcrumbs";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { EntityDetail } from "@/components/detail/EntityDetail";
import type { DetailProperty } from "@/components/detail/DetailProperties";
import type { DetailSection } from "@/components/detail/DetailSection";
import { JournalEditor } from "@/components/JournalEditor";
import { Markdown } from "@/components/Markdown";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useToast } from "@/providers/toast-provider";
import { formatDateTime, formatDayLabel } from "@/lib/format";
import { journalTypeLabel } from "@/lib/journal";

export interface JournalDetailPanelProps {
  /** The entry. */
  entry: JournalEntryOut;
  /** Where the way back goes: the list the reader came from. */
  backTo: string;
  /** The entry is being edited. The mode lives in the URL. */
  editing: boolean;
  /** The edit mode changed. */
  onEditingChange: (editing: boolean) => void;
  /** The entry was deleted. */
  onDeleted?: () => void;
}

/**
 * The body of the journal entry detail.
 *
 * The panel owns the entry's own meaning: which facts it has and
 * what its own controls do (the editor, the delete confirmation). The
 * route owns the URL, including the linkable edit mode.
 *
 * The entry's content is its own words, and it is markdown: the
 * journal has always been written in markdown, and the detail page
 * renders it the way the journal list reads it.
 */
export function JournalDetailPanel({
  entry,
  backTo,
  editing,
  onEditingChange,
  onDeleted,
}: JournalDetailPanelProps) {
  const deleteJournal = useDeleteJournal();
  const toast = useToast();

  const [deleting, setDeleting] = useState(false);

  const projectsQuery = useProjects();
  const projects = projectsQuery.data?.items ?? [];
  const project = entry.project_id
    ? projects.find((candidate) => candidate.uid === entry.project_id)
    : undefined;

  // The task the entry belongs to, for the entry's own facts. The
  // query is off when the entry belongs to no task.
  const taskQuery = useTask(entry.task_id ?? undefined);
  const task = taskQuery.data ?? null;

  const properties: DetailProperty[] = [
    {
      id: "type",
      label: "Type",
      value: <Badge variant="secondary">{journalTypeLabel(entry.type)}</Badge>,
    },
    { id: "date", label: "Date", value: formatDayLabel(entry.date) },
    {
      id: "reference-date",
      label: "Reference date",
      value: entry.reference_date ? formatDayLabel(entry.reference_date) : null,
    },
    { id: "project", label: "Project", value: project?.name ?? null },
    { id: "task", label: "Task", value: task?.title ?? null },
    {
      id: "created",
      label: "Created",
      value: entry.created ? formatDateTime(entry.created) : null,
    },
    {
      id: "modified",
      label: "Modified",
      value: entry.modified ? formatDateTime(entry.modified) : null,
    },
  ];

  const sections: DetailSection[] = [];

  // The edit mode swaps the entry's words for its editor. The frame
  // is the same either way: the title, the facts, and the body.
  if (editing) {
    sections.push({
      id: "edit",
      title: "Edit the entry",
      content: (
        <JournalEditor
          key={entry.uid}
          entry={entry}
          onSaved={() => {
            toast.push("Saved", "success");
            onEditingChange(false);
          }}
          onCancel={() => onEditingChange(false)}
        />
      ),
    });
  }

  return (
    <>
      <EntityDetail
        title={entry.title ?? formatDayLabel(entry.date)}
        backTo={backTo}
        breadcrumbs={
          <Breadcrumbs
            items={[
              { label: "Productivity" },
              { label: "Journal", to: "/journal" },
              { label: formatDayLabel(entry.date) },
            ]}
          />
        }
        actions={
          <>
            <Button type="button" variant="outline" size="sm" onClick={() => onEditingChange(true)}>
              <Pencil aria-hidden="true" className="size-4" />
              Edit
            </Button>
            <Button type="button" variant="outline" size="sm" onClick={() => setDeleting(true)}>
              <Trash2 aria-hidden="true" className="size-4" />
              Delete
            </Button>
          </>
        }
        properties={properties}
        description={editing ? null : <Markdown content={entry.content} />}
        sections={sections}
      />

      <ConfirmDialog
        open={deleting}
        title={`Delete "${entry.title ?? formatDayLabel(entry.date)}"?`}
        description="The entry is deleted. It cannot be recovered."
        busy={deleteJournal.isPending}
        onConfirm={() => {
          deleteJournal.mutate(entry.uid, {
            onSuccess: () => {
              toast.push("Deleted", "success");
              onDeleted?.();
            },
            onError: (error) => {
              toast.push(error instanceof ApiError ? error.message : "The delete failed.", "danger");
            },
          });
        }}
        onOpenChange={(open) => setDeleting(open)}
      />
    </>
  );
}
