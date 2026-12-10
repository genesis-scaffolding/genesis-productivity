import { useEffect, useMemo, useState } from "react";
import { Plus } from "lucide-react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";

import { useJournalList, useJournalPeriod, useProjects } from "@/api/queries";
import { SearchField } from "@/components/filters/SearchField";
import { JournalEditor } from "@/components/JournalEditor";
import { JournalTable } from "@/components/journal/JournalTable";
import { EmptyState } from "@/components/EmptyState";
import { PageHeader } from "@/components/PageHeader";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { journalFiltersFromSearchParams, pageFromSearchParams, pageToOffset } from "@/lib/filters";
import { todayIsoDate } from "@/lib/format";
import { GROUP_NONE, groupFromSearchParams, groupToSearchParams } from "@/lib/grouping";
import { JOURNAL_ENTRY_TYPES, journalTypeLabel, PERIODIC_JOURNAL_TYPES, type PeriodicJournalType } from "@/lib/journal";
import { DEFAULT_LIMIT, sortFromSearchParams, sortToSearchParams, type SortSpec } from "@/lib/query-params";
import { DIALOG_BOUND } from "@/components/dialog-bounds";
import { viewChoiceFromSearchParams, viewChoiceToSearchParams, type ViewChoice } from "@/lib/view-mode";
import { cn } from "@/lib/utils";

/**
 * The journal list.
 *
 * The list is server-driven: the type filter (a multi-select), the
 * project filter, the text filter and the page live in the URL, so a
 * filtered list is shareable. The entries are links: every entry has
 * its own URL (`/journal/<uid>`).
 *
 * The "Today" row is the one place the page asks the API about the
 * current period: `GET /api/v1/productivity/journals/period` answers
 * which entry owns the period, and the period rule (the Monday of the
 * week, the first of the month, January 1) is the API's, not the
 * browser's.
 */

/** The page size of the list. */
const PAGE_SIZE = DEFAULT_LIMIT;

/** The marker of "every project". */
const ALL_PROJECTS = "all";

/**
 * The column the rows are grouped by when the reader has not chosen.
 *
 * The type is the column the list is read by: the daily entries, the
 * weekly ones, the notes about one project.
 */
const DEFAULT_GROUP = "type";

/**
 * The sort the list starts with.
 *
 * The date, newest first: the journal is read backwards, from today.
 */
const DEFAULT_SORT: SortSpec[] = [{ field: "date", direction: "desc" }];

interface TodayEntryProps {
  /** The periodic type of the button. */
  type: PeriodicJournalType;
  /** Called when the period has no entry yet. */
  onWrite: (type: PeriodicJournalType, date: string) => void;
}

/**
 * One button of the "Today" row.
 *
 * The period query is the API's: it answers the entry that owns the
 * current period, and `null` when there is none.
 */
function TodayEntry({ type, onWrite }: TodayEntryProps) {
  const period = useJournalPeriod(type);
  const entry = period.data?.entry;
  const label = journalTypeLabel(type);

  if (period.isPending) {
    return <Skeleton className="h-8 w-full" />;
  }

  if (entry) {
    return (
      <Button variant="outline" className="w-full" asChild>
        <Link to={`/journal/${encodeURIComponent(entry.uid)}`}>Open {label}</Link>
      </Button>
    );
  }

  return (
    <Button
      variant="outline"
      className="w-full"
      onClick={() => onWrite(type, period.data?.date ?? todayIsoDate())}
    >
      Write {label}
    </Button>
  );
}

/**
 * The journal page.
 */
