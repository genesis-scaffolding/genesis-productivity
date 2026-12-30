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
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Field, FieldContent, FieldLabel } from "@/components/ui/field";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { TextSkeleton } from "@/components/LoadingStates";
import { useToast } from "@/providers/toast-provider";
import { DIALOG_BOUND } from "@/components/dialog-bounds";
import { cn } from "@/lib/utils";

const FREQUENCIES: RecurrenceFrequency[] = ["daily", "weekly", "monthly", "yearly"];
const ANCHORS: RecurrenceAnchor[] = ["assigned_date", "hard_deadline", "scheduled_start"];

/**
 * The value of the project select when the series has no project.
 *
 * A select cannot carry an empty value, so the "(none)" choice has a
 * value of its own and the empty value is what the field stores. The
 * value is the app's unset sentinel, the one the bulk field uses: a
 * project's uid is generated, so nothing can collide with it.
 */
const NO_PROJECT = "__unset__";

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
      <Field>
        <FieldLabel htmlFor="series-title">Title</FieldLabel>
        <Input id="series-title" value={title} onChange={(event) => setTitle(event.target.value)} />
      </Field>

      <Field>
        <FieldLabel htmlFor="series-description">Description</FieldLabel>
        <Textarea
          id="series-description"
          rows={3}
          value={description}
          onChange={(event) => setDescription(event.target.value)}
        />
      </Field>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field>
          <FieldLabel htmlFor="series-project">Project</FieldLabel>
          <Select
            value={projectId === "" ? NO_PROJECT : projectId}
            onValueChange={(value) => setProjectId(value === NO_PROJECT ? "" : value)}
          >
            <SelectTrigger id="series-project" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={NO_PROJECT}>(none)</SelectItem>
              {projects.map((project) => (
                <SelectItem key={project.uid} value={project.uid}>
                  {project.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field>
          <FieldLabel htmlFor="series-priority">Priority</FieldLabel>
          <Input
            id="series-priority"
            type="number"
            min={1}
            max={9}
            value={priority}
            onChange={(event) => setPriority(Number(event.target.value))}
          />
        </Field>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Field>
          <FieldLabel htmlFor="series-frequency">Repeats</FieldLabel>
          <Select
            value={frequency}
            onValueChange={(value) => setFrequency(value as RecurrenceFrequency)}
          >
            <SelectTrigger id="series-frequency" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {FREQUENCIES.map((value) => (
                <SelectItem key={value} value={value}>
                  {value}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field>
          <FieldLabel htmlFor="series-interval">Every</FieldLabel>
          <Input
            id="series-interval"
            type="number"
            min={1}
            max={52}
            value={interval}
            onChange={(event) => setInterval(Number(event.target.value))}
          />
        </Field>
        <Field>
          <FieldLabel htmlFor="series-anchor">Anchor</FieldLabel>
          <Select value={anchor} onValueChange={(value) => setAnchor(value as RecurrenceAnchor)}>
            <SelectTrigger id="series-anchor" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {ANCHORS.map((value) => (
                <SelectItem key={value} value={value}>
                  {value.replace("_", " ")}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field>
          <FieldLabel htmlFor="series-start">Start date</FieldLabel>
          <Input
            id="series-start"
            type="date"
            value={startDate}
            onChange={(event) => setStartDate(event.target.value)}
          />
        </Field>
        <Field>
          <FieldLabel htmlFor="series-end">End date</FieldLabel>
          <Input
            id="series-end"
            type="date"
            value={endDate}
            disabled={noEndDate}
            onChange={(event) => setEndDate(event.target.value)}
          />
          <Field orientation="horizontal">
            <Checkbox
              id="series-no-end-date"
              checked={noEndDate}
              onCheckedChange={(checked) => setNoEndDate(checked === true)}
            />
            <FieldContent>
              <FieldLabel htmlFor="series-no-end-date" className="text-body text-ink-muted">
                No end date
              </FieldLabel>
            </FieldContent>
          </Field>
        </Field>
      </div>

      <Field>
        <FieldLabel htmlFor="series-horizon">Future occurrences to keep ready</FieldLabel>
        <Input
          id="series-horizon"
          type="number"
          min={1}
          max={100}
          value={horizon}
          onChange={(event) => setHorizon(Number(event.target.value))}
        />
      </Field>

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
