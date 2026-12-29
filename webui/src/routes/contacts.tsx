import { useEffect, useMemo, useState } from "react";
import { Plus } from "lucide-react";
import { useLocation, useSearchParams } from "react-router-dom";

import { useContactList } from "@/api/queries";
import { ContactsTable } from "@/components/contacts/ContactsTable";
import { ContactFormDialog } from "@/components/ContactFormDialog";
import { EmptyState } from "@/components/EmptyState";
import { PageHeader } from "@/components/PageHeader";
import { Button } from "@/components/ui/button";
import { pageFromSearchParams, pageToOffset } from "@/lib/filters";
import { GROUP_NONE, groupFromSearchParams, groupToSearchParams } from "@/lib/grouping";
import { DEFAULT_LIMIT, sortFromSearchParams, sortToSearchParams, type SortSpec } from "@/lib/query-params";
import { viewChoiceFromSearchParams, viewChoiceToSearchParams, type ViewChoice } from "@/lib/view-mode";

/**
 * The contacts list.
 *
 * The list is server-driven: the text filter, the sort and the page
 * live in the URL, so a filtered list is shareable and the back link
 * of a contact returns to the list with its filter intact.
 *
 * Every contact has its own URL (`/contacts/<uid>`), so a contact is
 * a link.
 */

/** The page size of the list. */
const PAGE_SIZE = DEFAULT_LIMIT;

/**
 * The column the rows are grouped by when the reader has not chosen.
 *
 * The organization is the column the list is read by: who somebody
 * works with.
 */
const DEFAULT_GROUP = "organization";

/**
 * The sort the list starts with.
 *
 * The name, ascending: the list is an address book, and the reader
 * finds a contact by their name.
 */
const DEFAULT_SORT: SortSpec[] = [{ field: "name", direction: "asc" }];

/**
 * The contacts page.
 */
export function Contacts() {
  const [searchParams, setSearchParams] = useSearchParams();
  const location = useLocation();

  const [localCreating, setLocalCreating] = useState(false);

  // The create dialog's open state is linkable: the `?new` parameter
  // asks for a new contact, the way the journal page's `?new` asks
  // for a new entry (ADR-055, ADR-057). The page keeps its own local
  // state for its own menu, and the two meet in one place: the
  // dialog is open when either says so, and closing clears whichever
  // opened it.
  const newParam = searchParams.get("new");
  const paramCreating = newParam === "1";
  const creating = localCreating || paramCreating;

  function closeCreating() {
    setLocalCreating(false);
    if (!searchParams.has("new")) return;
    const next = new URLSearchParams(searchParams);
    next.delete("new");
    setSearchParams(next, { replace: true });
  }

  const q = searchParams.get("q") ?? "";
  const page = pageFromSearchParams(searchParams);
  const sort = sortFromSearchParams(searchParams);
  const groupBy = groupFromSearchParams(searchParams) ?? DEFAULT_GROUP;
  // The contacts are drawn as the room allows: a table when the
  // table has the room for its columns, cards when it does not.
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

  const query = useContactList({
    limit: PAGE_SIZE,
    offset: pageToOffset(page, PAGE_SIZE),
    sort: effectiveSort,
    q: q === "" ? undefined : q,
  });

  const contacts = useMemo(() => query.data?.items ?? [], [query.data]);
  // The count is undefined until the query answers: a zero would
  // say "there is nothing", and the browser does not know that yet.
  const total = query.data?.total;

  // Where the back link of a contact points to: this list, with its
  // filter.
  const returnTo = `${location.pathname}${location.search}`;

  function onSearch(next: string) {
    const updated = new URLSearchParams(searchParams);
    if (next === "") updated.delete("q");
    else updated.set("q", next);
    updated.delete("page");
    setSearchParams(updated);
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
    const updated = new URLSearchParams(searchParams);
    if (next <= 1) updated.delete("page");
    else updated.set("page", String(next));
    setSearchParams(updated);
  }

  function contactHref(uid: string) {
    return `/contacts/${encodeURIComponent(uid)}?returnTo=${encodeURIComponent(returnTo)}`;
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Contacts"
        caption="People, organisations, and how to reach them."
        actions={
          <Button type="button" onClick={() => setLocalCreating(true)}>
            <Plus aria-hidden="true" className="size-4" />
            New contact
          </Button>
        }
      />

      <ContactsTable
        rows={contacts}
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
        openHref={(contact) => contactHref(contact.uid)}
        search={{
          value: q,
          onCommit: onSearch,
          placeholder: "Name, organization, nickname, or email",
        }}
        emptyState={
          <EmptyState
            title={q === "" ? "No contacts yet" : "No contact matches the search"}
            description={
              q === ""
                ? "Add your first contact to reach them from here."
                : "Try another name, organization or email."
            }
            action={
              q === "" ? (
                <Button type="button" onClick={() => setLocalCreating(true)}>
                  <Plus aria-hidden="true" className="size-4" />
                  New contact
                </Button>
              ) : undefined
            }
          />
        }
      />

      <ContactFormDialog open={creating} onOpenChange={(open) => { if (!open) closeCreating(); }} />
    </div>
  );
}
