import { useMemo, useState } from "react";
import { MoreHorizontal, Pencil, XCircle } from "lucide-react";

import { ApiError } from "@/api/client";
import { useCancelSeries } from "@/api/mutations";
import { useRecurrenceSeriesList } from "@/api/queries";
import type { RecurrenceSeriesSummaryOut } from "@/api/types";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useToast } from "@/providers/toast-provider";
import { SeriesFormDialog } from "./SeriesFormDialog";

/**
 * Order the series the way the Streamlit table does: the active
 * series first, then the next occurrence date, the title and the uid.
 */
export function sortSeries(summaries: RecurrenceSeriesSummaryOut[]): RecurrenceSeriesSummaryOut[] {
  return [...summaries].sort((left, right) => {
    const active = Number(right.active) - Number(left.active);
    if (active !== 0) return active;
    const leftDate = left.next_occurrence_date ?? "9999-12-31";
    const rightDate = right.next_occurrence_date ?? "9999-12-31";
    if (leftDate !== rightDate) return leftDate < rightDate ? -1 : 1;
    const title = left.title.toLowerCase().localeCompare(right.title.toLowerCase());
    if (title !== 0) return title;
    return left.uid.localeCompare(right.uid);
  });
}

/**
 * The recurrence series table.
 *
 * It is the discovery surface of a series: every series with its rule,
 * its anchor, its dates, its horizon, its next occurrence and its
 * status. The two row actions open the series form and the series
 * cancellation, so the user never has to find the original task to
 * stop a recurrence (ADR-033).
 */
export function SeriesTable() {
  const seriesQuery = useRecurrenceSeriesList();
  const cancelSeries = useCancelSeries();
  const toast = useToast();

  const [editing, setEditing] = useState<RecurrenceSeriesSummaryOut | null>(null);
  const [cancelling, setCancelling] = useState<RecurrenceSeriesSummaryOut | null>(null);

  const summaries = useMemo(
    () => sortSeries(seriesQuery.data?.items ?? []),
    [seriesQuery.data],
  );

  if (seriesQuery.isPending) {
    return <p className="text-body text-ink-muted">Loading the series...</p>;
  }

  if (summaries.length === 0) {
    return <p className="text-body text-ink-muted">No recurrence series.</p>;
  }

  return (
    <div className="space-y-3">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Title</TableHead>
            <TableHead>Repeats</TableHead>
            <TableHead>Anchor</TableHead>
            <TableHead>Start</TableHead>
            <TableHead>End</TableHead>
            <TableHead>Ready</TableHead>
            <TableHead>Next</TableHead>
            <TableHead>Current</TableHead>
            <TableHead>Status</TableHead>
            <TableHead />
          </TableRow>
        </TableHeader>
        <TableBody>
          {summaries.map((summary) => (
            <TableRow key={summary.uid}>
              <TableCell className="font-medium text-ink">{summary.title}</TableCell>
              <TableCell>
                {summary.frequency}, every {summary.interval}
              </TableCell>
              <TableCell>{summary.anchor.replace("_", " ")}</TableCell>
              <TableCell>{summary.start_date}</TableCell>
              <TableCell>{summary.end_date ?? "no end"}</TableCell>
              <TableCell>{summary.materialized_future_count}</TableCell>
              <TableCell>{summary.next_occurrence_date ?? "—"}</TableCell>
              <TableCell className="font-mono text-label text-ink-muted">
                {summary.current_task_uid ?? "—"}
              </TableCell>
              <TableCell>{summary.status}</TableCell>
              <TableCell>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`The actions of ${summary.title}`}
                    >
                      <MoreHorizontal aria-hidden="true" className="size-4" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem onSelect={() => setEditing(summary)}>
                      <Pencil aria-hidden="true" className="size-4" />
                      Edit
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem className="text-danger" onSelect={() => setCancelling(summary)}>
                      <XCircle aria-hidden="true" className="size-4" />
                      Cancel series
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>

      <SeriesFormDialog
        open={editing !== null}
        onOpenChange={(open) => {
          if (!open) setEditing(null);
        }}
        series={editing}
      />

      <ConfirmDialog
        open={cancelling !== null}
        title={`Cancel the series "${cancelling?.title ?? ""}"?`}
        description="Every open occurrence after the current one is cancelled. The current occurrence and the completed history stay."
        confirmLabel="Cancel series"
        busy={cancelSeries.isPending}
        onConfirm={() => {
          const series = cancelling;
          if (!series) return;
          cancelSeries.mutate(series.uid, {
            onSuccess: () => {
              toast.push(`Cancelled the series: ${series.title}`, "success");
              setCancelling(null);
            },
            onError: (error) => {
              toast.push(
                error instanceof ApiError ? error.message : "The series was not cancelled.",
                "danger",
              );
            },
          });
        }}
        onOpenChange={(open) => {
          if (!open) setCancelling(null);
        }}
      />
    </div>
  );
}
