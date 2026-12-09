import { useEffect, useMemo, useState } from "react";
import { Plus } from "lucide-react";
import { useSearchParams } from "react-router-dom";

import { useProjectList } from "@/api/queries";
import { PageHeader } from "@/components/PageHeader";
import { ProjectFormDialog } from "@/components/ProjectFormDialog";
import { ProjectTable } from "@/components/projects/ProjectTable";
import { SearchField } from "@/components/filters/SearchField";
import { Button } from "@/components/ui/button";
import { pageFromSearchParams, pageToOffset } from "@/lib/filters";
import { GROUP_NONE, groupFromSearchParams, groupToSearchParams } from "@/lib/grouping";
import { DEFAULT_LIMIT, sortFromSearchParams, sortToSearchParams, type SortSpec } from "@/lib/query-params";
import { PROJECT_STATUSES, statusLabel } from "@/lib/status";
import { viewChoiceFromSearchParams, viewChoiceToSearchParams, type ViewChoice } from "@/lib/view-mode";

/**
 * The projects page.
 *
 * The list is server-driven: the status filter, the text filter and
 * the page live in the URL, so a filtered list is shareable.
 *
 * The projects are cards by default: a project is a name and a story,
 * and the card carries them. The table is there for the reader who
 * wants to scan the columns.
 */

/** The page size of the list. */
const PAGE_SIZE = DEFAULT_LIMIT;

/**
 * The column the rows are grouped by when the reader has not chosen.
 *
 * The status is the column the list is read by: the projects that
 * need action and the projects being worked on.
 */
const DEFAULT_GROUP = "status";

/**
 * The sort the list starts with.
 *
 * The name, ascending: the list is a reading list, and the reader
 * finds a project by its name.
 */
const DEFAULT_SORT: SortSpec[] = [{ field: "name", direction: "asc" }];

/**
 * The projects page.
 */
export function Projects() {
  const [searchParams, setSearchParams] = useSearchParams();
  const params = searchParams;
  const [creating, setCreating] = useState(false);

  const status = params.get("status") ?? "";
  const q = params.get("q") ?? "";
  const page = pageFromSearchParams(params);
  const sort = sortFromSearchParams(params);
  const groupBy = groupFromSearchParams(params) ?? DEFAULT_GROUP;
  // The projects are cards unless the reader asks for the table.
  const view = viewChoiceFromSearchParams(params) ?? "cards";

  const hasSort = params.getAll("sort").length > 0;
  const hasGroup = params.has("group");

  // The URL always says what the list is showing: the default sort
  // and the default group are written into it on the first render,
  // with a replace, so the history keeps one entry.
  useEffect(() => {
    if (hasSort && hasGroup) return;
    const next = new URLSearchParams(params);
    if (!hasSort) next.set("sort", `${DEFAULT_SORT[0]?.field}:${DEFAULT_SORT[0]?.direction}`);

    if (!hasGroup) next.set("group", DEFAULT_GROUP);
    setSearchParams(next, { replace: true });
  }, [hasSort, hasGroup, params, setSearchParams]);

  const effectiveSort = hasSort ? sort : DEFAULT_SORT;

  const query = useProjectList({
    limit: PAGE_SIZE,
    offset: pageToOffset(page, PAGE_SIZE),
    sort: effectiveSort,
    status: status === "" ? undefined : [status],
    q: q === "" ? undefined : q,
  });

  const projects = useMemo(() => query.data?.items ?? [], [query.data]);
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
      if (next === "") params.delete("status");
      else params.set("status", next);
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

  return (
    <div className="space-y-6">
      <PageHeader
        title="Projects"
        caption="Long-term goals and project-specific task groups."
        actions={
          <Button type="button" onClick={() => setCreating(true)}>
            <Plus aria-hidden="true" className="size-4" />
            New project
          </Button>
        }
      />

      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-label font-semibold tracking-wide text-ink-muted uppercase">Status</span>
          <Button
            type="button"
            size="sm"
            variant={status === "" ? "default" : "outline"}
            onClick={() => setStatus("")}
          >
            All
          </Button>
          {PROJECT_STATUSES.map((value) => (
            <Button
              key={value}
              type="button"
              size="sm"
              variant={status === value ? "default" : "outline"}
              onClick={() => setStatus(value)}
            >
              {statusLabel(value)}
            </Button>
          ))}
        </div>

        <SearchField
          id="projects-search"
          value={q}
          onCommit={onSearch}
          placeholder="Name or description"
          className="max-w-sm"
        />
      </div>

      <ProjectTable
        rows={projects}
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
      />

      <ProjectFormDialog open={creating} onOpenChange={setCreating} />
    </div>
  );
}
