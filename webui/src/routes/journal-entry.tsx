import { useState } from "react";
import { ArrowLeft, Pencil, Trash2 } from "lucide-react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";

import { ApiError } from "@/api/client";
import { useDeleteJournal } from "@/api/mutations";
import { useJournal } from "@/api/queries";
import { Breadcrumbs } from "@/components/Breadcrumbs";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { JournalEditor } from "@/components/JournalEditor";
import { Markdown } from "@/components/Markdown";
import { PageHeader } from "@/components/PageHeader";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { formatDate } from "@/lib/format";
import { journalTypeLabel } from "@/lib/journal";
import { safeInternalPath } from "@/lib/navigation";
import { useToast } from "@/providers/toast-provider";

/**
 * The journal entry.
 *
 * The entry is a path route, so its URL is the shareable artifact:
 * pasting `/journal/<uid>` into a fresh tab opens the entry. The back
 * link is a link too, and it points at the list with its filters
 * intact (`?returnTo=`).
 *
 * The view renders the markdown; the edit mode swaps it for the
 * editor. The mode is in the URL (`?mode=edit`), so the edit view is
 * linkable as well.
 */
export function JournalEntry() {
  const { uid } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const toast = useToast();

  const entryQuery = useJournal(uid);
  const deleteJournal = useDeleteJournal();
  const [confirming, setConfirming] = useState(false);

  const mode = searchParams.get("mode") === "edit" ? "edit" : "view";
  const returnTo = searchParams.get("returnTo");
  const backTo = safeInternalPath(returnTo, "/journal");

  function setMode(next: "view" | "edit") {
    const params = new URLSearchParams(searchParams);
    if (next === "view") params.delete("mode");
    else params.set("mode", next);
    setSearchParams(params);
  }

  if (entryQuery.isPending) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-6 w-56" />
        <Skeleton className="h-40 w-full" />
      </div>
    );
  }

  if (entryQuery.isError || !entryQuery.data) {
    return (
      <div className="space-y-4">
        <Breadcrumbs items={[{ label: "Productivity" }, { label: "Journal" }, { label: "Not found" }]} />
        <h2 className="text-title font-semibold text-ink">Entry not found</h2>
        <Button variant="outline" size="sm" asChild>
          <Link to="/journal">Back to the journal</Link>
        </Button>
      </div>
    );
  }

  const entry = entryQuery.data;

  if (mode === "edit") {
    return (
      <div className="space-y-6">
        <PageHeader
          title={`Edit ${formatDate(entry.date)}`}
          breadcrumbs={
            <Breadcrumbs
              items={[
                { label: "Productivity" },
                { label: "Journal", to: "/journal" },
                { label: formatDate(entry.date), to: `/journal/${encodeURIComponent(entry.uid)}` },
                { label: "Edit" },
              ]}
            />
          }
        />
        <JournalEditor
          key={entry.uid}
          entry={entry}
          onSaved={() => {
            toast.push("Saved", "success");
            setMode("view");
          }}
          onCancel={() => setMode("view")}
        />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={entry.title ?? formatDate(entry.date)}
        breadcrumbs={
          <Breadcrumbs
            items={[
              { label: "Productivity" },
              { label: "Journal", to: "/journal" },
              { label: formatDate(entry.date) },
            ]}
          />
        }
        actions={
          <>
            <Button variant="outline" size="sm" onClick={() => setMode("edit")}>
              <Pencil aria-hidden="true" className="size-4" />
              Edit
            </Button>
            <Button variant="destructive" size="sm" onClick={() => setConfirming(true)}>
              <Trash2 aria-hidden="true" className="size-4" />
              Delete
            </Button>
          </>
        }
      />

      <div className="flex flex-wrap items-center gap-3">
        <Badge variant="secondary">{journalTypeLabel(entry.type)}</Badge>
        <span className="text-body text-ink-muted">{formatDate(entry.date)}</span>
        <Button variant="ghost" size="sm" asChild>
          <Link to={backTo}>
            <ArrowLeft aria-hidden="true" className="size-4" />
            Back to the journal
          </Link>
        </Button>
      </div>

      <article className="rounded-[var(--radius)] border border-line bg-panel px-4 py-3">
        <Markdown content={entry.content} />
      </article>

      <ConfirmDialog
        open={confirming}
        title={`Delete the entry of ${formatDate(entry.date)}?`}
        description="The entry is deleted. It cannot be recovered."
        busy={deleteJournal.isPending}
        onConfirm={() => {
          deleteJournal.mutate(entry.uid, {
            onSuccess: () => {
              toast.push("Deleted", "success");
              navigate(backTo);
            },
            onError: (error) => {
              toast.push(error instanceof ApiError ? error.message : "The delete failed.", "danger");
            },
          });
        }}
        onOpenChange={(open) => {
          if (!open) setConfirming(false);
        }}
      />
    </div>
  );
}
