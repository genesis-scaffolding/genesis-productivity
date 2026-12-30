import { useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";

import { ApiError } from "@/api/client";
import { useUpdateTimeLogEntry } from "@/api/mutations";
import type { RecentSession, TimeLogCategory, TimeLogEntryUpdateBody } from "@/api/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatDateTime } from "@/lib/format";
import { TIME_LOG_CATEGORIES, categoryLabel } from "@/lib/focus";
import { useToast } from "@/providers/toast-provider";

export interface RecentSessionsTableProps {
  /** The recent sessions of the period. */
  sessions: RecentSession[];
  /**
   * The rows per page. Unset means no pagination: every row is
   * shown, as the Today and Week tabs show their lists. The month
   * tab sets it, because a month of sessions is a long table.
   */
  pageSize?: number;
}

/**
 * The recent sessions of the statistics page.
 *
 * Two columns are editable, the same two the Streamlit table let the
 * user change inline:
 *
 * - the **type** (the session's category);
 * - the **duration**, in minutes.
 *
 * The duration is stored as the session's due time: the duration of a
 * session is `due - start`, so a new duration is a new due time. The
 * write goes through the API's patch route and follows the patch
 * convention (ADR-038): an absent key is not patched, so a change of
 * the type never touches the duration and the other way round.
 */
export function RecentSessionsTable({ sessions, pageSize }: RecentSessionsTableProps) {
  const update = useUpdateTimeLogEntry();
  const toast = useToast();
  const [page, setPage] = useState(1);
  // A new list (another month, another tab) starts on its first
  // page: the reset happens during render, on the list's identity.
  const [listForPage, setListForPage] = useState(sessions);
  if (listForPage !== sessions) {
    setListForPage(sessions);
    setPage(1);
  }

  const paged = pageSize !== undefined;
  const pageCount = paged ? Math.max(1, Math.ceil(sessions.length / pageSize)) : 1;
  const currentPage = Math.min(page, pageCount);
  const visible = paged
    ? sessions.slice((currentPage - 1) * pageSize, currentPage * pageSize)
    : sessions;

  function patch(uid: string, body: TimeLogEntryUpdateBody, message: string) {
    update.mutate(
      { uid, body },
      {
        onSuccess: () => toast.push(message, "success"),
        onError: (error) => {
          toast.push(error instanceof ApiError ? error.message : "The change was refused.", "danger");
        },
      },
    );
  }

  return (
    <div>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Started</TableHead>
            <TableHead>Label</TableHead>
            <TableHead>Task</TableHead>
            <TableHead>Type</TableHead>
            <TableHead className="text-right">Duration (min)</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {visible.map((row) => (
            <RecentSessionRow key={row.uid} session={row} onPatch={patch} />
          ))}
        </TableBody>
      </Table>
      {paged ? (
        <div className="flex items-center justify-between gap-2 p-3">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={currentPage <= 1}
            onClick={() => setPage((current) => Math.max(1, current - 1))}
            aria-label="The previous page of sessions"
          >
            <ChevronLeft aria-hidden="true" className="size-4" />
            Previous
          </Button>
          <p className="text-body text-ink-muted" aria-live="polite">
            Page {currentPage} of {pageCount}
          </p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={currentPage >= pageCount}
            onClick={() => setPage((current) => Math.min(pageCount, current + 1))}
            aria-label="The next page of sessions"
          >
            Next
            <ChevronRight aria-hidden="true" className="size-4" />
          </Button>
        </div>
      ) : null}
    </div>
  );
}

interface RecentSessionRowProps {
  /** The session the row shows. */
  session: RecentSession;
  /** The patch is written. */
  onPatch: (uid: string, body: TimeLogEntryUpdateBody, message: string) => void;
}

/** One row of the recent sessions table. */
function RecentSessionRow({ session, onPatch }: RecentSessionRowProps) {
  const [minutes, setMinutes] = useState(String(Math.round(session.duration_seconds / 60)));

  function commitDuration() {
    const parsed = Number.parseFloat(minutes);
    const original = Math.round(session.duration_seconds / 60);
    if (!Number.isFinite(parsed) || parsed < 0) {
      setMinutes(String(original));
      return;
    }
    if (parsed === original) return;
    const start = Date.parse(session.start);
    if (Number.isNaN(start)) return;
    const due = new Date(start + parsed * 60_000).toISOString();
    onPatch(session.uid, { due }, `Updated the duration of "${session.label}".`);
  }

  return (
    <TableRow>
      <TableCell className="whitespace-nowrap">{formatDateTime(session.start)}</TableCell>
      <TableCell className="max-w-48 truncate">{session.label}</TableCell>
      <TableCell className="max-w-48 truncate">{session.task_title || "—"}</TableCell>
      <TableCell>
        <Select
          value={session.category}
          onValueChange={(value) =>
            onPatch(
              session.uid,
              { category: value as TimeLogCategory },
              `Updated the type of "${session.label}".`,
            )
          }
        >
          <SelectTrigger className="w-32" aria-label={`The type of ${session.label}`}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {TIME_LOG_CATEGORIES.map((value) => (
              <SelectItem key={value} value={value}>
                {categoryLabel(value)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </TableCell>
      <TableCell className="text-right">
        <Input
          type="number"
          min={0}
          step={1}
          className="w-24 text-right"
          value={minutes}
          aria-label={`The duration of ${session.label}, in minutes`}
          onChange={(event) => setMinutes(event.target.value)}
          onBlur={commitDuration}
          onKeyDown={(event) => {
            if (event.key === "Enter") event.currentTarget.blur();
          }}
        />
      </TableCell>
    </TableRow>
  );
}
