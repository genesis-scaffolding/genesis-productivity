import { useState } from "react";
import { History, Pencil, RotateCcw } from "lucide-react";
import { useSearchParams } from "react-router-dom";

import { ApiError } from "@/api/client";
import { useRestoreProfile, useWriteProfile } from "@/api/mutations";
import { useProfile, useProfileHistory } from "@/api/queries";
import type { ProfileTarget } from "@/api/types";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { EmptyState } from "@/components/EmptyState";
import { CountSkeleton, PanelSkeleton, TextSkeleton } from "@/components/LoadingStates";
import { Markdown } from "@/components/Markdown";
import { MarkdownEditor } from "@/components/MarkdownEditor";
import { PageHeader } from "@/components/PageHeader";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { formatSnapshotTs } from "@/lib/format";
import { useToast } from "@/providers/toast-provider";

export interface ProfileDocumentProps {
  /** The target: the profile or the life story. */
  target: ProfileTarget;
  /** The page's title. */
  title: string;
  /** The one-line explanation under the title. */
  caption: string;
  /** What the empty state says when there is no document yet. */
  emptyHint: string;
}

/**
 * One markdown document: the profile or the life story.
 *
 * Both pages are the same page with a different target, so they
 * share this component. The target is the only thing that differs:
 * the API path, the title, and the empty-state hint.
 *
 * The document is read, edited and restored:
 *
 * - **read** renders the markdown;
 * - **edit** swaps it for the shared markdown editor, and the save
 *   overwrites the document (the API takes a snapshot first);
 * - **restore** puts back one of the snapshots in the history, and
 *   the restore asks first, because it overwrites the current
 *   content.
 *
 * The mode is URL state (`?mode=edit`), so the edit view is
 * linkable and the back button works.
 */
export function ProfileDocument({ target, title, caption, emptyHint }: ProfileDocumentProps) {
  const [searchParams, setSearchParams] = useSearchParams();
  const toast = useToast();
  const document = useProfile(target);
  const history = useProfileHistory(target);
  const write = useWriteProfile();
  const restore = useRestoreProfile();

  const [draft, setDraft] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [restoring, setRestoring] = useState<string | null>(null);

  const mode = searchParams.get("mode") === "edit" ? "edit" : "view";

  function setMode(next: "view" | "edit") {
    const params = new URLSearchParams(searchParams);
    if (next === "view") params.delete("mode");
    else params.set("mode", next);
    setSearchParams(params);
  }

  const missing = document.isError && document.error instanceof ApiError && document.error.status === 404;

  const content = document.data?.content ?? "";
  const path = document.data?.path;

  async function save() {
    if (draft === null) return;
    try {
      await write.mutateAsync({ target, content: draft, note: note.trim() === "" ? undefined : note });
      toast.push("Saved", "success");
      setDraft(null);
      setNote("");
      setMode("view");
    } catch (error) {
      toast.push(error instanceof ApiError ? error.message : "The document could not be saved.", "danger");
    }
  }

  async function runRestore(version: string) {
    try {
      const result = await restore.mutateAsync({ target, version });
      setRestoring(null);
      setMode("view");
      toast.push(
        result.pre_restore_snapshot
          ? `Restored. The previous content is saved as ${result.pre_restore_snapshot}.`
          : "Restored.",
        "success",
      );
    } catch (error) {
      toast.push(
        error instanceof ApiError ? error.message : "The restore failed.",
        "danger",
      );
    }
  }

  if (document.isPending) {
    return (
      <div className="space-y-4">
        <TextSkeleton lines={1} className="h-6 w-56" />
        <PanelSkeleton className="h-40" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={title}
        caption={caption}
        actions={
          mode === "edit" ? null : (
            <Button
              type="button"
              size="sm"
              onClick={() => {
                setDraft(content);
                setNote("");
                setMode("edit");
              }}
            >
              <Pencil aria-hidden="true" className="size-4" />
              {missing ? "Start writing" : "Edit"}
            </Button>
          )
        }
      />

      {/* The path has no spaces in it, so it breaks anywhere: a long
          path ran past the phone's edge and made the content column
          scroll sideways (ADR-039). */}
      {path ? <p className="font-mono text-label break-all text-ink-muted">{path}</p> : null}

      {mode === "edit" ? (
        <div className="space-y-4">
          <MarkdownEditor
            key={`${target}-editor`}
            initialValue={content}
            onChange={setDraft}
            rows={20}
            label={`${title} markdown`}
          />
          <Field>
            <FieldLabel htmlFor={`${target}-note`}>Note (optional, recorded in the snapshot)</FieldLabel>
            <Input
              id={`${target}-note`}
              value={note}
              placeholder="A short description of what changed."
              onChange={(event) => setNote(event.target.value)}
            />
          </Field>
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" size="sm" onClick={save} disabled={write.isPending}>
              {write.isPending ? "Saving..." : "Save"}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => {
                setDraft(null);
                setNote("");
                setMode("view");
              }}
            >
              Cancel
            </Button>
          </div>
        </div>
      ) : missing ? (
        <EmptyState title="Nothing written yet." description={emptyHint} />
      ) : (
        <article className="rounded-[var(--radius)] border border-line bg-panel px-4 py-3">
          <Markdown content={content} />
        </article>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-body font-semibold text-ink">
            <History aria-hidden="true" className="size-4" />
            History (
            {history.data === undefined ? (
              <CountSkeleton className="inline-block align-baseline" />
            ) : (
              history.data.total
            )}
            )
          </CardTitle>
          <CardDescription>
            Every save keeps a snapshot. Restoring one overwrites the current content, and the
            content it replaces is snapshotted first.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {history.data === undefined ? (
            /* The snapshots have not arrived: a list that has not
               arrived is not an empty list (ADR-046). */
            <TextSkeleton lines={2} />
          ) : history.data.rows.length === 0 ? (
            <p className="text-body text-ink-muted">No snapshots yet. Edit the document to create one.</p>
          ) : (
            <ul className="divide-y divide-line">
              {history.data.rows.map((row) => (
                <li key={row.ts} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <div className="min-w-0">
                    <p className="text-body text-ink">{formatSnapshotTs(row.ts)}</p>
                    <p className="text-label text-ink-muted">
                      {row.size} B{row.command ? `, ${row.command}` : ""}
                      {row.note ? `, ${row.note}` : ""}
                    </p>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => setRestoring(row.ts)}
                  >
                    <RotateCcw aria-hidden="true" className="size-4" />
                    Restore
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <ConfirmDialog
        open={restoring !== null}
        title={`Restore the snapshot from ${restoring ? formatSnapshotTs(restoring) : ""}?`}
        description="The current content is overwritten. It is snapshotted first, so the restore itself can be undone."
        confirmLabel="Restore"
        busy={restore.isPending}
        onConfirm={() => {
          if (restoring) void runRestore(restoring);
        }}
        onOpenChange={(open) => {
          if (!open) setRestoring(null);
        }}
      />
    </div>
  );
}