export function Journal() {
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const location = useLocation();

  const filters = journalFiltersFromSearchParams(searchParams);
  const page = pageFromSearchParams(searchParams);
  const project = searchParams.get("project") ?? ALL_PROJECTS;
  const sort = sortFromSearchParams(searchParams);
  const groupBy = groupFromSearchParams(searchParams) ?? DEFAULT_GROUP;
  // The journal is drawn as the room allows: a table when the table
  // has the room for its columns, cards when it does not.
  const view = viewChoiceFromSearchParams(searchParams) ?? "auto";

  const hasSort = searchParams.getAll("sort").length > 0;
  const hasGroup = searchParams.has("group");

  // The URL always says what the list is showing: the default sort
  // and the default group are written into it on the first render,
  // with a replace, so the history keeps one entry.
  useEffect(() => {
    if (hasSort && hasGroup) return;
    const next = new URLSearchParams(searchParams);
    if (!hasSort) next.set("sort", `${DEFAULT_SORT[0]?.field}:${DEFAULT_SORT[0]?.direction}`);
    if (!hasGroup) next.set("group", DEFAULT_GROUP);
    setSearchParams(next, { replace: true });
  }, [hasSort, hasGroup, searchParams, setSearchParams]);

  const effectiveSort = hasSort ? sort : DEFAULT_SORT;

  const [creating, setCreating] = useState<{ type: PeriodicJournalType; date: string } | null>(null);

  const query = useJournalList({
    limit: PAGE_SIZE,
    offset: pageToOffset(page, PAGE_SIZE),
    sort: effectiveSort,
    type: filters.type.length > 0 ? filters.type : undefined,
    project_id: project === ALL_PROJECTS ? undefined : project,
    q: filters.q === "" ? undefined : filters.q,
  });

  const projectsQuery = useProjects();
  const projects = useMemo(() => projectsQuery.data?.items ?? [], [projectsQuery.data]);

  const entries = useMemo(() => query.data?.items ?? [], [query.data]);
  const total = query.data?.total ?? 0;

  // Where the back link of an entry points to: the list, with its
  // filters.
  const returnTo = `${location.pathname}${location.search}`;

  function writeParams(update: (next: URLSearchParams) => void, keepPage = false) {
    const next = new URLSearchParams(searchParams);
    update(next);
    if (!keepPage) next.delete("page");
    setSearchParams(next);
  }

  // The debounced search text becomes the URL's `q`.
  function handleSearch(value: string) {
    writeParams((params) => {
      if (value === "") params.delete("q");
      else params.set("q", value);
    });
  }

  function toggleType(type: string) {
    writeParams((params) => {
      params.delete("type");
      const next = filters.type.includes(type)
        ? filters.type.filter((value) => value !== type)
        : [...filters.type, type];
      for (const value of next) params.append("type", value);
    });
  }

  function setProject(next: string) {
    writeParams((params) => {
      if (next === ALL_PROJECTS) params.delete("project");
      else params.set("project", next);
    });
  }

  function setSort(next: SortSpec[]) {
    // The sort changes which rows the list shows, so the page goes
    // back to the first one.
    const updated = sortToSearchParams(next, searchParams);
    updated.delete("page");
    setSearchParams(updated);
  }

  /**
   * The way the list is drawn.
   *
   * The choice lives in the URL, beside the sort and the filters, so
   * a link to the list carries the way it was drawn. The page keeps
   * the page number: the way the list is drawn does not change which
   * rows it shows.
   */
  function setView(next: ViewChoice) {
    setSearchParams(viewChoiceToSearchParams(next, searchParams));
  }

  /**
   * The way the rows are grouped.
   *
   * The grouping lives in the URL, beside the sort and the filters,
   * so a link to the list carries the way it was grouped.
   */
  function setGroupBy(next: string | null) {
    // The choice of no grouping is a value of its own: the absence of
    // a group is the list's own default.
    setSearchParams(groupToSearchParams(next ?? GROUP_NONE, searchParams));
  }

  function goToPage(next: number) {
    writeParams(
      (params) => {
        if (next <= 1) params.delete("page");
        else params.set("page", String(next));
      },
      true,
    );
  }

  function entryHref(uid: string) {
    return `/journal/${encodeURIComponent(uid)}?returnTo=${encodeURIComponent(returnTo)}`;
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Journal"
        caption="Reflect on your progress and plan your future."
        actions={
          <Button type="button" onClick={() => setCreating({ type: "daily", date: todayIsoDate() })}>
            <Plus aria-hidden="true" className="size-4" />
            New entry
          </Button>
        }
      />

      <section className="space-y-3">
        <div>
          <h3 className="text-lead font-semibold text-ink">Today</h3>
          <p className="text-body text-ink-muted">
            Jump straight to the entry that owns the current period.
          </p>
        </div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
          {PERIODIC_JOURNAL_TYPES.map((type) => (
            <TodayEntry
              key={type}
              type={type}
              onWrite={(next, date) => setCreating({ type: next, date })}
            />
          ))}
        </div>
      </section>

      <section className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-label font-semibold tracking-wide text-ink-muted uppercase">Type</span>
          <Button
            type="button"
            size="sm"
            variant={filters.type.length === 0 ? "default" : "outline"}
            onClick={() =>
              writeParams((params) => {
                params.delete("type");
              })
            }
          >
            All
          </Button>
          {JOURNAL_ENTRY_TYPES.map((value) => (
            <Button
              key={value}
              type="button"
              size="sm"
              variant={filters.type.includes(value) ? "default" : "outline"}
              onClick={() => toggleType(value)}
            >
              {journalTypeLabel(value)}
            </Button>
          ))}
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <SearchField
            id="journal-search"
            value={filters.q}
            onCommit={handleSearch}
            placeholder="Title or content"
          />

          <div className="space-y-1.5">
            <Label htmlFor="journal-project">Project</Label>
            <Select value={project} onValueChange={setProject}>
              <SelectTrigger id="journal-project">
                <SelectValue placeholder="Every project" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL_PROJECTS}>Every project</SelectItem>
                {projects.map((item) => (
                  <SelectItem key={item.uid} value={item.uid}>
                    {item.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
      </section>

      <JournalTable
        rows={entries}
        projects={projects}
        loading={query.isPending}
        total={total}
        page={page}
        pageSize={PAGE_SIZE}
        onPageChange={goToPage}
        sort={effectiveSort}
        onSortChange={setSort}
        view={view}
        onViewChange={setView}
        groupBy={groupBy}
        onGroupByChange={setGroupBy}
        openHref={(entry) => entryHref(entry.uid)}
        emptyState={
          <EmptyState
            title="No journal entries yet"
            description="Write your first entry. A daily entry is a good default."
            action={
              <Button type="button" onClick={() => setCreating({ type: "daily", date: todayIsoDate() })}>
                <Plus aria-hidden="true" className="size-4" />
                New entry
              </Button>
            }
          />
        }
      />

      <Dialog
        open={creating !== null}
        onOpenChange={(open) => {
          if (!open) setCreating(null);
        }}
      >
        <DialogContent className={cn(DIALOG_BOUND, "max-w-3xl")}>
          <DialogHeader>
            <DialogTitle>New journal entry</DialogTitle>
            <DialogDescription>
              The date is set when the entry is created. The content is markdown.
            </DialogDescription>
          </DialogHeader>
          {creating ? (
            <JournalEditor
              defaultType={creating.type}
              defaultDate={creating.date}
              onSaved={(entry) => {
                setCreating(null);
                navigate(`/journal/${encodeURIComponent(entry.uid)}`);
              }}
              onCancel={() => setCreating(null)}
            />
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}
