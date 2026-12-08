import { useEffect, useMemo, useRef, useState } from "react";
import { Plus, Search } from "lucide-react";
import { useLocation, useSearchParams } from "react-router-dom";

import { ApiError } from "@/api/client";
import { useDeleteContact } from "@/api/mutations";
import { useContactList } from "@/api/queries";
import type { ContactOut } from "@/api/types";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { ContactCard } from "@/components/ContactCard";
import { ContactFormDialog } from "@/components/ContactFormDialog";
import { ContactTable } from "@/components/ContactTable";
import { EmptyState } from "@/components/EmptyState";
import { PageHeader } from "@/components/PageHeader";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { pageFromSearchParams, pageToOffset } from "@/lib/filters";
import { DEFAULT_LIMIT } from "@/lib/query-params";
import { useToast } from "@/providers/toast-provider";

/**
 * The contacts list.
 *
 * The list is server-driven: the text filter and the page live in the
 * URL, so a filtered list is shareable and the back link of a contact
 * returns to the list with its filter intact.
 *
 * Every contact has its own URL (`/contacts/<uid>`), so a contact is
 * a link and not a button that calls the router.
 */

/** The page size of the list. */
const PAGE_SIZE = DEFAULT_LIMIT;

/**
 * The contacts page.
 */
export function Contacts() {
  const [searchParams, setSearchParams] = useSearchParams();
  const location = useLocation();
  const toast = useToast();
  const deleteContact = useDeleteContact();

  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<ContactOut | null>(null);
  const [deleting, setDeleting] = useState<ContactOut | null>(null);

  const q = searchParams.get("q") ?? "";
  const page = pageFromSearchParams(searchParams);

  const query = useContactList({
    limit: PAGE_SIZE,
    offset: pageToOffset(page, PAGE_SIZE),
    sort: [{ field: "name", direction: "asc" }],
    q: q === "" ? undefined : q,
  });

  const contacts = useMemo(() => query.data?.items ?? [], [query.data]);
  const total = query.data?.total ?? 0;

  // Where the back link of a contact points to: this list, with its
  // filter.
  const returnTo = `${location.pathname}${location.search}`;

  // The search box is uncontrolled: the text belongs to the user
  // while they type, and the URL owns the filter. The effect adopts
  // a value the URL was given from outside (the back button, a
  // shared link).
  const searchRef = useRef<HTMLInputElement>(null);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    const input = searchRef.current;
    if (input && input.value !== q) input.value = q;
  }, [q]);

  useEffect(
    () => () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    },
    [],
  );

  function writeParams(update: (next: URLSearchParams) => void) {
    const next = new URLSearchParams(searchParams);
    update(next);
    next.delete("page");
    setSearchParams(next);
  }

  function handleSearch(value: string) {
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => {
      writeParams((params) => {
        if (value === "") params.delete("q");
        else params.set("q", value);
      });
    }, 300);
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
        title="Contacts"
        caption="People, organisations, and how to reach them."
        actions={
          <Button type="button" onClick={() => setCreating(true)}>
            <Plus aria-hidden="true" className="size-4" />
            New contact
          </Button>
        }
      />

      <div className="space-y-1.5">
        <Label htmlFor="contacts-search">Search</Label>
        <div className="relative max-w-sm">
          <Search aria-hidden="true" className="absolute top-2.5 left-2.5 size-4 text-ink-muted" />
          <Input
            id="contacts-search"
            ref={searchRef}
            className="pl-8"
            defaultValue={q}
            placeholder="Name, organization, nickname, or email"
            onChange={(event) => handleSearch(event.target.value)}
          />
        </div>
      </div>

      {query.isPending ? (
        <Skeleton className="h-40 w-full" />
      ) : contacts.length === 0 ? (
        <EmptyState
          title={q === "" ? "No contacts yet" : "No contact matches the search"}
          description={
            q === ""
              ? "Add your first contact to reach them from here."
              : "Try another name, organization or email."
          }
          action={
            q === "" ? (
              <Button type="button" onClick={() => setCreating(true)}>
                <Plus aria-hidden="true" className="size-4" />
                New contact
              </Button>
            ) : undefined
          }
        />
      ) : (
        <>
          <ContactTable
            contacts={contacts}
            returnTo={returnTo}
            onEdit={setEditing}
            onDelete={setDeleting}
          />
          <div className="space-y-2 md:hidden">
            {contacts.map((contact) => (
              <ContactCard
                key={contact.uid}
                contact={contact}
                returnTo={returnTo}
                onEdit={setEditing}
                onDelete={setDeleting}
              />
            ))}
          </div>
        </>
      )}

      {total > PAGE_SIZE ? (
        <div className="flex items-center justify-between gap-2 text-body text-ink-muted">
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

      <ContactFormDialog open={creating} onOpenChange={setCreating} />
      <ContactFormDialog
        open={editing !== null}
        onOpenChange={(open) => !open && setEditing(null)}
        contact={editing}
      />

      <ConfirmDialog
        open={deleting !== null}
        title={`Delete "${deleting?.name ?? ""}"?`}
        description="The contact is deleted. This cannot be undone."
        busy={deleteContact.isPending}
        onConfirm={() => {
          const contact = deleting;
          if (!contact) return;
          deleteContact.mutate(contact.uid, {
            onSuccess: () => {
              toast.push(`Deleted: ${contact.name}`, "success");
              setDeleting(null);
            },
            onError: (error) => {
              toast.push(error instanceof ApiError ? error.message : "The delete failed.", "danger");
            },
          });
        }}
        onOpenChange={(open) => {
          if (!open) setDeleting(null);
        }}
      />
    </div>
  );
}
