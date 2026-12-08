import { useEffect, useMemo, useRef, useState } from "react";
import { Plus, Search } from "lucide-react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";

import { useJournalList, useJournalPeriod, useProjects } from "@/api/queries";
import { JournalEditor } from "@/components/JournalEditor";
import { JournalEntryCard } from "@/components/JournalEntryCard";
import { EmptyState } from "@/components/EmptyState";
import { PageHeader } from "@/components/PageHeader";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { journalFiltersFromSearchParams, pageFromSearchParams, pageToOffset } from "@/lib/filters";
import { todayIsoDate } from "@/lib/format";
import { JOURNAL_ENTRY_TYPES, journalTypeLabel, PERIODIC_JOURNAL_TYPES, type PeriodicJournalType } from "@/lib/journal";
import { DEFAULT_LIMIT } from "@/lib/query-params";
import { DIALOG_BOUND } from "@/components/dialog-bounds";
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

  const [creating, setCreating] = useState<{ type: PeriodicJournalType; date: string } | null>(null);

  // The search box is uncontrolled: the text belongs to the user while
  // they type, and the URL owns the filter. The effect adopts a value
  // the URL was given from outside (the back button, a shared link).
  const searchRef = useRef<HTMLInputElement>(null);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    const input = searchRef.current;
    if (input && input.value !== filters.q) input.value = filters.q;
  }, [filters.q]);

  useEffect(
    () => () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    },
    [],
  );

  const query = useJournalList({
    limit: PAGE_SIZE,
    offset: pageToOffset(page, PAGE_SIZE),
    sort: [{ field: "date", direction: "desc" }],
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

  function writeParams(update: (next: URLSearchParams) => void) {
    const next = new URLSearchParams(searchParams);
    update(next);
    next.delete("page");
    setSearchParams(next);
  }

  // The debounced search text becomes the URL's `q`.
  function handleSearch(value: string) {
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => {
      writeParams((params) => {
        if (value === "") params.delete("q");
        else params.set("q", value);
      });
    }, 300);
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

  function goToPage(next: number) {
    const params = new URLSearchParams(searchParams);
    if (next <= 1) params.delete("page");
    else params.set("page", String(next));
    setSearchParams(params);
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
          <h3 className="text-sm font-semibold tracking-wide text-ink uppercase">Today</h3>
          <p className="text-sm text-ink-muted">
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
          <span className="text-xs font-semibold tracking-wide text-ink-muted uppercase">Type</span>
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
          <div className="space-y-1.5">
            <Label htmlFor="journal-search">Search</Label>
            <div className="relative">
              <Search aria-hidden="true" className="absolute top-2.5 left-2.5 size-4 text-ink-muted" />
              <Input
                id="journal-search"
                ref={searchRef}
                className="pl-8"
                defaultValue={filters.q}
                placeholder="Title or content"
                onChange={(event) => handleSearch(event.target.value)}
              />
            </div>
          </div>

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

      {entries.length === 0 && !query.isPending ? (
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
      ) : null}

      <div className="space-y-3">
        {entries.map((entry) => (
          <JournalEntryCard key={entry.uid} entry={entry} returnTo={returnTo} />
        ))}
      </div>

      {total > PAGE_SIZE ? (
        <div className="flex items-center justify-between gap-2 text-sm text-ink-muted">
          <span>
            Page {page} of {Math.max(1, Math.ceil(total / PAGE_SIZE))}
          </span>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={page <= 1}
              onClick={() => goToPage(page - 1)}
            >
              Previous
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={page >= Math.ceil(total / PAGE_SIZE)}
              onClick={() => goToPage(page + 1)}
            >
              Next
            </Button>
          </div>
        </div>
      ) : null}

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
