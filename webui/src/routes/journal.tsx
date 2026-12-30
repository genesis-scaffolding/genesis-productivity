import { useEffect, useMemo, useRef, useState } from "react";
import { Plus, StickyNote } from "lucide-react";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";

import { useJournalList, useJournalPeriod, useProjects } from "@/api/queries";
import { JournalEditor } from "@/components/JournalEditor";
import { JournalTable } from "@/components/journal/JournalTable";
import { EmptyState } from "@/components/EmptyState";
import { MenuButton, type MenuButtonItem } from "@/components/MenuButton";
import { PageHeader } from "@/components/PageHeader";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { journalFiltersFromSearchParams, pageFromSearchParams, pageToOffset } from "@/lib/filters";
import { todayIsoDate } from "@/lib/format";
import { GROUP_NONE, groupFromSearchParams, groupToSearchParams } from "@/lib/grouping";
import { journalPeriodTarget, journalTypeLabel, type PeriodicJournalType } from "@/lib/journal";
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
 * The new entry menu is the one place the page asks the API about the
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

/**
 * The types the `?new` parameter accepts.
 *
 * The free form entry and the four entries that own a period. A
 * value that is not one of them opens nothing: the parameter is a
 * link, and a hand edited link must not break the page.
 */
const NEW_ENTRY_TYPES = ["misc", "daily", "weekly", "monthly", "yearly"] as const;

/**
 * The types the `?period` parameter accepts.
 *
 * The four period kinds of the quick action menu (ADR-057): the
 * entry that owns the period opens when there is one, and the
 * create dialog opens for that type and date when there is not.
 * The briefing is not one of them: the menu does not offer it, and
 * a hand edited link must not break the page.
 */
const PERIOD_PARAM_TYPES = ["daily", "weekly", "monthly", "yearly"] as const;

/** One entry to write: its type and its date. */
interface NewEntry {
  type: PeriodicJournalType | "misc";
  date: string;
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

  const [localCreating, setLocalCreating] = useState<NewEntry | null>(null);
  // The menu is the only thing that reads the period answers, so
  // the four queries fetch on menu open, not on mount. A linkable
  // parameter (`?new`, `?period`) asks for one period directly, so
  // that one fetches without waiting for the menu.
  const [menuOpen, setMenuOpen] = useState(false);
  const newParam = searchParams.get("new");
  const periodParam = searchParams.get("period");
  const periodEnabled = menuOpen || newParam !== null || periodParam !== null;

  // The period query, one per menu item that owns a period. Each
  // answers the entry that owns the current period, so the menu can
  // open it when it exists and write it when it does not (the rule
  // the Today row had before it became a menu).
  const dailyPeriod = useJournalPeriod("daily", undefined, { enabled: periodEnabled });
  const weeklyPeriod = useJournalPeriod("weekly", undefined, { enabled: periodEnabled });
  const monthlyPeriod = useJournalPeriod("monthly", undefined, { enabled: periodEnabled });
  const yearlyPeriod = useJournalPeriod("yearly", undefined, { enabled: periodEnabled });

  // The create dialog's open state is linkable: the `?new` parameter
  // asks for a new entry of that type, the way `?start` opens the
  // focus page's start dialog (ADR-055). The phone's quick add tray
  // points at it.
  //
  // The parameter is removed when the dialog closes, so the browser
  // back button closes the dialog and a later visit does not find it
  // open.
  const newType = NEW_ENTRY_TYPES.find((type) => type === newParam) ?? null;
  const periods: Record<string, ReturnType<typeof useJournalPeriod>> = {
    daily: dailyPeriod,
    weekly: weeklyPeriod,
    monthly: monthlyPeriod,
    yearly: yearlyPeriod,
  };
  // The entry the parameter asks for. A free form entry is dated
  // today; a period entry is dated by the period rule, which is the
  // API's. While the period has not answered, the parameter asks for
  // nothing yet: the dialog does not open on a date the browser
  // guessed. The `?period` parameter below resolves the same answer
  // with the one resolver and navigates or opens the dialog.
  const paramPeriod = newType === null || newType === "misc" ? undefined : periods[newType];
  const paramCreating: NewEntry | null = newType
    ? newType === "misc"
      ? { type: "misc", date: todayIsoDate() }
      : paramPeriod?.isFetched
        ? { type: newType, date: paramPeriod.data?.date ?? todayIsoDate() }
        : null
    : null;
  function closeCreating() {
    setLocalCreating(null);
    if (!searchParams.has("new") && !searchParams.has("period")) return;
    const params = new URLSearchParams(searchParams);
    params.delete("new");
    params.delete("period");
    setSearchParams(params, { replace: true });
  }

