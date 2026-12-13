import { useNavigate, useParams, useSearchParams } from "react-router-dom";

import { useJournal } from "@/api/queries";
import { EntityDetailNotFound, EntityDetailSkeleton } from "@/components/detail/EntityDetailStates";
import { JournalDetailPanel } from "@/components/journal/JournalDetailPanel";
import { safeInternalPath } from "@/lib/navigation";

/**
 * The journal entry.
 *
 * The entry is a path route, so its URL is the shareable artifact:
 * pasting `/journal/<uid>` into a fresh tab opens the entry. The back
 * link is a link too, and it points at the list with its filters
 * intact (`?returnTo=`).
 *
 * The entry's markdown is rendered as it is written, and the edit
 * mode swaps it for the editor. The mode is in the URL
 * (`?mode=edit`), so the edit view is linkable as well.
 *
 * The route owns the URL and the fetching. The panel owns the
 * entry's own meaning, and the shared frame owns the layout.
 */
export function JournalEntry() {
  const { uid } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();

  const entryQuery = useJournal(uid);

  const backTo = safeInternalPath(searchParams.get("returnTo"), "/journal");
  const editing = searchParams.get("mode") === "edit";

  function setMode(mode: string | null) {
    const params = new URLSearchParams(searchParams);
    if (mode === null) params.delete("mode");
    else params.set("mode", mode);
    setSearchParams(params);
  }

  if (entryQuery.isPending) {
    return <EntityDetailSkeleton />;
  }

  if (entryQuery.isError || !entryQuery.data) {
    return <EntityDetailNotFound title="Entry not found" backTo={backTo} />;
  }

  return (
    <JournalDetailPanel
      entry={entryQuery.data}
      backTo={backTo}
      editing={editing}
      onEditingChange={(next) => setMode(next ? "edit" : null)}
      onDeleted={() => navigate(backTo)}
    />
  );
}
