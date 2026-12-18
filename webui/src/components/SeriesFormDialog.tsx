import { useState } from "react";

import { ApiError } from "@/api/client";
import { useUpdateSeries } from "@/api/mutations";
import { useProjects, useRecurrenceSeries } from "@/api/queries";
import type {
  RecurrenceAnchor,
  RecurrenceFrequency,
  RecurrenceSeriesOut,
  RecurrenceSeriesSummaryOut,
} from "@/api/types";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { TextSkeleton } from "@/components/LoadingStates";
import { useToast } from "@/providers/toast-provider";
import { DIALOG_BOUND } from "@/components/dialog-bounds";
import { cn } from "@/lib/utils";

const FREQUENCIES: RecurrenceFrequency[] = ["daily", "weekly", "monthly", "yearly"];
const ANCHORS: RecurrenceAnchor[] = ["assigned_date", "hard_deadline", "scheduled_start"];

export interface SeriesFormDialogProps {
  /** The dialog is open. */
  open: boolean;
  /** The dialog was opened or closed. */
  onOpenChange: (open: boolean) => void;
  /** The series to edit. */
  series: RecurrenceSeriesSummaryOut | null;
}

interface SeriesFormBodyProps {
  series: RecurrenceSeriesOut;
  onDone: () => void;
}

/**
 * The body of the series form.
 *
 * It is mounted only while the dialog is open, so its draft is seeded
 * from the series when it opens.
 */
function SeriesFormBody({ series, onDone }: SeriesFormBodyProps) {
  const projectsQuery = useProjects();
  const updateSeries = useUpdateSeries();
  const toast = useToast();

  const projects = projectsQuery.data?.items ?? [];

  const [title, setTitle] = useState(series.template.title);
  const [description, setDescription] = useState(series.template.description ?? "");
  const [projectId, setProjectId] = useState(series.template.project_id ?? "");
  const [priority, setPriority] = useState(series.template.priority ?? 5);
  const [frequency, setFrequency] = useState<RecurrenceFrequency>(series.frequency);
  const [interval, setInterval] = useState(series.interval);
  const [anchor, setAnchor] = useState<RecurrenceAnchor>(series.anchor);
  const [startDate, setStartDate] = useState(series.start_date);
  const [endDate, setEndDate] = useState(series.end_date ?? series.start_date);
  const [noEndDate, setNoEndDate] = useState(series.end_date === null);
  const [horizon, setHorizon] = useState(series.materialized_future_count);

  const busy = updateSeries.isPending;

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!title.trim()) {
      toast.push("The title is required.", "danger");
      return;
    }
    try {
      await updateSeries.mutateAsync({
        uid: series.uid,
        body: {
          title: title.trim(),
          description: description.trim() === "" ? null : description,
          project_id: projectId === "" ? null : projectId,
          priority,
          frequency,
          interval,
          anchor,
          start_date: startDate,
          end_date: noEndDate ? null : endDate,
          materialized_future_count: horizon,
        },
      });
      toast.push(`Series updated: ${series.template.title}`, "success");
      onDone();
    } catch (error) {
      toast.push(error instanceof ApiError ? error.message : "The series was not updated.", "danger");
    }
  }

  return (
    <form className="space-y-4" onSubmit={handleSubmit}>
      <div className="space-y-1.5">
        <Label htmlFor="series-title">Title</Label>
        <Input id="series-title" value={title} onChange={(event) => setTitle(event.target.value)} />
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="series-description">Description</Label>
        <Textarea
          id="series-description"
          rows={3}
          value={description}
          onChange={(event) => setDescription(event.target.value)}
        />
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="series-project">Project</Label>
          <select
            id="series-project"
            className="h-8 w-full rounded-[var(--radius-sm)] border border-line bg-panel px-2 text-body"
            value={projectId}
            onChange={(event) => setProjectId(event.target.value)}
          >
            <option value="">(none)</option>
            {projects.map((project) => (
              <option key={project.uid} value={project.uid}>
                {project.name}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="series-priority">Priority</Label>
          <Input
            id="series-priority"
            type="number"
            min={1}
            max={9}
            value={priority}
            onChange={(event) => setPriority(Number(event.target.value))}
          />
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="space-y-1.5">
          <Label htmlFor="series-frequency">Repeats</Label>
          <select
            id="series-frequency"
            className="h-8 w-full rounded-[var(--radius-sm)] border border-line bg-panel px-2 text-body"
            value={frequency}
            onChange={(event) => setFrequency(event.target.value as RecurrenceFrequency)}
          >
            {FREQUENCIES.map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="series-interval">Every</Label>
          <Input
            id="series-interval"
            type="number"
            min={1}
            max={52}
            value={interval}
            onChange={(event) => setInterval(Number(event.target.value))}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="series-anchor">Anchor</Label>
          <select
            id="series-anchor"
            className="h-8 w-full rounded-[var(--radius-sm)] border border-line bg-panel px-2 text-body"
            value={anchor}
            onChange={(event) => setAnchor(event.target.value as RecurrenceAnchor)}
          >
            {ANCHORS.map((value) => (
              <option key={value} value={value}>
                {value.replace("_", " ")}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="series-start">Start date</Label>
          <Input
            id="series-start"
            type="date"
            value={startDate}
            onChange={(event) => setStartDate(event.target.value)}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="series-end">End date</Label>
          <Input
            id="series-end"
            type="date"
            value={endDate}
            disabled={noEndDate}
            onChange={(event) => setEndDate(event.target.value)}
          />
          <label className="flex items-center gap-2 text-body text-ink-muted">
            <input
              type="checkbox"
              checked={noEndDate}
              onChange={(event) => setNoEndDate(event.target.checked)}
            />
            No end date
          </label>
        </div>
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="series-horizon">Future occurrences to keep ready</Label>
        <Input
          id="series-horizon"
          type="number"
          min={1}
          max={100}
          value={horizon}
          onChange={(event) => setHorizon(Number(event.target.value))}
        />
      </div>

      <DialogFooter>
        <Button type="button" variant="outline" onClick={onDone} disabled={busy}>
          Cancel
        </Button>
        <Button type="submit" disabled={busy}>
          {busy ? "Saving..." : "Save"}
        </Button>
      </DialogFooter>
    </form>
  );
}

/**
 * The series edit.
 *
 * The series edit is the only way to change the schedule of a
 * recurrent task: it re-derives the open occurrences of the series
 * and never touches the completed history (ADR-033).
 *
 * The body follows the patch convention (ADR-038): a field that was
 * not changed is not in the body, and the end date is cleared with an
 * explicit `null`.
 */
export function SeriesFormDialog({ open, onOpenChange, series }: SeriesFormDialogProps) {
  const seriesQuery = useRecurrenceSeries(open && series ? series.uid : undefined);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className={cn(DIALOG_BOUND, "sm:max-w-2xl")}>
        <DialogHeader>
          <DialogTitle>Edit series</DialogTitle>
          <DialogDescription>
            The change is applied to the open occurrences of the series. The completed history is not
            changed.
          </DialogDescription>
        </DialogHeader>

        {seriesQuery.isPending ? <TextSkeleton lines={2} /> : null}

        {seriesQuery.data ? (
          <SeriesFormBody
            key={seriesQuery.data.uid}
            series={seriesQuery.data}
            onDone={() => onOpenChange(false)}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
