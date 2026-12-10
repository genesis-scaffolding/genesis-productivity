import { useEffect, useMemo } from "react";
import { useLocation, useSearchParams } from "react-router-dom";

import { useProjects, useRecurrenceSeriesList } from "@/api/queries";
import { SearchField } from "@/components/filters/SearchField";
import { PageHeader } from "@/components/PageHeader";
import { SeriesTable } from "@/components/series/SeriesTable";
import { Button } from "@/components/ui/button";
import { pageFromSearchParams, pageToOffset } from "@/lib/filters";
import { GROUP_NONE, groupFromSearchParams, groupToSearchParams } from "@/lib/grouping";
import { DEFAULT_LIMIT, sortFromSearchParams, sortToSearchParams, type SortSpec } from "@/lib/query-params";
import { SERIES_STATUSES, seriesStatusLabel } from "@/lib/series";
import { viewChoiceFromSearchParams, viewChoiceToSearchParams, type ViewChoice } from "@/lib/view-mode";

/**
 * The series page.
 *
 * The list is server-driven: the status filter, the text filter and
 * the page live in the URL, so a filtered list is shareable.
 *
 * The series are the running tasks: the tasks that come back. Only
 * the active ones are shown unless the reader asks for the others.
 */

/** The page size of the list. */
const PAGE_SIZE = DEFAULT_LIMIT;

/** The status the list starts with: the series that still run. */
const DEFAULT_STATUS = "active";

/** The value of "every status". */
const ALL_STATUSES = "all";

/**
 * The column the rows are grouped by when the reader has not chosen.
 *
 * The repeats are the column the list is read by: the weekly series,
 * the monthly ones.
 */
const DEFAULT_GROUP = "repeats";

/**
 * The sort the list starts with.
 *
 * The active series first, then the next occurrence, then the title.
 * The reader is looking for the thing that is about to happen.
 */
const DEFAULT_SORT: SortSpec[] = [
  { field: "active", direction: "desc" },
  { field: "next_occurrence_date", direction: "asc" },
  { field: "title", direction: "asc" },
];

/**
 * The series page.
 */
export function Series() {
  const [searchParams, setSearchParams] = useSearchParams();
  const location = useLocation();
  const params = searchParams;

  const status = params.get("status") ?? DEFAULT_STATUS;
  const everyStatus = status === ALL_STATUSES;
  const q = params.get("q") ?? "";
  const page = pageFromSearchParams(params);
  const sort = sortFromSearchParams(params);
  const groupBy = groupFromSearchParams(params) ?? DEFAULT_GROUP;
  // The series are drawn as the room allows: a table when the table
  // has the room for its columns, cards when it does not.
  const view = viewChoiceFromSearchParams(params) ?? "auto";

  const hasSort = params.getAll("sort").length > 0;
  const hasGroup = params.has("group");
  const hasStatus = params.has("status");

  // The URL always says what the list is showing: the default sort,
  // the default group and the default status are written into it on
  // the first render, with a replace, so the history keeps one entry.
  //
  // The status is written into the URL because "every status" is a
  // value of its own: a URL without a status would mean the default
  // status, and the reader's choice of every status would not
  // survive a reload.
  useEffect(() => {
    if (hasSort && hasGroup && hasStatus) return;
    const next = new URLSearchParams(params);
    if (!hasSort) {
      for (const level of DEFAULT_SORT) {
        next.append("sort", `${level.field}:${level.direction}`);
      }
    }
    if (!hasGroup) next.set("group", DEFAULT_GROUP);
    if (!hasStatus) next.set("status", DEFAULT_STATUS);
    setSearchParams(next, { replace: true });
  }, [hasSort, hasGroup, hasStatus, params, setSearchParams]);

  const effectiveSort = hasSort ? sort : DEFAULT_SORT;

  const query = useRecurrenceSeriesList({
    limit: PAGE_SIZE,
    offset: pageToOffset(page, PAGE_SIZE),
    sort: effectiveSort,
    status: everyStatus ? undefined : [status],
    q: q === "" ? undefined : q,
  });

  const projectsQuery = useProjects();
  const projects = useMemo(() => projectsQuery.data?.items ?? [], [projectsQuery.data]);

  const rows = useMemo(() => query.data?.items ?? [], [query.data]);
  const total = query.data?.total ?? 0;

  function onSearch(next: string) {
    const updated = new URLSearchParams(params);
    if (next === "") updated.delete("q");
    else updated.set("q", next);
    updated.delete("page");
    setSearchParams(updated);
  }

  function writeParams(update: (next: URLSearchParams) => void) {
    const next = new URLSearchParams(params);
    update(next);
    next.delete("page");
    setSearchParams(next);
  }

  function setStatus(next: string) {
    writeParams((params) => {
      params.set("status", next === ALL_STATUSES ? ALL_STATUSES : next);
    });
  }

  function setSort(next: SortSpec[]) {
    // The sort changes which rows the list shows, so the page goes
    // back to the first one.
    const updated = sortToSearchParams(next, params);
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
    setSearchParams(viewChoiceToSearchParams(next, params));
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
    setSearchParams(groupToSearchParams(next ?? GROUP_NONE, params));
  }

  function goToPage(page: number) {
    const updated = new URLSearchParams(params);
    if (page <= 1) updated.delete("page");
    else updated.set("page", String(page));
    setSearchParams(updated);
  }

  function taskHref(uid: string) {
    const returnTo = `${location.pathname}${location.search}`;
    return `/tasks/${encodeURIComponent(uid)}?returnTo=${encodeURIComponent(returnTo)}`;
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Series"
        caption="The running tasks: the rules that bring them back."
      />

      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-label font-semibold tracking-wide text-ink-muted uppercase">Status</span>
          <Button
            type="button"
            size="sm"
            variant={everyStatus ? "default" : "outline"}
            onClick={() => setStatus(ALL_STATUSES)}
          >
            All
          </Button>
          {SERIES_STATUSES.map((value) => (
            <Button
              key={value}
              type="button"
              size="sm"
              variant={status === value ? "default" : "outline"}
              onClick={() => setStatus(value)}
            >
              {seriesStatusLabel(value)}
            </Button>
          ))}
        </div>

        <SearchField
          id="series-search"
          value={q}
          onCommit={onSearch}
          placeholder="Title"
          className="max-w-sm"
        />
      </div>

      <SeriesTable
        rows={rows}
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
        taskHref={taskHref}
      />
    </div>
  );
}