  // One menu item for a period entry: open it when it owns the
  // period, write it when it does not. The resolution is the one
  // pure resolver of `lib/journal.ts`, the same one the `?period`
  // parameter uses, so the two cannot disagree (plan round 3,
  // section 6.3).
  function periodItem(type: PeriodicJournalType, period: ReturnType<typeof useJournalPeriod>): MenuButtonItem {
    return {
      id: type,
      label: `${journalTypeLabel(type)} Journal`,
      onSelect: () => {
        const target = journalPeriodTarget(type, period.data, todayIsoDate());
        if (target.kind === "open") {
          navigate(`/journal/${encodeURIComponent(target.uid)}`);
        } else {
          setLocalCreating({ type: target.type, date: target.date });
        }
      },
    };
  }

  // The period parameter: the four period kinds of the quick action
  // menu (ADR-057). The period's answer is server state, so the
  // page waits for it, the way the `?new` parameter waits for the
  // period's date. Then the one resolver says what happens: the
  // entry that owns the period opens when there is one, and the
  // create dialog opens for that type and date when there is not.
  //
  // The parameter is removed with a replace before the navigation,
  // so the back button does not land on a page that would navigate
  // again; for the create target, it is removed when the dialog
  // closes, the rule the `?new` parameter already follows.
  const periodType = PERIOD_PARAM_TYPES.find((type) => type === periodParam) ?? null;
  const periodQuery = periodType === null ? undefined : periods[periodType];
  const periodFetched = periodQuery?.isFetched ?? false;
  const periodAnswer = periodQuery?.data;
  // The resolved target, derived: the parameter is the question, the
  // period's answer is the fact, and the resolver is the one answer.
  // No state is set from it; the dialog opens because the parameter
  // says so, and the navigation is the one effect below.
  const periodTarget =
    periodType !== null && periodFetched
      ? journalPeriodTarget(periodType, periodAnswer, todayIsoDate())
      : null;
  const periodCreating: NewEntry | null =
    periodTarget !== null && periodTarget.kind === "create"
      ? { type: periodTarget.type, date: periodTarget.date }
      : null;
  // The dialog is open when the page's own menu opened it, when the
  // `?new` parameter asks for it, or when the `?period` parameter
  // resolved to a create.
  const creating = localCreating ?? periodCreating ?? paramCreating;

  // The open target navigates: the parameter is removed with a
  // replace first, so the back button does not land on a page that
  // would navigate again. The effect is the boundary between the
  // link and the router; the dialog above needs no effect, because
  // its open state is the parameter's own.
  const handledPeriod = useRef<string | null>(null);
  useEffect(() => {
    if (periodTarget === null || periodTarget.kind !== "open") {
      // The parameter is gone, was never there, the period has not
      // answered, or the answer is a create: the next visit with the
      // same value acts on it again.
      handledPeriod.current = null;
      return;
    }
    if (handledPeriod.current === periodParam) return;
    handledPeriod.current = periodParam;
    const params = new URLSearchParams(searchParams);
    params.delete("period");
    setSearchParams(params, { replace: true });
    navigate(`/journal/${encodeURIComponent(periodTarget.uid)}`);
  }, [periodTarget, periodParam, searchParams, setSearchParams, navigate]);

  // The new entry menu: a note is a free entry (the misc type),
  // each period entry opens or writes the current period.
  const newEntryItems: MenuButtonItem[] = [
    { id: "note", label: "Note", icon: <StickyNote aria-hidden="true" className="size-4" />, onSelect: () => setLocalCreating({ type: "misc", date: todayIsoDate() }) },
    periodItem("daily", dailyPeriod),
    periodItem("weekly", weeklyPeriod),
    periodItem("monthly", monthlyPeriod),
    periodItem("yearly", yearlyPeriod),
  ];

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
  // The count is undefined until the query answers: a zero would
  // say "there is nothing", and the browser does not know that yet.
  const total = query.data?.total;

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

  function setTypes(types: string[]) {
    writeParams((params) => {
      params.delete("type");
      for (const value of types) params.append("type", value);
    });
  }

  function setProject(next: string) {
    writeParams((params) => {
      if (next === "" || next === ALL_PROJECTS) params.delete("project");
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
          <MenuButton
            label="New entry"
            icon={<Plus aria-hidden="true" className="size-4" />}
            items={newEntryItems}
            onOpenChange={setMenuOpen}
          />
        }
      />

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
        search={{ value: filters.q, onCommit: handleSearch, placeholder: "Title or content" }}
        typeFilter={{ types: filters.type, onTypesChange: setTypes }}
        // The panel's "every project" is the empty value; the URL
        // says it as "all", so the two are translated here.
        projectFilter={{
          project: project === ALL_PROJECTS ? "" : project,
          onProjectChange: setProject,
        }}
        emptyState={
          <EmptyState
            title="No journal entries yet"
            description="Write your first entry. A daily entry is a good default."
            action={
              <Button type="button" onClick={() => setLocalCreating({ type: "daily", date: todayIsoDate() })}>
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
          if (!open) closeCreating();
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
                closeCreating();
                navigate(`/journal/${encodeURIComponent(entry.uid)}`);
              }}
              onCancel={() => closeCreating()}
            />
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}
