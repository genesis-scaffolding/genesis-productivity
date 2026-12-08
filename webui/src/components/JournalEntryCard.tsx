import { Link } from "react-router-dom";

import type { JournalEntryOut } from "@/api/types";
import { Badge } from "@/components/ui/badge";
import { formatDate } from "@/lib/format";
import { journalTypeLabel } from "@/lib/journal";
import { markdownExcerpt } from "@/lib/markdown";

export interface JournalEntryCardProps {
  /** The entry the card shows. */
  entry: JournalEntryOut;
  /** Where the entry page's back link points to. */
  returnTo?: string;
}

/**
 * One journal entry, as a row of the list.
 *
 * The card is a link, not a button: the entry has its own URL
 * (`/journal/<uid>`), so it can be middle-clicked, copied and shared.
 */
export function JournalEntryCard({ entry, returnTo }: JournalEntryCardProps) {
  const excerpt = markdownExcerpt(entry.content);
  const query = returnTo ? `?returnTo=${encodeURIComponent(returnTo)}` : "";

  return (
    <Link
      to={`/journal/${encodeURIComponent(entry.uid)}${query}`}
      className="block rounded-[var(--radius)] border border-line bg-panel px-4 py-3 transition-colors hover:border-brand/40"
    >
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant="secondary">{journalTypeLabel(entry.type)}</Badge>
        <span className="text-label text-ink-muted">{formatDate(entry.date)}</span>
      </div>
      <p className="mt-1 text-body font-medium text-ink">{entry.title ?? "Untitled entry"}</p>
      {excerpt ? <p className="mt-1 line-clamp-2 text-body text-ink-muted">{excerpt}</p> : null}
    </Link>
  );
}
